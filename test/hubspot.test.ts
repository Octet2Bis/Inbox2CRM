// CRM writing, checked against an in-memory HubSpot: no duplicate records,
// one trace per event, one open task per deal, and safe retries.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.ts';
import { planWrites, type WritePlan } from '../src/crm.ts';
import { businessDeadline } from '../src/dates.ts';
import { HubSpotWriter, nextStage } from '../src/hubspot.ts';
import { replayFixtures } from '../src/replay.ts';
import { MemoryHubSpot } from '../src/memory-hubspot.ts';

const config = loadConfig(fileURLToPath(new URL('../config/example.json', import.meta.url)));
const { decisions } = replayFixtures(config);
const plans = decisions.map((d) => planWrites(d, config)).filter((p): p is WritePlan => p !== null);
const stage = (key: string) => config.crm.stages[key as keyof typeof config.crm.stages];

async function writeFixtures() {
  const api = new MemoryHubSpot();
  const writer = new HubSpotWriter(api, config);
  const report = await writer.writeAll(plans);
  return { api, writer, report };
}

const countBy = (values: Array<string | null | undefined>) => {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return counts;
};

test('only events that change the CRM get a plan', () => {
  assert.equal(plans.length, decisions.filter((d) => d.crm_write).length);
  assert.ok(plans.every((p) => p.activity.properties.hs_timestamp));
});

test('task due times follow the queue', () => {
  const plan = (id: string) => plans.find((p) => p.eventId === id)!;
  // Received Tue 1 Dec 09:12 Paris, answer within 2 business days.
  assert.equal(plan('e001').task?.dueAt, '2026-12-03T08:12:00.000Z');
  assert.equal(plan('e001').task?.properties.hs_task_priority, 'HIGH');
  // Received Fri 11 Dec 17:30: the weekend does not count.
  assert.equal(plan('e100').task?.dueAt, '2026-12-15T16:30:00.000Z');
  // Received on a Saturday: counted from Monday at the follow-up hour.
  assert.equal(businessDeadline('2026-12-05T10:00:00+01:00', 2, 'Europe/Paris', 9), '2026-12-09T08:00:00.000Z');
  // Follow-up due Fri 4 Dec, at the configured hour, Paris time.
  assert.equal(plan('e025').task?.dueAt, `2026-12-04T0${config.crm.follow_up_hour - 1}:00:00.000Z`);
  assert.equal(plan('e025').task?.properties.hs_task_priority, 'MEDIUM');
});

test('a deal never moves backwards, and new activity can reopen a lost one', () => {
  assert.equal(nextStage(null, null), null);
  assert.equal(nextStage(null, 'lost'), 'lost');
  assert.equal(nextStage('interview', 'in_conversation'), null);
  assert.equal(nextStage('in_conversation', 'interview'), 'interview');
  assert.equal(nextStage('new', 'lost'), 'lost');
  assert.equal(nextStage('offer', 'lost'), null);
  assert.equal(nextStage('won', 'in_conversation'), null);
  assert.equal(nextStage('lost', 'in_conversation'), 'in_conversation');
});

test('writing the fixture set creates no duplicate record', async () => {
  const { api, report } = await writeFixtures();
  assert.deepEqual(report.exceptions, []);
  assert.equal(report.written.length, plans.length);
  for (const [domain, n] of countBy(api.all('companies').map((c) => c.properties.domain))) assert.equal(n, 1, `company ${domain}`);
  for (const [email, n] of countBy(api.all('contacts').map((c) => c.properties.email))) assert.equal(n, 1, `contact ${email}`);
  for (const [name, n] of countBy(api.all('contacts').map((c) => `${c.properties.firstname} ${c.properties.lastname}`))) assert.equal(n, 1, `contact ${name}`);
  for (const [key, n] of countBy(api.all('deals').map((d) => d.properties.ilr_engine_key))) assert.equal(n, 1, `deal ${key}`);
  assert.equal(api.all('companies').length, new Set(plans.map((p) => p.company?.key).filter(Boolean)).size);
  assert.equal(api.all('emails').length + api.all('notes').length, plans.length);
});

test('deals, stages and sequence statuses after the fixture set', async () => {
  const { api, writer } = await writeFixtures();
  const deal = (key: string) => api.all('deals').find((d) => d.properties.ilr_engine_key === key)!.properties;
  assert.equal(deal('opp:e004').dealname, 'Marketing Automation – Fennec Pay (via Talentis Conseil)');
  assert.equal(deal('opp:e004').amount, '50000');
  assert.equal(deal('opp:e004').dealstage, stage('interview'));
  assert.equal(deal('opp:e001').dealstage, stage('interview'));
  assert.equal(deal('opp:e002').dealstage, stage('lost'));
  assert.equal(deal('prospect:verdane.example').dealstage, stage('lost'));
  assert.equal(deal('prospect:seraph.example').dealstage, stage('interview'));
  assert.equal(deal('prospect:sablier.example').dealstage, stage('in_conversation'));

  const contact = (key: string) => api.all('contacts').find((c) => c.id === writer.log.objects[`contact:${key}`])!.properties;
  assert.equal(contact('laura-chevalier').ilr_sequence_status, 'stopped_unsubscribe');
  assert.equal(contact('agathe-simon').ilr_sequence_status, 'stopped_bounce');
  assert.equal(contact('thomas-petit').ilr_sequence_status, 'stopped_reply');
  assert.equal(contact('elise-janssens').ilr_sequence_status, 'active');
  assert.equal(contact('hugo-lefevre').email, 'hugo@brindle-labs.example');

  const open = api.all('tasks').filter((t) => t.properties.hs_task_status === 'NOT_STARTED');
  assert.equal(open.length, Object.keys(writer.log.tasks).length);
  assert.ok(api.linked('deals', writer.log.objects['deal:opp:e004'], 'contacts', writer.log.objects['contact:lea-fontaine']));
});

test('sending the same events again writes nothing new', async () => {
  const { api, writer } = await writeFixtures();
  const created = api.calls.create;
  const again = await writer.writeAll(plans);
  assert.equal(again.skipped.length, plans.length);
  assert.equal(api.calls.create, created);
});

test('without the write log, records are found again instead of duplicated', async () => {
  const { api } = await writeFixtures();
  const before = { companies: api.all('companies').length, contacts: api.all('contacts').length, deals: api.all('deals').length };
  await new HubSpotWriter(api, config).writeAll(plans);
  assert.deepEqual({ companies: api.all('companies').length, contacts: api.all('contacts').length, deals: api.all('deals').length }, before);
});

test('a failed write goes to the exception queue and a retry completes it', async () => {
  const api = new MemoryHubSpot();
  let failures = 1;
  api.failOn = (call, type) => call === 'create' && type === 'deals' && failures-- > 0;
  const writer = new HubSpotWriter(api, config);
  const first = await writer.writeAll(plans);
  assert.equal(first.exceptions.length, 1);
  const failed = first.exceptions[0].event_id;
  const retry = await writer.writeAll(plans);
  assert.deepEqual(retry.written, [failed]);
  assert.deepEqual(retry.exceptions, []);
  for (const [key, n] of countBy(api.all('deals').map((d) => d.properties.ilr_engine_key))) assert.equal(n, 1, `deal ${key}`);
  assert.equal(api.all('emails').length + api.all('notes').length, plans.length);
});

test('a second message while the first one waits keeps the first deadline', async () => {
  const api = new MemoryHubSpot();
  const writer = new HubSpotWriter(api, config);
  const first = plans.find((p) => p.eventId === 'e001')!;
  await writer.writeAll([first, plans.find((p) => p.eventId === 'e023')!]);
  const tasks = api.all('tasks');
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].properties.hs_timestamp, first.task!.dueAt);
  assert.equal(writer.log.tasks['deal:opp:e001'].dueAt, first.task!.dueAt);
  assert.match(tasks[0].properties.hs_task_body ?? '', /e023/);
});

test('a task completed or deleted by hand gets the deadline of the next message', async () => {
  const api = new MemoryHubSpot();
  const writer = new HubSpotWriter(api, config);
  const [e001, e023, e012] = ['e001', 'e023', 'e012'].map((id) => plans.find((p) => p.eventId === id)!);
  await writer.writeAll([e001]);
  const id = writer.log.tasks['deal:opp:e001'].id;
  await api.update('tasks', id, { hs_task_status: 'COMPLETED' });
  await writer.writeAll([e023]);
  assert.equal(api.all('tasks').length, 1);
  assert.equal(api.all('tasks')[0].properties.hs_task_status, 'NOT_STARTED');
  assert.equal(api.all('tasks')[0].properties.hs_timestamp, e023.task!.dueAt);
  api.remove('tasks', id);
  await writer.writeAll([e012]);
  assert.equal(api.all('tasks').length, 1);
  assert.notEqual(writer.log.tasks['deal:opp:e001'].id, id);
  assert.equal(api.all('tasks')[0].properties.hs_timestamp, e012.task!.dueAt);
});

test('closing a thread completes its task, even one deleted by hand', async () => {
  const e001 = plans.find((p) => p.eventId === 'e001')!;
  const close = (eventId: string): WritePlan => ({
    ...e001,
    eventId,
    task: { thread: 'deal:opp:e001', queue: 'none', action: 'complete', dueAt: e001.task!.dueAt, properties: { hs_task_status: 'COMPLETED' } },
  });
  const api = new MemoryHubSpot();
  const writer = new HubSpotWriter(api, config);
  await writer.writeAll([e001, close('close-1')]);
  assert.equal(api.all('tasks')[0].properties.hs_task_status, 'COMPLETED');
  assert.equal(writer.log.tasks['deal:opp:e001'], undefined);

  const emptied = new MemoryHubSpot();
  const other = new HubSpotWriter(emptied, config);
  await other.writeAll([e001]);
  emptied.remove('tasks', other.log.tasks['deal:opp:e001'].id);
  const report = await other.writeAll([close('close-2')]);
  assert.deepEqual(report.exceptions, []);
});

test('a follow-up date replaces the deadline of the thread', async () => {
  const api = new MemoryHubSpot();
  const writer = new HubSpotWriter(api, config);
  const followUp = plans.find((p) => p.eventId === 'e067')!;
  await writer.writeAll([plans.find((p) => p.eventId === 'e001')!, followUp]);
  assert.equal(api.all('tasks').length, 1);
  assert.equal(api.all('tasks')[0].properties.hs_timestamp, followUp.task!.dueAt);
  assert.equal(api.all('tasks')[0].properties.hs_task_priority, 'MEDIUM');
});

test('the HTTP client sends the requests HubSpot documents', async () => {
  const { HttpHubSpot } = await import('../src/hubspot.ts');
  const sent: Array<{ method: string; url: string; auth: string | null; body: any }> = [];
  const replies = [new Response('', { status: 429, headers: { 'retry-after': '0' } }), new Response(JSON.stringify({ results: [] }), { status: 200 })];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ method: String(init.method), url, auth: new Headers(init.headers).get('authorization'), body: init.body ? JSON.parse(String(init.body)) : null });
    return replies.shift() ?? new Response(JSON.stringify({ id: '7', properties: {} }), { status: 201 });
  }) as typeof fetch;
  try {
    const api = new HttpHubSpot('test-key');
    assert.deepEqual(await api.search('contacts', { email: 'a@b.example' }, ['email']), []);
    await api.create('tasks', { hs_task_subject: 'x' }, [{ type: 'deals', id: '5' }]);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sent.length, 3, 'one retry after 429, then the create');
  assert.equal(sent[1].url, 'https://api.hubapi.com/crm/v3/objects/contacts/search');
  assert.equal(sent[1].auth, 'Bearer test-key');
  assert.deepEqual(sent[1].body.filterGroups, [{ filters: [{ propertyName: 'email', operator: 'EQ', value: 'a@b.example' }] }]);
  assert.equal(sent[2].url, 'https://api.hubapi.com/crm/v3/objects/tasks');
  assert.deepEqual(sent[2].body.associations, [{ to: { id: '5' }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 216 }] }]);
});

test('the HTTP client reads records in batches and treats unknown ones as gone', async () => {
  const { HttpHubSpot } = await import('../src/hubspot.ts');
  const sent: Array<{ url: string; body: any }> = [];
  const replies = [
    new Response(JSON.stringify({ status: 'COMPLETE', results: [{ id: '5', properties: { hs_task_status: 'NOT_STARTED' } }] }), { status: 200 }),
    new Response(JSON.stringify({ status: 'error', message: 'not found' }), { status: 404 }),
  ];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return replies.shift()!;
  }) as typeof fetch;
  try {
    const api = new HttpHubSpot('test-key');
    const found = await api.read('tasks', ['5'], ['hs_task_status']);
    assert.deepEqual(found.map((r) => r.id), ['5']);
    assert.deepEqual(await api.read('tasks', ['6'], ['hs_task_status']), []);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sent[0].url, 'https://api.hubapi.com/crm/v3/objects/tasks/batch/read');
  assert.deepEqual(sent[0].body, { properties: ['hs_task_status'], inputs: [{ id: '5' }] });
});
