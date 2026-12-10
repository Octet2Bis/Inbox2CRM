// Calendar helpers in the operator's time zone. A Day is a plain calendar
// date; due dates that fall on a weekend move to the next Monday.

import { fold } from './text.ts';

export interface Day {
  y: number;
  m: number;
  d: number;
}

export function localDay(iso: string, timeZone: string): Day {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

/** Local date and minutes since midnight of an instant in a time zone. */
export function localTime(iso: string, timeZone: string): { day: Day; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { day: { y: get('year'), m: get('month'), d: get('day') }, minutes: get('hour') * 60 + get('minute') };
}

const toUtc = (day: Day) => new Date(Date.UTC(day.y, day.m - 1, day.d));
const fromUtc = (date: Date): Day => ({ y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() });

export function addDays(day: Day, n: number): Day {
  const date = toUtc(day);
  date.setUTCDate(date.getUTCDate() + n);
  return fromUtc(date);
}

/** 0 = Sunday ... 6 = Saturday. */
export const weekday = (day: Day) => toUtc(day).getUTCDay();
export const isWeekend = (day: Day) => weekday(day) === 0 || weekday(day) === 6;
export const compareDays = (a: Day, b: Day) => toUtc(a).getTime() - toUtc(b).getTime();
export const formatDay = (day: Day) => `${day.y}-${String(day.m).padStart(2, '0')}-${String(day.d).padStart(2, '0')}`;

export function onBusinessDay(day: Day): Day {
  let current = day;
  while (isWeekend(current)) current = addDays(current, 1);
  return current;
}

export function addBusinessDays(day: Day, n: number): Day {
  let current = day;
  let left = n;
  while (left > 0) {
    current = addDays(current, 1);
    if (!isWeekend(current)) left -= 1;
  }
  return current;
}

const WEEKDAYS: Record<string, number> = {
  dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6,
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
};

const MONTHS: Record<string, number> = {
  janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12,
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

const MONTH_NAMES = Object.keys(MONTHS).join('|');

/** Next date with this month and day, on or after `from`. */
function nextOccurrence(from: Day, month: number, dayOfMonth: number): Day {
  const candidate = { y: from.y, m: month, d: dayOfMonth };
  return compareDays(candidate, from) >= 0 ? candidate : { y: from.y + 1, m: month, d: dayOfMonth };
}

function nextWeekday(from: Day, target: number): Day {
  let current = addDays(from, 1);
  while (weekday(current) !== target) current = addDays(current, 1);
  return current;
}

/** "15 décembre", "8/12", "jeudi 10/12": the first explicit date in a text. */
export function explicitDate(text: string, from: Day): Day | null {
  const t = fold(text);
  const numeric = /\b(\d{1,2})\/(\d{1,2})\b/.exec(t);
  if (numeric) return nextOccurrence(from, Number(numeric[2]), Number(numeric[1]));
  const written = new RegExp(`\\b(\\d{1,2})(?:er)?\\s+(${MONTH_NAMES})\\b`).exec(t);
  if (written) return nextOccurrence(from, MONTHS[written[2]], Number(written[1]));
  return null;
}

function monthMentioned(t: string): number | null {
  const match = new RegExp(`\\b(?:en|in|debut|early|courant)\\s+(${MONTH_NAMES})\\b`).exec(t);
  return match ? MONTHS[match[1]] : null;
}

/**
 * Due date announced in a message or a note, following the conventions in
 * docs/data-model.md. Returns null when the text names no date.
 */
/** Small counts written in words: "within two weeks", "sous deux semaines". */
const NUMBER_WORDS: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, dix: 10, quinze: 15,
  one: 1, a: 1, two: 2, three: 3, four: 4, five: 5, ten: 10,
};

export function dueFromText(text: string, from: Day): Day | null {
  const t = fold(text);
  const month = monthMentioned(t);

  const after = new RegExp(`\\b(?:apres le|after the) (\\d{1,2})(?:er|st|nd|rd|th)?(?:\\s+(?:of\\s+)?(${MONTH_NAMES}))?\\b`).exec(t)
    ?? new RegExp(`\\bafter (${MONTH_NAMES}) (\\d{1,2})(?:st|nd|rd|th)?\\b`).exec(t);
  if (after) {
    const english = Number.isNaN(Number(after[1]));
    const dayOfMonth = Number(english ? after[2] : after[1]);
    const named = english ? MONTHS[after[1]] : after[2] ? MONTHS[after[2]] : month;
    let date: Day;
    if (named) date = nextOccurrence(from, named, dayOfMonth);
    else {
      date = { y: from.y, m: from.m, d: dayOfMonth };
      if (compareDays(date, from) < 0) date = from.m === 12 ? { y: from.y + 1, m: 1, d: dayOfMonth } : { y: from.y, m: from.m + 1, d: dayOfMonth };
    }
    return onBusinessDay(addDays(date, 1));
  }

  const explicit = explicitDate(t, from);
  if (explicit) return onBusinessDay(explicit);

  const named = new RegExp(`\\b(${Object.keys(WEEKDAYS).join('|')})\\b`).exec(t);
  if (named) return nextWeekday(from, WEEKDAYS[named[1]]);

  if (/\b(la semaine prochaine|next week)\b/.test(t)) return nextWeekday(from, 1);

  if (month) {
    const first = month > from.m ? { y: from.y, m: month, d: 1 } : { y: from.y + 1, m: month, d: 1 };
    return onBusinessDay(first);
  }

  const within = new RegExp(`\\b(?:sous|dans|within|in)\\s+(\\d{1,2}|${Object.keys(NUMBER_WORDS).join('|')})\\s+(jours?|days?|semaines?|weeks?)\\b`).exec(t);
  if (within) {
    const n = NUMBER_WORDS[within[1]] ?? Number(within[1]);
    return onBusinessDay(addDays(from, /^(semaine|week)/.test(within[2]) ? n * 7 : n));
  }

  return null;
}

/** Out-of-office: the next business day after "jusqu'au 15 décembre inclus". */
export function returnFromAbsence(text: string, from: Day): Day | null {
  const t = fold(text);
  const until = /\b(?:jusqu['’]au|until|back on|de retour le)\s+([^.\n]+)/.exec(t);
  if (!until) return null;
  const date = explicitDate(until[1], from);
  return date ? onBusinessDay(addDays(date, 1)) : null;
}

/** Minutes between UTC and local time in this zone at this instant (+60 for Paris in winter). */
function offsetMinutes(date: Date, timeZone: string): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(date).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
}

/** ISO instant (UTC) of a local date and time in a time zone. */
export function zonedIso(day: Day, hour: number, timeZone: string, minute = 0): string {
  const guess = Date.UTC(day.y, day.m - 1, day.d, hour, minute);
  return new Date(guess - offsetMinutes(new Date(guess), timeZone) * 60_000).toISOString();
}

/**
 * Deadline `days` business days after an instant, at the same local time. An
 * instant on a weekend counts from the next Monday at `startHour`.
 */
export function businessDeadline(iso: string, days: number, timeZone: string, startHour: number): string {
  let { day, minutes } = localTime(iso, timeZone);
  if (isWeekend(day)) {
    day = onBusinessDay(day);
    minutes = startHour * 60;
  }
  return zonedIso(addBusinessDays(day, days), Math.floor(minutes / 60), timeZone, minutes % 60);
}
