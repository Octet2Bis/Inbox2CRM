// Offline replay: runs the chain over fixtures/events.jsonl and compares each
// decision with the hand-written label in fixtures/labels.jsonl.
//   node src/replay.ts             print the comparison
//   node src/replay.ts --strict    exit 1 on any difference

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig, type Config } from './config.ts';
import { QUEUES, type CompanyReference, type InboundEvent, type Label, type OutboundMessage } from './model.ts';
import { Router, type Decision } from './route.ts';

export const FIELDS = ['type', 'queue', 'crm_write', 'company', 'contact', 'duplicate_of', 'due', 'missing', 'flags'] as const;
export type Field = (typeof FIELDS)[number];

export interface Difference {
  event_id: string;
  field: Field;
  expected: unknown;
  actual: unknown;
}

export interface ReplayResult {
  decisions: Decision[];
  differences: Difference[];
  /** confusion[label queue][chain queue] = number of events. */
  confusion: Record<string, Record<string, number>>;
}

const sorted = (items: string[]) => [...items].sort();

function same(field: Field, expected: unknown, actual: unknown): boolean {
  if (field === 'missing' || field === 'flags') return JSON.stringify(sorted(expected as string[])) === JSON.stringify(sorted(actual as string[]));
  return expected === actual;
}

/** Compares decisions with labels, field by field (missing fields and flags as sets). */
export function compare(decisions: Decision[], labels: Label[]): ReplayResult {
  const byId = new Map(labels.map((l) => [l.event_id, l]));
  const differences: Difference[] = [];
  const confusion: Record<string, Record<string, number>> = {};
  for (const q of QUEUES) confusion[q] = Object.fromEntries(QUEUES.map((r) => [r, 0]));

  for (const decision of decisions) {
    const label = byId.get(decision.event_id);
    if (!label) continue;
    confusion[label.queue][decision.queue] += 1;
    for (const field of FIELDS) {
      if (!same(field, label[field], decision[field])) differences.push({ event_id: decision.event_id, field, expected: label[field], actual: decision[field] });
    }
  }
  return { decisions, differences, confusion };
}

export function replay(events: InboundEvent[], labels: Label[], config: Config, companies: CompanyReference[], outbound: OutboundMessage[]): ReplayResult {
  const router = new Router(config, companies, outbound);
  return compare(events.map((event) => router.route(event)), labels);
}

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const jsonl = <T>(name: string): T[] => readFileSync(fixture(name), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as T);

export function replayFixtures(config = loadConfig(fileURLToPath(new URL('../config/example.json', import.meta.url)))): ReplayResult {
  return replay(
    jsonl<InboundEvent>('events.jsonl'),
    jsonl<Label>('labels.jsonl'),
    config,
    JSON.parse(readFileSync(fixture('companies.json'), 'utf8')) as CompanyReference[],
    jsonl<OutboundMessage>('outbound.jsonl'),
  );
}

function report(result: ReplayResult): string {
  const lines: string[] = [];
  const total = result.decisions.length;
  lines.push('Replay of fixtures/events.jsonl against fixtures/labels.jsonl', '');
  lines.push('Field agreement:');
  for (const field of FIELDS) {
    const wrong = new Set(result.differences.filter((d) => d.field === field).map((d) => d.event_id)).size;
    lines.push(`  ${field.padEnd(13)} ${total - wrong}/${total}`);
  }
  lines.push('', 'Queues (rows: label, columns: chain):');
  lines.push(`  ${''.padEnd(11)}${QUEUES.map((q) => q.padStart(11)).join('')}`);
  for (const q of QUEUES) lines.push(`  ${q.padEnd(11)}${QUEUES.map((r) => String(result.confusion[q][r]).padStart(11)).join('')}`);
  lines.push('', result.differences.length === 0 ? 'No difference.' : 'Differences:');
  for (const d of result.differences) lines.push(`  ${d.event_id} ${d.field}: expected ${JSON.stringify(d.expected)}, got ${JSON.stringify(d.actual)}`);
  return lines.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = replayFixtures();
  console.log(report(result));
  if (process.argv.includes('--strict') && result.differences.length > 0) process.exit(1);
}
