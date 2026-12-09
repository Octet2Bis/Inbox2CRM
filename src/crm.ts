// Turns a routing decision into a write plan: which company, contact, deal,
// activity and task the CRM should hold after this event. Pure function: no
// network, so the plan can be read and tested before anything is written.

import type { Config } from './config.ts';
import { businessDeadline, localDay, zonedIso } from './dates.ts';
import type { Decision, StageKey } from './route.ts';

export type Properties = Record<string, string>;

export interface WritePlan {
  eventId: string;
  company: { key: string; properties: Properties } | null;
  contact: { key: string; email: string | null; firstname: string; lastname: string; properties: Properties } | null;
  deal: { key: string; stage: StageKey | null; properties: Properties } | null;
  /** One trace per event: the email itself, or a note for LinkedIn and quick entries. */
  activity: { type: 'emails' | 'notes'; properties: Properties };
  /** The next action, one open task per deal (or per contact when there is no deal). */
  task: { thread: string; queue: string; action: 'open' | 'complete'; dueAt: string; properties: Properties } | null;
}

const PRIORITY: Record<string, string> = { act_today: 'HIGH', follow_up: 'MEDIUM', to_qualify: 'LOW', decline: 'LOW' };

function splitName(name: string): { firstname: string; lastname: string } {
  const [first, ...rest] = name.trim().split(/\s+/);
  return { firstname: first ?? '', lastname: rest.join(' ') };
}

function sequenceStatus(d: Decision): string | null {
  if (d.flags.includes('suppress')) return 'stopped_unsubscribe';
  if (d.flags.includes('invalid_email')) return 'stopped_bounce';
  if (d.flags.includes('stop_sequence')) return 'stopped_reply';
  return d.record?.contact?.sequence === 'active' ? 'active' : null;
}

export function planWrites(d: Decision, config: Config): WritePlan | null {
  const r = d.record;
  if (!d.crm_write || !r) return null;

  const company = r.company
    ? {
        key: r.company.key,
        properties: Object.fromEntries(
          Object.entries({ name: r.company.name, domain: r.company.domain, city: r.company.city, country: r.company.country }).filter(([, v]) => v),
        ) as Properties,
      }
    : null;

  let contact: WritePlan['contact'] = null;
  if (r.contact) {
    const { firstname, lastname } = splitName(r.contact.name ?? r.contact.key);
    const properties: Properties = { firstname, lastname };
    if (r.contact.email) properties.email = r.contact.email;
    if (r.company) properties.company = r.company.name;
    if (r.contact.title) properties.jobtitle = r.contact.title;
    const status = sequenceStatus(d);
    if (status) properties.ilr_sequence_status = status;
    contact = { key: r.contact.key, email: r.contact.email, firstname, lastname, properties };
  }

  const deal = r.deal
    ? {
        key: r.deal.key,
        stage: r.deal.stage,
        properties: {
          dealname: r.deal.name,
          pipeline: config.crm.pipeline,
          ilr_origin: r.deal.origin,
          ilr_engine_key: r.deal.key,
          ...(r.deal.amountEur !== null ? { amount: String(r.deal.amountEur) } : {}),
        } as Properties,
      }
    : null;

  const at = new Date(r.at).toISOString();
  const activity: WritePlan['activity'] =
    r.channel === 'email' && r.from
      ? {
          type: 'emails',
          properties: {
            hs_timestamp: at,
            hs_email_direction: 'INCOMING_EMAIL',
            hs_email_subject: r.summary,
            hs_email_text: r.text,
            hs_email_headers: JSON.stringify({ from: { email: r.from.email, ...splitNameHeader(r.from.name) }, to: [{ email: config.senders.mailbox }] }),
          },
        }
      : { type: 'notes', properties: { hs_timestamp: at, hs_note_body: `${r.channel === 'linkedin' ? 'LinkedIn' : 'Quick entry'}: ${r.text}` } };

  let task: WritePlan['task'] = null;
  const thread = r.deal ? `deal:${r.deal.key}` : r.contact ? `contact:${r.contact.key}` : r.company ? `company:${r.company.key}` : `event:${d.event_id}`;
  if (d.queue !== 'none') {
    const dueAt = d.queue === 'follow_up' && d.due
      ? zonedIso({ y: Number(d.due.slice(0, 4)), m: Number(d.due.slice(5, 7)), d: Number(d.due.slice(8, 10)) }, config.crm.follow_up_hour, config.timezone)
      : businessDeadline(r.at, config.queues[d.queue]?.business_days ?? 2, config.timezone, config.crm.follow_up_hour);
    const who = r.contact?.name ?? r.company?.name ?? r.summary;
    const where = r.contact?.name && r.company ? ` (${r.company.name})` : '';
    const role = r.deal?.role ? ` · ${r.deal.role}` : '';
    const lines = [d.reason];
    if (d.missing.length) lines.push(`Missing: ${d.missing.join(', ')}`);
    if (d.flags.length) lines.push(`Flags: ${d.flags.join(', ')}`);
    lines.push(`Event: ${d.event_id} · ${r.channel} · ${localDay(r.at, config.timezone).d}/${localDay(r.at, config.timezone).m} · ${r.summary}`);
    task = {
      thread,
      queue: d.queue,
      action: 'open',
      dueAt,
      properties: {
        hs_task_subject: `${config.queues[d.queue]?.label ?? d.queue} : ${who}${where}${role}`,
        hs_task_body: lines.join('\n'),
        hs_timestamp: dueAt,
        hs_task_status: 'NOT_STARTED',
        hs_task_priority: PRIORITY[d.queue] ?? 'MEDIUM',
        hs_task_type: 'TODO',
      },
    };
  } else if (d.flags.includes('suppress') || d.flags.includes('closed_lost')) {
    task = { thread, queue: d.queue, action: 'complete', dueAt: at, properties: { hs_task_status: 'COMPLETED' } };
  }

  return { eventId: d.event_id, company, contact, deal, activity, task };
}

function splitNameHeader(name: string): { firstName?: string; lastName?: string } {
  const { firstname, lastname } = splitName(name);
  return firstname ? { firstName: firstname, ...(lastname ? { lastName: lastname } : {}) } : {};
}
