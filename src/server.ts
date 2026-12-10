// HTTP service the n8n workflows call: one event in, one decision out.
//   node src/server.ts
// Settings come from the environment:
//   PORT            port to listen on (default 8080)
//   HOST            address to listen on (default 127.0.0.1; the container sets 0.0.0.0 on its private network)
//   DATA_DIR        folder of the journal (default ./data)
//   CONFIG_PATH     settings (default config/example.json, the fictional demo)
//   COMPANIES_PATH  reference list of companies (default fixtures/companies.json, fictional)
//
// Routes:
//   GET  /healthz   {"ok":true,...}
//   POST /route     an inbound event (src/model.ts) -> its decision
//   POST /route?dry=1  the same, read with an empty memory and neither kept nor journaled (checks)
//   POST /route/imap  {mail, attachments}: one item of the n8n IMAP trigger (src/n8n-input.ts) -> its decision
//   POST /outbound  a first prospecting email that was sent, so that its replies are matched
//
// Every event and first email accepted is appended to DATA_DIR/journal.jsonl. On start, the
// journal is read again in order, so the memory of the chain (contacts, opportunities,
// sequences, messages already seen) survives a restart. The same event id sent twice
// (a retry from n8n) returns the first decision and is not routed again.

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, type Config } from './config.ts';
import type { CompanyReference, InboundEvent, OutboundMessage } from './model.ts';
import { eventFromImap, imapProblem, type ImapItem } from './n8n-input.ts';
import { Router, type Decision } from './route.ts';

type Entry = { kind: 'event'; data: InboundEvent } | { kind: 'outbound'; data: OutboundMessage };

const MAX_BODY = 1_000_000;

export class Engine {
  private router: Router;
  private readonly config: Config;
  private readonly companies: CompanyReference[];
  private readonly decisions = new Map<string, Decision>();
  private readonly firstEmails = new Set<string>();
  private readonly journal: string | null;
  /** Journal lines that could not be routed again on start (kept in the file, reported by /healthz). */
  skipped = 0;

  constructor(config: Config, companies: CompanyReference[], dataDir: string | null) {
    this.config = config;
    this.companies = companies;
    this.router = new Router(config, companies, []);
    this.journal = dataDir ? join(dataDir, 'journal.jsonl') : null;
    if (dataDir) mkdirSync(dataDir, { recursive: true });
    if (this.journal && existsSync(this.journal)) {
      for (const line of readFileSync(this.journal, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          this.apply(JSON.parse(line) as Entry);
        } catch {
          this.skipped++;
        }
      }
    }
  }

  get counts() {
    return { events: this.decisions.size, outbound: this.firstEmails.size, skipped: this.skipped };
  }

  route(event: InboundEvent): { decision: Decision; repeat: boolean } {
    const known = this.decisions.get(event.id);
    if (known) return { decision: known, repeat: true };
    const decision = this.apply({ kind: 'event', data: event })!;
    this.write({ kind: 'event', data: event });
    return { decision, repeat: false };
  }

  /** A decision with an empty memory, nothing kept: proves the path from n8n without touching the journal. */
  dryRun(event: InboundEvent): Decision {
    return new Router(this.config, this.companies, []).route(event);
  }

  addOutbound(message: OutboundMessage): boolean {
    if (this.firstEmails.has(message.message_id)) return false;
    this.apply({ kind: 'outbound', data: message });
    this.write({ kind: 'outbound', data: message });
    return true;
  }

  private apply(entry: Entry): Decision | null {
    if (entry.kind === 'outbound') {
      this.router.memory.enrol(entry.data);
      this.firstEmails.add(entry.data.message_id);
      return null;
    }
    const decision = this.router.route(entry.data);
    this.decisions.set(entry.data.id, decision);
    return decision;
  }

  private write(entry: Entry) {
    if (this.journal) appendFileSync(this.journal, JSON.stringify(entry) + '\n');
  }
}

// ---------------------------------------------------------------------------
// Checks on what n8n sends. They only reject what the chain cannot read; the
// chain itself decides everything else.
// ---------------------------------------------------------------------------

const isText = (v: unknown): v is string => typeof v === 'string';
const isDate = (v: unknown) => isText(v) && !Number.isNaN(Date.parse(v));

export function eventProblem(v: unknown): string | null {
  if (!v || typeof v !== 'object') return 'the body must be a JSON object';
  const e = v as Record<string, unknown>;
  if (!isText(e.id) || !e.id.trim()) return 'id is missing';
  if (!isDate(e.received_at)) return 'received_at must be an ISO date';
  if (e.channel === 'telegram') return isText(e.text) ? null : 'text is missing';
  if (e.channel !== 'email') return 'channel must be email or telegram';
  const from = e.from as Record<string, unknown> | undefined;
  if (!from || !isText(from.email) || !isText(from.name)) return 'from must have name and email';
  if (!isText(e.subject) || !isText(e.body) || !isText(e.to)) return 'to, subject and body must be text';
  if (!e.headers || typeof e.headers !== 'object') return 'headers must be an object';
  return null;
}

export function outboundProblem(v: unknown): string | null {
  if (!v || typeof v !== 'object') return 'the body must be a JSON object';
  const o = v as Record<string, unknown>;
  for (const field of ['message_id', 'contact', 'name', 'email', 'company', 'subject']) {
    if (!isText(o[field]) || !(o[field] as string).trim()) return `${field} is missing`;
  }
  if (!isDate(o.sent_at)) return 'sent_at must be an ISO date';
  return typeof o.step === 'number' ? null : 'step must be a number';
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('body too large'));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('the body is not JSON'));
      }
    });
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

export function handler(engine: Engine) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const [path, query = ''] = (req.url ?? '/').split('?');
    try {
      if (req.method === 'GET' && path === '/healthz') return send(res, 200, { ok: true, ...engine.counts });
      if (req.method === 'POST' && path === '/route') {
        const body = await readBody(req);
        const problem = eventProblem(body);
        if (problem) return send(res, 400, { error: problem });
        if (new URLSearchParams(query).get('dry') === '1') return send(res, 200, { ...engine.dryRun(body as InboundEvent), dry_run: true });
        const { decision, repeat } = engine.route(body as InboundEvent);
        return send(res, 200, { ...decision, repeat });
      }
      if (req.method === 'POST' && path === '/route/imap') {
        const body = await readBody(req);
        const problem = imapProblem(body);
        if (problem) return send(res, 400, { error: problem });
        const { mail, attachments } = body as { mail: ImapItem; attachments?: unknown };
        const names = Array.isArray(attachments) ? attachments.filter((a): a is string => typeof a === 'string') : [];
        const event = eventFromImap(mail, names);
        if (new URLSearchParams(query).get('dry') === '1') return send(res, 200, { ...engine.dryRun(event), dry_run: true });
        const { decision, repeat } = engine.route(event);
        return send(res, 200, { ...decision, repeat });
      }
      if (req.method === 'POST' && path === '/outbound') {
        const body = await readBody(req);
        const problem = outboundProblem(body);
        if (problem) return send(res, 400, { error: problem });
        return send(res, 200, { added: engine.addOutbound(body as OutboundMessage) });
      }
      return send(res, 404, { error: 'not found' });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const status = /body too large|not JSON/.test(message) ? 400 : 500;
      if (status === 500) console.error(`${new Date().toISOString()} ${req.method} ${path}: ${message}`);
      return send(res, status, { error: message });
    }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = (name: string) => fileURLToPath(new URL(`../${name}`, import.meta.url));
  const config = loadConfig(process.env.CONFIG_PATH ?? root('config/example.json'));
  const companies = JSON.parse(readFileSync(process.env.COMPANIES_PATH ?? root('fixtures/companies.json'), 'utf8')) as CompanyReference[];
  const engine = new Engine(config, companies, process.env.DATA_DIR ?? root('data'));
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? '127.0.0.1';
  const server = createServer(handler(engine));
  server.listen(port, host, () => {
    const { events, outbound, skipped } = engine.counts;
    console.log(`engine listening on ${host}:${port}; journal: ${events} events, ${outbound} first emails${skipped ? `, ${skipped} lines skipped` : ''}`);
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
