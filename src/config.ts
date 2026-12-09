// Settings read by the routing chain. The demo uses config/example.json;
// the operator's real settings live in .local/config.json, never committed.

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface Config {
  timezone: string;
  region: { name: string; cities: string[] };
  filters: {
    role_families: string[];
    remote_regions: string[];
    salary_floor_eur: number;
    unknown_salary: 'keep' | 'qualify';
    titles_needing_review: string[];
    blocked_right_to_work: string[];
    /** Rough rates used only to compare a stated salary with the floor. */
    salary_fx_to_eur: Record<string, number>;
  };
  queues: Record<string, { label: string; sla_hours?: number }>;
  follow_up_days: {
    quick_entry_business_days: number;
    linkedin_invite_sent_business_days: number;
    linkedin_invite_accepted_business_days: number;
    linkedin_message_sent_days: number;
    /** Acknowledgement or out-of-office reply that gives no date. */
    no_date_business_days: number;
  };
  sequence: {
    steps_days: number[];
    max_emails_per_day: number;
    no_cold_email_countries: string[];
    stop_on: string[];
  };
  crm: {
    pipeline: string;
    /** Stage id in the CRM for each stage the chain can propose. */
    stages: Record<'new' | 'in_conversation' | 'interview' | 'offer' | 'won' | 'lost' | 'no_response', string>;
    /** Local hour of the due time of follow-up tasks. */
    follow_up_hour: number;
  };
  senders: {
    linkedin_domains: string[];
    operator_addresses: string[];
    mailbox: string;
  };
}

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The private settings when they exist, the demo settings otherwise. */
export function loadConfig(path?: string): Config {
  const local = `${ROOT}.local/config.json`;
  const file = path ?? (existsSync(local) ? local : `${ROOT}config/example.json`);
  return JSON.parse(readFileSync(file, 'utf8')) as Config;
}
