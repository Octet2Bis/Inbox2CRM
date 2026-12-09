// A simple routing to compare the chain with: what an inbox filter and the
// default settings of a sequencer give, without reading the text of a message.
// Only the evaluation uses it (src/evaluate.ts).
//
//   1. Telegram quick entry: a task for the next business day, nothing parsed.
//   2. Message-ID already seen: dropped.
//   3. LinkedIn notification: a message goes to act_today, anything else is dropped.
//   4. Bounce: the sequencer stops the sequence of the address that bounced.
//   5. Automated mail (List-Unsubscribe, Auto-Submitted, no-reply address): dropped.
//   6. Reply to a prospecting email: the sequence stops, the reply goes to act_today.
//   7. Any other email: act_today, filed under the sender's domain and name.

import type { Config } from './config.ts';
import { addBusinessDays, formatDay, localDay } from './dates.ts';
import type { CompanyReference, InboundEmail, InboundEvent, OutboundMessage } from './model.ts';
import type { Decision } from './route.ts';
import { domainOf, localPart, slug } from './text.ts';

const AUTOMATED_SENDER = /^(no-?reply|notifications?|.*-noreply)$/;
const BOUNCE_SENDER = /^(mailer-daemon|postmaster)$/;

export class BaselineRouter {
  private readonly companyByDomain = new Map<string, string>();
  private readonly outboundById: Map<string, OutboundMessage>;
  private readonly outboundByAddress: Map<string, OutboundMessage>;
  private readonly seen = new Map<string, Decision>();
  private readonly config: Config;

  constructor(config: Config, companies: CompanyReference[], outbound: OutboundMessage[]) {
    this.config = config;
    for (const c of companies) for (const d of c.domains) this.companyByDomain.set(d.toLowerCase(), c.key);
    this.outboundById = new Map(outbound.map((o) => [o.message_id, o]));
    this.outboundByAddress = new Map(outbound.map((o) => [o.email.toLowerCase(), o]));
  }

  route(event: InboundEvent): Decision {
    const base = { event_id: event.id, duplicate_of: null, missing: [], due: null };
    if (event.channel === 'telegram') {
      const due = formatDay(addBusinessDays(localDay(event.received_at, this.config.timezone), this.config.follow_up_days.quick_entry_business_days));
      return { ...base, type: 'quick_entry', queue: 'follow_up', crm_write: true, company: null, contact: null, flags: [], due, reason: 'Quick entry: a task for the next business day.' };
    }

    const id = event.headers['message-id'];
    const first = id ? this.seen.get(id) : undefined;
    if (first) return { ...first, ...base, queue: 'none', crm_write: false, flags: [], reason: 'Message-ID already seen: dropped.' };
    const decision = this.email(event, base);
    if (id) this.seen.set(id, decision);
    return decision;
  }

  private email(mail: InboundEmail, base: Pick<Decision, 'event_id' | 'duplicate_of' | 'missing' | 'due'>): Decision {
    const sender = mail.from.email.toLowerCase();
    const local = localPart(sender);
    const drop = (reason: string): Decision => ({ ...base, type: 'noise', queue: 'none', crm_write: false, company: null, contact: null, flags: [], reason });

    if (this.config.senders.linkedin_domains.includes(domainOf(sender))) {
      if (local !== 'messages-noreply') return drop('LinkedIn notification other than a message: dropped.');
      const name = mail.from.name.replace(/\s+via LinkedIn$/i, '');
      return { ...base, type: 'linkedin_message', queue: 'act_today', crm_write: true, company: null, contact: slug(name) || null, flags: ['linkedin'], reason: 'LinkedIn message: answer today.' };
    }

    if (BOUNCE_SENDER.test(local)) {
      const original = mail.body.match(/Original-Message-ID: (<[^>]+>)/)?.[1];
      const prospect = original ? this.outboundById.get(original) : undefined;
      return { ...base, type: 'bounce', queue: 'none', crm_write: true, company: prospect?.company ?? null, contact: prospect?.contact ?? null, flags: prospect ? ['stop_sequence'] : [], reason: 'Bounce: the sequencer stops the sequence.' };
    }

    if (mail.headers['list-unsubscribe'] || mail.headers['auto-submitted'] || AUTOMATED_SENDER.test(local)) return drop('Automated mail: dropped.');

    const prospect = this.outboundById.get(mail.headers['in-reply-to'] ?? '') ?? this.outboundByAddress.get(sender);
    if (prospect) {
      return { ...base, type: 'prospect_reply_positive', queue: 'act_today', crm_write: true, company: prospect.company, contact: prospect.contact, flags: ['stop_sequence'], reason: 'Reply to a prospecting email: the sequence stops, a person reads it.' };
    }

    const domain = domainOf(sender);
    return {
      ...base,
      type: 'recruiter_approach',
      queue: 'act_today',
      crm_write: true,
      company: this.companyByDomain.get(domain) ?? domain,
      contact: slug(mail.from.name) || slug(local) || null,
      flags: [],
      reason: 'Email from a person: answer today.',
    };
  }
}
