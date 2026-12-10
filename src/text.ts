// Small text helpers shared by the extraction and routing steps.

/** Lower case without accents: "Lefèvre" -> "lefevre". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2019`]/g, "'").toLowerCase();
}

/** "Hugo Lefèvre" -> "hugo-lefevre". */
export function slug(text: string): string {
  return fold(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export const domainOf = (address: string) => (address.split('@')[1] ?? '').toLowerCase();
export const localPart = (address: string) => (address.split('@')[0] ?? '').toLowerCase();

export const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Email addresses written in a text, in order. */
export function emailsIn(text: string): string[] {
  return [...text.matchAll(EMAIL_RE)].map((m) => m[0].toLowerCase());
}

const GENERIC_WORDS = new Set([
  'team', 'equipe', 'department', 'recrutement', 'recruitment', 'talent', 'talents', 'assistant', 'assistante',
  'service', 'support', 'jobs', 'job', 'alertes', 'alerts', 'linkedin', 'system', 'delivery', 'mail', 'hr', 'rh',
  'direction', 'contact', 'info', 'billing', 'news', 'weekly', 'hub', 'co', 'emploi', 'careers', 'people', 'admin',
  'accueil', 'reception', 'secretariat', 'standard',
]);

const GENERIC_LOCALS = /^(jobs?|careers?|recrutement|recruitment|talents?|hr|rh|hr-dept|contact|info|hello|team|no-?reply|noreply|admin|billing|news|alerts?|events?|notifications?|mailer-daemon|postmaster|support|accueil|reception|office|bonjour|secretariat|standard)$/;

const PARTICLES = new Set(['de', 'du', 'des', 'le', 'la', 'van', 'von', 'der', 'den', 'da', 'di']);

/** "Sanne de Vries" yes; "Recrutement Sablier", "Talent Team", "Sarah" no. */
export function isPersonName(name: string): boolean {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 5) return false;
  if (words.some((w) => GENERIC_WORDS.has(fold(w)))) return false;
  const capitalised = words.filter((w) => /^\p{Lu}/u.test(w));
  return capitalised.length >= 2 && words.every((w) => /^\p{Lu}/u.test(w) || PARTICLES.has(w));
}

export const isGenericAddress = (address: string) => GENERIC_LOCALS.test(localPart(address));

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** "melanie.caron@x.example" -> "Melanie Caron"; "hugo@x.example" -> "Hugo". */
export function nameFromAddress(address: string): string {
  return localPart(address)
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Drops the closing block of an email ("Best,\nName\nTitle, Company") so that
 * the sender's own job title is not read as the role on offer.
 */
/**
 * The new part of a reply, without the quoted message below it: lines starting
 * with ">", and everything after "On … wrote:", "Le … a écrit :", an Outlook
 * header block (From/De then Sent/Envoyé/Date) or "Original Message". Our own
 * first email, with its opt-out notice, is often quoted there.
 */
export function stripQuoted(body: string): string {
  const lines = body.split('\n');
  const cut = lines.findIndex((line, i) => {
    const l = fold(line.trim());
    if (l.startsWith('>')) return true;
    if (/^(?:on .+ wrote|le .+ a ecrit)\s*:$/.test(l)) return true;
    if (/^-{2,}\s*(?:original message|message d'origine)\s*-{2,}$/.test(l)) return true;
    return /^(?:from|de)\s*:\s/.test(l) && /^(?:sent|envoye|date)\s*:\s/.test(fold((lines[i + 1] ?? '').trim()));
  });
  return (cut < 0 ? lines : lines.slice(0, cut)).join('\n').trim();
}

export function stripSignature(body: string, senderName: string | null): string {
  const paragraphs = body.trim().split(/\n\s*\n/);
  if (paragraphs.length < 2) return body.trim();
  const last = paragraphs[paragraphs.length - 1];
  const lines = last.split('\n').map((l) => l.trim()).filter(Boolean);
  const first = senderName ? firstName(senderName) : '';
  const looksSigned =
    lines.length <= 4 &&
    lines.some((l) => (first && l.startsWith(first)) || isPersonName(l.replace(/,$/, '')) || /^(best|regards|thanks|merci|cordialement|bien a vous|bonne journee|l['’]equipe|l['’]assistante)/.test(fold(l)));
  return (looksSigned ? paragraphs.slice(0, -1) : paragraphs).join('\n\n').trim();
}

/** Person names written in a text ("Mélanie Caron"), in order. */
export function personNamesIn(text: string): string[] {
  // Spaces only: a name never runs across a line break ("Fennec Pay\nBonjour").
  const re = /\p{Lu}[\p{L}'’-]+(?:[ \t]+(?:(?:de|du|le|la|van|von|der)[ \t]+)?\p{Lu}[\p{L}'’-]+)+/gu;
  return [...text.matchAll(re)].map((m) => m[0]).filter(isPersonName);
}
