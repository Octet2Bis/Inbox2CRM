// Writes the fixture files from cases.ts and world.ts.
//   node fixtures/build.ts          write the files
//   node fixtures/build.ts --check  exit 1 if the files on disk differ
// Output is sorted by received_at and fully deterministic.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { InboundEvent, Label } from '../src/model.ts';
import { CASES } from './cases.ts';
import { COMPANIES, OUTBOUND } from './world.ts';

export interface Fixtures {
  events: InboundEvent[];
  labels: Label[];
}

/** Sort by time and derive duplicate_of from the contact clusters. */
export function buildFixtures(): Fixtures {
  const sorted = [...CASES].sort(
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
  return {
    'events.jsonl': jsonl(events),
    'labels.jsonl': jsonl(labels),
    'outbound.jsonl': jsonl(OUTBOUND),
    'companies.json': JSON.stringify(COMPANIES, null, 2) + '\n',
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
      writeFileSync(here(name), content);
      console.log(`wrote fixtures/${name}`);
    }
  }
  if (stale > 0) process.exit(1);
}
