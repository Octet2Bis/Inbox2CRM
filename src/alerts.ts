// Deadline alerts for the operator, decided from the engine's tasks as the CRM
// shows them now: the operator may have completed a task, moved its due time
// or changed its priority by hand, and that is what counts.
//
// One summary a day lists what is late, what is due today and the urgent tasks
// coming up. After it, a message is sent only when an urgent task appears or
// runs late. Nothing is sent at night, on weekends (by default) or past a
// daily cap; whatever is held shows up in the next summary.

import type { Config } from './config.ts';
import { addDays, formatDay, isWeekend, localTime, weekday, zonedIso, type Day } from './dates.ts';

export interface TaskView {
  id: string;
  subject: string;
  /** Due time in the CRM now. */
  dueAt: string;
  /** Due time the engine last wrote; it changes when a new event reaches the thread. */
  writtenDueAt: string;
  priority: string;
  status: string;
  /** Page of the deal, contact or company in the CRM, when known. */
  link: string | null;
}

export interface AlertLog {
  /** Urgent task id -> written due time it was announced for. */
  announced: Record<string, string>;
  /** Urgent task id -> due time it was reported late for. */
  late: Record<string, string>;
  /** Local days (YYYY-MM-DD) whose summary is done, sent or with nothing to say. */
  summaries: Record<string, true>;
  /** Local day -> messages sent that day. */
  sent: Record<string, number>;
}

export const emptyAlertLog = (): AlertLog => ({ announced: {}, late: {}, summaries: {}, sent: {} });

export interface Alert {
  kind: 'summary' | 'update';
  /** Local day (YYYY-MM-DD) the alert belongs to. */
  day: string;
  /** Message in Telegram's HTML subset; null when the summary has nothing to say. */
  text: string | null;
  /** What to record once the message is sent. */
  marks: { announced: Record<string, string>; late: Record<string, string>; summary: boolean };
}

interface Words {
  weekdays: string[];
  summary: string;
  late: string;
  today: string;
  upcoming: string;
  fresh: string;
  overdue: string;
  before: string;
  since: string;
  open: string;
  more: (n: number) => string;
}

const WORDS: Record<'fr' | 'en', Words> = {
  fr: {
    weekdays: ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'],
    summary: 'Point du',
    late: 'En retard',
    today: "Aujourd'hui",
    upcoming: 'Urgent, à venir',
    fresh: 'Nouveau, urgent',
    overdue: 'Urgent, en retard',
    before: 'avant',
    since: 'depuis',
    open: 'ouvrir',
    more: (n) => `… et ${n} autre${n > 1 ? 's' : ''}`,
  },
  en: {
    weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    summary: 'Summary for',
    late: 'Late',
    today: 'Today',
    upcoming: 'Urgent, coming up',
    fresh: 'New, urgent',
    overdue: 'Urgent, late',
    before: 'before',
    since: 'since',
    open: 'open',
    more: (n) => `… and ${n} more`,
  },
};

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const dayLabel = (day: Day, words: Words) =>
  `${words.weekdays[weekday(day)]} ${String(day.d).padStart(2, '0')}/${String(day.m).padStart(2, '0')}`;

/** "09:00" on the current day, "jeu. 17/12 09:00" otherwise. */
function when(iso: string, today: Day, timeZone: string, words: Words): string {
  const { day, minutes } = localTime(iso, timeZone);
  const hhmm = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  return formatDay(day) === formatDay(today) ? hhmm : `${dayLabel(day, words)} ${hhmm}`;
}

function render(sections: Array<{ title: string; lines: string[] }>, maxLines: number, words: Words): string | null {
  const out: string[] = [];
  for (const section of sections) {
    if (!section.lines.length) continue;
    if (out.length) out.push('');
    out.push(`<b>${escapeHtml(section.title)}</b>`, ...section.lines.slice(0, maxLines));
    if (section.lines.length > maxLines) out.push(words.more(section.lines.length - maxLines));
  }
  return out.length ? out.join('\n') : null;
}

const PRIORITY_RANK: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

/** The messages to send now, at most one; empty when there is nothing new or it is not the time. */
export function planAlerts(tasks: TaskView[], log: AlertLog, now: Date, config: Config): Alert[] {
  const settings = config.alerts;
  const timeZone = config.timezone;
  const words = WORDS[settings.language] ?? WORDS.en;
  const { day, minutes } = localTime(now.toISOString(), timeZone);
  const today = formatDay(day);
  if (settings.business_days_only && isWeekend(day)) return [];
  if (minutes < minutesOf(settings.summary_time) || minutes >= minutesOf(settings.quiet_from)) return [];
  if ((log.sent[today] ?? 0) >= settings.max_messages_per_day) return [];

  const nowMs = now.getTime();
  const due = (t: TaskView) => Date.parse(t.dueAt);
  const urgent = (t: TaskView) => t.priority === 'HIGH';
  const open = tasks.filter((t) => t.status !== 'COMPLETED').sort((a, b) => due(a) - due(b) || a.id.localeCompare(b.id));
  const line = (t: TaskView, timing: string) =>
    `• ${escapeHtml(t.subject)} · ${timing}${t.link ? ` · <a href="${escapeHtml(t.link).replace(/"/g, '&quot;')}">${words.open}</a>` : ''}`;
  const before = (t: TaskView) => line(t, `${words.before} ${when(t.dueAt, day, timeZone, words)}`);
  const since = (t: TaskView) => line(t, `${words.since} ${when(t.dueAt, day, timeZone, words)}`);
  const marksFor = (list: TaskView[], summary: boolean): Alert['marks'] => {
    const marks: Alert['marks'] = { announced: {}, late: {}, summary };
    for (const t of list.filter(urgent)) {
      marks.announced[t.id] = t.writtenDueAt;
      if (due(t) <= nowMs) marks.late[t.id] = t.dueAt;
    }
    return marks;
  };

  if (!log.summaries[today]) {
    const startOfDay = Date.parse(zonedIso(day, 0, timeZone));
    const endOfDay = Date.parse(zonedIso(addDays(day, 1), 0, timeZone));
    // An urgent task is late from its due time; any other task once its due day has passed.
    const late = open
      .filter((t) => (urgent(t) ? due(t) <= nowMs : due(t) < startOfDay))
      .sort((a, b) => (PRIORITY_RANK[a.priority] ?? 3) - (PRIORITY_RANK[b.priority] ?? 3) || due(a) - due(b));
    const dueToday = open.filter((t) => !late.includes(t) && due(t) < endOfDay);
    const upcoming = open.filter((t) => urgent(t) && due(t) >= endOfDay);
    const body = render(
      [
        { title: words.late, lines: late.map(since) },
        { title: words.today, lines: dueToday.map(before) },
        { title: words.upcoming, lines: upcoming.map(before) },
      ],
      settings.max_lines_per_section,
      words,
    );
    const text = body ? `<b>${words.summary} ${dayLabel(day, words)}</b>\n\n${body}` : null;
    return [{ kind: 'summary', day: today, text, marks: marksFor([...late, ...dueToday, ...upcoming], true) }];
  }

  const fresh = open.filter((t) => urgent(t) && due(t) > nowMs && log.announced[t.id] !== t.writtenDueAt);
  const overdue = open.filter((t) => urgent(t) && due(t) <= nowMs && log.late[t.id] !== t.dueAt);
  if (!fresh.length && !overdue.length) return [];
  const text = render(
    [
      { title: words.overdue, lines: overdue.map(since) },
      { title: words.fresh, lines: fresh.map(before) },
    ],
    settings.max_lines_per_section,
    words,
  );
  return [{ kind: 'update', day: today, text, marks: marksFor([...overdue, ...fresh], false) }];
}

/** Records an alert once it is sent (or, for an empty summary, once it is decided). */
export function applyMarks(log: AlertLog, alert: Alert): void {
  Object.assign(log.announced, alert.marks.announced);
  Object.assign(log.late, alert.marks.late);
  if (alert.marks.summary) log.summaries[alert.day] = true;
  if (alert.text) log.sent[alert.day] = (log.sent[alert.day] ?? 0) + 1;
}

/** Forgets tasks the engine no longer follows, and days older than two weeks. */
export function pruneAlertLog(log: AlertLog, taskIds: Set<string>, now: Date, config: Config): void {
  for (const map of [log.announced, log.late]) for (const id of Object.keys(map)) if (!taskIds.has(id)) delete map[id];
  const cutoff = formatDay(addDays(localTime(now.toISOString(), config.timezone).day, -14));
  for (const map of [log.summaries, log.sent]) for (const day of Object.keys(map)) if (day < cutoff) delete map[day];
}
