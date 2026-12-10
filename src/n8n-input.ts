// Turns what n8n hands over into an inbound event (src/model.ts).
// The n8n "Email Trigger (IMAP)" node, format "resolved", gives one item per mail:
//   { headers: { "message-id": "Message-ID: <...>", ... }, from: { value: [{ address, name }] },
//     to: { text }, subject, text, html, messageId, inReplyTo, date, attributes: { uid } }
// Header values keep their "Name: " prefix and may be folded over several lines.

import { createHash } from 'node:crypto';
import type { InboundEmail } from './model.ts';

export interface ImapItem {
  headers?: Record<string, unknown>;
  from?: { value?: Array<{ address?: string; name?: string }>; text?: string };
  to?: { text?: string };
  subject?: string;
  text?: string;
  html?: string;
  messageId?: string;
  inReplyTo?: string;
  date?: string;
}

/** Header value without its "Name: " prefix, unfolded. */
function headerValue(name: string, raw: unknown): string {
  const text = Array.isArray(raw) ? raw.map(String).join(', ') : String(raw ?? '');
  const prefix = new RegExp(`^${name.replace(/[-]/g, '[-]')}:\\s*`, 'i');
  return text.replace(prefix, '').replace(/\r?\n[ \t]+/g, ' ').trim();
}

function textOfHtml(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Problem with the item, or null when it can be read. */
export function imapProblem(v: unknown): string | null {
  if (!v || typeof v !== 'object') return 'the body must be a JSON object';
  const item = (v as { mail?: unknown }).mail;
  if (!item || typeof item !== 'object') return 'mail is missing';
  const from = (item as ImapItem).from?.value?.[0]?.address;
  return from ? null : 'mail.from has no address';
}

/**
 * The event for one mail. `attachments` are the file names n8n downloaded (it puts them in the
 * binary part of the item, which the workflow lists); `now` is used when the mail has no date.
 */
export function eventFromImap(item: ImapItem, attachments: string[] = [], now = new Date().toISOString()): InboundEmail {
  const headers: Record<string, string> = {};
  for (const [name, raw] of Object.entries(item.headers ?? {})) headers[name.toLowerCase()] = headerValue(name, raw);
  if (item.messageId) headers['message-id'] = item.messageId;
  if (item.inReplyTo) headers['in-reply-to'] = item.inReplyTo;
  const sender = item.from?.value?.[0] ?? {};
  const received = item.date && !Number.isNaN(Date.parse(item.date)) ? new Date(item.date).toISOString() : now;
  // A stable id: the same mail read twice (a retry, a mailbox resync) gets the same id.
  const key = headers['message-id'] || `${sender.address}|${item.subject}|${received}`;
  const event: InboundEmail = {
    id: `mail-${createHash('sha256').update(key).digest('hex').slice(0, 16)}`,
    channel: 'email',
    received_at: received,
    from: { name: sender.name ?? '', email: (sender.address ?? '').toLowerCase() },
    to: item.to?.text ?? '',
    subject: item.subject ?? '',
    body: (item.text ?? (item.html ? textOfHtml(item.html) : '')).replace(/\r\n/g, '\n').trim(),
    headers,
  };
  if (attachments.length) event.attachments = attachments;
  return event;
}
