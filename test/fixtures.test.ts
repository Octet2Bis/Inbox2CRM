// Checks that the fixture set is consistent before any routing code uses it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EVENT_TYPES, QUEUES, type InboundEvent, type Label } from '../src/model.ts';
import { buildFixtures, renderFiles } from '../fixtures/build.ts';
import { COMPANIES, OUTBOUND } from '../fixtures/world.ts';

const { events, labels } = buildFixtures();
const byId = new Map(events.map((e) => [e.id, e]));
const labelById = new Map(labels.map((l) => [l.event_id, l]));
const companyKeys = new Set(COMPANIES.map((c) => c.key));
const config = JSON.parse(readFileSync(fileURLToPath(new URL('../config/example.json', import.meta.url)), 'utf8'));

const textOf = (e: InboundEvent) =>
  e.channel === 'email' ? [e.from.email, e.to, e.subject, e.body, ...Object.values(e.headers)].join('\n') : e.text;

test('100 events, one label each, unique ids', () => {
  assert.equal(events.length, 100);
  assert.equal(labels.length, 100);
  assert.equal(byId.size, 100);
  for (const l of labels) assert.ok(byId.has(l.event_id), `label without event: ${l.event_id}`);
});

test('committed fixture files match the sources', () => {
  for (const [name, content] of Object.entries(renderFiles())) {
    const onDisk = readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)), 'utf8');
    assert.equal(onDisk, content, `fixtures/${name} is stale: run node fixtures/build.ts`);
  }
});

test('types and queues are known values', () => {
  for (const l of labels) {
    assert.ok(EVENT_TYPES.includes(l.type), `${l.event_id}: unknown type ${l.type}`);
    assert.ok(QUEUES.includes(l.queue), `${l.event_id}: unknown queue ${l.queue}`);
  }
});

test('every queue is represented, with at least 5 events', () => {
  for (const q of QUEUES) {
    const n = labels.filter((l) => l.queue === q).length;
    assert.ok(n >= 5, `queue ${q} has ${n} events`);
  }
});

test('only reserved .example domains, apart from LinkedIn notification senders', () => {
  const allowed = new Set<string>(config.senders.linkedin_domains);
  for (const e of events) {
    for (const match of textOf(e).matchAll(/[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g)) {
      const domain = match[1].toLowerCase();
      assert.ok(domain.endsWith('.example') || allowed.has(domain), `${e.id}: real-looking address ${match[0]}`);
    }
    for (const match of textOf(e).matchAll(/https?:\/\/([\w.-]+)/g)) {
      const host = match[1].toLowerCase();
      assert.ok(host.endsWith('.example') || [...allowed].some((d) => host === d || host.endsWith(`.${d}`)), `${e.id}: real-looking link ${match[0]}`);
    }
  }
});

test('company keys exist in the reference list', () => {
  for (const l of labels) {
    if (l.company) assert.ok(companyKeys.has(l.company), `${l.event_id}: unknown company ${l.company}`);
    for (const flag of l.flags.filter((f) => f.startsWith('hiring_company:'))) {
      assert.ok(companyKeys.has(flag.split(':')[1]), `${l.event_id}: unknown ${flag}`);
    }
  }
});

test('duplicate_of points to the earliest event of the same contact', () => {
  for (const l of labels) {
    if (!l.duplicate_of) continue;
    const first = labelById.get(l.duplicate_of);
    assert.ok(first, `${l.event_id}: duplicate_of ${l.duplicate_of} missing`);
    assert.equal(first.contact, l.contact);
    assert.equal(first.duplicate_of, null);
    assert.ok(Date.parse(byId.get(first.event_id)!.received_at) <= Date.parse(byId.get(l.event_id)!.received_at));
  }
  const clusters = new Set(labels.filter((l) => l.duplicate_of).map((l) => l.contact));
  assert.ok(clusters.size >= 15, `only ${clusters.size} contacts appear more than once`);
});

test('references between events resolve', () => {
  const contacts = new Set(labels.map((l) => l.contact).filter(Boolean));
  for (const l of labels) {
    for (const flag of l.flags) {
      const [kind, value] = flag.split(':');
      if (kind === 'referral' && value) assert.ok(contacts.has(value), `${l.event_id}: referral to unknown ${value}`);
      if (kind === 'same_opportunity_as' || kind === 'same_message_as') assert.ok(byId.has(value), `${l.event_id}: ${flag}`);
    }
  }
  const outboundIds = new Set(OUTBOUND.map((o) => o.message_id));
  for (const e of events) {
    if (e.channel !== 'email') continue;
    const parent = e.headers['in-reply-to'];
    if (parent?.startsWith('<out-')) assert.ok(outboundIds.has(parent), `${e.id}: in-reply-to ${parent} not in outbound`);
  }
});

test('due dates: only on follow_up, after the event, never on a weekend', () => {
  for (const l of labels) {
    if (l.queue !== 'follow_up') {
      assert.equal(l.due, null, `${l.event_id}: due set outside follow_up`);
      continue;
    }
    assert.match(l.due ?? '', /^\d{4}-\d{2}-\d{2}$/, `${l.event_id}: follow_up without due date`);
    const due = new Date(`${l.due}T12:00:00Z`);
    assert.ok(![0, 6].includes(due.getUTCDay()), `${l.event_id}: due on a weekend`);
    const received = byId.get(l.event_id)!.received_at.slice(0, 10);
    assert.ok(l.due! > received, `${l.event_id}: due ${l.due} not after ${received}`);
  }
});

test('labels stay consistent with their own rules', () => {
  for (const l of labels) {
    if (l.type === 'noise') assert.equal(l.crm_write, false, `${l.event_id}: noise written to the CRM`);
    if (l.flags.includes('suppress')) assert.equal(l.queue, 'none', `${l.event_id}: opt-out must not ask for an answer`);
    if (l.flags.includes('no_cold_email_country')) assert.ok(l.flags.includes('linkedin_only'), `${l.event_id}`);
    if (l.queue === 'decline') assert.ok(l.flags.length > 0, `${l.event_id}: decline without a reason flag`);
    assert.ok(l.note.length > 10, `${l.event_id}: note too short`);
  }
});

test('no business email lands on a weekend', () => {
  for (const e of events) {
    if (e.channel !== 'email') continue;
    const l = labelById.get(e.id)!;
    if (l.type === 'noise' || l.type === 'linkedin_profile_view') continue;
    const day = new Date(e.received_at).getUTCDay();
    assert.ok(![0, 6].includes(day), `${e.id}: email from a person on a weekend`);
  }
});
