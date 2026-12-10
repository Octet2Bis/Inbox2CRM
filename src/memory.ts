// What the chain remembers between events: contacts, opportunities, prospects
// enrolled in a sequence, and the messages already seen. In production this
// state is read back from the CRM; offline it lives in memory for one replay.

import type { JobFacts } from './extract.ts';
import type { EventType, OutboundMessage, Queue } from './model.ts';
import { domainOf, fold, slug } from './text.ts';

export interface ContactRecord {
  key: string;
  name: string | null;
  emails: string[];
  companyKey: string | null;
  /** Job title, from a quick entry or a LinkedIn headline. */
  title?: string;
}

export interface OpportunityRecord {
  /** First event of the opportunity. */
  id: string;
  /** Company the messages come from (the agency, for an agency). */
  companyKey: string | null;
  /** First contact; other people writing about it are flagged. */
  contactKey: string | null;
  /** Everyone who wrote about it, first contact included. */
  contacts: string[];
  facts: JobFacts;
  status: 'open' | 'declined';
  queue: Queue;
  /** The operator said the blocking reason is gone (quick entry). */
  requalified: boolean;
}

export type ProspectStage = 'sequence' | 'conversation' | 'not_now' | 'referred' | 'closed';

export interface ProspectRecord {
  contactKey: string;
  companyKey: string;
  email: string;
  messageId: string;
  /** When the first email (J0) was sent. */
  sentAt: number;
  sequenceActive: boolean;
  stage: ProspectStage;
  optedOut: boolean;
}

/** What the chain decided for an event; kept to answer exact repeats. */
export interface SeenMessage {
  eventId: string;
  type: EventType;
  company: string | null;
  contact: string | null;
}

export class Memory {
  readonly contacts = new Map<string, ContactRecord>();
  readonly opportunities: OpportunityRecord[] = [];
  readonly prospects = new Map<string, ProspectRecord>();
  /** Message-ID -> first event that carried it. */
  readonly messages = new Map<string, SeenMessage>();
  /** Sender + subject + body -> first event, to spot manual forwards of a message already received. */
  readonly fingerprints = new Map<string, SeenMessage>();
  readonly opportunityByMessageId = new Map<string, OpportunityRecord>();
  readonly opportunityBySubject = new Map<string, OpportunityRecord>();
  readonly prospectByMessageId = new Map<string, ProspectRecord>();
  /** Display names of companies missing from the reference data. */
  readonly companyNames = new Map<string, string>();
  /** Domains of companies already seen in an event, to link a company later named without its domain. */
  readonly seenDomains = new Set<string>();
  /** Companies outside the reference list that said they recruit for a client. */
  readonly agencies = new Set<string>();
  private readonly byEmail = new Map<string, string>();

  /** Prospects come from the sequence engine: known before their first email is sent. */
  enrol(message: OutboundMessage): void {
    const contact = this.createContact(message.name, message.company, message.email, message.contact);
    const prospect: ProspectRecord = {
      contactKey: contact.key,
      companyKey: message.company,
      email: message.email.toLowerCase(),
      messageId: message.message_id,
      sentAt: Date.parse(message.sent_at),
      sequenceActive: true,
      stage: 'sequence',
      optedOut: false,
    };
    this.prospects.set(contact.key, prospect);
    this.prospectByMessageId.set(message.message_id, prospect);
  }

  contactByEmail(email: string): ContactRecord | undefined {
    const key = this.byEmail.get(email.toLowerCase());
    return key ? this.contacts.get(key) : undefined;
  }

  /** Same name (slug) at the same company, or anywhere when the company is unknown. */
  findContact(name: string, companyKey: string | null): ContactRecord | undefined {
    const key = slug(name);
    const sameKey = [...this.contacts.values()].filter((c) => c.key === key || c.key.startsWith(`${key}--`));
    return sameKey.find((c) => !companyKey || !c.companyKey || c.companyKey === companyKey);
  }

  /** A contact at this company whose first name is written in the text ("relancer Emma"). */
  findByFirstName(text: string, companyKey: string): ContactRecord | undefined {
    const words = new Set(fold(text).split(/[^a-z]+/));
    return [...this.contacts.values()].find(
      (c) => c.companyKey === companyKey && c.name !== null && words.has(fold(c.name.split(/\s+/)[0])),
    );
  }

  createContact(name: string, companyKey: string | null, email: string | null, key = slug(name)): ContactRecord {
    let unique = key;
    const taken = this.contacts.get(unique);
    if (taken && taken.companyKey !== companyKey) unique = `${key}--${slug(companyKey ?? 'unknown')}`;
    const contact = this.contacts.get(unique) ?? { key: unique, name, emails: [], companyKey };
    this.contacts.set(unique, contact);
    if (email) this.addEmail(contact, email);
    return contact;
  }

  addEmail(contact: ContactRecord, email: string): void {
    const address = email.toLowerCase();
    if (!contact.emails.includes(address)) contact.emails.push(address);
    this.byEmail.set(address, contact.key);
  }

  prospectOf(contactKey: string | null): ProspectRecord | undefined {
    return contactKey ? this.prospects.get(contactKey) : undefined;
  }

  prospectByEmail(email: string): ProspectRecord | undefined {
    const address = email.toLowerCase();
    return [...this.prospects.values()].find((p) => p.email === address);
  }

  /** Prospecting is open at a company once a first email went out and no final answer came back. */
  prospectingOpen(companyKey: string, at: number): boolean {
    return [...this.prospects.values()].some((p) => p.companyKey === companyKey && p.sentAt <= at && p.stage !== 'closed');
  }

  opportunitiesOf(contactKey: string): OpportunityRecord[] {
    return this.opportunities.filter((o) => o.contactKey === contactKey);
  }

  /** Opportunities a person wrote about, as first contact or not. */
  opportunitiesInvolving(contactKey: string): OpportunityRecord[] {
    return this.opportunities.filter((o) => o.contacts.includes(contactKey));
  }

  hasProspectsAt(companyKey: string): boolean {
    return [...this.prospects.values()].some((p) => p.companyKey === companyKey);
  }

  openOpportunitiesAt(companyKey: string): OpportunityRecord[] {
    return this.opportunities.filter((o) => o.companyKey === companyKey && o.status === 'open');
  }

  hasDeclinedAt(companyKey: string): boolean {
    return this.opportunities.some((o) => o.companyKey === companyKey && o.status === 'declined');
  }

  /** Addresses at this company's domains, other than the given one. */
  otherAddressesOn(contact: ContactRecord, domain: string, address: string): boolean {
    return contact.emails.some((e) => e !== address.toLowerCase() && domainOf(e) === domain);
  }
}

export function normaliseSubject(subject: string): string {
  return fold(subject.replace(/^(?:(?:re|tr|fwd?|fw|réf)\s*:\s*)+/i, '')).replace(/\s+/g, ' ').trim();
}

export function fingerprint(from: string, subject: string, body: string): string {
  return [from.toLowerCase(), normaliseSubject(subject), fold(body).replace(/\s+/g, ' ').trim()].join('\u0000');
}
