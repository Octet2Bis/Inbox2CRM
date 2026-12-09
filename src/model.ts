// Data model shared by the routing chain, the fixtures and the evaluation.
// Types only: Node strips them at run time (Node >= 22.18), no build step.

/** What the operator has to do next with an event. `none` = no action. */
export type Queue = 'act_today' | 'follow_up' | 'to_qualify' | 'decline' | 'none';

export const QUEUES: readonly Queue[] = ['act_today', 'follow_up', 'to_qualify', 'decline', 'none'];

/** What an inbound event is, once read. */
export type EventType =
  | 'recruiter_approach'
  | 'application_ack'
  | 'linkedin_message'
  | 'linkedin_invite_accepted'
  | 'linkedin_profile_view'
  | 'prospect_reply_positive'
  | 'prospect_reply_not_now'
  | 'prospect_reply_negative'
  | 'prospect_reply_referral'
  | 'prospect_unsubscribe'
  | 'third_party_reply'
  | 'auto_reply_ooo'
  | 'bounce'
  | 'quick_entry'
  | 'noise';

export const EVENT_TYPES: readonly EventType[] = [
  'recruiter_approach',
  'application_ack',
  'linkedin_message',
  'linkedin_invite_accepted',
  'linkedin_profile_view',
  'prospect_reply_positive',
  'prospect_reply_not_now',
  'prospect_reply_negative',
  'prospect_reply_referral',
  'prospect_unsubscribe',
  'third_party_reply',
  'auto_reply_ooo',
  'bounce',
  'quick_entry',
  'noise',
];

// ---------------------------------------------------------------------------
// Inbound events: what reaches the chain, before any processing.
// ---------------------------------------------------------------------------

/** An email that reached the dedicated mailbox (redirected or forwarded). */
export interface InboundEmail {
  id: string;
  channel: 'email';
  /** ISO 8601 with offset. */
  received_at: string;
  from: { name: string; email: string };
  to: string;
  subject: string;
  body: string;
  /** Lower-case header names: message-id, in-reply-to, auto-submitted, list-unsubscribe... */
  headers: Record<string, string>;
  attachments?: string[];
}

/** A quick entry typed by the operator in the Telegram bot (/contact ...). */
export interface InboundTelegram {
  id: string;
  channel: 'telegram';
  received_at: string;
  text: string;
}

export type InboundEvent = InboundEmail | InboundTelegram;

/** A first message the sequence engine already sent (fixtures/outbound.jsonl). */
export interface OutboundMessage {
  message_id: string;
  contact: string;
  name: string;
  email: string;
  company: string;
  subject: string;
  sent_at: string;
  /** Index in the sequence: 0 = J0, 1 = J+4, 2 = J+9. */
  step: number;
}

// ---------------------------------------------------------------------------
// Labels: the expected outcome for each fixture event, written by hand.
// ---------------------------------------------------------------------------

export interface Label {
  event_id: string;
  type: EventType;
  queue: Queue;
  /** Whether the event changes a CRM record (false for noise and exact repeats). */
  crm_write: boolean;
  /** Company key (main domain) the event belongs to, or null. */
  company: string | null;
  /** Contact cluster id (a slug), or null when no person can be identified. */
  contact: string | null;
  /** First earlier event of the same contact cluster, or null. Derived at build time. */
  duplicate_of: string | null;
  /** Fields still unknown after the event is merged into its records. */
  missing: string[];
  /** Facts the chain must notice: stop_sequence, suppress, agency, senior_title... */
  flags: string[];
  /** Due date (YYYY-MM-DD) for follow_up, otherwise null. */
  due: string | null;
  /** Why this outcome, in one line. */
  note: string;
}

// ---------------------------------------------------------------------------
// CRM records written by the chain.
// ---------------------------------------------------------------------------

/** Where a field value comes from, and how far it can be trusted. */
export interface Provenance<T> {
  value: T | null;
  /** event:<id>, enrichment:<source>, operator, outbound:<message id>... */
  source: string;
  /** 0 to 1. */
  confidence: number;
  status: 'raw' | 'verified' | 'enriched' | 'missing';
  at: string;
}

export type RemotePolicy = 'full_remote' | 'hybrid' | 'onsite' | 'remote_us' | 'agency' | 'unknown';

/** Reference data the enrichment step can read (fixtures/companies.json offline). */
export interface CompanyReference {
  key: string;
  name: string;
  aliases: string[];
  domains: string[];
  country: string;
  city: string;
  remote_policy: RemotePolicy;
  size: number;
  sector: string;
}

export interface Company {
  key: string;
  name: Provenance<string>;
  domain: Provenance<string>;
  country: Provenance<string>;
  city: Provenance<string>;
  remote_policy: Provenance<RemotePolicy>;
  size: Provenance<number>;
  sector: Provenance<string>;
}

export type ContactStatus = 'active' | 'opted_out' | 'invalid_email';

export interface Contact {
  key: string;
  company_key: string | null;
  first_name: Provenance<string>;
  last_name: Provenance<string>;
  email: Provenance<string>;
  role: Provenance<string>;
  status: ContactStatus;
  channels: Array<'email' | 'linkedin' | 'telegram'>;
}

export type OpportunityKind = 'recruiter_approach' | 'prospecting' | 'referral';

export type Stage =
  | 'new'
  | 'in_conversation'
  | 'interview'
  | 'offer'
  | 'won'
  | 'lost'
  | 'no_response';

export interface Opportunity {
  key: string;
  kind: OpportunityKind;
  company_key: string | null;
  contact_key: string | null;
  stage: Stage;
  queue: Queue;
  next_action: string;
  due_at: string | null;
}

export interface Touch {
  event_id: string;
  contact_key: string | null;
  company_key: string | null;
  channel: 'email' | 'linkedin' | 'telegram';
  direction: 'in' | 'out';
  at: string;
  summary: string;
}

export type SequenceStatus = 'active' | 'paused' | 'stopped' | 'completed';

export type StopReason = 'reply' | 'unsubscribe' | 'bounce' | 'manual_stop';

export interface SequenceEnrollment {
  contact_key: string;
  /** Days after J0 for each step, e.g. [0, 4, 9]. */
  steps_days: number[];
  next_step: number;
  next_at: string | null;
  status: SequenceStatus;
  stop_reason: StopReason | null;
}
