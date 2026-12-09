// Builders shared by the fixture sets: emails, replies to the first emails in
// world.ts, LinkedIn notification emails, quick entries and expected labels.

import type { EventType, InboundEmail, InboundTelegram, Label, OutboundMessage, Queue } from '../src/model.ts';
import { INBOX, OUTBOUND } from './world.ts';

export type Expected = Omit<Label, 'event_id' | 'duplicate_of'>;

export const at = (date: string, time: string) => `${date}T${time}:00+01:00`;
export const domainOf = (address: string) => address.split('@')[1];

export function email(
  id: string,
  when: string,
  from: [string, string],
  subject: string,
  body: string,
  headers: Record<string, string> = {},
  attachments?: string[],
): InboundEmail {
  const event: InboundEmail = {
    id,
    channel: 'email',
    received_at: when,
    from: { name: from[0], email: from[1] },
    to: INBOX,
    subject,
    body,
    headers: { 'message-id': `<${id}@${domainOf(from[1])}>`, ...headers },
  };
  if (attachments) event.attachments = attachments;
  return event;
}

/** A first email: its 1-based index in OUTBOUND (world.ts), or the message itself. */
export type FirstEmail = number | OutboundMessage;
const firstEmail = (outbound: FirstEmail) => (typeof outbound === 'number' ? OUTBOUND[outbound - 1] : outbound);

/** Reply to a first prospecting email. */
export function reply(
  id: string,
  when: string,
  from: [string, string],
  outbound: FirstEmail,
  body: string,
  options: { subjectPrefix?: string; headers?: Record<string, string> } = {},
): InboundEmail {
  const first = firstEmail(outbound);
  return email(id, when, from, `${options.subjectPrefix ?? 'Re: '}${first.subject}`, body, {
    'in-reply-to': first.message_id,
    ...options.headers,
  });
}

export function bounce(id: string, when: string, outbound: FirstEmail): InboundEmail {
  const first = firstEmail(outbound);
  return email(
    id,
    when,
    ['Mail Delivery System', 'mailer-daemon@mail.example'],
    'Undelivered Mail Returned to Sender',
    `This is the mail system at host mail.example.\n\nI'm sorry to have to inform you that your message could not be delivered.\n\n<${first.email}>: host mx.${domainOf(first.email)} said: 550 5.1.1 Recipient address rejected: User unknown\n\nOriginal-Message-ID: ${first.message_id}`,
    { 'auto-submitted': 'auto-replied' },
  );
}

export type LinkedInKind = 'message' | 'accepted' | 'view' | 'digest';

/** A LinkedIn notification email, as LinkedIn sends it. Nothing is read on LinkedIn itself. */
export function linkedin(id: string, when: string, kind: LinkedInKind, person = '', headline = '', text = ''): InboundEmail {
  if (kind === 'message') {
    return email(id, when, [`${person} via LinkedIn`, 'messages-noreply@linkedin.com'], `${person} vous a envoyé un message`, `${person}\n${headline}\n\n« ${text} »\n\nRépondre sur LinkedIn`);
  }
  if (kind === 'accepted') {
    return email(id, when, ['LinkedIn', 'invitations@linkedin.com'], `${person} a accepté votre invitation`, `${person}\n${headline}\n\na accepté votre invitation. Commencez une conversation.`);
  }
  if (kind === 'view') {
    return email(id, when, ['LinkedIn', 'notifications-noreply@linkedin.com'], 'Quelqu’un a consulté votre profil', text);
  }
  return email(id, when, ['LinkedIn Jobs', 'jobs-noreply@linkedin.com'], 'Nouvelles offres qui pourraient vous intéresser', 'Voici les offres de la semaine qui correspondent à vos préférences.', { 'list-unsubscribe': '<https://www.linkedin.com/e/unsubscribe>' });
}

export function telegram(id: string, when: string, text: string): InboundTelegram {
  return { id, channel: 'telegram', received_at: when, text };
}

export function mailing(id: string, when: string, from: [string, string], subject: string, body: string): InboundEmail {
  return email(id, when, from, subject, body, { 'list-unsubscribe': `<mailto:unsubscribe@${domainOf(from[1])}>` });
}

export function expect(
  type: EventType,
  queue: Queue,
  note: string,
  options: Partial<Omit<Expected, 'type' | 'queue' | 'note'>> = {},
): Expected {
  return {
    type,
    queue,
    crm_write: options.crm_write ?? true,
    company: options.company ?? null,
    contact: options.contact ?? null,
    missing: options.missing ?? [],
    flags: options.flags ?? [],
    due: options.due ?? null,
    note,
  };
}

export const NOISE_NOTE = 'Automated mailing with no person behind it: dropped before the CRM.';
export const noise = (flags: string[] = []) => expect('noise', 'none', NOISE_NOTE, { crm_write: false, flags });
