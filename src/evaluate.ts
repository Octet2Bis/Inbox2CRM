// Offline evaluation on a held-out set (fixtures/holdout/, fixtures/holdout-2/, fixtures/holdout-3/),
// labelled and committed before the chain was first run on it. The chain is
// compared with a simple routing (src/baseline.ts); its agreement on the main
// set, which the rules were written with, is shown for reference.
//   node src/evaluate.ts --set holdout-2           print the results (Markdown)
//   node src/evaluate.ts --set holdout-2 --write   also put them in docs/evaluation.md, between that set's markers
// Without --set, the first held-out set is used.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BaselineRouter } from './baseline.ts';
import { loadConfig, type Config } from './config.ts';
import { QUEUES, type CompanyReference, type InboundEvent, type Label, type OutboundMessage } from './model.ts';
import { compare, FIELDS, replay, replayFixtures, type Field, type ReplayResult } from './replay.ts';
import type { Decision } from './route.ts';

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const jsonl = <T>(name: string): T[] => readFileSync(fixture(name), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as T);

export interface Evaluation {
  labels: Label[];
  chain: ReplayResult;
  baseline: ReplayResult;
  main: ReplayResult;
}

export const SETS = ['holdout', 'holdout-2', 'holdout-3'] as const;
export type HeldOutSet = (typeof SETS)[number];

export function evaluate(config: Config = loadConfig(fileURLToPath(new URL('../config/example.json', import.meta.url))), set: HeldOutSet = 'holdout'): Evaluation {
  const events = jsonl<InboundEvent>(`${set}/events.jsonl`);
  const labels = jsonl<Label>(`${set}/labels.jsonl`);
  const outbound = jsonl<OutboundMessage>(`${set}/outbound.jsonl`);
  const companies = JSON.parse(readFileSync(fixture('companies.json'), 'utf8')) as CompanyReference[];
  const chain = replay(events, labels, config, companies, outbound);
  const router = new BaselineRouter(config, companies, outbound);
  const baseline = compare(events.map((event) => router.route(event)), labels);
  return { labels, chain, baseline, main: replayFixtures(config) };
}

type Test = (label: Label, decision: Decision) => boolean;

/** "hits/total" over the events selected by `among`. */
function ratio(labels: Label[], result: ReplayResult, hit: Test, among: Test = () => true): string {
  const byId = new Map(result.decisions.map((d) => [d.event_id, d]));
  let hits = 0;
  let total = 0;
  for (const label of labels) {
    const decision = byId.get(label.event_id)!;
    if (!among(label, decision)) continue;
    total += 1;
    if (hit(label, decision)) hits += 1;
  }
  return `${hits}/${total}`;
}

function count(labels: Label[], result: ReplayResult, test: Test): string {
  return ratio(labels, result, test).split('/')[0];
}

function fieldRight(result: ReplayResult, field: Field, total: number): string {
  const wrong = new Set(result.differences.filter((d) => d.field === field).map((d) => d.event_id)).size;
  return `${total - wrong}/${total}`;
}

const stop = (flags: string[]) => flags.includes('stop_sequence');

function measures(labels: Label[], r: ReplayResult, attempted: boolean): Array<[string, string]> {
  const total = labels.length;
  const rows: Array<[string, string]> = [
    ['Queue right', ratio(labels, r, (l, d) => l.queue === d.queue)],
    ['"Answer today" events that reach that queue', ratio(labels, r, (_, d) => d.queue === 'act_today', (l) => l.queue === 'act_today')],
    ['Events in "answer today" that belong there', ratio(labels, r, (l) => l.queue === 'act_today', (_, d) => d.queue === 'act_today')],
    ['Declines found', ratio(labels, r, (_, d) => d.queue === 'decline', (l) => l.queue === 'decline')],
    ['Events declined that should not be', count(labels, r, (l, d) => d.queue === 'decline' && l.queue !== 'decline')],
    ['Sequence stops found', ratio(labels, r, (_, d) => stop(d.flags), (l) => stop(l.flags))],
    ['Sequence stops that should not be', count(labels, r, (l, d) => stop(d.flags) && !stop(l.flags))],
    ['Opt-outs put on the suppression list', ratio(labels, r, (_, d) => d.flags.includes('suppress'), (l) => l.flags.includes('suppress'))],
    ['Events kept out of the CRM, as labelled', ratio(labels, r, (_, d) => !d.crm_write, (l) => !l.crm_write)],
    ['Events written to the CRM, as labelled', ratio(labels, r, (_, d) => d.crm_write, (l) => l.crm_write)],
    ['Company right', fieldRight(r, 'company', total)],
    ['Contact right', fieldRight(r, 'contact', total)],
    ['Follow-up date right', ratio(labels, r, (l, d) => l.due === d.due, (l) => l.queue === 'follow_up')],
  ];
  const chainOnly: Array<[string, Field]> = [
    ['Type right', 'type'],
    ['Missing fields right', 'missing'],
    ['Flags right (all of them)', 'flags'],
    ['Earlier event of the same contact right', 'duplicate_of'],
  ];
  for (const [name, field] of chainOnly) rows.push([name, attempted ? fieldRight(r, field, total) : 'not attempted']);
  return rows;
}

function queueTable(result: ReplayResult): string[] {
  const lines = [`| Label \\ decision | ${QUEUES.join(' | ')} |`, `|---|${QUEUES.map(() => '---:').join('|')}|`];
  for (const q of QUEUES) lines.push(`| ${q} | ${QUEUES.map((r) => String(result.confusion[q][r])).join(' | ')} |`);
  return lines;
}

const show = (value: unknown) => (Array.isArray(value) ? (value.length ? value.join(', ') : '(none)') : value === null ? '(none)' : String(value));

export function report(e: Evaluation): string {
  const chain = measures(e.labels, e.chain, true);
  const baseline = measures(e.labels, e.baseline, false);
  const lines: string[] = [];
  lines.push(`Held-out set: ${e.labels.length} events.`, '');
  lines.push('| Measure | Chain | Simple routing |', '|---|---:|---:|');
  chain.forEach(([name, value], i) => lines.push(`| ${name} | ${value} | ${baseline[i][1]} |`));
  lines.push('', 'Queues chosen by the chain:', '', ...queueTable(e.chain));
  lines.push('', 'Queues chosen by the simple routing:', '', ...queueTable(e.baseline));

  lines.push('', 'Every difference between the chain and the labels:', '');
  if (e.chain.differences.length === 0) lines.push('None.');
  else {
    lines.push('| Event | Field | Label | Chain |', '|---|---|---|---|');
    for (const d of e.chain.differences) lines.push(`| ${d.event_id} | ${d.field} | ${show(d.expected)} | ${show(d.actual)} |`);
  }

  const total = e.main.decisions.length;
  lines.push('', `For reference, the chain on the main set (${total} events, the rules were written with them in view):`, '');
  lines.push(`| Field | ${FIELDS.join(' | ')} |`, `|---|${FIELDS.map(() => '---:').join('|')}|`);
  lines.push(`| Right | ${FIELDS.map((f) => fieldRight(e.main, f, total)).join(' | ')} |`);
  return lines.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const asked = process.argv[process.argv.indexOf('--set') + 1];
  const set: HeldOutSet = process.argv.includes('--set') ? (SETS.find((s) => s === asked) ?? SETS[0]) : SETS[0];
  if (process.argv.includes('--set') && set !== asked) throw new Error(`unknown set ${asked}: ${SETS.join(', ')}`);
  const text = report(evaluate(undefined, set));
  console.log(text);
  const START = `<!-- results:${set}:start -->`;
  const END = `<!-- results:${set}:end -->`;
  if (process.argv.includes('--write')) {
    const path = fileURLToPath(new URL('../docs/evaluation.md', import.meta.url));
    const doc = readFileSync(path, 'utf8');
    const from = doc.indexOf(START);
    const to = doc.indexOf(END);
    if (from < 0 || to < from) throw new Error(`docs/evaluation.md: markers ${START} and ${END} not found`);
    writeFileSync(path, `${doc.slice(0, from + START.length)}\n${text}\n${doc.slice(to)}`);
    console.error('wrote docs/evaluation.md');
  }
}
