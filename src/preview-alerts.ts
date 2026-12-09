// Offline preview of the alerts on the fictional events. Each event is written
// to an in-memory CRM when it arrives, the watch runs every 15 minutes, and
// nobody ever completes a task: this is the most the operator would receive.
// Prints each message as plain text.
//
//   node src/preview-alerts.ts                   # every message
//   node src/preview-alerts.ts --day 2026-12-08  # the messages of one day

import { fileURLToPath } from 'node:url';
import { emptyAlertLog } from './alerts.ts';
import { loadConfig } from './config.ts';
import { planWrites, type WritePlan } from './crm.ts';
import { addDays, formatDay, localDay, localTime, zonedIso } from './dates.ts';
import { HubSpotWriter } from './hubspot.ts';
import { MemoryHubSpot } from './memory-hubspot.ts';
import { replayFixtures } from './replay.ts';
import { watchDeadlines } from './watch.ts';

const STEP_MS = 15 * 60_000;

/** Telegram HTML to plain text. */
export const plainText = (html: string) =>
  html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export interface PreviewMessage {
  at: string;
  text: string;
}

/** Every message sent between the first event and `daysAfter` days after the last one. */
export async function previewAlerts(daysAfter = 4): Promise<PreviewMessage[]> {
  const config = loadConfig(fileURLToPath(new URL('../config/example.json', import.meta.url)));
  const { decisions } = replayFixtures(config);
  const timeOf = (p: WritePlan) => Date.parse(p.activity.properties.hs_timestamp);
  const plans = decisions
    .map((d) => planWrites(d, config))
    .filter((p): p is WritePlan => p !== null)
    .sort((a, b) => timeOf(a) - timeOf(b));

  const api = new MemoryHubSpot();
  const writer = new HubSpotWriter(api, config);
  const alertLog = emptyAlertLog();
  const messages: PreviewMessage[] = [];
  let now = 0;
  const messenger = { send: async (html: string) => void messages.push({ at: new Date(now).toISOString(), text: plainText(html) }) };

  const first = localDay(new Date(timeOf(plans[0])).toISOString(), config.timezone);
  const last = localDay(new Date(timeOf(plans[plans.length - 1])).toISOString(), config.timezone);
  const end = Date.parse(zonedIso(addDays(last, daysAfter + 1), 0, config.timezone));
  let next = 0;
  for (now = Date.parse(zonedIso(first, 0, config.timezone)); now < end; now += STEP_MS) {
    const due: WritePlan[] = [];
    while (next < plans.length && timeOf(plans[next]) <= now) due.push(plans[next++]);
    if (due.length) await writer.writeAll(due);
    await watchDeadlines({ api, messenger, config, writeLog: writer.log, alertLog, now: new Date(now) });
  }
  return messages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dayArg = process.argv.indexOf('--day');
  const only = dayArg > 0 ? process.argv[dayArg + 1] : null;
  const timeZone = loadConfig(fileURLToPath(new URL('../config/example.json', import.meta.url))).timezone;
  const messages = await previewAlerts();
  const perDay = new Map<string, number>();
  for (const m of messages) {
    const { day, minutes } = localTime(m.at, timeZone);
    const date = formatDay(day);
    perDay.set(date, (perDay.get(date) ?? 0) + 1);
    if (only && date !== only) continue;
    const hhmm = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    console.log(`--- ${date} ${hhmm} ---\n${m.text}\n`);
  }
  console.log('Messages per day:', [...perDay].map(([d, n]) => `${d.slice(5)} ${n}`).join(', '));
}
