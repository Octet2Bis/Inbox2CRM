// Checks that the held-out sets are consistent. Nothing here routes an event:
// the held-out sets are only read by the evaluation (src/evaluate.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EVENT_TYPES, QUEUES, type InboundEvent, type OutboundMessage } from '../src/model.ts';
import { buildFixtures } from '../fixtures/build.ts';
import { CASES, type Case } from '../fixtures/cases.ts';
import { HOLDOUT, HOLDOUT_OUTBOUND } from '../fixtures/holdout.ts';
import { HOLDOUT_2, HOLDOUT_2_OUTBOUND } from '../fixtures/holdout-2.ts';
import { HOLDOUT_3, HOLDOUT_3_OUTBOUND } from '../fixtures/holdout-3.ts';
import { COMPANIES } from '../fixtures/world.ts';

const companyKeys = new Set(COMPANIES.map((c) => c.key));
const config = JSON.parse(readFileSync(fileURLToPath(new URL('../config/example.json', import.meta.url)), 'utf8'));
const textOf = (e: InboundEvent) =>
  e.channel === 'email' ? [e.from.email, e.to, e.subject, e.body, ...Object.values(e.headers)].join('\n') : e.text;
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const SETS: Array<{ name: string; cases: Case[]; outbound: OutboundMessage[]; size: number }> = [
  { name: 'holdout', cases: HOLDOUT, outbound: HOLDOUT_OUTBOUND, size: 42 },
  { name: 'holdout-2', cases: HOLDOUT_2, outbound: HOLDOUT_2_OUTBOUND, size: 41 },
  { name: 'holdout-3', cases: HOLDOUT_3, outbound: HOLDOUT_3_OUTBOUND, size: 43 },
];

test('held-out ids are apart from the main set and from each other', () => {
  const seen = new Set(CASES.map((c) => c.event.id));
  for (const set of SETS) {
    for (const c of set.cases) {
      assert.ok(!seen.has(c.event.id), `${set.name}: ${c.event.id} is used twice`);
      seen.add(c.event.id);
    }
  }
});

for (const set of SETS) {
  const { events, labels } = buildFixtures(set.cases);
  const byId = new Map(events.map((e) => [e.id, e]));
  const labelById = new Map(labels.map((l) => [l.event_id, l]));
  const firstEmails = new Map(set.outbound.map((o) => [o.message_id, o]));

  test(`${set.name}: one label per event, unique ids`, () => {
    assert.equal(events.length, set.size);
    assert.equal(labels.length, set.size);
    assert.equal(byId.size, set.size);
  });

  test(`${set.name}: types and queues are known values, every queue is used`, () => {
    for (const l of labels) {
      assert.ok(EVENT_TYPES.includes(l.type), `${l.event_id}: unknown type ${l.type}`);
      assert.ok(QUEUES.includes(l.queue), `${l.event_id}: unknown queue ${l.queue}`);
    }
    for (const q of QUEUES) assert.ok(labels.some((l) => l.queue === q), `queue ${q} unused`);
  });

  test(`${set.name}: only reserved .example domains, apart from LinkedIn notification senders`, () => {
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

  test(`${set.name}: a company is in the reference list, or a domain this event or an earlier one shows`, () => {
    const shown = new Set<string>();
    for (const l of labels) {
      const text = textOf(byId.get(l.event_id)!);
      for (const match of text.matchAll(/@([\w-]+(?:\.[\w-]+)+)/g)) shown.add(match[1].toLowerCase());
      if (l.company && !companyKeys.has(l.company)) {
        assert.ok(shown.has(l.company), `${l.event_id}: ${l.company} is neither known nor shown so far`);
      }
      for (const flag of l.flags.filter((f) => f.startsWith('hiring_company:'))) {
        assert.ok(companyKeys.has(flag.split(':')[1]), `${l.event_id}: unknown ${flag}`);
      }
    }
  });

  test(`${set.name}: duplicate_of points to the earliest event of the same contact`, () => {
    for (const l of labels) {
      if (!l.duplicate_of) continue;
      const first = labelById.get(l.duplicate_of);
      assert.ok(first, `${l.event_id}: duplicate_of ${l.duplicate_of} missing`);
      assert.equal(first.contact, l.contact);
      assert.equal(first.duplicate_of, null);
      assert.ok(Date.parse(byId.get(first.event_id)!.received_at) <= Date.parse(byId.get(l.event_id)!.received_at));
    }
  });

  test(`${set.name}: replies and bounces point to a first email sent before them`, () => {
    for (const e of events) {
      if (e.channel !== 'email') continue;
      const parent = e.headers['in-reply-to'] ?? e.body.match(/Original-Message-ID: (<[^>]+>)/)?.[1];
      if (!parent) continue;
      const first = firstEmails.get(parent);
      assert.ok(first, `${e.id}: ${parent} is not a first email of this set`);
      assert.ok(Date.parse(first.sent_at) < Date.parse(e.received_at), `${e.id}: answers an email sent later`);
      const l = labelById.get(e.id)!;
      assert.equal(l.company, first.company, `${e.id}: company differs from the first email`);
    }
  });

  test(`${set.name}: flags that name an event or a person resolve`, () => {
    for (const l of labels) {
      for (const flag of l.flags) {
        const [kind, value] = flag.split(':');
        if (kind === 'same_opportunity_as' || kind === 'same_message_as') assert.ok(byId.has(value), `${l.event_id}: ${flag}`);
        if (kind === 'referral' && value) {
          const words = value.split('-');
          assert.ok(words.every((w) => fold(textOf(byId.get(l.event_id)!)).includes(w)), `${l.event_id}: ${value} not named in the event`);
        }
      }
    }
  });

  test(`${set.name}: due dates: only on follow_up, after the event, never on a weekend`, () => {
    for (const l of labels) {
      if (l.queue !== 'follow_up') {
        assert.equal(l.due, null, `${l.event_id}: due set outside follow_up`);
        continue;
      }
      assert.match(l.due ?? '', /^\d{4}-\d{2}-\d{2}$/, `${l.event_id}: follow_up without due date`);
      const due = new Date(`${l.due}T12:00:00Z`);
      assert.ok(![0, 6].includes(due.getUTCDay()), `${l.event_id}: due on a weekend`);
      assert.ok(l.due! > byId.get(l.event_id)!.received_at.slice(0, 10), `${l.event_id}: due not after the event`);
    }
  });

  test(`${set.name}: labels stay consistent with their own rules`, () => {
    for (const l of labels) {
      if (l.type === 'noise') assert.equal(l.crm_write, false, `${l.event_id}: noise written to the CRM`);
      if (l.flags.includes('suppress')) assert.equal(l.queue, 'none', `${l.event_id}: opt-out must not ask for an answer`);
      if (l.flags.includes('no_cold_email_country')) assert.ok(l.flags.includes('linkedin_only'), `${l.event_id}`);
      if (l.queue === 'decline') assert.ok(l.flags.length > 0, `${l.event_id}: decline without a reason flag`);
      assert.ok(l.note.length > 10, `${l.event_id}: note too short`);
    }
  });

  test(`${set.name}: no business email lands on a weekend`, () => {
    for (const e of events) {
      if (e.channel !== 'email') continue;
      const l = labelById.get(e.id)!;
      if (l.type === 'noise' || l.type === 'linkedin_profile_view') continue;
      const day = new Date(e.received_at).getUTCDay();
      assert.ok(![0, 6].includes(day), `${e.id}: email from a person on a weekend`);
    }
  });
}
