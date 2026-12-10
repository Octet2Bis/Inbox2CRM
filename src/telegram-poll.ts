// Reads the /contact quick entries sent to the operator's private Telegram bot and hands them to
// the n8n webhook, which asks the engine for a decision; the answer is sent back in the chat.
//   node src/telegram-poll.ts
// Environment:
//   TELEGRAM_BOT_TOKEN  token of the /contact bot (from BotFather); without it the poller waits idle
//   FORWARD_URL         n8n webhook (default http://n8n:5678/webhook/inbound)
//   STATE_DIR           where the last update read and the operator's chat are kept
//
// Telegram cannot call n8n here (no public HTTPS address), so this asks Telegram for new messages
// instead (long polling, getUpdates). The first private chat that sends /start becomes the
// operator's; messages from any other chat are ignored. An entry is marked read only once n8n
// has answered, so nothing is lost while n8n restarts.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface PollState {
  offset: number;
  owner: number | null;
}

interface TelegramMessage {
  chat: { id: number; type: string };
  date: number;
  text?: string;
}
export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
}

export interface DecisionAnswer {
  queue?: string;
  due?: string | null;
  missing?: string[];
  flags?: string[];
  record?: { summary?: string };
  error?: string;
}

const QUEUE_TEXT: Record<string, string> = {
  act_today: 'à traiter aujourd’hui',
  follow_up: 'à relancer',
  to_qualify: 'à qualifier',
  decline: 'à décliner',
  none: 'rien à faire',
};
const MISSING_TEXT: Record<string, string> = { last_name: 'le nom', company: 'l’entreprise', email: 'l’email' };

/** The line sent back in the chat once the engine has decided. */
export function replyFor(d: DecisionAnswer): string {
  if (d.error) return `Pas compris : ${d.error}`;
  if (d.flags?.includes('enrichment_only')) return 'Noté : email ajouté au contact.';
  const what = d.record?.summary ? `${d.record.summary}, ` : '';
  const when = d.due ? ` le ${d.due.slice(8, 10)}/${d.due.slice(5, 7)}` : '';
  const gaps = (d.missing ?? []).map((m) => MISSING_TEXT[m]).filter(Boolean);
  const missing = gaps.length && d.queue === 'to_qualify' ? ` Il manque ${gaps.join(' et ')}.` : '';
  return `Noté : ${what}${QUEUE_TEXT[d.queue ?? ''] ?? d.queue}${when}.${missing}`;
}

export interface PollDeps {
  token: string;
  forwardUrl: string;
  fetch: typeof fetch;
  log: (line: string) => void;
}

async function telegram(deps: PollDeps, method: string, body: unknown): Promise<unknown> {
  const res = await deps.fetch(`https://api.telegram.org/bot${deps.token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as { ok: boolean; result?: unknown; description?: string; error_code?: number };
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.error_code ?? res.status} ${data.description ?? ''}`.trim());
  return data.result;
}

/**
 * Handles one batch of updates and returns the new state. Stops at the first entry n8n does not
 * answer, so that it is read again next time.
 */
export async function handleUpdates(updates: TelegramUpdate[], state: PollState, deps: PollDeps): Promise<PollState> {
  let next = { ...state };
  for (const update of updates) {
    const message = update.message;
    const text = message?.text?.trim() ?? '';
    if (message && message.chat.type === 'private') {
      const chat = message.chat.id;
      if (next.owner === null && /^\/start\b/.test(text)) {
        next = { ...next, owner: chat };
        await telegram(deps, 'sendMessage', { chat_id: chat, text: 'C’est bon : ce bot note tes /contact. Exemple : /contact Prénom Nom, Poste @ Entreprise — note' });
        deps.log('operator chat saved');
      } else if (chat === next.owner && /^\/contact\b/.test(text)) {
        const event = { id: `tg-${update.update_id}`, channel: 'telegram', received_at: new Date(message.date * 1000).toISOString(), text };
        let answer: DecisionAnswer;
        try {
          const res = await deps.fetch(deps.forwardUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(event) });
          if (res.status >= 500 || res.status === 404) throw new Error(`n8n answered ${res.status}`);
          answer = (await res.json()) as DecisionAnswer;
        } catch (error) {
          deps.log(`n8n did not take ${event.id}: ${error instanceof Error ? error.message : error}`);
          return next;
        }
        await telegram(deps, 'sendMessage', { chat_id: chat, text: replyFor(answer) });
      } else if (chat !== next.owner) {
        deps.log('message from another chat ignored');
      }
    }
    next = { ...next, offset: update.update_id + 1 };
  }
  return next;
}

function loadState(file: string): PollState {
  try {
    return { offset: 0, owner: null, ...(JSON.parse(readFileSync(file, 'utf8')) as Partial<PollState>) };
  } catch {
    return { offset: 0, owner: null };
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
  if (!token) {
    log('no TELEGRAM_BOT_TOKEN: waiting idle');
    setInterval(() => {}, 1 << 30);
    return;
  }
  const dir = process.env.STATE_DIR ?? fileURLToPath(new URL('../data', import.meta.url));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'telegram-state.json');
  const deps: PollDeps = { token, forwardUrl: process.env.FORWARD_URL ?? 'http://n8n:5678/webhook/inbound', fetch, log };
  let state = loadState(file);
  log(`polling; operator chat ${state.owner === null ? 'not set yet (send /start to the bot)' : 'set'}`);
  for (;;) {
    try {
      const updates = (await telegram(deps, 'getUpdates', { offset: state.offset, timeout: 50, allowed_updates: ['message'] })) as TelegramUpdate[];
      const next = await handleUpdates(updates, state, deps);
      if (next.offset !== state.offset || next.owner !== state.owner) writeFileSync(file, JSON.stringify(next));
      const stuck = next.offset === state.offset && updates.length > 0;
      state = next;
      if (stuck) await pause(30_000);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log(message);
      await pause(/\b401\b/.test(message) ? 600_000 : 30_000);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main();
