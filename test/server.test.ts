// The HTTP service n8n calls (src/server.ts): same decisions as the chain run in
// one go, memory rebuilt from the journal after a restart, and plain errors.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.ts';
import type { CompanyReference, InboundEvent, OutboundMessage } from '../src/model.ts';
import { Router } from '../src/route.ts';
import { Engine, handler } from '../src/server.ts';

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)), 'utf8');
const lines = <T>(name: string) => fixture(name).split('\n').filter(Boolean).map((l) => JSON.parse(l) as T);
const config = loadConfig(fileURLToPath(new URL('../config/example.json', import.meta.url)));
const companies = JSON.parse(fixture('companies.json')) as CompanyReference[];
const events = lines<InboundEvent>('events.jsonl');
const outbound = lines<OutboundMessage>('outbound.jsonl');

test('a restart in the middle gives the same decisions as one continuous run', () => {
  const dir = mkdtempSync(join(tmpdir(), 'engine-'));
  try {
    const expected = new Router(config, companies, outbound);
    const want = events.map((e) => expected.route(e));

    const half = Math.floor(events.length / 2);
    const before = new Engine(config, companies, dir);
    for (const o of outbound) assert.equal(before.addOutbound(o), true);
    const got = events.slice(0, half).map((e) => before.route(e).decision);

    const after = new Engine(config, companies, dir);
    assert.deepEqual(after.counts, { events: half, outbound: outbound.length, skipped: 0 });
    got.push(...events.slice(half).map((e) => after.route(e).decision));
    assert.deepEqual(got, want);

    const again = after.route(events[0]);
    assert.equal(again.repeat, true);
    assert.deepEqual(again.decision, want[0]);
    assert.equal(after.addOutbound(outbound[0]), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the HTTP routes answer with a decision, or a plain error', async () => {
  const server = createServer(handler(new Engine(config, companies, null)));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: string) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  try {
    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);

    assert.equal((await post('/outbound', JSON.stringify(outbound[0]))).status, 200);
    const first = await post('/route', JSON.stringify(events[0]));
    assert.equal(first.status, 200);
    const decision = await first.json();
    assert.equal(decision.event_id, events[0].id);
    assert.equal(decision.repeat, false);
    assert.equal((await (await post('/route', JSON.stringify(events[0]))).json()).repeat, true);
    const dry = await (await post('/route?dry=1', JSON.stringify({ ...events[1], id: 'check-1' }))).json();
    assert.equal(dry.dry_run, true);
    assert.equal((await (await fetch(`${base}/healthz`)).json()).events, 1, 'a dry run is not kept');

    for (const [body, error] of [
      ['not json', 'the body is not JSON'],
      ['{"id":"x","channel":"fax","received_at":"2026-12-14T10:00:00+01:00"}', 'channel must be email or telegram'],
      ['{"id":"x","channel":"telegram"}', 'received_at must be an ISO date'],
    ]) {
      const res = await post('/route', body);
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error, error);
    }
    assert.equal((await post('/outbound', '{"message_id":"<a@b.example>"}')).status, 400);
    assert.equal((await fetch(`${base}/nothing`)).status, 404);
  } finally {
    server.close();
  }
});

test('a mail as the n8n IMAP trigger gives it becomes an event the chain reads', async () => {
  const { eventFromImap } = await import('../src/n8n-input.ts');
  const item = JSON.parse(readFileSync(fileURLToPath(new URL('./imap-sample.json', import.meta.url)), 'utf8'));
  const event = eventFromImap(item, ['offre.pdf']);
  assert.equal(event.from.email, 'camille.rousseau@brindle-labs.example');
  assert.equal(event.from.name, 'Camille Rousseau');
  assert.equal(event.subject, 'Growth Ops Manager – full remote');
  assert.equal(event.received_at, '2026-12-10T10:33:49.000Z');
  assert.equal(event.headers['message-id'], '<t1@brindle-labs.example>');
  assert.equal(event.headers['in-reply-to'], '<out-001@ops.example>');
  assert.equal(event.headers['auto-submitted'], 'no');
  assert.match(event.headers['content-type'], /^multipart\/alternative; boundary=/, 'folded header unfolded, name removed');
  assert.match(event.body, /^Bonjour,\n\nBrindle Labs recrute/);
  assert.deepEqual(event.attachments, ['offre.pdf']);
  assert.equal(eventFromImap(item).id, event.id, 'the same mail read twice keeps its id');

  const htmlOnly = eventFromImap({ ...item, text: undefined, html: '<p>Bonjour,</p><p>Un poste &amp; un call</p>' });
  assert.equal(htmlOnly.body, 'Bonjour,\nUn poste & un call');

  const engine = new Engine(config, companies, null);
  const decision = engine.route(event).decision;
  assert.equal(decision.company, 'brindle-labs.example');
});
