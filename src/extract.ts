// Reads facts out of raw text: forwarded messages, job details (role, work
// mode, place, salary) and /contact quick entries. No network, no model:
// plain patterns, so every decision can be traced to the words that caused it.

import type { Config } from './config.ts';
import type { CompanyDirectory } from './companies.ts';
import type { CompanyReference } from './model.ts';
import { EMAIL_RE, fold } from './text.ts';

// ---------------------------------------------------------------------------
// Forwarded messages
// ---------------------------------------------------------------------------

export interface Forwarded {
  from: { name: string; email: string };
  subject: string;
  body: string;
}

const FORWARD_MARKER = /^-{2,}\s*(message transf[ée]r[ée]|forwarded message)\s*-{2,}$/i;

/** The original message inside a manual forward (French or English client). */
export function unwrapForward(body: string): Forwarded | null {
  const lines = body.split('\n');
  const start = lines.findIndex((line) => FORWARD_MARKER.test(line.trim()));
  if (start < 0) return null;
  const header: Record<string, string> = {};
  let i = start + 1;
  for (; i < lines.length && lines[i].trim() !== ''; i++) {
    const match = /^([^:]{1,12}?)\s*:\s*(.*)$/.exec(lines[i].trim());
    if (match) header[fold(match[1])] = match[2].trim();
  }
  const from = header['de'] ?? header['from'];
  if (!from) return null;
  const address = /^(.*?)\s*<([^>]+)>$/.exec(from);
  return {
    from: address ? { name: address[1].replace(/^"|"$/g, '').trim(), email: address[2].toLowerCase() } : { name: '', email: from.toLowerCase() },
    subject: header['objet'] ?? header['subject'] ?? '',
    body: lines.slice(i + 1).join('\n').trim(),
  };
}

// ---------------------------------------------------------------------------
// Job facts
// ---------------------------------------------------------------------------

export type WorkMode = 'remote' | 'hybrid' | 'onsite';
export type RemoteScope = 'europe' | 'us_only' | 'unspecified';

export interface JobFacts {
  role: string | null;
  /** Role family from the configuration, when the role (or the text) names one. */
  family: string | null;
  mode: WorkMode | null;
  /** Where remote work is allowed from; only set when mode is remote. */
  remoteScope: RemoteScope | null;
  ukRightToWork: boolean;
  city: string | null;
  /** True when the city is in the configured region, false when it is elsewhere. */
  inRegion: boolean | null;
  /** Top of the stated range, converted to euros. */
  salaryEur: number | null;
  currency: string | null;
  /** Client named by an agency (company key). */
  hiringCompany: string | null;
}

export const EMPTY_FACTS: JobFacts = {
  role: null, family: null, mode: null, remoteScope: null, ukRightToWork: false,
  city: null, inRegion: null, salaryEur: null, currency: null, hiringCompany: null,
};

/** Cities that can be named in a message, outside the configured region. */
const OTHER_CITIES = [
  'lyon', 'lille', 'marseille', 'toulouse', 'bordeaux', 'nantes', 'strasbourg', 'nice', 'rennes', 'montpellier', 'grenoble',
  'london', 'londres', 'manchester', 'edinburgh', 'dublin', 'berlin', 'munich', 'hamburg', 'vienna', 'vienne', 'wien',
  'amsterdam', 'rotterdam', 'brussels', 'bruxelles', 'madrid', 'barcelona', 'barcelone', 'lisbon', 'lisbonne', 'lisboa',
  'milan', 'rome', 'zurich', 'geneva', 'geneve', 'luxembourg', 'oslo', 'stockholm', 'copenhagen', 'helsinki',
  'warsaw', 'varsovie', 'krakow', 'cracovie', 'prague', 'new york', 'san francisco', 'denver', 'austin', 'toronto',
];

/** European countries, in French and English, for "remote from France" and the like. */
const EUROPEAN_COUNTRIES = [
  'france', 'belgique', 'belgium', 'ireland', 'irlande', 'germany', 'allemagne', 'spain', 'espagne', 'portugal',
  'netherlands', 'pays-bas', 'italy', 'italie', 'poland', 'pologne', 'austria', 'autriche', 'switzerland', 'suisse',
  'luxembourg', 'sweden', 'suede', 'norway', 'norvege', 'denmark', 'danemark', 'finland', 'finlande', 'uk', 'united kingdom',
  'royaume-uni',
];

/** Europe named without a configured region word: "UE", "Union européenne", "European Union", EEA. */
const EUROPE_WORDING = /\bue\b|\bunion europeenne\b|\beuropean union\b|\bespace economique europeen\b|\beee\b|\beea\b/;
const US_ONLY = /\b(us[- ]based|us only|us residents?|us remote|united states only|usa only)\b|\(remote\s*[–-]\s*us\)|\bremote\s*[–-]\s*us\b/;
const UK_RIGHT_TO_WORK = /\bright to work in the uk\b|\buk right to work\b|\bdroit de travailler au royaume-uni\b|\buk work permit\b/;

/** Regex for the remote regions of the configuration; two-letter codes need a clear context. */
function regionPattern(regions: string[]): RegExp {
  const parts = regions.map((region) => {
    const r = fold(region).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return r.length <= 3 ? `\\bthe ${r}\\b|\\(${r}\\)|\\b(?:within|across|from|in) (?:the )?${r}\\b|[/,]\\s*${r}\\b|\\b${r}\\s*[/)]` : `\\b${r}\\b`;
  });
  return new RegExp(parts.join('|'));
}

function familyIn(text: string, families: string[]): string | null {
  const t = ` ${fold(text).replace(/[^a-z0-9]+/g, ' ')} `;
  const sorted = [...families].sort((a, b) => b.length - a.length);
  return sorted.find((family) => t.includes(` ${fold(family)} `)) ?? null;
}

/** Words that make a phrase a job title, whatever the family. */
const JOB_TITLE = /\b(manager|engineer|analyst|specialist|lead|head|director|executive|officer|coordinator|consultant|developer|designer|associate|representative|responsable|charge|chargee|chef|directeur|directrice|ingenieur|developpeur|commercial|commerciale|stagiaire|alternant|intern)\b/;

const ROLE_CUT = /\s+(?:chez|at|for|pour|en|à|a|in|to|with|based|dans|au sein)\s+|\s+[–-]\s+|\s*[(,.;:!?|]|\s+\(/i;

function cleanRole(raw: string): string | null {
  const role = raw
    .split(ROLE_CUT)[0]
    .replace(/\s+(role|position|poste|job)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return role.length >= 2 && role.length <= 60 ? role : null;
}

/** Role named in a subject line: "Poste Growth Ops Manager chez X (full remote)" -> "Growth Ops Manager". */
export function roleFromSubject(subject: string, families: string[]): string | null {
  let s = subject.replace(/^(?:(?:re|tr|fwd?|fw)\s*:\s*)+/i, '');
  const post = /\bposte\s+(?:de\s+|d['’])?(.+)$/i.exec(s);
  if (post) s = post[1];
  s = s.replace(/^(?:offre|opportunit[ée]|poste|job|role|position)\s+(?:de\s+|d['’])?/i, '');
  const segments = s.split(/\s+[–-]\s+|\s*\(|\)|:|\s+chez\s+|\s+at\s+|\s+\|\s+/).map(cleanRole);
  // A segment in a target family first; otherwise any job title, so that an
  // off-target role ("Account Executive") is read and can be declined.
  return segments.find((role) => role && familyIn(role, families)) ?? segments.find((role) => role && JOB_TITLE.test(fold(role))) ?? null;
}

const BODY_ROLE = [
  /\b(?:recrute|recrutons|recherche|recherchons|cherchons|cherche)\s+(?:aussi\s+|actuellement\s+)?(?:un·e|un\(e\)|une|un)\s+(.+)/i,
  /\b(?:ouvrons|ouvre|ouvrez)\s+(?:aussi\s+|également\s+)?un\s+poste\s+(?:de\s+|d['’])(.+)/i,
  /\bposte\s+(?:de\s+|d['’])(.+)/i,
  /\b(?:hiring|recruiting|looking for)\s+(?:an?\s+)(.+)/i,
  /\bthe\s+(\S.*?)\s+(?:role|position)\b/i,
];

/** Role named in a message body: "Nous recrutons un·e Growth Ops en CDI" -> "Growth Ops". */
export function roleFromBody(body: string, families: string[]): string | null {
  for (const line of body.split(/\n|(?<=[.!?])\s+/)) {
    for (const pattern of BODY_ROLE) {
      const match = pattern.exec(line);
      const role = match ? cleanRole(match[1]) : null;
      if (role && (familyIn(role, families) || JOB_TITLE.test(fold(role)))) return role;
    }
  }
  return null;
}

const NUMBERS: Record<string, number> = { un: 1, une: 1, one: 1, deux: 2, two: 2, trois: 3, three: 3, quatre: 4, four: 4 };
const N = `\\d|${Object.keys(NUMBERS).join('|')}`;
const count = (word: string) => NUMBERS[word] ?? Number(word);

/** Days on site per week, from "4 j/5", "3 jours sur site", "2 jours de télétravail", "3 days a week in". */
function onsiteDays(t: string): number | null {
  let m = /\b(\d)\s*(?:jours?|j)\s*(?:\/\s*5|sur\s*5)\b/.exec(t);
  if (m) return Number(m[1]);
  m = /\b(\d)\s*jours?\s*(?:par semaine\s*)?(?:sur site|au bureau|en presentiel)\b/.exec(t);
  if (m) return Number(m[1]);
  m = /\b(\d)\s*days?\s*(?:a|per)\s*week\s*(?:in|at|on[- ]?site)\b/.exec(t);
  if (m) return Number(m[1]);
  m = /\b(\d)\s*days?\s*(?:on[- ]?site|in the office)\b/.exec(t);
  if (m) return Number(m[1]);
  m = new RegExp(`\\b(${N})\\s*jours?\\s*(?:de\\s*)?(?:teletravail|remote)\\b`).exec(t);
  if (m) return Math.max(0, 5 - count(m[1]));
  m = new RegExp(`\\b(${N})\\s*days?\\s*(?:of\\s*)?(?:remote|working from home|wfh|from home)\\b`).exec(t);
  if (m) return Math.max(0, 5 - count(m[1]));
  m = new RegExp(`\\b(${N})\\s*(?:remote|home|wfh)\\s*days?\\b`).exec(t);
  if (m) return Math.max(0, 5 - count(m[1]));
  return null;
}

function workMode(t: string): WorkMode | null {
  const days = onsiteDays(t);
  if (days !== null) return days >= 4 ? 'onsite' : days >= 1 ? 'hybrid' : 'remote';
  if (/\bhybrid[e]?\b/.test(t)) return 'hybrid';
  if (/\b(sur site|on[- ]?site|en presentiel|au bureau|in (?:our|the) office)\b/.test(t)) return 'onsite';
  if (/\b(full[- ]?remote|fully remote|remote|teletravail complet|100 ?% teletravail|a distance)\b/.test(t)) return 'remote';
  return null;
}

const SALARY: Array<[RegExp, string]> = [
  [/\b(\d{2,3})\s*(?:k\s*)?(?:a|-|–|to)\s*(\d{2,3})\s*k\s*€/, 'EUR'],
  [/\b(\d{2,3})\s*k\s*€/, 'EUR'],
  [/€\s*(\d{2,3})\s*k(?:\s*[–-]\s*€?\s*(\d{2,3})\s*k)?/, 'EUR'],
  [/£\s*(\d{2,3})\s*k(?:\s*[–-]\s*£?\s*(\d{2,3})\s*k)?/, 'GBP'],
  [/\$\s*(\d{2,3})\s*k(?:\s*[–-]\s*\$?\s*(\d{2,3})\s*k)?/, 'USD'],
  [/\b(\d{2,3})\s*k\s*(?:eur|euros)\b/, 'EUR'],
  // Written in full: "£52,000", "€ 48 000", "52 000 €", "45.000 euros".
  [/£\s*(\d{2,3})[\s,.]000\b/, 'GBP'],
  [/€\s*(\d{2,3})[\s,.]000\b/, 'EUR'],
  [/\$\s*(\d{2,3})[\s,.]000\b/, 'USD'],
  [/\b(\d{2,3})[\s,.]000\s*(?:€|eur\b|euros\b)/, 'EUR'],
  [/\b(\d{2,3})[\s,.]000\s*(?:£|gbp\b)/, 'GBP'],
];

function salary(t: string, fx: Record<string, number>): { eur: number; currency: string } | null {
  for (const [pattern, currency] of SALARY) {
    const m = pattern.exec(t);
    if (!m) continue;
    const top = Number(m[2] ?? m[1]) * 1000;
    const rate = fx[currency];
    if (rate === undefined) return null;
    return { eur: Math.round(top * rate), currency };
  }
  return null;
}

export interface FactsInput {
  subject: string;
  body: string;
  /** For agencies: companies named in the text, other than the agency, are its client. */
  agencyKey?: string | null;
}

export function jobFacts(input: FactsInput, config: Config, companies: CompanyDirectory): JobFacts {
  const families = config.filters.role_families;
  const text = `${input.subject}\n${input.body}`;
  const t = fold(text);
  const role = roleFromSubject(input.subject, families) ?? roleFromBody(input.body, families);
  const mode = workMode(t);

  let remoteScope: RemoteScope | null = null;
  if (mode === 'remote') {
    const europe = regionPattern(config.filters.remote_regions).test(t) || EUROPE_WORDING.test(t) || EUROPEAN_COUNTRIES.some((c) => new RegExp(`\\b${c}\\b`).test(t));
    remoteScope = US_ONLY.test(t) && !europe ? 'us_only' : europe ? 'europe' : 'unspecified';
  }

  const regionCities = config.region.cities.map(fold);
  const named = (city: string) => new RegExp(`\\b${city.replace(/[-\s]/g, '[- ]')}\\b`).test(t);
  const inRegionCity = regionCities.find(named) ?? (named(fold(config.region.name)) ? fold(config.region.name) : undefined);
  const otherCity = OTHER_CITIES.find(named);
  const city = inRegionCity ?? otherCity ?? null;

  const pay = salary(t, config.filters.salary_fx_to_eur);
  let hiringCompany: string | null = null;
  if (input.agencyKey) {
    hiringCompany = companies.namedIn(text).find((ref: CompanyReference) => ref.key !== input.agencyKey)?.key ?? null;
  }

  return {
    role,
    family: role ? familyIn(role, families) : null,
    mode,
    remoteScope,
    ukRightToWork: UK_RIGHT_TO_WORK.test(t),
    city,
    inRegion: city === null ? null : inRegionCity !== undefined,
    salaryEur: pay?.eur ?? null,
    currency: pay?.currency ?? null,
    hiringCompany,
  };
}

/** A role family named anywhere in a text ("monter notre RevOps"), used when no role is found. */
export function familyHint(text: string, config: Config): string | null {
  return familyIn(text, config.filters.role_families);
}

export function isSeniorTitle(role: string | null, config: Config): boolean {
  if (!role) return false;
  const t = ` ${fold(role).replace(/[^a-z0-9]+/g, ' ')} `;
  return config.filters.titles_needing_review.some((title) => t.includes(` ${fold(title)} `));
}

/** Same role when one normalised title contains the other ("Growth Ops" / "Growth Ops Manager"). */
export function sameRole(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const norm = (s: string) => fold(s).replace(/·e\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const [x, y] = [norm(a), norm(b)];
  return x.includes(y) || y.includes(x);
}

// ---------------------------------------------------------------------------
// Quick entries typed in the Telegram bot
// ---------------------------------------------------------------------------

export interface QuickEntry {
  /** Person name as typed ("Romain Faure", "Sarah"), or null. */
  name: string | null;
  title: string | null;
  companyName: string | null;
  domain: string | null;
  city: string | null;
  /** An email address typed in the entry, if any. */
  email: string | null;
  /** Free text after the dash. */
  note: string;
}

/**
 * Parses "/contact Name, Title @ Company (domain), City — note". Every part
 * but the first is optional; "/contact Company — note" and "/contact email"
 * are accepted too.
 */
export function parseQuickEntry(text: string, companies: CompanyDirectory): QuickEntry | null {
  const command = /^\/contact\s+([\s\S]+)$/i.exec(text.trim());
  if (!command) return null;
  const [who, ...rest] = command[1].trim().split(/\s+[—–]\s+/);
  const note = rest.join(' — ').trim();
  const emails = [...`${who} ${note}`.matchAll(EMAIL_RE)].map((m) => m[0].toLowerCase());
  const entry: QuickEntry = { name: null, title: null, companyName: null, domain: null, city: null, email: emails[0] ?? null, note };

  if (new RegExp(`^${EMAIL_RE.source}$`).test(who.trim())) return entry;

  const [personPart, ...companyParts] = who.split(/\s+@\s+/);
  const companyPart = companyParts.join(' @ ');
  const personBits = personPart.split(',').map((s) => s.trim()).filter(Boolean);
  entry.name = personBits[0] ?? null;
  entry.title = personBits.slice(1).join(', ') || null;

  if (companyPart) {
    entry.domain = /\(([a-z0-9.-]+\.[a-z]{2,})\)/i.exec(companyPart)?.[1].toLowerCase() ?? null;
    const [companyName, city] = companyPart.replace(/\s*\([^)]*\)/g, '').split(',').map((s) => s.trim());
    entry.companyName = companyName || null;
    entry.city = city || null;
  } else if (entry.name && !entry.title && companies.byName(entry.name)) {
    // "/contact Brindle Labs — ...": a company, not a person.
    entry.companyName = entry.name;
    entry.name = null;
  }
  return entry;
}
