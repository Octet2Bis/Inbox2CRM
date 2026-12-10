// Writes the fixture files from cases.ts, holdout.ts, holdout-2.ts, holdout-3.ts and world.ts.
//   node fixtures/build.ts          write the files
//   node fixtures/build.ts --check  exit 1 if the files on disk differ
// Output is sorted by received_at and fully deterministic.
// The held-out sets go to fixtures/holdout/, fixtures/holdout-2/ and fixtures/holdout-3/, apart from the main set.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { InboundEvent, Label } from '../src/model.ts';
import { CASES, type Case } from './cases.ts';
import { HOLDOUT, HOLDOUT_OUTBOUND } from './holdout.ts';
import { HOLDOUT_2, HOLDOUT_2_OUTBOUND } from './holdout-2.ts';
import { HOLDOUT_3, HOLDOUT_3_OUTBOUND } from './holdout-3.ts';
import { COMPANIES, OUTBOUND } from './world.ts';

export interface Fixtures {
  events: InboundEvent[];
  labels: Label[];
}

/** Sort by time and derive duplicate_of from the contact clusters. */
export function buildFixtures(cases: Case[] = CASES): Fixtures {
  const sorted = [...cases].sort(
    (a, b) => Date.parse(a.event.received_at) - Date.parse(b.event.received_at) || a.event.id.localeCompare(b.event.id),
  );
  const firstByContact = new Map<string, string>();
  const labels: Label[] = sorted.map(({ event, expected }) => {
    let duplicate_of: string | null = null;
    if (expected.contact) {
      const first = firstByContact.get(expected.contact);
      if (first) duplicate_of = first;
      else firstByContact.set(expected.contact, event.id);
    }
    return {
      event_id: event.id,
      type: expected.type,
      queue: expected.queue,
      crm_write: expected.crm_write,
      company: expected.company,
      contact: expected.contact,
      duplicate_of,
      missing: expected.missing,
      flags: expected.flags,
      due: expected.due,
      note: expected.note,
    };
  });
  return { events: sorted.map((c) => c.event), labels };
}

const jsonl = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).join('\n') + '\n';

export function renderFiles(): Record<string, string> {
  const { events, labels } = buildFixtures();
  const holdout = buildFixtures(HOLDOUT);
  const holdout2 = buildFixtures(HOLDOUT_2);
  const holdout3 = buildFixtures(HOLDOUT_3);
  return {
    'events.jsonl': jsonl(events),
    'labels.jsonl': jsonl(labels),
    'outbound.jsonl': jsonl(OUTBOUND),
    'companies.json': JSON.stringify(COMPANIES, null, 2) + '\n',
    'holdout/events.jsonl': jsonl(holdout.events),
    'holdout/labels.jsonl': jsonl(holdout.labels),
    'holdout/outbound.jsonl': jsonl(HOLDOUT_OUTBOUND),
    'holdout-2/events.jsonl': jsonl(holdout2.events),
    'holdout-2/labels.jsonl': jsonl(holdout2.labels),
    'holdout-2/outbound.jsonl': jsonl(HOLDOUT_2_OUTBOUND),
    'holdout-3/events.jsonl': jsonl(holdout3.events),
    'holdout-3/labels.jsonl': jsonl(holdout3.labels),
    'holdout-3/outbound.jsonl': jsonl(HOLDOUT_3_OUTBOUND),
  };
}

const here = (name: string) => fileURLToPath(new URL(name, import.meta.url));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  let stale = 0;
  for (const [name, content] of Object.entries(renderFiles())) {
    if (check) {
      let current = '';
      try {
        current = readFileSync(here(name), 'utf8');
      } catch {
        // missing file counts as stale
      }
      if (current !== content) {
        console.error(`stale: fixtures/${name}`);
        stale++;
      }
    } else {
      mkdirSync(dirname(here(name)), { recursive: true });
      writeFileSync(here(name), content);
      console.log(`wrote fixtures/${name}`);
    }
  }
  if (stale > 0) process.exit(1);
}
