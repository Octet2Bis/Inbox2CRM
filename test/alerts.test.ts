// Deadline alerts: what is said, when, and what is never said twice. The pure
// planner is checked on hand-made tasks; the watch pass runs against the
// in-memory HubSpot with tasks written from the fixture events.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { applyMarks, emptyAlertLog, planAlerts, type AlertLog, type TaskView } from '../src/alerts.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { planWrites, type WritePlan } from '../src/crm.ts';
import { HubSpotWriter } from '../src/hubspot.ts';
import { MemoryHubSpot } from '../src/memory-hubspot.ts';
import { replayFixtures } from '../src/replay.ts';
import { TelegramBot } from '../src/telegram.ts';
import { watchDeadlines } from '../src/watch.ts';

const config = loadConfig(fileURLToPath(new URL('../config/example.json', import.meta.url)));
const withAlerts = (changes: Partial<Config['alerts']>): Config => ({ ...config, alerts: { ...config.alerts, ...changes } });

// Paris is one hour ahead of UTC in December.
const paris = (local: string) => new Date(`${local}+01:00`);

let lastId = 0;
function task(subject: string, dueLocal: string, changes: Partial<TaskView> = {}): TaskView {
  const dueAt = paris(dueLocal).toISOString();
  return { id: String(++lastId), subject, dueAt, writtenDueAt: dueAt, priority: 'HIGH', status: 'NOT_STARTED', link: null, ...changes };
}

/** One planning pass at a local time; records the alerts as a successful send would. */
function pass(tasks: TaskView[], log: AlertLog, local: string, settings = config): string[] {
  const texts: string[] = [];
  for (const alert of planAlerts(tasks, log, paris(local), settings)) {
    if (alert.text) texts.push(alert.text);
    applyMarks(log, alert);
  }
  return texts;
}

const summaryDone = (day: string): AlertLog => ({ ...emptyAlertLog(), summaries: { [day]: true } });

test('nothing is sent at night, on weekends or before the summary time', () => {
  const log = emptyAlertLog();
  const late = [task("Répondre aujourd'hui : Camille Rousseau (Brindle Labs)", '2026-12-14T10:00:00')];
  assert.deepEqual(pass(late, log, '2026-12-15T08:00:00'), []);
  assert.deepEqual(pass(late, log, '2026-12-15T20:00:00'), []);
  assert.deepEqual(pass(late, log, '2026-12-19T10:00:00'), []);
  assert.deepEqual(log, emptyAlertLog());
});

test('the summary lists what is late, due today and urgent, once a day', () => {
  const log = emptyAlertLog();
  const tasks = [
    task('Relancer : B', '2026-12-14T09:00:00', { priority: 'MEDIUM' }),
    task("Répondre aujourd'hui : A", '2026-12-14T16:00:00'),
    task('Relancer : C', '2026-12-15T09:00:00', { priority: 'MEDIUM' }),
    task('À qualifier : D', '2026-12-15T14:00:00', { priority: 'LOW' }),
    task("Répondre aujourd'hui : E", '2026-12-16T11:00:00'),
    task('Relancer : F', '2026-12-17T09:00:00', { priority: 'MEDIUM' }),
    task("Répondre aujourd'hui : G", '2026-12-14T10:00:00', { status: 'COMPLETED' }),
  ];
  assert.deepEqual(pass(tasks, log, '2026-12-15T08:30:00'), [
    [
      '<b>Point du mar. 15/12</b>',
      '',
      '<b>En retard</b>',
      "• Répondre aujourd'hui : A · depuis lun. 14/12 16:00",
      '• Relancer : B · depuis lun. 14/12 09:00',
      '',
      "<b>Aujourd'hui</b>",
      '• Relancer : C · avant 09:00',
      '• À qualifier : D · avant 14:00',
      '',
      '<b>Urgent, à venir</b>',
      "• Répondre aujourd'hui : E · avant mer. 16/12 11:00",
    ].join('\n'),
  ]);
  assert.deepEqual(pass(tasks, log, '2026-12-15T08:45:00'), []);
});

test('an urgent task gets one message when it appears and one when it runs late', () => {
  const log = summaryDone('2026-12-15');
  const fresh = task("Répondre aujourd'hui : H", '2026-12-17T14:00:00');
  assert.deepEqual(pass([fresh], log, '2026-12-15T14:00:00'), ["<b>Nouveau, urgent</b>\n• Répondre aujourd'hui : H · avant jeu. 17/12 14:00"]);
  assert.deepEqual(pass([fresh], log, '2026-12-15T14:15:00'), []);

  const waiting = task("Répondre aujourd'hui : I", '2026-12-15T16:00:00');
  log.announced[waiting.id] = waiting.writtenDueAt;
  assert.deepEqual(pass([fresh, waiting], log, '2026-12-15T16:15:00'), ["<b>Urgent, en retard</b>\n• Répondre aujourd'hui : I · depuis 16:00"]);
  assert.deepEqual(pass([fresh, waiting], log, '2026-12-15T16:30:00'), []);
});

test('a deadline moved by hand is not announced again, and runs late at its new time', () => {
  const log = summaryDone('2026-12-15');
  const original = task("Répondre aujourd'hui : I", '2026-12-15T16:00:00');
  log.announced[original.id] = original.writtenDueAt;
  const moved = { ...original, dueAt: paris('2026-12-16T10:00:00').toISOString() };
  assert.deepEqual(pass([moved], log, '2026-12-15T17:00:00'), []);
  assert.match(pass([moved], log, '2026-12-16T08:30:00')[0], /Aujourd'hui<\/b>\n• Répondre aujourd'hui : I · avant 10:00/);
  assert.deepEqual(pass([moved], log, '2026-12-16T10:15:00'), ["<b>Urgent, en retard</b>\n• Répondre aujourd'hui : I · depuis 10:00"]);
});

test('a new message on a thread announces its task again', () => {
  const log = summaryDone('2026-12-15');
  const first = task("Répondre aujourd'hui : J", '2026-12-15T12:00:00');
  log.announced[first.id] = first.writtenDueAt;
  log.late[first.id] = first.dueAt;
  const rewritten = { ...first, dueAt: paris('2026-12-17T11:00:00').toISOString(), writtenDueAt: paris('2026-12-17T11:00:00').toISOString() };
  assert.deepEqual(pass([rewritten], log, '2026-12-15T11:00:00'), ["<b>Nouveau, urgent</b>\n• Répondre aujourd'hui : J · avant jeu. 17/12 11:00"]);
});

test('only urgent tasks interrupt the day; the others wait for the summary', () => {
  const log = summaryDone('2026-12-15');
  const followUp = task('Relancer : K', '2026-12-15T15:00:00', { priority: 'MEDIUM' });
  assert.deepEqual(pass([followUp], log, '2026-12-15T14:00:00'), []);
  assert.deepEqual(pass([followUp], log, '2026-12-15T15:15:00'), []);
  assert.match(pass([followUp], log, '2026-12-16T08:30:00')[0], /En retard<\/b>\n• Relancer : K · depuis mar. 15\/12 15:00/);
});

test('past the daily cap, messages wait for the next summary', () => {
  const settings = withAlerts({ max_messages_per_day: 2 });
  const log = emptyAlertLog();
  const tasks = [task("Répondre aujourd'hui : L", '2026-12-16T09:00:00')];
  assert.equal(pass(tasks, log, '2026-12-15T08:30:00', settings).length, 1);
  tasks.push(task("Répondre aujourd'hui : M", '2026-12-17T10:00:00'));
  assert.equal(pass(tasks, log, '2026-12-15T10:00:00', settings).length, 1);
  tasks.push(task("Répondre aujourd'hui : N", '2026-12-17T11:00:00'));
  assert.deepEqual(pass(tasks, log, '2026-12-15T11:00:00', settings), []);
  assert.match(pass(tasks, log, '2026-12-16T08:30:00', settings)[0], /Répondre aujourd'hui : N · avant jeu\. 17\/12 11:00/);
});

test('a day with nothing to say sends no summary', () => {
  const log = emptyAlertLog();
  assert.deepEqual(pass([], log, '2026-12-15T08:30:00'), []);
  assert.equal(log.summaries['2026-12-15'], true);
  assert.deepEqual(pass([task("Répondre aujourd'hui : O", '2026-12-17T10:00:00')], log, '2026-12-15T10:00:00'), [
    "<b>Nouveau, urgent</b>\n• Répondre aujourd'hui : O · avant jeu. 17/12 10:00",
  ]);
});

test('long sections are cut and the rest counted', () => {
  const late = Array.from({ length: 8 }, (_, i) => task(`Relancer : P${i}`, `2026-12-1${i < 4 ? 0 : 1}T09:0${i}:00`, { priority: 'MEDIUM' }));
  const [text] = pass(late, emptyAlertLog(), '2026-12-15T08:30:00');
  const lines = text.split('\n');
  assert.equal(lines.filter((l) => l.startsWith('•')).length, config.alerts.max_lines_per_section);
  assert.equal(lines.at(-1), '… et 3 autres');
});

test('titles are escaped, records linked, and English is available', () => {
  const linked = task('Relancer : <Ana> & Co', '2026-12-15T09:00:00', { priority: 'MEDIUM', link: 'https://app.hubspot.com/contacts/123/record/0-3/9' });
  const [fr] = pass([linked], emptyAlertLog(), '2026-12-15T08:30:00');
  assert.match(fr, /• Relancer : &lt;Ana&gt; &amp; Co · avant 09:00 · <a href="https:\/\/app\.hubspot\.com\/contacts\/123\/record\/0-3\/9">ouvrir<\/a>/);
  const [en] = pass([linked], emptyAlertLog(), '2026-12-15T08:30:00', withAlerts({ language: 'en' }));
  assert.match(en, /^<b>Summary for Tue 15\/12<\/b>\n\n<b>Today<\/b>\n• Relancer/);
});

// The watch pass, with tasks written from the fixture events.

const { decisions } = replayFixtures(config);
const planOf = (id: string) => planWrites(decisions.find((d) => d.event_id === id)!, config) as WritePlan;

function setUp(settings = config) {
  const api = new MemoryHubSpot();
  const writer = new HubSpotWriter(api, settings);
  const alertLog = emptyAlertLog();
  const sent: string[] = [];
  let failures = 0;
  const messenger = {
    send: async (text: string) => {
      if (failures > 0) {
        failures--;
        throw new Error('network down');
      }
      sent.push(text);
    },
  };
  const at = async (local: string) => {
    sent.length = 0;
    const report = await watchDeadlines({ api, messenger, config: settings, writeLog: writer.log, alertLog, now: paris(local) });
    return { texts: [...sent], report };
  };
  return { api, writer, alertLog, at, failNext: (n: number) => void (failures = n) };
}

test('a contact left unanswered triggers the alert', async () => {
  const { api, writer, at } = setUp();
  assert.deepEqual((await at('2026-12-01T08:30:00')).texts, []);
  // Received Tue 1 Dec 09:12: answer by Thu 3 Dec 09:12.
  await writer.writeAll([planOf('e001')]);
  assert.match((await at('2026-12-01T09:15:00')).texts.join(), /Nouveau, urgent<\/b>\n• Répondre aujourd'hui : Camille Rousseau \(Brindle Labs\) · Growth Ops Manager · avant jeu\. 03\/12 09:12/);
  assert.match((await at('2026-12-02T08:30:00')).texts.join(), /Urgent, à venir<\/b>\n• .*Camille Rousseau/);
  assert.match((await at('2026-12-03T08:30:00')).texts.join(), /Aujourd'hui<\/b>\n• .*Camille Rousseau.* · avant 09:12/);
  assert.match((await at('2026-12-03T09:15:00')).texts.join(), /Urgent, en retard<\/b>\n• .*Camille Rousseau.* · depuis 09:12/);
  assert.deepEqual((await at('2026-12-03T09:30:00')).texts, []);
  // A second email from the same recruiter does not move the deadline or ring again.
  await writer.writeAll([planOf('e013')]);
  assert.deepEqual((await at('2026-12-03T10:45:00')).texts, []);
  // The operator answers and completes the task in the CRM: the alerts stop.
  await api.update('tasks', writer.log.tasks['deal:opp:e001'].id, { hs_task_status: 'COMPLETED' });
  assert.deepEqual((await at('2026-12-04T08:30:00')).texts, []);
});

test('a failed send is tried again at the next pass', async () => {
  const { writer, at, failNext } = setUp();
  await writer.writeAll([planOf('e001')]);
  failNext(1);
  const first = await at('2026-12-01T09:15:00');
  assert.deepEqual(first.texts, []);
  assert.equal(first.report.error, 'network down');
  assert.match((await at('2026-12-01T09:30:00')).texts.join(), /Point du mar\. 01\/12[\s\S]*Camille Rousseau/);
});

test('tasks deleted in the CRM are left out, and alerts link to the deal', async () => {
  const settings: Config = { ...config, crm: { ...config.crm, portal_id: '123', ui_domain: 'app.hubspot.com' } };
  const { api, writer, alertLog, at } = setUp(settings);
  await writer.writeAll([planOf('e001'), planOf('e003')]);
  const deal = writer.log.objects['deal:opp:e001'];
  const { texts } = await at('2026-12-01T12:00:00');
  assert.match(texts.join(), new RegExp(`Camille Rousseau.*<a href="https://app\\.hubspot\\.com/contacts/123/record/0-3/${deal}">ouvrir</a>`));
  const removed = writer.log.tasks['deal:opp:e003'].id;
  api.remove('tasks', removed);
  assert.equal((await at('2026-12-01T12:15:00')).report.tasks, 1);
  assert.equal(alertLog.announced[removed], undefined);
});

test('the Telegram client sends HTML to one chat and waits when asked to', async () => {
  const sent: Array<{ url: string; body: any }> = [];
  const replies = [
    new Response(JSON.stringify({ ok: false, error_code: 429, parameters: { retry_after: 0 } }), { status: 429 }),
    new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 }),
    new Response(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: chat not found' }), { status: 400 }),
  ];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return replies.shift()!;
  }) as typeof fetch;
  try {
    const bot = new TelegramBot('TEST-TOKEN', '42');
    await bot.send('<b>Point</b>');
    await assert.rejects(bot.send('x'), (error: Error) => error.message === 'Telegram sendMessage: 400 Bad Request: chat not found');
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sent.length, 3, 'one retry after 429');
  assert.equal(sent[1].url, 'https://api.telegram.org/botTEST-TOKEN/sendMessage');
  assert.deepEqual(sent[1].body, { chat_id: '42', text: '<b>Point</b>', parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
});
