// The routing chain: one inbound event in, one decision out (type, queue,
// company, contact, missing fields, flags, due date). Rules are plain code,
// listed in docs/routing.md; the state between events lives in Memory.

import { CompanyDirectory } from './companies.ts';
import type { Config } from './config.ts';
import { addBusinessDays, addDays, dueFromText, explicitDate, formatDay, localDay, onBusinessDay, returnFromAbsence, type Day } from './dates.ts';
import { familyHint, isSeniorTitle, jobFacts, parseQuickEntry, sameRole, unwrapForward, type JobFacts } from './extract.ts';
import { Memory, fingerprint, normaliseSubject, type ContactRecord, type OpportunityRecord, type ProspectRecord, type SeenMessage } from './memory.ts';
import type { CompanyReference, EventType, InboundEmail, InboundEvent, InboundTelegram, OutboundMessage, Queue } from './model.ts';
import { EMAIL_RE, domainOf, emailsIn, fold, isGenericAddress, isPersonName, localPart, nameFromAddress, personNamesIn, slug, stripQuoted, stripSignature } from './text.ts';

export interface Decision {
  event_id: string;
  type: EventType;
  queue: Queue;
  crm_write: boolean;
  company: string | null;
  contact: string | null;
  duplicate_of: string | null;
  missing: string[];
  flags: string[];
  due: string | null;
  /** Why, in one line, for the operator and for the replay report. */
  reason: string;
  /** What the CRM writer needs; absent when nothing is written. */
  record?: DecisionRecord;
}

/** Deal stages the chain can propose; the writer never moves a deal backwards. */
export type StageKey = 'new' | 'in_conversation' | 'interview' | 'offer' | 'won' | 'lost' | 'no_response';

export interface DealRef {
  /** opp:<first event> for a job opening, prospect:<company> for prospecting. */
  key: string;
  origin: 'recruiter_approach' | 'prospecting' | 'referral' | 'radar_offer';
  name: string;
  /** Job title of an opening, when known. */
  role: string | null;
  amountEur: number | null;
  /** Stage this event moves the deal to, or null for no change. */
  stage: StageKey | null;
}

export interface DecisionRecord {
  channel: 'email' | 'linkedin' | 'telegram';
  at: string;
  summary: string;
  text: string;
  from: { name: string; email: string } | null;
  contact: { key: string; name: string | null; email: string | null; title: string | null; sequence: 'active' | 'stopped' | null } | null;
  company: { key: string; name: string; domain: string | null; city: string | null; country: string | null } | null;
  deal: DealRef | null;
}

interface Draft {
  type: EventType;
  queue: Queue;
  reason: string;
  crm_write?: boolean;
  company?: string | null;
  contact?: string | null;
  missing?: string[];
  flags?: string[];
  due?: Day | null;
  deal?: DealRef | null;
}

/** A message reduced to what the rules read, after a forward is unwrapped. */
interface Mail {
  from: { name: string; email: string };
  subject: string;
  body: string;
  headers: Record<string, string>;
  attachments: string[];
}

interface RecruitingInput {
  type: 'recruiter_approach' | 'linkedin_message';
  ref: CompanyReference | undefined;
  companyKey: string | null;
  contact: ContactRecord | null;
  subject: string;
  body: string;
  headers: Record<string, string>;
  attachmentOnly: boolean;
  flags: string[];
  /** Gaps about the person (email, contact_name), kept whatever the queue. */
  missing: string[];
}

type Intent = 'unsubscribe' | 'referral' | 'negative' | 'not_now' | 'positive';

const EUROPE = new Set(['FR', 'BE', 'NL', 'LU', 'DE', 'AT', 'CH', 'IT', 'ES', 'PT', 'IE', 'GB', 'NO', 'SE', 'DK', 'FI', 'IS', 'PL', 'CZ', 'SK', 'HU', 'RO', 'BG', 'GR', 'HR', 'SI', 'EE', 'LV', 'LT', 'MT', 'CY']);

// Patterns run on folded text (lower case, no accents, straight apostrophes).
const SCAM = /\b(bank details|coordonnees bancaires|western union|gift cards?|cartes? cadeaux?)\b|\d[\d\s]*€\s*(?:\/|per|par)\s*(?:week|semaine|day|jour)\b/;
const ABSENCE = /\b(absente?|en conge|out of (?:the )?office|absence|away until|away from (?:the |my )?(?:office|desk)|on leave|hors du bureau|limited access to (?:my )?e-?mail|acces limite a (?:mes|ma) (?:e-?mails?|messagerie))\b/;
const APPLICATION_ACK = /\b(bien recu votre candidature|received your application|candidature a bien ete recue|thank you for applying|thanks for applying|merci pour votre candidature|merci de votre candidature|merci d'avoir postule)\b/;
const UNSUBSCRIBE = /^\s*stop\s*[.!]?\s*$|\b(ne plus me contacter|ne me contactez plus|ne plus (?:me )?(?:recevoir|ecrire)|desinscri\w*|desabonn\w*|unsubscribe|opt(?:-| )?out|remove me|retirez-moi|stop emailing|(?:take|remove|drop|delete) (?:me|my (?:e-?mail|address)) (?:off|from)|(?:do not|don't) (?:contact|email|e-mail|write to) me|(?:retir|supprim|enlev)\w* (?:moi|mon adresse|mes coordonnees)|de vos (?:listes|fichiers|bases))\b/m;
const REFERRAL_WORDING = /\b(voyez (?:plutot )?avec|voir avec|je transfere a|transfere a|mets en copie|met en copie|talk to|reach out to|speak to)\b/;
const NEGATIVE = /\b(pas interesse\w*|not interested|venons de recruter|just hired|no thanks|non merci|pas pour nous|not for us|deja equipes?|we already have|nous avons deja|pas (?:un |de )?besoins?|aucun besoin|no need|(?:we )?(?:don't|do not) need)\b/;
const NOT_NOW = /\b(pas une priorite|not a priority|pas le (?:bon )?moment|not the right (?:time|moment)|not (?:right )?now|pas maintenant|pas pour (?:le moment|l'instant)|not at the moment|(?:maybe|perhaps|peut-etre) (?:in|en) (?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december)|reach out again|relancez-moi|recontactez-moi|revenez vers moi|reviens vers vous|get back to you|plus tard|later this year|je la regarde|je le regarde)\b/;
const CONFIRMED_MEETING = /\b(c'est bon pour moi|je vous envoie (?:une |l')invitation|l'invitation (?:part|suit|arrive)|je (?:vous )?confirme|c'est confirme|works for me|see you (?:on|then)|(?:is )?confirmed for|rendez-vous confirme|i'll send (?:you )?an invite|invite (?:to follow|on its way))\b/;
const RECRUITER_FOLLOW_UP = /\b(relanc\w*|follow(?:ing)?[- ]up|avez-vous bien recu|did you (?:get|see|receive)|still keen|me permets de revenir vers vous|just circling back)\b/;
const BOOKING = /https?:\/\/\S*(?:calendar|calendly|book|agenda|rdv)\S*|\bbook (?:the |a |your )?(?:first )?interview\b/;
/** A link offered with words about picking a time: "pick a slot here: https://…", "réservez un créneau : https://…". */
const BOOKING_LINK = /https?:\/\/\S+/;
const BOOKING_WORDS = /\b(slots?|creneaux?|book\w*|reserv\w*|schedule|planifi\w*|pick a time|choose a time)\b/;
/** A dated slot is an invitation when the message asks to confirm it or names the interview. */
const INVITE_WORDS = /\b(confirm\w*|entretien|interview|rencontr\w*|meet|disponibles?|available|echange|appel|call)\b/;
/** An agency missing from the reference list says it recruits for a client. */
const AGENCY_WORDING = /\b(?:l'un de nos clients|un de nos clients|pour le compte d(?:'|e |u |es )|pour un client|pour (?:le compte de )?notre client(?:e)?|(?:mon|ma|notre) client(?:e)?|nos clients|one of our clients|our client|my client|a client of ours|for a client|on behalf of)\b/;
const WEEKDAY = /\b(lundi|mardi|mercredi|jeudi|vendredi|monday|tuesday|wednesday|thursday|friday)\b/;
const TIME_OF_DAY = /\b\d{1,2}\s*h(?:\s*\d{2})?\b|\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:[01]?\d|2[0-3]):[0-5]\d\b/;
const WARM_NOTE = /\b(veut|veulent|demande|attend|souhaite|recommande\w*)\b/;
const NEGATIVE_NOTE = /\b(refus\w*|abandon\w*|annul\w*|pourvu|plus d'actualite|pas interesse\w*)\b/;
const INTERVIEW = /\b(entretien|interview)\b/;
const MEETING = /\b(call|appel|rdv|rendez-vous|demo|meeting|visio|reunion)\b/;
const LI_MESSAGE_SENT = /\bmessage (?:linkedin )?envoye\b/;
const LI_ACCEPTED = /\ba accepte\b|\baccepted\b/;
const LI_INVITE_SENT = /\binvitation (?:linkedin )?envoyee\b/;

const DECLINE_TEXT: Record<string, string> = {
  outside_europe: 'remote limited to a country outside Europe',
  uk_right_to_work: 'requires an existing right to work in the UK',
  onsite_outside_region: 'on site outside the configured region',
  hybrid_outside_region: 'hybrid outside the configured region',
  below_salary_floor: 'stated salary below the configured floor',
  outside_role_families: 'role outside the configured role families',
};

const unique = (items: string[]) => [...new Set(items)];
const seenFrom = (d: Decision): SeenMessage => ({ eventId: d.event_id, type: d.type, company: d.company, contact: d.contact });

function isBounce(e: InboundEmail): boolean {
  return /^(mailer-daemon|postmaster)$/.test(localPart(e.from.email)) || /undeliver|returned to sender|delivery status notification|non remis/i.test(e.subject);
}

function mergeFacts(old: JobFacts, next: JobFacts): JobFacts {
  const sameMode = next.mode !== null && next.mode === old.mode;
  return {
    role: old.role ?? next.role,
    family: old.family ?? next.family,
    mode: next.mode ?? old.mode,
    remoteScope: next.mode === null ? old.remoteScope : next.remoteScope === 'unspecified' && sameMode ? old.remoteScope : next.remoteScope,
    ukRightToWork: old.ukRightToWork || next.ukRightToWork,
    city: next.city ?? old.city,
    inRegion: next.city !== null ? next.inRegion : old.inRegion,
    salaryEur: next.salaryEur ?? old.salaryEur,
    currency: next.salaryEur !== null ? next.currency : old.currency,
    hiringCompany: next.hiringCompany ?? old.hiringCompany,
  };
}

export class Router {
  readonly memory = new Memory();
  private readonly config: Config;
  private readonly companies: CompanyDirectory;
  private readonly firstEventOf = new Map<string, string>();

  constructor(config: Config, companies: CompanyReference[], outbound: OutboundMessage[]) {
    this.config = config;
    this.companies = new CompanyDirectory(companies);
    for (const message of outbound) this.memory.enrol(message);
  }

  route(event: InboundEvent): Decision {
    return event.channel === 'email' ? this.routeEmail(event) : this.routeTelegram(event);
  }

  // -------------------------------------------------------------------------
  // Shared helpers
  // -------------------------------------------------------------------------

  private day(event: InboundEvent): Day {
    return localDay(event.received_at, this.config.timezone);
  }

  private finish(event: InboundEvent, d: Draft): Decision {
    const contact = d.contact ?? null;
    if (d.company && !d.company.startsWith('name:')) this.memory.seenDomains.add(d.company);
    let duplicate_of: string | null = null;
    if (contact) {
      const first = this.firstEventOf.get(contact);
      if (first) duplicate_of = first;
      else this.firstEventOf.set(contact, event.id);
    }
    return {
      event_id: event.id,
      type: d.type,
      queue: d.queue,
      crm_write: d.crm_write ?? true,
      company: d.company ?? null,
      contact,
      duplicate_of,
      missing: unique(d.missing ?? []),
      flags: unique(d.flags ?? []),
      due: d.due ? formatDay(d.due) : null,
      reason: d.reason,
      ...((d.crm_write ?? true) ? { record: this.recordFor(event, d) } : {}),
    };
  }

  private companyName(key: string): string {
    return this.companies.byKey(key)?.name ?? this.memory.companyNames.get(key) ?? key;
  }

  private recordFor(event: InboundEvent, d: Draft): DecisionRecord {
    const contact = d.contact ? this.memory.contacts.get(d.contact) : undefined;
    const prospect = d.contact ? this.memory.prospectOf(d.contact) : undefined;
    const key = d.company ?? null;
    const ref = key ? this.companies.byKey(key) : undefined;
    const isEmail = event.channel === 'email';
    return {
      channel: !isEmail ? 'telegram' : this.config.senders.linkedin_domains.includes(domainOf(event.from.email)) ? 'linkedin' : 'email',
      at: event.received_at,
      summary: isEmail ? event.subject : event.text.replace(/^\/contact\s+/i, '').split(/\s+[—–]\s+/)[0],
      text: isEmail ? event.body : event.text,
      from: isEmail ? event.from : null,
      contact: contact
        ? { key: contact.key, name: contact.name, email: contact.emails[0] ?? null, title: contact.title ?? null, sequence: prospect ? (prospect.sequenceActive ? 'active' : 'stopped') : null }
        : null,
      company: key
        ? { key, name: this.companyName(key), domain: ref?.key ?? (key.startsWith('name:') ? null : key), city: ref?.city ?? null, country: ref?.country ?? null }
        : null,
      deal: d.deal ?? null,
    };
  }

  private prospectDeal(companyKey: string, stage: StageKey | null): DealRef {
    return { key: `prospect:${companyKey}`, origin: 'prospecting', name: `Prospecting – ${this.companyName(companyKey)}`, role: null, amountEur: null, stage };
  }

  private openingDeal(opp: OpportunityRecord, stage: StageKey | null): DealRef {
    const agency = opp.companyKey ? this.companies.byKey(opp.companyKey)?.remote_policy === 'agency' : false;
    const at = opp.companyKey ? this.companyName(opp.companyKey) : 'unknown company';
    const where = agency && opp.facts.hiringCompany ? `${this.companyName(opp.facts.hiringCompany)} (via ${at})` : at;
    const name = opp.facts.role ? `${opp.facts.role} – ${where}` : `${where} – role to qualify`;
    return { key: `opp:${opp.id}`, origin: 'recruiter_approach', name, role: opp.facts.role ?? null, amountEur: opp.facts.salaryEur, stage };
  }

  /** After a no or a bounce, the prospecting deal closes only when nobody else at the company is still open. */
  private closingStage(companyKey: string, stage: 'lost' | 'no_response'): StageKey | null {
    return [...this.memory.prospects.values()].some((p) => p.companyKey === companyKey && p.stage !== 'closed') ? null : stage;
  }

  private noise(event: InboundEvent, reason: string, flags: string[] = []): Decision {
    return this.finish(event, { type: 'noise', queue: 'none', crm_write: false, flags, reason });
  }

  /**
   * A company named without its domain ("@ Quietfield", "VP Marketing chez Quietfield"): the reference list,
   * then a domain already seen whose first label is the name run together (quietfield.example). Otherwise
   * no company: a name alone is not enough to create one without risking a duplicate.
   */
  private companyFromName(name: string): { ref: CompanyReference | undefined; key: string | null } {
    const ref = this.companies.byName(name) ?? this.companies.namedIn(name)[0];
    if (ref) return { ref, key: ref.key };
    const stem = slug(name).replace(/-/g, '');
    const domain = stem ? [...this.memory.seenDomains].find((d) => d.split('.')[0].replace(/-/g, '') === stem) : undefined;
    if (domain && !this.memory.companyNames.has(domain)) this.memory.companyNames.set(domain, name);
    return { ref: undefined, key: domain ?? null };
  }

  private companyKeyOf(domain: string): string {
    return this.companies.byDomain(domain)?.key ?? domain;
  }

  private domainsOf(companyKey: string): string[] {
    return this.companies.byKey(companyKey)?.domains ?? [companyKey];
  }

  // -------------------------------------------------------------------------
  // Email
  // -------------------------------------------------------------------------

  private routeEmail(e: InboundEmail): Decision {
    const messageId = e.headers['message-id'];
    const seen = messageId ? this.memory.messages.get(messageId) : undefined;
    if (seen) {
      return this.finish(e, {
        type: seen.type, queue: 'none', crm_write: false, company: seen.company, contact: seen.contact,
        flags: ['exact_duplicate_message'], reason: `Same Message-ID as ${seen.eventId}, delivered twice: no new touch.`,
      });
    }
    const decision = this.routeNewEmail(e);
    if (messageId) this.memory.messages.set(messageId, seenFrom(decision));
    return decision;
  }

  private routeNewEmail(e: InboundEmail): Decision {
    const sender = e.from.email.toLowerCase();
    if (this.config.senders.linkedin_domains.includes(domainOf(sender))) return this.routeLinkedIn(e);
    if (isBounce(e)) return this.routeBounce(e);

    let mail: Mail = { from: { name: e.from.name, email: sender }, subject: e.subject, body: e.body, headers: e.headers, attachments: e.attachments ?? [] };
    const flags: string[] = [];
    if (this.config.senders.operator_addresses.includes(sender)) {
      const inner = unwrapForward(e.body);
      if (!inner) return this.noise(e, 'Email from the operator with no forwarded message in it.');
      const original = this.memory.fingerprints.get(fingerprint(inner.from.email, inner.subject, inner.body));
      if (original) {
        return this.finish(e, {
          type: original.type, queue: 'none', crm_write: false, company: original.company, contact: original.contact,
          flags: ['forwarded', `same_message_as:${original.eventId}`], reason: `Manual forward of ${original.eventId}, already received: nothing new.`,
        });
      }
      mail = { from: inner.from, subject: inner.subject, body: inner.body, headers: {}, attachments: [] };
      flags.push('forwarded');
    }
    const decision = this.routeMail(e, mail, flags);
    this.memory.fingerprints.set(fingerprint(mail.from.email, mail.subject, mail.body), seenFrom(decision));
    return decision;
  }

  private routeMail(e: InboundEmail, mail: Mail, flags: string[]): Decision {
    const t = fold(`${mail.subject}\n${mail.body}`);
    if (mail.headers['list-unsubscribe']) return this.noise(e, 'Mailing list (List-Unsubscribe header): no person behind it.');
    if (SCAM.test(t)) return this.noise(e, 'Scam pattern (pay per week, bank details): never written to the CRM.', ['suspicious']);
    const match = this.prospectFor(mail);
    const auto = mail.headers['auto-submitted'];
    if (auto && auto !== 'no') return this.routeAutomatic(e, mail, match);
    if (match) return this.routeProspectReply(e, mail, match, flags);
    return this.routeRecruiterEmail(e, mail, flags);
  }

  /** A reply to a prospecting email: by thread (In-Reply-To) or by sender address. */
  private prospectFor(mail: Mail): { prospect: ProspectRecord; thirdParty: boolean } | null {
    const sender = mail.from.email.toLowerCase();
    const parent = mail.headers['in-reply-to'];
    const byThread = parent ? this.memory.prospectByMessageId.get(parent) : undefined;
    if (byThread) {
      const samePerson = byThread.email === sender || slug(mail.from.name) === byThread.contactKey;
      return { prospect: byThread, thirdParty: !samePerson };
    }
    const bySender = this.memory.prospectByEmail(sender);
    return bySender ? { prospect: bySender, thirdParty: false } : null;
  }

  private routeAutomatic(e: InboundEmail, mail: Mail, match: { prospect: ProspectRecord; thirdParty: boolean } | null): Decision {
    const t = fold(`${mail.subject}\n${mail.body}`);
    const day = this.day(e);
    const noDate = this.config.follow_up_days.no_date_business_days;
    if (match && ABSENCE.test(t)) {
      const p = match.prospect;
      const due = returnFromAbsence(mail.body, day) ?? addBusinessDays(day, noDate);
      return this.finish(e, {
        type: 'auto_reply_ooo', queue: 'follow_up', company: p.companyKey, contact: p.contactKey,
        flags: p.sequenceActive ? ['shift_sequence'] : [], due, deal: this.prospectDeal(p.companyKey, null),
        reason: 'Out of office: the next step moves to the next business day after the return date.',
      });
    }
    if (APPLICATION_ACK.test(t)) {
      return this.finish(e, {
        type: 'application_ack', queue: 'follow_up', company: this.companyKeyOf(domainOf(mail.from.email)),
        flags: ['application_ack'], due: dueFromText(mail.body, day) ?? addBusinessDays(day, noDate),
        reason: 'Automatic acknowledgement of an application: check again on the date it announces.',
      });
    }
    return this.noise(e, 'Automatic message (Auto-Submitted header) with no person behind it.');
  }

  private routeBounce(e: InboundEmail): Decision {
    const original = /original-message-id:\s*(<[^>]+>)/i.exec(e.body)?.[1] ?? e.headers['in-reply-to'];
    let prospect = original ? this.memory.prospectByMessageId.get(original) : undefined;
    if (!prospect) {
      const failed = emailsIn(e.body).find((a) => !/^(mailer-daemon|postmaster)@/.test(a));
      prospect = failed ? this.memory.prospectByEmail(failed) : undefined;
    }
    if (!prospect) {
      return this.finish(e, { type: 'bounce', queue: 'to_qualify', missing: ['valid_email'], flags: ['invalid_email'], reason: 'Bounce for an address the chain does not know.' });
    }
    const flags = ['invalid_email'];
    if (prospect.sequenceActive) flags.push('stop_sequence');
    prospect.sequenceActive = false;
    prospect.stage = 'closed';
    return this.finish(e, {
      type: 'bounce', queue: 'to_qualify', company: prospect.companyKey, contact: prospect.contactKey,
      missing: ['valid_email'], flags, deal: this.prospectDeal(prospect.companyKey, this.closingStage(prospect.companyKey, 'no_response')), reason: 'Hard bounce: the address is wrong; another way to reach this person is needed.',
    });
  }

  // -------------------------------------------------------------------------
  // Replies to prospecting
  // -------------------------------------------------------------------------

  private routeProspectReply(e: InboundEmail, mail: Mail, match: { prospect: ProspectRecord; thirdParty: boolean }, flags: string[]): Decision {
    const p = match.prospect;
    if (match.thirdParty) {
      const person = isPersonName(mail.from.name) && !isGenericAddress(mail.from.email);
      const contact = person ? this.memory.createContact(mail.from.name, p.companyKey, mail.from.email).key : null;
      return this.finish(e, {
        type: 'third_party_reply', queue: 'to_qualify', company: p.companyKey, contact,
        missing: person ? [] : ['contact_name'], flags: [...flags, 'third_party_reply'], deal: this.prospectDeal(p.companyKey, null),
        reason: 'Someone else answered for the prospect: a human decides what comes next.',
      });
    }
    const text = `${mail.subject}\n${stripSignature(stripQuoted(mail.body), mail.from.name)}`;
    const { intent, referral } = this.intentOf(text, mail, p);
    const result = this.applyAnswer(p, intent, text, this.day(e), referral);
    const type: Record<Intent, EventType> = {
      unsubscribe: 'prospect_unsubscribe', referral: 'prospect_reply_referral', negative: 'prospect_reply_negative',
      not_now: 'prospect_reply_not_now', positive: 'prospect_reply_positive',
    };
    return this.finish(e, {
      type: type[intent], queue: result.queue, company: p.companyKey, contact: p.contactKey,
      flags: [...flags, ...result.flags], due: result.due, reason: result.reason, deal: this.prospectDeal(p.companyKey, result.stage),
    });
  }

  private intentOf(text: string, mail: Mail, p: ProspectRecord): { intent: Intent; referral: ContactRecord | null } {
    const t = fold(text);
    if (UNSUBSCRIBE.test(t)) return { intent: 'unsubscribe', referral: null };
    const referral = this.referralIn(text, mail, p);
    if (referral) return { intent: 'referral', referral };
    if (NEGATIVE.test(t)) return { intent: 'negative', referral: null };
    if (NOT_NOW.test(t)) return { intent: 'not_now', referral: null };
    return { intent: 'positive', referral: null };
  }

  /** The person a prospect points to: an address at the same company, or a name after referral wording. */
  private referralIn(text: string, mail: Mail, p: ProspectRecord): ContactRecord | null {
    const domains = this.domainsOf(p.companyKey);
    const sender = mail.from.email.toLowerCase();
    const addresses = [...emailsIn(mail.body), ...emailsIn(mail.headers['cc'] ?? '')].filter(
      (a) => a !== sender && domains.includes(domainOf(a)) && !isGenericAddress(a),
    );
    if (!REFERRAL_WORDING.test(fold(text)) && addresses.length === 0) return null;
    const names = personNamesIn(text).filter((n) => slug(n) !== p.contactKey && !this.companies.byName(n));
    const email = addresses[0] ?? null;
    const name = names[0] ?? (email ? nameFromAddress(email) : null);
    if (!name) return null;
    const contact = (email ? this.memory.contactByEmail(email) : undefined) ?? this.memory.findContact(name, p.companyKey) ?? this.memory.createContact(name, p.companyKey, null);
    if (email) this.memory.addEmail(contact, email);
    return contact;
  }

  private applyAnswer(p: ProspectRecord, intent: Intent, text: string, day: Day, referral: ContactRecord | null): { queue: Queue; flags: string[]; due: Day | null; reason: string; stage: StageKey | null } {
    const flags: string[] = [];
    const wasActive = p.sequenceActive;
    if (wasActive) flags.push('stop_sequence');
    p.sequenceActive = false;
    switch (intent) {
      case 'unsubscribe':
        p.optedOut = true;
        p.stage = 'closed';
        return { queue: 'none', flags: [...flags, 'suppress'], due: null, reason: 'Opt-out: stop, add to the suppression list, no reply.', stage: this.closingStage(p.companyKey, 'lost') };
      case 'referral':
        p.stage = 'referred';
        return { queue: 'act_today', flags: [...flags, `referral:${referral!.key}`], due: null, reason: 'Referral: write to the person named.', stage: 'in_conversation' };
      case 'negative':
        p.stage = 'closed';
        return { queue: 'none', flags: [...flags, 'closed_lost'], due: null, reason: 'Clear no: close the opportunity.', stage: this.closingStage(p.companyKey, 'lost') };
      case 'not_now':
        p.stage = 'not_now';
        return {
          queue: 'follow_up', flags: wasActive ? flags : [...flags, 'in_conversation'],
          due: dueFromText(text, day) ?? addBusinessDays(day, this.config.follow_up_days.no_date_business_days),
          reason: 'Not now: come back on the date given.',
          stage: 'in_conversation',
        };
      case 'positive': {
        if (p.optedOut) flags.push('opted_out_contact_wrote_back');
        else if (p.stage === 'not_now') flags.push('reopened');
        if (CONFIRMED_MEETING.test(fold(text))) flags.push('meeting');
        p.stage = 'conversation';
        const reason = p.optedOut ? 'Opted out, then wrote first: answer, never back in a sequence.' : 'Positive answer: reply today.';
        return { queue: 'act_today', flags, due: null, reason, stage: flags.includes('meeting') ? 'interview' : 'in_conversation' };
      }
    }
  }

  // -------------------------------------------------------------------------
  // Recruiters
  // -------------------------------------------------------------------------

  private routeRecruiterEmail(e: InboundEmail, mail: Mail, flags: string[]): Decision {
    const sender = mail.from.email.toLowerCase();
    const domain = domainOf(sender);
    const ref = this.companies.byDomain(domain);
    const companyKey = ref?.key ?? domain;
    if (!ref) this.memory.companyNames.set(domain, domain.split('.')[0].replace(/^./, (c) => c.toUpperCase()));
    const extra = [...flags];
    const missing: string[] = [];
    if (ref && domain !== ref.key) extra.push('domain_alias');

    let contact: ContactRecord | null = null;
    if (isPersonName(mail.from.name) && !isGenericAddress(sender)) {
      contact = this.memory.contactByEmail(sender) ?? null;
      if (!contact) {
        const known = this.memory.findContact(mail.from.name, companyKey);
        if (known && this.memory.otherAddressesOn(known, domain, sender)) extra.push('alias_address');
        contact = known ?? this.memory.createContact(mail.from.name, companyKey, null);
        this.memory.addEmail(contact, sender);
      }
    } else {
      extra.push('generic_sender');
      missing.push('contact_name');
    }
    const body = stripSignature(mail.body, mail.from.name);
    return this.routeRecruiting(e, {
      type: 'recruiter_approach', ref, companyKey, contact, subject: mail.subject, body, headers: mail.headers,
      attachmentOnly: body.trim() === '' && mail.attachments.length > 0, flags: extra, missing,
    });
  }

  private matchOpportunity(input: RecruitingInput, facts: JobFacts): { opp: OpportunityRecord | null; via: 'thread' | 'contact' | 'company' | null } {
    const parent = input.headers['in-reply-to'];
    const byThread = parent ? this.memory.opportunityByMessageId.get(parent) : undefined;
    if (byThread) return { opp: byThread, via: 'thread' };
    if (/^\s*(re|tr|fwd?|fw)\s*:/i.test(input.subject)) {
      const bySubject = this.memory.opportunityBySubject.get(normaliseSubject(input.subject));
      if (bySubject) return { opp: bySubject, via: 'thread' };
    }
    const fits = (o: OpportunityRecord) => !facts.role || sameRole(o.facts.role, facts.role);
    if (input.contact) {
      const own = this.memory.opportunitiesOf(input.contact.key).filter(fits).at(-1);
      if (own) return { opp: own, via: 'contact' };
    }
    if (input.companyKey) {
      const open = this.memory.openOpportunitiesAt(input.companyKey).filter(fits).at(-1);
      if (open) return { opp: open, via: 'company' };
    }
    return { opp: null, via: null };
  }

  private locationKnown(f: JobFacts, ref: CompanyReference | undefined): boolean {
    if (f.mode === 'remote') return f.remoteScope !== 'unspecified' || (ref !== undefined && EUROPE.has(ref.country));
    if (f.mode === 'hybrid' || f.mode === 'onsite') return f.inRegion !== null;
    return f.inRegion === true;
  }

  private routeRecruiting(e: InboundEvent, input: RecruitingInput): Decision {
    const at = Date.parse(e.received_at);
    const day = this.day(e);
    const t = fold(`${input.subject}\n${input.body}`);
    const agency = input.ref
      ? input.ref.remote_policy === 'agency'
      : input.companyKey !== null && (AGENCY_WORDING.test(t) || this.memory.agencies.has(input.companyKey));
    if (agency && input.companyKey && !input.ref) this.memory.agencies.add(input.companyKey);
    const facts = jobFacts({ subject: input.subject, body: input.body, agencyKey: agency ? input.companyKey : null }, this.config, this.companies);

    const { opp: existing, via } = this.matchOpportunity(input, facts);
    const hadDeclined = input.companyKey ? this.memory.hasDeclinedAt(input.companyKey) : false;
    let opp: OpportunityRecord;
    if (existing) {
      existing.facts = mergeFacts(existing.facts, facts);
      opp = existing;
    } else {
      opp = {
        id: e.id, companyKey: input.companyKey, contactKey: input.contact?.key ?? null, contacts: [],
        facts: { ...facts, family: facts.family ?? familyHint(t, this.config) },
        status: 'open', queue: 'to_qualify', requalified: false,
      };
      this.memory.opportunities.push(opp);
    }
    if (input.contact && !opp.contacts.includes(input.contact.key)) opp.contacts.push(input.contact.key);
    const messageId = input.headers['message-id'];
    if (messageId) this.memory.opportunityByMessageId.set(messageId, opp);
    const subjectKey = normaliseSubject(input.subject);
    if (subjectKey && !this.memory.opportunityBySubject.has(subjectKey)) this.memory.opportunityBySubject.set(subjectKey, opp);

    const f = opp.facts;
    const filters = this.config.filters;
    let decline: string | null = null;
    if (f.mode === 'remote' && f.remoteScope === 'us_only') decline = 'outside_europe';
    else if (f.ukRightToWork && filters.blocked_right_to_work.includes('uk_only')) decline = 'uk_right_to_work';
    else if (f.mode === 'onsite' && f.inRegion === false) decline = 'onsite_outside_region';
    else if (f.mode === 'hybrid' && f.inRegion === false) decline = 'hybrid_outside_region';
    else if (f.salaryEur !== null && f.salaryEur < filters.salary_floor_eur) decline = 'below_salary_floor';
    else if (f.role && !f.family) decline = 'outside_role_families';

    const contactGaps = [...input.missing];
    if (input.contact && input.contact.emails.length === 0) contactGaps.push('email');
    const base = { type: input.type, company: input.companyKey, contact: input.contact?.key ?? null };

    if (decline) {
      opp.status = 'declined';
      opp.queue = 'decline';
      const flags: string[] = input.flags.filter((flag) => flag === 'linkedin' || flag === 'forwarded');
      if (agency) flags.push('agency');
      flags.push(decline);
      return this.finish(e, { ...base, queue: 'decline', missing: contactGaps, flags, reason: `Declined: ${DECLINE_TEXT[decline]}.`, deal: this.openingDeal(opp, 'lost') });
    }

    const senior = isSeniorTitle(f.role, this.config) && !opp.requalified;
    const gaps: string[] = [];
    if (!f.role) gaps.push('role');
    if (!this.locationKnown(f, input.ref)) gaps.push('location');
    if (agency && !f.hiringCompany) gaps.push('hiring_company');
    const qualify = senior || gaps.length > 0 || contactGaps.includes('contact_name') || input.attachmentOnly;
    if (qualify && f.salaryEur === null) gaps.push('salary');
    const queue: Queue = qualify ? 'to_qualify' : 'act_today';
    opp.status = 'open';
    opp.queue = queue;

    const flags = [...input.flags];
    if (agency) flags.push('agency');
    if (agency && f.hiringCompany) flags.push(`hiring_company:${f.hiringCompany}`);
    if (existing && input.contact && opp.contactKey && opp.contactKey !== input.contact.key) {
      flags.push(via === 'company' ? 'hiring_manager' : `same_opportunity_as:${opp.id}`);
    }
    if (existing && RECRUITER_FOLLOW_UP.test(t)) flags.push('recruiter_follow_up');
    if (BOOKING.test(t) || (BOOKING_LINK.test(t) && BOOKING_WORDS.test(t))) flags.push('interview_scheduling');
    else if ((explicitDate(t, day) || WEEKDAY.test(t)) && TIME_OF_DAY.test(t) && INVITE_WORDS.test(t)) flags.push('interview_invite');
    if (f.currency === 'GBP') flags.push('gbp_salary');
    if (!existing && input.companyKey && this.memory.prospectingOpen(input.companyKey, at)) flags.push('prospect_company');
    if (!existing && !agency && hadDeclined) flags.push('company_previously_declined');
    if (gaps.includes('location') && input.ref?.remote_policy === 'full_remote') flags.push('company_known_full_remote');
    if (input.attachmentOnly) flags.push('attachment_only');
    if (senior) flags.push('senior_title');

    const why = qualify
      ? `To qualify: ${[...(senior ? ['senior title'] : []), ...gaps, ...contactGaps].join(', ')}.`
      : 'Passes the filters: answer within the deadline.';
    const stage: StageKey | null = flags.includes('interview_invite') || flags.includes('interview_scheduling') ? 'interview' : existing ? null : 'new';
    return this.finish(e, { ...base, queue, missing: [...contactGaps, ...(qualify ? gaps : [])], flags, reason: why, deal: this.openingDeal(opp, stage) });
  }

  // -------------------------------------------------------------------------
  // LinkedIn notification emails (LinkedIn itself is never read)
  // -------------------------------------------------------------------------

  private routeLinkedIn(e: InboundEmail): Decision {
    const local = localPart(e.from.email);
    const t = fold(`${e.subject}\n${e.body}`);
    if (local.startsWith('messages')) return this.routeLinkedInMessage(e);
    if (local.startsWith('invitations') && /\b(a accepte|accepted)\b/.test(t)) return this.routeLinkedInAccepted(e);
    if (/consulte votre profil|viewed your profile/.test(t)) {
      return this.finish(e, { type: 'linkedin_profile_view', queue: 'none', crm_write: false, flags: ['linkedin'], reason: 'Profile view: no person named, no action.' });
    }
    return this.noise(e, 'LinkedIn notification with no person behind it.', ['linkedin']);
  }

  /** Person and company from a notification: "Camille Rousseau" + "Talent Partner chez Brindle Labs". */
  private linkedInPerson(name: string, headline: string): { contact: ContactRecord; ref: CompanyReference | undefined; companyKey: string | null } {
    const companyName = /\s(?:chez|at|@)\s+(.+)$/i.exec(headline)?.[1]?.trim();
    const named = companyName ? this.companyFromName(companyName) : { ref: undefined, key: null };
    const ref = named.ref ?? (named.key ? undefined : this.companies.namedIn(headline)[0]);
    const companyKey = ref?.key ?? named.key;
    const contact = this.memory.findContact(name, companyKey) ?? this.memory.createContact(name, companyKey, null);
    if (!contact.companyKey && companyKey) contact.companyKey = companyKey;
    const title = headline.split(/\s(?:chez|at|@)\s/i)[0]?.trim();
    if (title && !contact.title) contact.title = title;
    return { contact, ref, companyKey: contact.companyKey ?? companyKey };
  }

  private routeLinkedInMessage(e: InboundEmail): Decision {
    const person = e.from.name.replace(/\s+via\s+linkedin$/i, '').trim();
    const headline = e.body.split('\n')[1]?.trim() ?? '';
    const quote = /«\s*([\s\S]*?)\s*»/.exec(e.body)?.[1] ?? e.body;
    const { contact, ref, companyKey } = this.linkedInPerson(person, headline);
    const missing = contact.emails.length ? [] : ['email'];
    const prospect = this.memory.prospectOf(contact.key);
    if (prospect) {
      const flags = ['linkedin'];
      if (prospect.sequenceActive) flags.push('known_prospect');
      const mail: Mail = { from: { name: person, email: '' }, subject: '', body: quote, headers: {}, attachments: [] };
      const { intent, referral } = this.intentOf(quote, mail, prospect);
      const result = this.applyAnswer(prospect, intent, quote, this.day(e), referral);
      return this.finish(e, {
        type: 'linkedin_message', queue: result.queue, company: prospect.companyKey, contact: contact.key, missing,
        flags: [...flags, ...result.flags], due: result.due, reason: `Prospect answered on LinkedIn. ${result.reason}`,
        deal: this.prospectDeal(prospect.companyKey, result.stage),
      });
    }
    return this.routeRecruiting(e, {
      type: 'linkedin_message', ref, companyKey, contact, subject: '', body: quote, headers: {},
      attachmentOnly: false, flags: ['linkedin'], missing: [],
    });
  }

  private routeLinkedInAccepted(e: InboundEmail): Decision {
    const person = /^(.*?)\s+(?:a accepté|accepted)/i.exec(e.subject)?.[1]?.trim() ?? e.body.split('\n')[0].trim();
    const headline = e.body.split('\n')[1]?.trim() ?? '';
    const { contact, companyKey } = this.linkedInPerson(person, headline);
    const flags = ['linkedin'];
    const prospect = this.memory.prospectOf(contact.key);
    if (prospect?.sequenceActive) flags.push('known_prospect');
    return this.finish(e, {
      type: 'linkedin_invite_accepted', queue: 'follow_up', company: companyKey, contact: contact.key,
      missing: contact.emails.length ? [] : ['email'], flags, deal: prospect ? this.prospectDeal(prospect.companyKey, null) : null,
      due: addBusinessDays(this.day(e), this.config.follow_up_days.linkedin_invite_accepted_business_days),
      reason: 'Invitation accepted: write a first message by hand.',
    });
  }

  // -------------------------------------------------------------------------
  // Quick entries typed in the Telegram bot
  // -------------------------------------------------------------------------

  private routeTelegram(e: InboundTelegram): Decision {
    const entry = parseQuickEntry(e.text, this.companies);
    if (!entry) return this.noise(e, 'Message to the bot that is not a /contact entry.');
    const day = this.day(e);
    const note = fold(entry.note);
    const days = this.config.follow_up_days;

    let ref = entry.domain ? this.companies.byDomain(entry.domain) : undefined;
    let companyKey: string | null = ref?.key ?? entry.domain;
    if (!companyKey && entry.companyName) ({ ref, key: companyKey } = this.companyFromName(entry.companyName));
    if (companyKey && !ref && entry.companyName && !this.memory.companyNames.has(companyKey)) this.memory.companyNames.set(companyKey, entry.companyName);

    const fullName = entry.name !== null && entry.name.trim().split(/\s+/).length >= 2;
    let contact = entry.email ? this.memory.contactByEmail(entry.email) : undefined;
    if (!contact && fullName) contact = this.memory.findContact(entry.name!, companyKey);
    if (!contact && !entry.name && entry.email && !isGenericAddress(entry.email)) {
      ref ??= this.companies.byDomain(domainOf(entry.email));
      companyKey ??= ref?.key ?? domainOf(entry.email);
      contact = this.memory.findContact(nameFromAddress(entry.email), companyKey) ?? this.memory.createContact(nameFromAddress(entry.email), companyKey, null);
    }
    if (!contact && !entry.name && companyKey) contact = this.memory.findByFirstName(entry.note, companyKey);
    if (contact && !companyKey) {
      companyKey = contact.companyKey;
      ref = companyKey ? this.companies.byKey(companyKey) : undefined;
    }
    const known = contact !== undefined;

    if (!contact && !fullName) {
      return this.finish(e, {
        type: 'quick_entry', queue: 'to_qualify', crm_write: companyKey !== null, company: companyKey,
        missing: ['last_name', ...(companyKey ? [] : ['company'])], reason: 'Not enough to identify the person: a first name only.',
      });
    }
    contact ??= this.memory.createContact(entry.name!, companyKey, null);
    if (entry.title && !contact.title) contact.title = entry.title;
    const opening = this.memory.opportunitiesInvolving(contact.key).at(-1);
    const dealFor = (stage: StageKey | null): DealRef | null =>
      opening ? this.openingDeal(opening, stage) : companyKey ? this.prospectDeal(companyKey, stage) : null;
    let addsEmail = false;
    if (entry.email && !contact.emails.includes(entry.email)) {
      this.memory.addEmail(contact, entry.email);
      addsEmail = known;
    }
    const base = { type: 'quick_entry' as const, company: companyKey, contact: contact.key, missing: contact.emails.length ? [] : ['email'] };
    const country = ref && this.config.sequence.no_cold_email_countries.includes(ref.country) ? ['no_cold_email_country', 'linkedin_only'] : [];

    const rest = fold(entry.note.replace(EMAIL_RE, '')).replace(/[\s.,;:—–-]+/g, ' ').trim();
    if (addsEmail && rest === '') {
      return this.finish(e, { ...base, queue: 'none', flags: ['enrichment_only'], reason: 'Adds the email of a known contact; no new action.', deal: dealFor(null) });
    }

    const latest = this.memory.opportunitiesOf(contact.key).at(-1);
    if (latest && latest.queue === 'to_qualify' && !NEGATIVE_NOTE.test(note)) {
      latest.requalified = true;
      latest.queue = 'act_today';
      return this.finish(e, { ...base, queue: 'act_today', flags: ['requalified', ...country], reason: 'The operator says the blocking reason is gone: answer now.', deal: dealFor(null) });
    }

    const date = dueFromText(entry.note, day);
    if (date) {
      const kind = INTERVIEW.test(note) ? ['interview'] : MEETING.test(note) ? ['meeting'] : [];
      return this.finish(e, { ...base, queue: 'follow_up', due: date, flags: [...kind, ...country], reason: 'Date given in the note: follow up on that day.', deal: dealFor(kind.length ? 'interview' : null) });
    }

    const step = LI_MESSAGE_SENT.test(note) ? 'linkedin_message_sent' : LI_ACCEPTED.test(note) ? 'linkedin_invite_accepted' : LI_INVITE_SENT.test(note) ? 'linkedin_invite_sent' : null;
    if (step) {
      const due =
        step === 'linkedin_message_sent' ? onBusinessDay(addDays(day, days.linkedin_message_sent_days))
        : addBusinessDays(day, step === 'linkedin_invite_accepted' ? days.linkedin_invite_accepted_business_days : days.linkedin_invite_sent_business_days);
      const prospect = this.memory.prospectOf(contact.key)?.sequenceActive ? ['known_prospect'] : [];
      return this.finish(e, { ...base, queue: 'follow_up', due, flags: [step, ...prospect, ...country], reason: 'LinkedIn step done by hand: check the next one on the due date.', deal: dealFor(null) });
    }

    if (WARM_NOTE.test(note)) {
      const referral = /\brecommand/.test(note) ? ['referral'] : [];
      return this.finish(e, { ...base, queue: 'act_today', flags: [...referral, ...country], reason: 'Someone asked for something or was referred: answer quickly.', deal: dealFor(null) });
    }

    return this.finish(e, {
      ...base, queue: 'follow_up', due: addBusinessDays(day, days.quick_entry_business_days), flags: country,
      reason: 'New contact entered by hand: next step on the next business day.', deal: dealFor(null),
    });
  }
}
