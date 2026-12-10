// The /contact poller (src/telegram-poll.ts), with Telegram and n8n replaced by a stand-in.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleUpdates, replyFor, type PollDeps, type TelegramUpdate } from '../src/telegram-poll.ts';

function standIn(n8nStatus = 200) {
  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}'));
    sent.push({ url: String(url), body });
    if (String(url).startsWith('http://n8n')) {
      return new Response(JSON.stringify({ queue: 'follow_up', due: '2027-01-12', missing: ['email'], flags: [], record: { summary: 'Jo Lee @ Orvane' } }), { status: n8nStatus });
    }
    return new Response(JSON.stringify({ ok: true, result: {} }));
  }) as typeof fetch;
  const deps: PollDeps = { token: '123:abc', forwardUrl: 'http://n8n:5678/webhook/inbound', fetch: fakeFetch, log: () => {} };
  return { deps, sent };
}

const msg = (update_id: number, chat: number, text: string, type = 'private'): TelegramUpdate =>
  ({ update_id, message: { chat: { id: chat, type }, date: 1799650800, text } });

test('the first /start sets the operator; only the operator’s /contact entries reach n8n', async () => {
  const { deps, sent } = standIn();
  const state = await handleUpdates([msg(10, 7, '/start'), msg(11, 9, '/contact Someone else'), msg(12, 7, '/contact Jo Lee @ Orvane'), msg(13, 7, 'bonjour')], { offset: 0, owner: null }, deps);
  assert.deepEqual(state, { offset: 14, owner: 7 });
  const toN8n = sent.filter((s) => s.url.startsWith('http://n8n'));
  assert.equal(toN8n.length, 1);
  assert.deepEqual(toN8n[0].body, { id: 'tg-12', channel: 'telegram', received_at: '2027-01-11T07:00:00.000Z', text: '/contact Jo Lee @ Orvane' });
  const replies = sent.filter((s) => s.url.endsWith('/sendMessage')).map((s) => s.body);
  assert.equal(replies.length, 2);
  assert.equal(replies[1].text, 'Noté : Jo Lee @ Orvane, à relancer le 12/01.');
  assert.ok(sent.every((s) => !s.url.includes('/bot') || s.url.startsWith('https://api.telegram.org/bot123:abc/')));
});

test('an entry n8n does not take is read again next time', async () => {
  const { deps } = standIn(502);
  const state = await handleUpdates([msg(20, 7, '/contact Jo Lee'), msg(21, 7, '/contact Ana Ruiz')], { offset: 20, owner: 7 }, deps);
  assert.deepEqual(state, { offset: 20, owner: 7 });
});

test('the answer in the chat says what happens next', () => {
  assert.equal(replyFor({ queue: 'to_qualify', due: null, missing: ['last_name', 'company'] }), 'Noté : à qualifier. Il manque le nom et l’entreprise.');
  assert.equal(replyFor({ queue: 'none', flags: ['enrichment_only'] }), 'Noté : email ajouté au contact.');
  assert.equal(replyFor({ error: 'text is missing' }), 'Pas compris : text is missing');
});
