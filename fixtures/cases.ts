// 100 fictional inbound events, each with its expected outcome written by hand.
// Dates: Tue 1 Dec to Sat 12 Dec 2026, Europe/Paris. Conventions for due dates
// are in docs/data-model.md. `duplicate_of` is derived in build.ts from the
// `contact` cluster, so it never has to be typed twice.

import type { EventType, InboundEmail, InboundEvent, InboundTelegram, Label, Queue } from '../src/model.ts';
import { INBOX, OPERATOR, OUTBOUND } from './world.ts';

export type Expected = Omit<Label, 'event_id' | 'duplicate_of'>;
export interface Case {
  event: InboundEvent;
  expected: Expected;
}

const at = (date: string, time: string) => `${date}T${time}:00+01:00`;
const domainOf = (address: string) => address.split('@')[1];

function email(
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

/** Reply to one of the first emails in world.ts (1-based index in OUTBOUND). */
function reply(
  id: string,
  when: string,
  from: [string, string],
  outbound: number,
  body: string,
  options: { subjectPrefix?: string; headers?: Record<string, string> } = {},
): InboundEmail {
  const first = OUTBOUND[outbound - 1];
  return email(id, when, from, `${options.subjectPrefix ?? 'Re: '}${first.subject}`, body, {
    'in-reply-to': first.message_id,
    ...options.headers,
  });
}

function bounce(id: string, when: string, outbound: number): InboundEmail {
  const first = OUTBOUND[outbound - 1];
  return email(
    id,
    when,
    ['Mail Delivery System', 'mailer-daemon@mail.example'],
    'Undelivered Mail Returned to Sender',
    `This is the mail system at host mail.example.\n\nI'm sorry to have to inform you that your message could not be delivered.\n\n<${first.email}>: host mx.${domainOf(first.email)} said: 550 5.1.1 Recipient address rejected: User unknown\n\nOriginal-Message-ID: ${first.message_id}`,
    { 'auto-submitted': 'auto-replied' },
  );
}

type LinkedInKind = 'message' | 'accepted' | 'view' | 'digest';

/** A LinkedIn notification email, as LinkedIn sends it. Nothing is read on LinkedIn itself. */
function linkedin(id: string, when: string, kind: LinkedInKind, person = '', headline = '', text = ''): InboundEmail {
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

function telegram(id: string, when: string, text: string): InboundTelegram {
  return { id, channel: 'telegram', received_at: when, text };
}

function mailing(id: string, when: string, from: [string, string], subject: string, body: string): InboundEmail {
  return email(id, when, from, subject, body, { 'list-unsubscribe': `<mailto:unsubscribe@${domainOf(from[1])}>` });
}

function expect(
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

const NOISE_NOTE = 'Automated mailing with no person behind it: dropped before the CRM.';
const noise = (flags: string[] = []) => expect('noise', 'none', NOISE_NOTE, { crm_write: false, flags });

export const CASES: Case[] = [
  // -------------------------------------------------------------------------
  // Recruiters writing by email
  // -------------------------------------------------------------------------
  {
    event: email('e001', at('2026-12-01', '09:12'), ['Camille Rousseau', 'camille.rousseau@brindle-labs.example'], 'Poste Growth Ops Manager chez Brindle Labs (full remote, Europe)', 'Bonjour,\n\nJe recrute un·e Growth Ops Manager pour Brindle Labs, en full remote depuis l’Europe, CDI, 48 à 55 k€ selon profil.\nVotre parcours m’a semblé proche de ce que nous cherchons. Seriez-vous disponible pour un échange de 20 minutes cette semaine ?\n\nCamille Rousseau\nTalent Partner, Brindle Labs'),
    expected: expect('recruiter_approach', 'act_today', 'In-house recruiter, full remote in Europe, salary above the floor, role in a target family.', { company: 'brindle-labs.example', contact: 'camille-rousseau' }),
  },
  {
    event: email('e002', at('2026-12-01', '10:05'), ['Inès Moreau', 'ines.moreau@orvane.example'], 'Responsable CRM – Lyon (sur site)', 'Bonjour,\n\nNous recrutons un·e Responsable CRM en CDI pour notre siège de Lyon, 5 jours sur site, 45 k€.\nLe poste vous intéresserait-il ?\n\nInès Moreau\nChargée de recrutement, Orvane'),
    expected: expect('recruiter_approach', 'decline', 'On site in Lyon: neither remote nor in the operator’s region.', { company: 'orvane.example', contact: 'ines-moreau', flags: ['onsite_outside_region'] }),
  },
  {
    event: email('e003', at('2026-12-01', '11:40'), ['Sanne de Vries', 'sanne@kestrel-ops.example'], 'RevOps Analyst – remote (EU)', 'Hi,\n\nWe’re hiring a RevOps Analyst at Kestrel Ops, fully remote within the EU, €50k–58k.\nWould you be open to a quick call this week?\n\nBest,\nSanne de Vries\nRecruiter, Kestrel Ops'),
    expected: expect('recruiter_approach', 'act_today', 'Remote within the EU, RevOps family, salary above the floor.', { company: 'kestrel-ops.example', contact: 'sanne-de-vries' }),
  },
  {
    event: email('e004', at('2026-12-01', '14:22'), ['Julien Marchand', 'j.marchand@talentis.example'], 'Opportunité Marketing Automation – client confidentiel', 'Bonjour,\n\nPour l’un de nos clients, une scale-up SaaS parisienne, je recherche un·e Marketing Automation Manager. Hybride, 2 jours sur site à Paris. Package selon profil.\nPouvons-nous en parler ?\n\nJulien Marchand\nConsultant, Talentis Conseil'),
    expected: expect('recruiter_approach', 'to_qualify', 'Agency recruiter, client not named: the hiring company is unknown.', { company: 'talentis.example', contact: 'julien-marchand', missing: ['hiring_company', 'salary'], flags: ['agency'] }),
  },
  {
    event: email('e005', at('2026-12-01', '16:03'), ['Megan Brooks', 'megan.brooks@pinecrest.example'], 'Lifecycle Marketing Manager (Remote – US)', 'Hi there,\n\nPinecrest Data is hiring a Lifecycle Marketing Manager. Fully remote, US-based candidates only, $95k base.\nLet me know if you’d like to talk.\n\nMegan Brooks\nTechnical Recruiter, Pinecrest Data'),
    expected: expect('recruiter_approach', 'decline', 'Remote limited to US residents.', { company: 'pinecrest.example', contact: 'megan-brooks', flags: ['outside_europe'] }),
  },
  {
    event: email('e006', at('2026-12-02', '08:55'), ['Ingrid Solberg', 'ingrid@nordlys.example'], 'GTM Engineer – remote Europe', 'Hello,\n\nNordlys Analytics is building its first GTM engineering team. The role is remote across Europe, €52k–60k, three interview steps.\nAre you open to a first conversation?\n\nIngrid Solberg\nTalent Lead, Nordlys Analytics'),
    expected: expect('recruiter_approach', 'act_today', 'Remote across Europe, GTM family.', { company: 'nordlys.example', contact: 'ingrid-solberg' }),
  },
  {
    event: email('e007', at('2026-12-02', '09:30'), ['Oliver Grant', 'oliver.grant@calderfinch.example'], 'CRM Manager – London (hybrid, 3 days)', 'Hi,\n\nWe’re looking for a CRM Manager to join Calder & Finch. £45k, hybrid with 3 days a week in our London office.\nWould this be of interest?\n\nOliver Grant\nRecruiter, Calder & Finch'),
    expected: expect('recruiter_approach', 'decline', 'Hybrid in London: not full remote and outside the operator’s region.', { company: 'calderfinch.example', contact: 'oliver-grant', flags: ['hybrid_outside_region'] }),
  },
  {
    event: email('e008', at('2026-12-02', '10:10'), ['Chloé Bernard', 'chloe.bernard@verdane.example'], 'Chargé·e Growth – Paris (hybride)', 'Bonjour,\n\nVerdane Studio recrute un·e Chargé·e Growth en CDI, à Paris 11e, avec 2 jours de télétravail par semaine. 42 à 46 k€.\nAuriez-vous un moment pour en discuter ?\n\nChloé Bernard\nTalent Acquisition, Verdane Studio'),
    expected: expect('recruiter_approach', 'act_today', 'Hybrid in Île-de-France is accepted; salary above the floor. The company is also being prospected.', { company: 'verdane.example', contact: 'chloe-bernard', flags: ['prospect_company'] }),
  },
  {
    event: email('e009', at('2026-12-02', '11:45'), ['Maxime Girard', 'maxime@quillon.example'], 'Votre profil – Quillon', 'Bonjour,\n\nJe suis le fondateur de Quillon. Nous cherchons quelqu’un pour monter notre RevOps, en full remote depuis la France. 38 k€ + BSPCE.\nÇa vous dirait d’en parler ?\n\nMaxime Girard\nCEO, Quillon'),
    expected: expect('recruiter_approach', 'decline', 'Fixed salary below the floor set in the configuration.', { company: 'quillon.example', contact: 'maxime-girard', flags: ['below_salary_floor'] }),
  },
  {
    event: email('e010', at('2026-12-02', '15:20'), ['Aoife Byrne', 'aoife.byrne@maplemoss.example'], 'Senior Growth Marketing Manager – remote (Ireland/EU)', 'Hi,\n\nMaple & Moss is hiring a Senior Growth Marketing Manager, remote from Ireland or the EU, €60k–70k.\nI’d love to tell you more.\n\nAoife Byrne\nPeople Partner, Maple & Moss'),
    expected: expect('recruiter_approach', 'to_qualify', 'Senior titles need a human call before any answer.', { company: 'maplemoss.example', contact: 'aoife-byrne', flags: ['senior_title'] }),
  },
  {
    event: email('e011', at('2026-12-02', '17:05'), ['Léa Fontaine', 'lea.fontaine@talentis.example'], 'Re: Opportunité Marketing Automation – client confidentiel', 'Bonjour,\n\nJe reviens vers vous au sujet du poste présenté par mon collègue Julien : le client est Fennec Pay. 50 k€ fixe, hybride avec 2 jours sur site à Paris.\nSeriez-vous partant·e pour un premier échange ?\n\nLéa Fontaine\nConsultante, Talentis Conseil'),
    expected: expect('recruiter_approach', 'act_today', 'Same agency, now naming the client: the opportunity from e004 is complete.', { company: 'talentis.example', contact: 'lea-fontaine', flags: ['agency', 'hiring_company:fennecpay.example', 'same_opportunity_as:e004'] }),
  },
  {
    event: email('e012', at('2026-12-03', '09:00'), ['Camille Rousseau', 'camille.rousseau@brindle-labs.example'], 'Re: Poste Growth Ops Manager chez Brindle Labs (full remote, Europe)', 'Bonjour,\n\nJe me permets de vous relancer : le poste est toujours ouvert. Seriez-vous disponible jeudi ou vendredi ?\n\nCamille', { 'in-reply-to': '<e001@brindle-labs.example>' }),
    expected: expect('recruiter_approach', 'act_today', 'Second message from the same recruiter, still waiting for an answer.', { company: 'brindle-labs.example', contact: 'camille-rousseau', flags: ['recruiter_follow_up'] }),
  },
  {
    event: email('e013', at('2026-12-03', '10:30'), ['Camille Rousseau', 'camille@brindle-labs.example'], 'Précision sur le poste Growth Ops', 'Bonjour,\n\nPetite précision : le poste est aussi ouvert aux profils RevOps.\n\nCamille Rousseau\nTalent Partner, Brindle Labs'),
    expected: expect('recruiter_approach', 'act_today', 'Same person writing from a shorter address on the same domain.', { company: 'brindle-labs.example', contact: 'camille-rousseau', flags: ['alias_address'] }),
  },
  {
    event: email('e014', at('2026-12-03', '11:15'), ['Recrutement Sablier', 'jobs@sablier.example'], 'Offre CRM & Lifecycle Manager – Sablier', 'Bonjour,\n\nVotre profil correspond à notre offre CRM & Lifecycle Manager (Paris, hybride).\nPour postuler, rendez-vous sur notre page carrières.\n\nL’équipe recrutement de Sablier'),
    expected: expect('recruiter_approach', 'to_qualify', 'Generic company address with no person behind it.', { company: 'sablier.example', missing: ['contact_name', 'salary'], flags: ['generic_sender'] }),
  },
  {
    event: email('e015', at('2026-12-03', '14:40'), ['Hugo Lefèvre', 'hugo@brindle-labs.example'], 'Échange suite à votre discussion avec Camille', 'Bonjour,\n\nCamille m’a transmis votre profil. Je suis Head of Growth chez Brindle Labs et c’est moi qui pilote ce recrutement.\nOn cale 30 minutes la semaine prochaine ?\n\nHugo Lefèvre\nHead of Growth, Brindle Labs'),
    expected: expect('recruiter_approach', 'act_today', 'Hiring manager of an open opportunity, already known from a LinkedIn notification.', { company: 'brindle-labs.example', contact: 'hugo-lefevre', flags: ['hiring_manager'] }),
  },
  {
    event: email('e016', at('2026-12-04', '09:20'), ['Priya Shah', 'priya.shah@halden-rec.example'], 'Marketing Ops role – fully remote (UK)', 'Hi,\n\nMy client, a London scale-up, is hiring a Marketing Ops Manager. Fully remote, but candidates must already have the right to work in the UK. £50k.\nInterested?\n\nPriya Shah\nConsultant, Halden Recruitment'),
    expected: expect('recruiter_approach', 'decline', 'Requires an existing right to work in the UK.', { company: 'halden-rec.example', contact: 'priya-shah', flags: ['agency', 'uk_right_to_work'] }),
  },
  {
    event: email('e017', at('2026-12-04', '10:00'), ['Nadia Benali', 'nadia.benali@corvid.example'], 'Responsable Sales Ops – Lille (sur site 4 j/5)', 'Bonjour,\n\nCorvid Logistics recrute un·e Responsable Sales Ops à Lille, 4 jours sur 5 sur site, 47 k€.\nÊtes-vous ouvert·e à un échange ?\n\nNadia Benali\nRecrutement, Corvid Logistics'),
    expected: expect('recruiter_approach', 'decline', 'Mostly on site in Lille, outside the operator’s region.', { company: 'corvid.example', contact: 'nadia-benali', flags: ['onsite_outside_region'] }),
  },
  {
    event: email('e018', at('2026-12-04', '11:30'), ['Sanne de Vries', 'sanne@kestrel-ops.example'], 'Re: RevOps Analyst – remote (EU)', 'Hi again,\n\nJust following up on my note from Tuesday. Still keen to chat?\n\nSanne', { 'in-reply-to': '<e003@kestrel-ops.example>' }),
    expected: expect('recruiter_approach', 'act_today', 'Follow-up from the same recruiter.', { company: 'kestrel-ops.example', contact: 'sanne-de-vries', flags: ['recruiter_follow_up'] }),
  },
  {
    event: email('e019', at('2026-12-04', '13:00'), ['Lucas Moreau', 'lucas.moreau@verdane.example'], 'Product Ops – Paris (hybride)', 'Bonjour,\n\nNous ouvrons un poste de Product Ops chez Verdane Studio : CDI, Paris, 3 jours sur site, 45 k€.\nVotre profil m’intéresse, êtes-vous disponible pour en parler ?\n\nLucas Moreau\nCOO, Verdane Studio'),
    expected: expect('recruiter_approach', 'act_today', 'Second contact at a known company; hybrid in Île-de-France.', { company: 'verdane.example', contact: 'lucas-moreau' }),
  },
  {
    event: email('e020', at('2026-12-07', '09:40'), ['Ingrid Solberg', 'ingrid.solberg@nordlys.example'], 'Next steps – GTM Engineer', 'Hi,\n\nThanks for your interest! You can book the first interview here: https://calendar.nordlys.example/gtm\n\nIngrid Solberg\nTalent Lead, Nordlys Analytics'),
    expected: expect('recruiter_approach', 'act_today', 'Same recruiter from another address on the same domain: book the interview.', { company: 'nordlys.example', contact: 'ingrid-solberg', flags: ['alias_address', 'interview_scheduling'] }),
  },
  {
    event: email('e021', at('2026-12-07', '15:00'), ['Talent Team', 'talent@quillon.example'], 'Suite à votre candidature', 'Bonjour,\n\nNous avons bien reçu votre candidature et revenons vers vous sous 10 jours.\n\nL’équipe Talent de Quillon', { 'auto-submitted': 'auto-generated' }),
    expected: expect('application_ack', 'follow_up', 'Automatic acknowledgement: check again after the 10 days it announces.', { company: 'quillon.example', flags: ['application_ack'], due: '2026-12-17' }),
  },
  {
    event: email('e022', at('2026-12-08', '09:10'), ['Julien Marchand', 'j.marchand@talentis.example'], 'Point sur le poste Marketing Automation', 'Bonjour,\n\nBonne nouvelle : Fennec Pay souhaite vous rencontrer mardi 15/12 à 14 h. Pouvez-vous me confirmer ce créneau ?\n\nJulien Marchand\nConsultant, Talentis Conseil'),
    expected: expect('recruiter_approach', 'act_today', 'Interview slot to confirm.', { company: 'talentis.example', contact: 'julien-marchand', flags: ['agency', 'hiring_company:fennecpay.example', 'interview_invite'] }),
  },

  // -------------------------------------------------------------------------
  // LinkedIn notification emails (LinkedIn itself is never read or automated)
  // -------------------------------------------------------------------------
  {
    event: linkedin('e023', at('2026-12-01', '12:00'), 'message', 'Camille Rousseau', 'Talent Partner chez Brindle Labs', 'Bonjour, je vous ai écrit par email au sujet d’un poste de Growth Ops en full remote. Bonne journée !'),
    expected: expect('linkedin_message', 'act_today', 'Same recruiter as e001, matched by name and company.', { company: 'brindle-labs.example', contact: 'camille-rousseau', flags: ['linkedin'] }),
  },
  {
    event: linkedin('e024', at('2026-12-02', '13:00'), 'message', 'Marion Petitjean', 'Talent Acquisition Manager chez Amberlane', 'Bonjour, nous ouvrons un poste de Growth Marketing Manager en full remote (Belgique ou France). Seriez-vous intéressé·e ?'),
    expected: expect('linkedin_message', 'act_today', 'New recruiter at a company already in prospecting; the answer goes through LinkedIn, by hand.', { company: 'amberlane.example', contact: 'marion-petitjean', missing: ['email'], flags: ['linkedin', 'prospect_company'] }),
  },
  {
    event: linkedin('e025', at('2026-12-02', '18:00'), 'accepted', 'Hugo Lefèvre', 'Head of Growth chez Brindle Labs'),
    expected: expect('linkedin_invite_accepted', 'follow_up', 'Invitation accepted: write a first message by hand within two business days.', { company: 'brindle-labs.example', contact: 'hugo-lefevre', missing: ['email'], flags: ['linkedin'], due: '2026-12-04' }),
  },
  {
    event: linkedin('e026', at('2026-12-03', '08:00'), 'view', '', '', 'Un recruteur de Kestrel Ops a consulté votre profil.'),
    expected: expect('linkedin_profile_view', 'none', 'Profile view: no person, no action.', { crm_write: false, flags: ['linkedin'] }),
  },
  {
    event: linkedin('e027', at('2026-12-03', '16:30'), 'accepted', 'Ben Carter', 'Growth Lead at Kestrel Ops'),
    expected: expect('linkedin_invite_accepted', 'follow_up', 'A prospect already emailed (J0) accepted the invitation.', { company: 'kestrel-ops.example', contact: 'ben-carter', flags: ['linkedin', 'known_prospect'], due: '2026-12-07' }),
  },
  {
    event: linkedin('e028', at('2026-12-04', '09:00'), 'message', 'Sanne de Vries', 'Recruiter at Kestrel Ops', 'Hi! I sent you an email about the RevOps Analyst role, let me know what you think.'),
    expected: expect('linkedin_message', 'act_today', 'Same recruiter as e003.', { company: 'kestrel-ops.example', contact: 'sanne-de-vries', flags: ['linkedin'] }),
  },
  { event: linkedin('e029', at('2026-12-04', '12:00'), 'digest'), expected: noise(['linkedin']) },
  {
    event: linkedin('e030', at('2026-12-07', '10:00'), 'message', 'Marion Petitjean', 'Talent Acquisition Manager chez Amberlane', 'Je me permets de vous relancer : le poste reste ouvert jusqu’au 18/12.'),
    expected: expect('linkedin_message', 'act_today', 'Follow-up from the same recruiter.', { company: 'amberlane.example', contact: 'marion-petitjean', missing: ['email'], flags: ['linkedin', 'recruiter_follow_up'] }),
  },
  {
    event: linkedin('e031', at('2026-12-07', '17:00'), 'accepted', 'Victor Lambert', 'Growth Manager chez Amberlane'),
    expected: expect('linkedin_invite_accepted', 'follow_up', 'Invitation accepted: write a first message by hand within two business days.', { company: 'amberlane.example', contact: 'victor-lambert', missing: ['email'], flags: ['linkedin'], due: '2026-12-09' }),
  },
  {
    event: linkedin('e032', at('2026-12-08', '08:30'), 'view', '', '', '3 personnes ont consulté votre profil cette semaine.'),
    expected: expect('linkedin_profile_view', 'none', 'Profile views: no person, no action.', { crm_write: false, flags: ['linkedin'] }),
  },
  {
    event: linkedin('e033', at('2026-12-08', '11:00'), 'message', 'Paul Mercier', 'Sales Director chez Juniper & Co', 'Merci pour votre email, je préfère échanger ici. Vous auriez 20 minutes jeudi ?'),
    expected: expect('linkedin_message', 'act_today', 'A prospect answered on LinkedIn: the email sequence stops too.', { company: 'juniperco.example', contact: 'paul-mercier', flags: ['linkedin', 'known_prospect', 'stop_sequence'] }),
  },
  { event: linkedin('e034', at('2026-12-09', '09:15'), 'digest'), expected: noise(['linkedin']) },
  {
    event: linkedin('e035', at('2026-12-09', '10:00'), 'message', 'Megan Brooks', 'Technical Recruiter at Pinecrest Data', 'Following up on my email about the Lifecycle role (US remote). Any interest?'),
    expected: expect('linkedin_message', 'decline', 'Same US-only role as e005.', { company: 'pinecrest.example', contact: 'megan-brooks', flags: ['linkedin', 'outside_europe'] }),
  },
  {
    event: linkedin('e036', at('2026-12-09', '14:00'), 'accepted', 'Rémi Fabre', 'Recruteur chez Juniper & Co'),
    expected: expect('linkedin_invite_accepted', 'follow_up', 'Invitation accepted: write a first message by hand within two business days.', { company: 'juniperco.example', contact: 'remi-fabre', missing: ['email'], flags: ['linkedin'], due: '2026-12-11' }),
  },
  {
    event: linkedin('e037', at('2026-12-10', '09:00'), 'message', 'Inès Moreau', 'Chargée de recrutement chez Orvane', 'Bonjour, le poste à Lyon peut finalement s’ouvrir à 2 jours de télétravail par semaine. Toujours pas d’intérêt ?'),
    expected: expect('linkedin_message', 'decline', 'Still mostly on site in Lyon.', { company: 'orvane.example', contact: 'ines-moreau', flags: ['linkedin', 'hybrid_outside_region'] }),
  },
  {
    event: linkedin('e038', at('2026-12-10', '10:00'), 'message', 'Ingrid Solberg', 'Talent Lead at Nordlys Analytics', 'Could you send me your CV in English before Monday? Thanks!'),
    expected: expect('linkedin_message', 'act_today', 'Request with a deadline in an active process.', { company: 'nordlys.example', contact: 'ingrid-solberg', flags: ['linkedin'] }),
  },
  { event: linkedin('e039', at('2026-12-11', '08:00'), 'digest'), expected: noise(['linkedin']) },
  {
    event: linkedin('e040', at('2026-12-11', '15:00'), 'message', 'Chloé Bernard', 'Talent Acquisition chez Verdane Studio', 'Bonjour, avez-vous bien reçu mon email de la semaine dernière ?'),
    expected: expect('linkedin_message', 'act_today', 'Unanswered recruiter writing again.', { company: 'verdane.example', contact: 'chloe-bernard', flags: ['linkedin', 'recruiter_follow_up'] }),
  },

  // -------------------------------------------------------------------------
  // Replies to prospecting emails (see OUTBOUND in world.ts)
  // -------------------------------------------------------------------------
  {
    event: reply('e041', at('2026-12-01', '09:30'), ['Thomas Petit', 'thomas.petit@seraph.example'], 1, 'Bonjour,\n\nMerci pour votre message, le sujet m’intéresse. Appelons-nous mardi prochain ?\n\nThomas Petit\nCMO, Seraph Systems'),
    expected: expect('prospect_reply_positive', 'act_today', 'Positive reply: stop the sequence and answer.', { company: 'seraph.example', contact: 'thomas-petit', flags: ['stop_sequence'] }),
  },
  {
    event: reply('e042', at('2026-12-01', '13:00'), ['Nora Vidal', 'nora.vidal@tidewell.example'], 2, 'Hi,\n\nThanks for reaching out. This is not a priority before Q2. Feel free to reach out again in March.\n\nNora'),
    expected: expect('prospect_reply_not_now', 'follow_up', 'Not now: pause, come back in March.', { company: 'tidewell.example', contact: 'nora-vidal', flags: ['stop_sequence'], due: '2027-03-01' }),
  },
  {
    event: reply('e043', at('2026-12-02', '09:00'), ['Sofiane Haddad', 'sofiane@fennecpay.example'], 3, 'Bonjour,\n\nCe n’est pas mon sujet. Voyez plutôt avec Mélanie Caron, notre Head of Growth : melanie.caron@fennecpay.example\n\nSofiane'),
    expected: expect('prospect_reply_referral', 'act_today', 'Referral: stop this sequence and write to the person named.', { company: 'fennecpay.example', contact: 'sofiane-haddad', flags: ['stop_sequence', 'referral:melanie-caron'] }),
  },
  {
    event: reply('e044', at('2026-12-02', '10:00'), ['Elise Janssens', 'elise.janssens@amberlane.example'], 4, 'Bonjour,\n\nJe suis absente jusqu’au 15 décembre inclus, avec un accès limité à mes emails.\n\nElise Janssens', { subjectPrefix: 'Réponse automatique : ', headers: { 'auto-submitted': 'auto-replied' } }),
    expected: expect('auto_reply_ooo', 'follow_up', 'Out of office until 15 Dec: the next step moves to the next business day after it.', { company: 'amberlane.example', contact: 'elise-janssens', flags: ['shift_sequence'], due: '2026-12-16' }),
  },
  {
    event: reply('e045', at('2026-12-02', '11:00'), ['Laura Chevalier', 'laura.chevalier@sablier.example'], 6, 'Bonjour,\n\nMerci de ne plus me contacter.\n\nLaura Chevalier'),
    expected: expect('prospect_unsubscribe', 'none', 'Opt-out: stop, add to the suppression list, no reply.', { company: 'sablier.example', contact: 'laura-chevalier', flags: ['stop_sequence', 'suppress'] }),
  },
  {
    event: bounce('e046', at('2026-12-03', '15:00'), 13),
    expected: expect('bounce', 'to_qualify', 'Hard bounce: the address is wrong, another way to reach her is needed.', { company: 'seraph.example', contact: 'agathe-simon', missing: ['valid_email'], flags: ['invalid_email', 'stop_sequence'] }),
  },
  {
    event: reply('e047', at('2026-12-03', '08:30'), ['Marc Dubois', 'marc.dubois@corvid.example'], 7, 'Bonjour,\n\nIntéressant. Pouvez-vous m’envoyer une proposition chiffrée ?\n\nMarc Dubois\nCEO, Corvid Logistics'),
    expected: expect('prospect_reply_positive', 'act_today', 'Positive reply asking for a quote.', { company: 'corvid.example', contact: 'marc-dubois', flags: ['stop_sequence'] }),
  },
  {
    event: reply('e048', at('2026-12-03', '12:00'), ['Clara Nguyen', 'clara.nguyen@verdane.example'], 8, 'Bonjour,\n\nMerci, mais nous venons de recruter quelqu’un sur ce sujet.\n\nClara'),
    expected: expect('prospect_reply_negative', 'none', 'Clear no: close the opportunity.', { company: 'verdane.example', contact: 'clara-nguyen', flags: ['stop_sequence', 'closed_lost'] }),
  },
  {
    event: reply('e049', at('2026-12-03', '16:00'), ['Yann Le Goff', 'yann.legoff@quillon.example'], 9, 'Bonjour,\n\nJe suis en congé jusqu’au 8/12 inclus. Pour toute urgence : contact@quillon.example\n\nYann Le Goff', { subjectPrefix: 'Absence : ', headers: { 'auto-submitted': 'auto-replied' } }),
    expected: expect('auto_reply_ooo', 'follow_up', 'Out of office until 8 Dec: the next step moves to the next business day after it.', { company: 'quillon.example', contact: 'yann-le-goff', flags: ['shift_sequence'], due: '2026-12-09' }),
  },
  {
    event: reply('e050', at('2026-12-04', '09:00'), ['Emma Laurent', 'emma.laurent@brindle-labs.example'], 10, 'Bonjour,\n\nJe transfère à Hugo Lefèvre, qui gère la croissance chez nous (hugo@brindle-labs.example).\n\nEmma Laurent\nCOO, Brindle Labs'),
    expected: expect('prospect_reply_referral', 'act_today', 'Referral to a person already known from the recruiting side.', { company: 'brindle-labs.example', contact: 'emma-laurent', flags: ['stop_sequence', 'referral:hugo-lefevre'] }),
  },
  {
    event: bounce('e051', at('2026-12-04', '11:00'), 14),
    expected: expect('bounce', 'to_qualify', 'Hard bounce: the address is wrong, another way to reach her is needed.', { company: 'tidewell.example', contact: 'helene-roux', missing: ['valid_email'], flags: ['invalid_email', 'stop_sequence'] }),
  },
  {
    event: reply('e052', at('2026-12-04', '14:00'), ['Zoé Martin', 'zoe.martin@juniperco.example'], 12, 'Bonjour,\n\nVolontiers, mais en janvier : relancez-moi après le 6.\n\nZoé'),
    expected: expect('prospect_reply_not_now', 'follow_up', 'Not now: come back after 6 January.', { company: 'juniperco.example', contact: 'zoe-martin', flags: ['stop_sequence'], due: '2027-01-07' }),
  },
  {
    event: reply('e053', at('2026-12-07', '09:00'), ['Ben Carter', 'ben.carter@kestrel-ops.example'], 11, 'Hi,\n\nHappy to chat. How about Tuesday 4pm CET?\n\nBen'),
    expected: expect('prospect_reply_positive', 'act_today', 'Positive reply with a proposed slot.', { company: 'kestrel-ops.example', contact: 'ben-carter', flags: ['stop_sequence'] }),
  },
  {
    event: email('e054', at('2026-12-07', '10:30'), ['Thomas Petit', 'thomas.petit@seraph.example'], 'Re: Re: Une question sur la croissance de Seraph Systems', 'Mardi 14 h, c’est bon pour moi. Je vous envoie une invitation.\n\nThomas', { 'in-reply-to': '<op-reply-001@ops.example>' }),
    expected: expect('prospect_reply_positive', 'act_today', 'Meeting confirmed in an ongoing conversation: accept the invitation.', { company: 'seraph.example', contact: 'thomas-petit', flags: ['meeting'] }),
  },
  {
    event: reply('e055', at('2026-12-08', '09:00'), ['Gaspard Leroy', 'gaspard.leroy@sablier.example'], 15, 'STOP'),
    expected: expect('prospect_unsubscribe', 'none', 'Opt-out in one word.', { company: 'sablier.example', contact: 'gaspard-leroy', flags: ['stop_sequence', 'suppress'] }),
  },
  {
    event: email('e056', at('2026-12-08', '11:00'), ['Sofiane Haddad', 'sofiane@fennecpay.example'], 'Mélanie Caron', 'Bonjour,\n\nJe vous mets en copie de Mélanie, elle attend votre message.\n\nSofiane', { cc: 'melanie.caron@fennecpay.example' }),
    expected: expect('prospect_reply_referral', 'act_today', 'Second nudge about the same referral.', { company: 'fennecpay.example', contact: 'sofiane-haddad', flags: ['referral:melanie-caron'] }),
  },
  {
    event: reply('e057', at('2026-12-08', '15:00'), ['Assistante de direction', 'assistant.direction@seraph.example'], 1, 'Bonjour,\n\nM. Petit est en déplacement cette semaine, je lui transmets votre message.\n\nL’assistante de direction, Seraph Systems'),
    expected: expect('third_party_reply', 'to_qualify', 'Someone else answered for the prospect: a human decides.', { company: 'seraph.example', missing: ['contact_name'], flags: ['third_party_reply'] }),
  },
  {
    event: email('e058', at('2026-12-09', '09:00'), ['Marc Dubois', 'marc.dubois@corvid.example'], 'Re: Proposition', 'Merci pour la proposition, je la regarde et reviens vers vous la semaine prochaine.\n\nMarc', { 'in-reply-to': '<op-reply-002@ops.example>' }),
    expected: expect('prospect_reply_not_now', 'follow_up', 'Reviewing the proposal: follow up next week.', { company: 'corvid.example', contact: 'marc-dubois', flags: ['in_conversation'], due: '2026-12-14' }),
  },
  {
    event: reply('e059', at('2026-12-09', '13:00'), ['Nora Vidal', 'nora.vidal@tidewell.example'], 2, 'Hi again,\n\nA colleague suggested we talk sooner after all. Are you free next week?\n\nNora'),
    expected: expect('prospect_reply_positive', 'act_today', 'A paused prospect comes back earlier than planned.', { company: 'tidewell.example', contact: 'nora-vidal', flags: ['reopened'] }),
  },
  {
    event: reply('e060', at('2026-12-10', '10:00'), ['Laura Chevalier', 'laura.chevalier@sablier.example'], 6, 'Bonjour,\n\nFinalement, pourriez-vous m’envoyer votre présentation ?\n\nLaura'),
    expected: expect('prospect_reply_positive', 'act_today', 'She opted out, then wrote first: answer her, but never put her back in a sequence.', { company: 'sablier.example', contact: 'laura-chevalier', flags: ['opted_out_contact_wrote_back'] }),
  },

  // -------------------------------------------------------------------------
  // Quick entries typed in the Telegram bot
  // -------------------------------------------------------------------------
  {
    event: telegram('e061', at('2026-12-01', '19:00'), '/contact Romain Faure, Head of Marketing @ Tidewell (tidewell.example) — rencontré au meetup Growth, veut un audit'),
    expected: expect('quick_entry', 'act_today', 'Met in person and asked for an audit: answer quickly.', { company: 'tidewell.example', contact: 'romain-faure', missing: ['email'] }),
  },
  {
    event: telegram('e062', at('2026-12-02', '20:00'), '/contact Jonas Weber, COO @ Hartwell GmbH (hartwell.example), Berlin — prospect à contacter'),
    expected: expect('quick_entry', 'follow_up', 'Prospect in Germany: no cold email, LinkedIn steps only.', { company: 'hartwell.example', contact: 'jonas-weber', missing: ['email'], flags: ['no_cold_email_country', 'linkedin_only'], due: '2026-12-03' }),
  },
  {
    event: telegram('e063', at('2026-12-03', '18:30'), '/contact Katharina Huber, Head of Marketing @ Lumio Health, Wien — prospect'),
    expected: expect('quick_entry', 'follow_up', 'Prospect in Austria: no cold email; company found by name.', { company: 'lumio-health.example', contact: 'katharina-huber', missing: ['email'], flags: ['no_cold_email_country', 'linkedin_only'], due: '2026-12-04' }),
  },
  {
    event: telegram('e064', at('2026-12-03', '19:00'), '/contact Sarah'),
    expected: expect('quick_entry', 'to_qualify', 'Only a first name.', { crm_write: false, missing: ['last_name', 'company'] }),
  },
  {
    event: telegram('e065', at('2026-12-04', '08:00'), '/contact Mélanie Caron, Head of Growth @ Fennec Pay — recommandée par Sofiane'),
    expected: expect('quick_entry', 'act_today', 'Referred contact; her address came with the referral in e043.', { company: 'fennecpay.example', contact: 'melanie-caron', flags: ['referral'] }),
  },
  {
    event: telegram('e066', at('2026-12-01', '20:30'), '/contact Ben Carter @ Kestrel Ops — invitation LinkedIn envoyée'),
    expected: expect('quick_entry', 'follow_up', 'Invitation sent: check after three business days.', { company: 'kestrel-ops.example', contact: 'ben-carter', flags: ['linkedin_invite_sent', 'known_prospect'], due: '2026-12-04' }),
  },
  {
    event: telegram('e067', at('2026-12-05', '12:00'), '/contact Camille Rousseau @ Brindle Labs — appel fait, elle me recontacte lundi pour l’entretien RH'),
    expected: expect('quick_entry', 'follow_up', 'Call done; check on Monday that the interview is set.', { company: 'brindle-labs.example', contact: 'camille-rousseau', flags: ['interview'], due: '2026-12-07' }),
  },
  {
    event: telegram('e068', at('2026-12-05', '18:00'), '/contact Arthur Blanc, CTO @ Seraph Systems — vu sur un salon'),
    expected: expect('quick_entry', 'follow_up', 'New contact at a known company, entered on a Saturday: next business day.', { company: 'seraph.example', contact: 'arthur-blanc', missing: ['email'], due: '2026-12-07' }),
  },
  {
    event: telegram('e069', at('2026-12-06', '10:00'), '/contact Nina Kowalski, Growth Lead @ Pixelforge (pixelforge.example), Kraków — invitation LinkedIn envoyée'),
    expected: expect('quick_entry', 'follow_up', 'Invitation sent: check after three business days.', { company: 'pixelforge.example', contact: 'nina-kowalski', missing: ['email'], flags: ['linkedin_invite_sent'], due: '2026-12-09' }),
  },
  {
    event: telegram('e070', at('2026-12-09', '11:00'), '/contact Nina Kowalski @ Pixelforge — a accepté, message envoyé'),
    expected: expect('quick_entry', 'follow_up', 'First LinkedIn message sent: next step at J+4, moved off the weekend.', { company: 'pixelforge.example', contact: 'nina-kowalski', missing: ['email'], flags: ['linkedin_message_sent'], due: '2026-12-14' }),
  },
  {
    event: telegram('e071', at('2026-12-08', '09:00'), '/contact Brindle Labs — relancer Emma la semaine prochaine'),
    expected: expect('quick_entry', 'follow_up', 'Company plus first name: matches the prospect already emailed there.', { company: 'brindle-labs.example', contact: 'emma-laurent', due: '2026-12-14' }),
  },
  {
    event: telegram('e072', at('2026-12-08', '20:00'), '/contact Hugo Lefèvre — entretien jeudi 10/12 à 11 h'),
    expected: expect('quick_entry', 'follow_up', 'Interview date to track.', { company: 'brindle-labs.example', contact: 'hugo-lefevre', flags: ['interview'], due: '2026-12-10' }),
  },
  {
    event: telegram('e073', at('2026-12-09', '19:00'), '/contact Paul Mercier @ Juniper — call jeudi, envoyer la proposition après'),
    expected: expect('quick_entry', 'follow_up', 'Call on Thursday, then a proposal.', { company: 'juniperco.example', contact: 'paul-mercier', flags: ['meeting'], due: '2026-12-10' }),
  },
  {
    event: telegram('e074', at('2026-12-10', '08:00'), '/contact Léo, recruteur, cabinet ? — m’a appelé pour un poste RevOps'),
    expected: expect('quick_entry', 'to_qualify', 'Caller with no surname and no firm.', { crm_write: false, missing: ['last_name', 'company'] }),
  },
  {
    event: telegram('e075', at('2026-12-10', '12:00'), '/contact Aoife Byrne @ Maple & Moss — poste finalement ouvert à un profil non senior'),
    expected: expect('quick_entry', 'act_today', 'The blocking reason (senior title) is gone: answer her.', { company: 'maplemoss.example', contact: 'aoife-byrne', flags: ['requalified'] }),
  },
  {
    event: telegram('e076', at('2026-12-10', '18:00'), '/contact Ana Silva, CMO @ Marés Digital, Lisboa — prospect, a téléchargé mon audit'),
    expected: expect('quick_entry', 'follow_up', 'New prospect: next business day.', { company: 'mares.example', contact: 'ana-silva', missing: ['email'], due: '2026-12-11' }),
  },
  {
    event: telegram('e077', at('2026-12-11', '09:00'), '/contact ana.silva@mares.example'),
    expected: expect('quick_entry', 'none', 'Adds the email of a known contact; no new action.', { company: 'mares.example', contact: 'ana-silva', flags: ['enrichment_only'] }),
  },
  {
    event: telegram('e078', at('2026-12-11', '10:00'), '/contact Jonas Weber — a accepté l’invitation LinkedIn'),
    expected: expect('quick_entry', 'follow_up', 'Invitation accepted: first LinkedIn message within two business days.', { company: 'hartwell.example', contact: 'jonas-weber', missing: ['email'], flags: ['linkedin_invite_accepted', 'no_cold_email_country', 'linkedin_only'], due: '2026-12-15' }),
  },
  {
    event: telegram('e079', at('2026-12-11', '18:00'), '/contact Thomas Petit — RDV fait, il veut une démo en février'),
    expected: expect('quick_entry', 'follow_up', 'Demo wanted in February: first business day of the month.', { company: 'seraph.example', contact: 'thomas-petit', flags: ['meeting'], due: '2027-02-01' }),
  },
  {
    event: telegram('e080', at('2026-12-12', '11:00'), '/contact Marion Petitjean @ Amberlane — marion.petitjean@amberlane.example'),
    expected: expect('quick_entry', 'none', 'Adds the email of a known contact; no new action.', { company: 'amberlane.example', contact: 'marion-petitjean', flags: ['enrichment_only'] }),
  },

  // -------------------------------------------------------------------------
  // Mailings with no person behind them
  // -------------------------------------------------------------------------
  { event: mailing('e081', at('2026-12-01', '07:00'), ['Alertes emploi', 'alerts@jobboard.example'], '12 nouvelles offres Growth Marketing', 'Voici les nouvelles offres correspondant à votre alerte « Growth Marketing ».'), expected: noise() },
  { event: mailing('e082', at('2026-12-02', '07:00'), ['Alertes emploi', 'alerts@jobboard.example'], '9 nouvelles offres RevOps', 'Voici les nouvelles offres correspondant à votre alerte « RevOps ».'), expected: noise() },
  { event: mailing('e083', at('2026-12-03', '07:30'), ['SaaS Weekly', 'news@saas-weekly.example'], 'SaaS Weekly #212 : la tarification à l’usage', 'Au sommaire cette semaine : tarification à l’usage, trois études de cas.'), expected: noise() },
  { event: mailing('e084', at('2026-12-04', '07:00'), ['Alertes emploi', 'alerts@jobboard.example'], '15 nouvelles offres CRM', 'Voici les nouvelles offres correspondant à votre alerte « CRM ».'), expected: noise() },
  { event: email('e085', at('2026-12-05', '08:00'), ['Hosting Co', 'billing@hosting.example'], 'Votre facture de décembre', 'Votre facture est disponible dans votre espace client.', { 'auto-submitted': 'auto-generated' }), expected: noise() },
  { event: mailing('e086', at('2026-12-07', '07:00'), ['Alertes emploi', 'alerts@jobboard.example'], '7 nouvelles offres Growth Marketing', 'Voici les nouvelles offres correspondant à votre alerte « Growth Marketing ».'), expected: noise() },
  { event: mailing('e087', at('2026-12-08', '07:30'), ['SaaS Weekly', 'news@saas-weekly.example'], 'SaaS Weekly #213 : le coût par lead', 'Au sommaire cette semaine : mesurer le coût par lead sans se tromper.'), expected: noise() },
  { event: mailing('e088', at('2026-12-09', '07:00'), ['Alertes emploi', 'alerts@jobboard.example'], '11 nouvelles offres RevOps', 'Voici les nouvelles offres correspondant à votre alerte « RevOps ».'), expected: noise() },
  { event: mailing('e089', at('2026-12-10', '06:45'), ['Webinar Hub', 'events@webinar.example'], 'Confirmation : « Mesurer son pipeline » jeudi 17/12', 'Votre inscription est confirmée. Le lien vous sera envoyé le jour même.'), expected: noise() },
  { event: mailing('e090', at('2026-12-11', '07:00'), ['Alertes emploi', 'alerts@jobboard.example'], '6 nouvelles offres CRM', 'Voici les nouvelles offres correspondant à votre alerte « CRM ».'), expected: noise() },

  // -------------------------------------------------------------------------
  // Harder cases
  // -------------------------------------------------------------------------
  {
    event: email('e091', at('2026-12-02', '12:30'), [OPERATOR.name, OPERATOR.email], 'TR: Opportunité CRM Manager', '-------- Message transféré --------\nDe : Chloé Bernard <chloe.bernard@verdane.example>\nDate : mer. 2 déc. 2026 à 12:10\nObjet : Opportunité CRM Manager\n\nBonjour,\n\nEn complément du poste Growth, nous ouvrons aussi un poste de CRM Manager (Paris, hybride, 45 k€). Lequel vous intéresse le plus ?\n\nChloé Bernard\nTalent Acquisition, Verdane Studio'),
    expected: expect('recruiter_approach', 'act_today', 'Forwarded by the operator: the real sender is inside the body.', { company: 'verdane.example', contact: 'chloe-bernard', flags: ['forwarded', 'prospect_company'] }),
  },
  {
    event: email('e092', at('2026-12-03', '13:00'), [OPERATOR.name, OPERATOR.email], 'Fwd: GTM Engineer – remote Europe', '---------- Forwarded message ---------\nFrom: Ingrid Solberg <ingrid@nordlys.example>\nDate: Wed, Dec 2, 2026 at 8:55 AM\nSubject: GTM Engineer – remote Europe\n\nHello,\n\nNordlys Analytics is building its first GTM engineering team. The role is remote across Europe, €52k–60k, three interview steps.\nAre you open to a first conversation?\n\nIngrid Solberg\nTalent Lead, Nordlys Analytics'),
    expected: expect('recruiter_approach', 'none', 'Manual forward of a message already received as e006: nothing new.', { crm_write: false, company: 'nordlys.example', contact: 'ingrid-solberg', flags: ['forwarded', 'same_message_as:e006'] }),
  },
  {
    event: email('e093', at('2026-12-04', '16:00'), ['Fabien Roche', 'fabien.roche@quillon.example'], 'Fiche de poste', '', {}, ['fiche-de-poste.pdf']),
    expected: expect('recruiter_approach', 'to_qualify', 'Empty body with an attachment: the chain does not open attachments.', { company: 'quillon.example', contact: 'fabien-roche', missing: ['role', 'location', 'salary'], flags: ['attachment_only', 'company_known_full_remote', 'company_previously_declined', 'prospect_company'] }),
  },
  {
    event: email('e094', at('2026-12-07', '11:00'), ['Ravi Patel', 'ravi.patel@halden-rec.example'], 'Revenue Operations Specialist – remote (EMEA)', 'Hi,\n\nI’m recruiting a Revenue Operations Specialist for Pixelforge. Fully remote across EMEA, £48k.\nWould you like the full brief?\n\nRavi Patel\nConsultant, Halden Recruitment'),
    expected: expect('recruiter_approach', 'act_today', 'Remote across EMEA is accepted; salary in pounds, above the floor.', { company: 'halden-rec.example', contact: 'ravi-patel', flags: ['agency', 'gbp_salary', 'hiring_company:pixelforge.example'] }),
  },
  {
    event: email('e095', at('2026-12-07', '10:00'), ['Camille Rousseau', 'camille.rousseau@brindle.example'], 'Entretien RH confirmé', 'Bonjour,\n\nNous devenons Brindle : voici ma nouvelle adresse. Je vous confirme l’entretien RH du lundi 14 décembre à 10 h. Merci de me confirmer votre présence.\n\nCamille Rousseau\nTalent Partner, Brindle (ex-Brindle Labs)'),
    expected: expect('recruiter_approach', 'act_today', 'Same person after a rebrand: new domain, same company. Interview slot to confirm.', { company: 'brindle-labs.example', contact: 'camille-rousseau', flags: ['domain_alias', 'interview_invite'] }),
  },
  {
    event: email('e096', at('2026-12-08', '14:00'), ['Mathis Lopez', 'mathis.lopez@juniperco.example'], 'Poste Growth Ops chez Juniper & Co', 'Bonjour,\n\nNous recrutons un·e Growth Ops en CDI, 45 k€, démarrage en janvier. Seriez-vous intéressé·e ?\n\nMathis Lopez\nHead of Ops, Juniper & Co'),
    expected: expect('recruiter_approach', 'to_qualify', 'No location in the message; the company is known as full remote, but that does not prove the role is.', { company: 'juniperco.example', contact: 'mathis-lopez', missing: ['location'], flags: ['company_known_full_remote', 'prospect_company'] }),
  },
  {
    event: email('e097', at('2026-12-09', '11:00'), ['Julie Masson', 'julie.masson@seraph.example'], 'Poste RevOps Manager chez Seraph', 'Bonjour,\n\nThomas m’a parlé de vous. Nous ouvrons un poste de RevOps Manager en full remote depuis la France, 50 k€. Seriez-vous intéressé·e ?\n\nJulie Masson\nHead of RevOps, Seraph Systems'),
    expected: expect('recruiter_approach', 'act_today', 'Job offer from a company already in prospecting: one company record, two opportunities.', { company: 'seraph.example', contact: 'julie-masson', flags: ['prospect_company'] }),
  },
  {
    event: { ...reply('e098', at('2026-12-10', '15:00'), ['Thomas Petit', 'thomas.petit@seraph.example'], 1, 'Bonjour,\n\nMerci pour votre message, le sujet m’intéresse. Appelons-nous mardi prochain ?\n\nThomas Petit\nCMO, Seraph Systems'), headers: { 'message-id': '<e041@seraph.example>', 'in-reply-to': '<out-001@ops.example>' } },
    expected: expect('prospect_reply_positive', 'none', 'Same Message-ID as e041, delivered twice: no new touch.', { crm_write: false, company: 'seraph.example', contact: 'thomas-petit', flags: ['exact_duplicate_message'] }),
  },
  {
    event: email('e099', at('2026-12-11', '16:00'), ['HR Department', 'hr-dept@free-mail.example'], 'Remote job – 5000€/week', 'Dear candidate,\n\nWe offer a remote job paying 5000€ per week. Reply with your bank details to start today.\n\nHR Department'),
    expected: expect('noise', 'none', 'Scam pattern: dropped, never written to the CRM.', { crm_write: false, flags: ['suspicious'] }),
  },
  {
    event: email('e100', at('2026-12-11', '17:30'), ['Daniel Kim', 'daniel.kim@pinecrest.example'], 'Growth Ops Manager – remote Europe', 'Hi,\n\nPinecrest Data is opening its first European team. We’re hiring a Growth Ops Manager, remote across Europe, €55k.\nWould you be open to a chat?\n\nDaniel Kim\nHead of Growth EMEA, Pinecrest Data'),
    expected: expect('recruiter_approach', 'act_today', 'An earlier role at this company was declined; this one passes on its own terms.', { company: 'pinecrest.example', contact: 'daniel-kim', flags: ['company_previously_declined'] }),
  },
];
