// A third held-out set of 43 fictional inbound events, kept apart for the
// third evaluation. They were written after the fixes of commit 63cf058, which
// came from the second evaluation, and labelled by hand from docs/routing.md
// and docs/data-model.md before the chain was run on them.
// Same fictional companies as the main set (fixtures/world.ts) plus companies
// outside the reference list, with its own first prospecting emails, read with
// an empty memory. Dates: Mon 11 to Fri 15 Jan 2027, Europe/Paris.

import type { OutboundMessage } from '../src/model.ts';
import type { Case } from './cases.ts';
import { at, bounce, email, expect, linkedin, mailing, noise, reply, telegram } from './helpers.ts';
import { OPERATOR } from './world.ts';

function first(n: string, name: string, address: string, company: string, companyName: string, sent_at: string): OutboundMessage {
  const contact = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return { message_id: `<mout-${n}@ops.example>`, contact, name, email: address, company, subject: `Une question sur la croissance de ${companyName}`, sent_at, step: 0 };
}

/** First emails (J0) sent by the sequence engine during the week. */
export const HOLDOUT_3_OUTBOUND: OutboundMessage[] = [
  first('001', 'Mathilde Caron', 'mathilde.caron@quillon.example', 'quillon.example', 'Quillon', at('2027-01-11', '10:00')),
  first('002', 'Lukas Brenner', 'lukas.brenner@kestrel-ops.example', 'kestrel-ops.example', 'Kestrel Ops', at('2027-01-11', '10:05')),
  first('003', 'Céline Robert', 'celine.robert@verdane.example', 'verdane.example', 'Verdane Studio', at('2027-01-11', '10:10')),
  first('004', 'Owen Fitzgerald', 'owen.fitzgerald@maplemoss.example', 'maplemoss.example', 'Maple & Moss', at('2027-01-11', '10:15')),
  first('005', 'Bastien Morel', 'bastien.morel@sablier.example', 'sablier.example', 'Sablier', at('2027-01-12', '10:00')),
  first('006', 'Nina Kowalska', 'nina.kowalska@pixelforge.example', 'pixelforge.example', 'Pixelforge', at('2027-01-12', '10:05')),
  first('007', 'Julie Fabre', 'julie.fabre@seraph.example', 'seraph.example', 'Seraph Systems', at('2027-01-12', '10:10')),
  first('008', 'Tiago Almeida', 'tiago.almeida@mares.example', 'mares.example', 'Marés Digital', at('2027-01-13', '09:00')),
  first('009', 'Margaux Lefèvre', 'margaux.lefevre@amberlane.example', 'amberlane.example', 'Amberlane', at('2027-01-13', '09:05')),
  first('010', 'Arnaud Perrin', 'arnaud.perrin@corvid.example', 'corvid.example', 'Corvid Logistics', at('2027-01-13', '09:10')),
];
const OUT = (n: number) => HOLDOUT_3_OUTBOUND[n - 1];

const DAAN: [string, string] = ['Daan Visser', 'daan.visser@kestrel-ops.example'];
const DAAN_SUBJECT = 'Lifecycle CRM Specialist – remote (EEA)';
const DAAN_BODY = 'Hi,\n\nKestrel Ops is hiring a Lifecycle CRM Specialist. Remote-first, open to candidates anywhere in the EEA, €54,000 a year.\nWould you be open to a chat?\n\nDaan Visser\nRecruiter, Kestrel Ops';
const SEBASTIEN: [string, string] = ['Sébastien Noël', 's.noel@ardent-talents.example'];
const SEBASTIEN_SUBJECT = 'RevOps Manager – full remote (France)';
const GRACE: [string, string] = ['Grace Whelan', 'grace.whelan@maplemoss.example'];
const GRACE_SUBJECT = 'Marketing Automation Manager – remote (Europe)';
const AGNES: [string, string] = ['Agnès Picard', 'agnes.picard@orvane.example'];
const AGNES_SUBJECT = 'Responsable Marketing Automation – 100 % télétravail';
const AGNES_BODY = 'Bonjour,\n\nOrvane recrute un·e Responsable Marketing Automation, en 100 % télétravail depuis toute la France, 44 000 € brut annuel.\nLe poste pourrait-il vous intéresser ?\n\nAgnès Picard\nTalent Acquisition, Orvane';

export const HOLDOUT_3: Case[] = [
  // Recruiters writing by email
  {
    event: email('m001', at('2027-01-11', '09:05'), ['Noémie Faure', 'noemie.faure@brindle-labs.example'], 'Marketing Ops Manager – télétravail complet', 'Bonjour,\n\nBrindle Labs recrute un·e Marketing Ops Manager en télétravail complet, ouvert à toute l’Europe, 50 à 56 k€.\nUn premier échange de 20 minutes vous tenterait-il ?\n\nNoémie Faure\nTalent Partner, Brindle Labs'),
    expected: expect('recruiter_approach', 'act_today', 'Remote across Europe in other words, salary above the floor, marketing ops family.', { company: 'brindle-labs.example', contact: 'noemie-faure' }),
  },
  {
    event: email('m002', at('2027-01-11', '09:40'), DAAN, DAAN_SUBJECT, DAAN_BODY),
    expected: expect('recruiter_approach', 'act_today', 'Remote within the EEA, salary written in full. The first email to Kestrel Ops goes out later this morning.', { company: 'kestrel-ops.example', contact: 'daan-visser' }),
  },
  {
    event: email('m003', at('2027-01-11', '11:00'), ['Rosa Jiménez', 'rosa.jimenez@tidewell.example'], 'Growth Marketing Manager – Barcelona', 'Hi,\n\nTidewell is hiring a Growth Marketing Manager, based in our Barcelona office with two remote days a week. €48k.\nWould you like to know more?\n\nRosa Jiménez\nPeople Team, Tidewell'),
    expected: expect('recruiter_approach', 'decline', 'Hybrid in Barcelona, outside the region.', { company: 'tidewell.example', contact: 'rosa-jimenez', flags: ['hybrid_outside_region'] }),
  },
  {
    event: email('m004', at('2027-01-11', '14:15'), SEBASTIEN, SEBASTIEN_SUBJECT, 'Bonjour,\n\nJe recrute pour le compte d’une scale-up de la data un·e RevOps Manager, en full remote depuis la France, 55 à 60 k€.\nÊtes-vous à l’écoute du marché ?\n\nSébastien Noël\nArdent Talents'),
    expected: expect('recruiter_approach', 'to_qualify', 'Agency outside the reference list, recruiting on behalf of a client it does not name.', { company: 'ardent-talents.example', contact: 'sebastien-noel', missing: ['hiring_company'], flags: ['agency'] }),
  },
  {
    event: email('m005', at('2027-01-12', '09:10'), ['Thibault Renaud', 'thibault.renaud@fennecpay.example'], 'Senior Lifecycle Manager – Paris', 'Bonjour,\n\nFennec Pay recrute un·e Senior Lifecycle Manager à Paris, en hybride avec 2 jours par semaine au bureau, 62 k€.\nSeriez-vous ouvert·e à en discuter ?\n\nThibault Renaud\nRecrutement, Fennec Pay'),
    expected: expect('recruiter_approach', 'to_qualify', 'Senior title: a human looks first.', { company: 'fennecpay.example', contact: 'thibault-renaud', flags: ['senior_title'] }),
  },
  {
    event: email('m006', at('2027-01-12', '10:30'), GRACE, GRACE_SUBJECT, 'Hi,\n\nMaple & Moss is hiring a Marketing Automation Manager, remote from Ireland, the UK or anywhere in Europe, €60k.\nWould you be interested in hearing more?\n\nGrace Whelan\nTalent Acquisition, Maple & Moss'),
    expected: expect('recruiter_approach', 'act_today', 'Remote in Europe; Maple & Moss received a first email yesterday.', { company: 'maplemoss.example', contact: 'grace-whelan', flags: ['prospect_company'] }),
  },
  {
    event: email('m007', at('2027-01-12', '11:45'), ['Tom Ashby', 'tom.ashby@halden-rec.example'], 'Lifecycle Marketing Manager – remote', 'Hi,\n\nI’m recruiting for my client Calder & Finch: a Lifecycle Marketing Manager, remote, £55,000. Candidates must already have the right to work in the UK; no sponsorship is offered.\nWould you be interested?\n\nTom Ashby\nConsultant, Halden Recruitment'),
    expected: expect('recruiter_approach', 'decline', 'An existing right to work in the UK is required.', { company: 'halden-rec.example', contact: 'tom-ashby', flags: ['agency', 'uk_right_to_work'] }),
  },
  {
    event: email('m008', at('2027-01-12', '14:00'), ['Clémentine Roy', 'clementine.roy@seraph.example'], 'Chargé·e CRM – La Défense', 'Bonjour,\n\nSeraph Systems recrute un·e Chargé·e CRM. Poste sur site à Puteaux, quartier de La Défense, 46 k€.\nAuriez-vous un moment pour en parler ?\n\nClémentine Roy\nRH, Seraph Systems'),
    expected: expect('recruiter_approach', 'act_today', 'On site in Puteaux, which is in Île-de-France; Seraph received a first email this morning.', { company: 'seraph.example', contact: 'clementine-roy', flags: ['prospect_company'] }),
  },
  {
    event: email('m009', at('2027-01-13', '09:20'), ['Yusuf Demir', 'yusuf@lindenhall.example'], 'Revenue Operations Lead', 'Hi,\n\nLindenhall is hiring a Revenue Operations Lead. Fully remote, $80k base.\nLet me know if you’d like to talk.\n\nYusuf Demir\nLindenhall'),
    expected: expect('recruiter_approach', 'to_qualify', 'Remote with no region, from a company outside the reference list: the place is asked for.', { company: 'lindenhall.example', contact: 'yusuf-demir', missing: ['location'] }),
  },
  {
    event: email('m010', at('2027-01-13', '10:40'), AGNES, AGNES_SUBJECT, AGNES_BODY),
    expected: expect('recruiter_approach', 'act_today', 'Fully remote from France; the message overrides what the reference list says about the company. Salary written in full, above the floor.', { company: 'orvane.example', contact: 'agnes-picard' }),
  },
  {
    event: email('m011', at('2027-01-13', '15:10'), ['Daniel Price', 'daniel.price@calderfinch.example'], 'Junior CRM Executive – remote', 'Hi,\n\nCalder & Finch is hiring a Junior CRM Executive, remote across Europe, £30,000.\nWould this be of interest?\n\nDaniel Price\nTalent, Calder & Finch'),
    expected: expect('recruiter_approach', 'decline', '£30,000 converted to euros is below the floor.', { company: 'calderfinch.example', contact: 'daniel-price', flags: ['below_salary_floor'] }),
  },
  {
    event: email('m012', at('2027-01-14', '09:00'), ['Paula Romero', 'paula.romero@tidewell.example'], 'Customer Success Manager – remote', 'Hi,\n\nTidewell is hiring a Customer Success Manager, fully remote in Europe, €50k.\nWould you be open to a call?\n\nPaula Romero\nTalent, Tidewell'),
    expected: expect('recruiter_approach', 'decline', 'Customer success is in none of the configured role families.', { company: 'tidewell.example', contact: 'paula-romero', flags: ['outside_role_families'] }),
  },
  {
    event: email('m013', at('2027-01-14', '10:20'), ['Équipe Talent Sablier', 'talent@sablier.example'], 'Growth Ops Manager – full remote', 'Bonjour,\n\nSablier recrute un·e Growth Ops Manager en full remote depuis l’Europe, 50 k€.\nSi le poste vous intéresse, répondez simplement à ce message.\n\nL’équipe Talent, Sablier'),
    expected: expect('recruiter_approach', 'to_qualify', 'Shared address with no person behind it; Sablier is being prospected.', { company: 'sablier.example', missing: ['contact_name'], flags: ['generic_sender', 'prospect_company'] }),
  },
  {
    event: email('m014', at('2027-01-14', '14:30'), DAAN, 'Lifecycle CRM Specialist – following up', 'Hi again,\n\nJust following up on my note from Monday. If the role is of interest, would Friday 15 January at 10:00 work for a 20-minute call?\n\nDaan'),
    expected: expect('recruiter_approach', 'act_today', 'The recruiter writes again, with a dated slot to confirm.', { company: 'kestrel-ops.example', contact: 'daan-visser', flags: ['recruiter_follow_up', 'interview_invite'] }),
  },
  {
    event: email('m015', at('2027-01-15', '09:15'), SEBASTIEN, `Re: ${SEBASTIEN_SUBJECT}`, 'Bonjour,\n\nMerci pour votre retour. Mon client m’autorise à vous le dire : il s’agit de Nordlys Analytics. Seriez-vous disponible mardi 19 janvier à 14h30 pour un premier appel ?\n\nSébastien'),
    expected: expect('recruiter_approach', 'act_today', 'The agency now names its client; a dated slot to confirm.', { company: 'ardent-talents.example', contact: 'sebastien-noel', flags: ['agency', 'hiring_company:nordlys.example', 'interview_invite'] }),
  },
  {
    event: email('m016', at('2027-01-15', '11:00'), GRACE, `Re: ${GRACE_SUBJECT}`, 'Thanks for getting back to me! You can book a time that suits you here: https://maplemoss.example/book/grace\n\nGrace'),
    expected: expect('recruiter_approach', 'act_today', 'A link to book a slot.', { company: 'maplemoss.example', contact: 'grace-whelan', flags: ['interview_scheduling'] }),
  },
  {
    event: email('m017', at('2027-01-15', '14:00'), ['Kasia Nowak', 'kasia.nowak@pixelforge.example'], 'Marketing Ops – job description', '', {}, ['job-description.pdf']),
    expected: expect('recruiter_approach', 'to_qualify', 'Empty body with an attachment, which is not opened.', { company: 'pixelforge.example', contact: 'kasia-nowak', missing: ['role', 'location', 'salary'], flags: ['attachment_only', 'company_known_full_remote', 'prospect_company'] }),
  },
  {
    event: email('m043', at('2027-01-14', '16:00'), ['Paul Brun', 'paul.brun@brindle-labs.example'], 'Marketing Ops Manager', 'Bonjour,\n\nJe serai le manager du poste de Marketing Ops Manager pour lequel Noémie vous a contacté lundi. Seriez-vous disponible vendredi 15 janvier à 16h pour un appel ?\n\nPaul Brun\nVP Marketing, Brindle Labs'),
    expected: expect('recruiter_approach', 'act_today', 'Hiring manager of the role opened on Monday, with a dated slot.', { company: 'brindle-labs.example', contact: 'paul-brun', flags: ['hiring_manager', 'interview_invite'] }),
  },

  // LinkedIn notification emails
  {
    event: linkedin('m018', at('2027-01-11', '12:00'), 'message', 'Ivo Petrov', 'Talent Partner at Amberlane', 'Hello! Amberlane is hiring a RevOps Analyst, fully remote within the European Union, €50k. Would you like to talk?'),
    expected: expect('linkedin_message', 'act_today', 'Recruiter message through LinkedIn; no email address known.', { company: 'amberlane.example', contact: 'ivo-petrov', missing: ['email'], flags: ['linkedin'] }),
  },
  {
    event: linkedin('m019', at('2027-01-12', '08:30'), 'accepted', 'Marta Silva', 'Head of Marketing chez Marés Digital'),
    expected: expect('linkedin_invite_accepted', 'follow_up', 'Invitation accepted: two business days.', { company: 'mares.example', contact: 'marta-silva', missing: ['email'], flags: ['linkedin'], due: '2027-01-14' }),
  },
  {
    event: linkedin('m020', at('2027-01-13', '12:00'), 'message', 'Tiago Almeida', 'Founder at Marés Digital', 'Thanks, I got your email. Not the right moment for us; maybe in April?'),
    expected: expect('linkedin_message', 'follow_up', 'A prospect answers "not now" on LinkedIn: first business day of April, and the email sequence stops.', { company: 'mares.example', contact: 'tiago-almeida', flags: ['linkedin', 'known_prospect', 'stop_sequence'], due: '2027-04-01' }),
  },
  {
    event: linkedin('m021', at('2027-01-14', '13:00'), 'view', '', '', 'Votre profil a été consulté 5 fois cette semaine.'),
    expected: expect('linkedin_profile_view', 'none', 'Profile views: no person, no action.', { crm_write: false, flags: ['linkedin'] }),
  },
  {
    event: linkedin('m022', at('2027-01-15', '08:00'), 'digest'),
    expected: noise(['linkedin']),
  },

  // Answers to prospecting
  {
    event: reply('m023', at('2027-01-11', '16:00'), ['Mathilde Caron', 'mathilde.caron@quillon.example'], OUT(1), 'Bonjour,\n\nAvec plaisir. Je vous confirme notre call jeudi 14 janvier à 11h ; l’invitation part dans la foulée.\n\nMathilde'),
    expected: expect('prospect_reply_positive', 'act_today', 'Yes, with a confirmed call.', { company: 'quillon.example', contact: 'mathilde-caron', flags: ['stop_sequence', 'meeting'] }),
  },
  {
    event: reply('m024', at('2027-01-12', '15:00'), ['Lukas Brenner', 'lukas.brenner@kestrel-ops.example'], OUT(2), 'Hi,\n\nThanks for reaching out. This sits with our RevOps lead, Femke Jansen; I’ve copied her here: femke.jansen@kestrel-ops.example.\n\nLukas'),
    expected: expect('prospect_reply_referral', 'act_today', 'Points to a colleague, with her address.', { company: 'kestrel-ops.example', contact: 'lukas-brenner', flags: ['stop_sequence', 'referral:femke-jansen'] }),
  },
  {
    event: reply('m025', at('2027-01-12', '17:00'), ['Owen Fitzgerald', 'owen.fitzgerald@maplemoss.example'], OUT(4), 'Kindly take me off your list. Thanks.'),
    expected: expect('prospect_unsubscribe', 'none', 'Opt-out in other words: suppression list.', { company: 'maplemoss.example', contact: 'owen-fitzgerald', flags: ['stop_sequence', 'suppress'] }),
  },
  {
    event: reply('m026', at('2027-01-13', '10:00'), ['Julie Fabre', 'julie.fabre@seraph.example'], OUT(7), 'Bonjour,\n\nNous avons déjà une équipe en interne sur ce sujet, ce ne sera donc pas pour nous.\n\nBonne continuation,\nJulie Fabre'),
    expected: expect('prospect_reply_negative', 'none', 'A clear no: the opportunity is closed.', { company: 'seraph.example', contact: 'julie-fabre', flags: ['stop_sequence', 'closed_lost'] }),
  },
  {
    event: reply('m027', at('2027-01-13', '11:30'), ['Nina Kowalska', 'nina.kowalska@pixelforge.example'], OUT(6), 'Hello,\n\nI’m out of the office until Monday 25 January, with limited access to email.\n\nNina Kowalska', { subjectPrefix: 'Automatic reply: ', headers: { 'auto-submitted': 'auto-replied' } }),
    expected: expect('auto_reply_ooo', 'follow_up', 'Out of office until Monday 25 January: the next step moves to the next business day after it.', { company: 'pixelforge.example', contact: 'nina-kowalska', flags: ['shift_sequence'], due: '2027-01-26' }),
  },
  {
    event: bounce('m028', at('2027-01-13', '14:00'), OUT(3)),
    expected: expect('bounce', 'to_qualify', 'The address bounced: find another one.', { company: 'verdane.example', contact: 'celine-robert', missing: ['valid_email'], flags: ['invalid_email', 'stop_sequence'] }),
  },
  {
    event: reply('m029', at('2027-01-14', '09:30'), ['Margaux Lefèvre', 'margaux.lefevre@amberlane.example'], OUT(9), 'Bonjour,\n\nPas avant le printemps de notre côté. Revenez vers moi après le 1er mars.\n\nMargaux'),
    expected: expect('prospect_reply_not_now', 'follow_up', 'Not now: after 1 March is Tuesday 2 March.', { company: 'amberlane.example', contact: 'margaux-lefevre', flags: ['stop_sequence'], due: '2027-03-02' }),
  },
  {
    event: reply('m030', at('2027-01-14', '16:00'), ['Arnaud Perrin', 'arnaud.perrin@corvid.example'], OUT(10), 'Bonjour,\n\nOui, pourquoi pas. Envoyez-moi deux ou trois créneaux pour la semaine prochaine.\n\nArnaud'),
    expected: expect('prospect_reply_positive', 'act_today', 'Yes: he asks for slots next week, which is not a "not now".', { company: 'corvid.example', contact: 'arnaud-perrin', flags: ['stop_sequence'] }),
  },
  {
    event: reply('m031', at('2027-01-15', '10:00'), ['Secrétariat Sablier', 'secretariat@sablier.example'], OUT(5), 'Bonjour,\n\nM. Morel a quitté l’entreprise fin décembre. Nous ne pouvons pas transmettre votre message.\n\nLe secrétariat, Sablier'),
    expected: expect('third_party_reply', 'to_qualify', 'Someone else answered for the prospect: a human decides.', { company: 'sablier.example', missing: ['contact_name'], flags: ['third_party_reply'] }),
  },
  {
    event: email('m042', at('2027-01-15', '15:30'), ['Owen Fitzgerald', 'owen.fitzgerald@maplemoss.example'], 'Lifecycle help', 'Hi,\n\nI asked to come off your list on Tuesday, but on second thought we could use some help on lifecycle this quarter. Could you send me a short overview?\n\nOwen'),
    expected: expect('prospect_reply_positive', 'act_today', 'He opted out, then wrote first: answer him, but never put him back in a sequence.', { company: 'maplemoss.example', contact: 'owen-fitzgerald', flags: ['opted_out_contact_wrote_back'] }),
  },

  // Quick entries from Telegram
  {
    event: telegram('m032', at('2027-01-11', '18:45'), '/contact Johanna Keller, Head of Growth @ Lumio Health — invitation LinkedIn envoyée'),
    expected: expect('quick_entry', 'follow_up', 'Invitation sent: three business days. Lumio Health is in Austria.', { company: 'lumio-health.example', contact: 'johanna-keller', missing: ['email'], flags: ['linkedin_invite_sent', 'no_cold_email_country', 'linkedin_only'], due: '2027-01-14' }),
  },
  {
    event: telegram('m033', at('2027-01-12', '19:30'), '/contact Femke Jansen — call calé vendredi 15 à 9h30'),
    expected: expect('quick_entry', 'follow_up', 'A dated call with the person named in the referral; her address came with it.', { company: 'kestrel-ops.example', contact: 'femke-jansen', flags: ['meeting'], due: '2027-01-15' }),
  },
  {
    event: telegram('m034', at('2027-01-13', '20:00'), '/contact Pauline Garnier @ Ostrava Labs — veut un point sur leur stack CRM'),
    expected: expect('quick_entry', 'act_today', 'A request; Ostrava Labs is not known and no domain was seen for it, so no company is set.', { contact: 'pauline-garnier', missing: ['email'] }),
  },
  {
    event: telegram('m035', at('2027-01-14', '19:00'), '/contact Ivo Petrov — ivo.petrov@amberlane.example'),
    expected: expect('quick_entry', 'none', 'Adds the email of a known contact; no new action.', { company: 'amberlane.example', contact: 'ivo-petrov', flags: ['enrichment_only'] }),
  },
  {
    event: telegram('m036', at('2027-01-15', '18:30'), '/contact Hugo Lambert, CMO @ Verdane Studio, Paris — rencontré au salon e-commerce'),
    expected: expect('quick_entry', 'follow_up', 'No date and no request: next business day.', { company: 'verdane.example', contact: 'hugo-lambert', missing: ['email'], due: '2027-01-18' }),
  },

  // Noise, scams, automatic messages and repeats
  {
    event: mailing('m037', at('2027-01-11', '07:15'), ['Lifecycle Letter', 'news@lifecycleletter.example'], 'Lifecycle Letter n°42', 'Au sommaire : trois scénarios de réactivation et un modèle de calendrier éditorial.'),
    expected: noise(),
  },
  {
    event: email('m038', at('2027-01-12', '13:20'), ['Recrutement Express', 'contact@missions-domicile.example'], 'Mission de saisie à domicile : 2 000 € par semaine', 'Bonjour,\n\nMission de saisie depuis chez vous, 2 000 € par semaine, sans expérience. Envoyez-nous votre IBAN pour recevoir l’avance sur frais.\n\nL’équipe'),
    expected: expect('noise', 'none', 'Scam pattern: never written to the CRM.', { crm_write: false, flags: ['suspicious'] }),
  },
  {
    event: email('m039', at('2027-01-13', '16:30'), ['Recrutement Juniper & Co', 'recrutement@juniperco.example'], 'Votre candidature – Growth Marketer', 'Bonjour,\n\nNous avons bien reçu votre candidature et reviendrons vers vous sous quinze jours.\n\nL’équipe recrutement, Juniper & Co', { 'auto-submitted': 'auto-generated' }),
    expected: expect('application_ack', 'follow_up', 'Automatic acknowledgement: check again after the fifteen days it announces.', { company: 'juniperco.example', flags: ['application_ack'], due: '2027-01-28' }),
  },
  {
    event: email('m040', at('2027-01-14', '17:30'), [OPERATOR.name, OPERATOR.email], `Fwd: ${AGNES_SUBJECT}`, `---------- Forwarded message ---------\nFrom: Agnès Picard <agnes.picard@orvane.example>\nDate: Wed, Jan 13, 2027 at 10:40 AM\nSubject: ${AGNES_SUBJECT}\n\n${AGNES_BODY}`),
    expected: expect('recruiter_approach', 'none', 'Manual forward of a message already received: nothing new.', { crm_write: false, company: 'orvane.example', contact: 'agnes-picard', flags: ['forwarded', 'same_message_as:m010'] }),
  },
  {
    event: email('m041', at('2027-01-15', '12:00'), DAAN, DAAN_SUBJECT, DAAN_BODY, { 'message-id': '<m002@kestrel-ops.example>' }),
    expected: expect('recruiter_approach', 'none', 'Same Message-ID delivered again.', { crm_write: false, company: 'kestrel-ops.example', contact: 'daan-visser', flags: ['exact_duplicate_message'] }),
  },
];
