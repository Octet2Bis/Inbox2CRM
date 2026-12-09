// A second set of 42 fictional inbound events, kept apart for the offline
// evaluation. They were written after the routing rules were frozen (commit
// 19802f0) and labelled by hand from docs/routing.md and docs/data-model.md
// before the chain was ever run on them.
// Same fictional companies as the main set (fixtures/world.ts), with its own
// first prospecting emails (HOLDOUT_OUTBOUND), read with an empty memory.
// Dates: first emails from Thu 10 Dec 2026, events Mon 14 to Fri 18 Dec 2026,
// Europe/Paris.

import type { OutboundMessage } from '../src/model.ts';
import type { Case } from './cases.ts';
import { at, bounce, email, expect, linkedin, mailing, noise, reply, telegram } from './helpers.ts';
import { OPERATOR } from './world.ts';

function first(n: string, name: string, address: string, company: string, companyName: string, sent_at: string): OutboundMessage {
  const contact = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return { message_id: `<hout-${n}@ops.example>`, contact, name, email: address, company, subject: `Une question sur la croissance de ${companyName}`, sent_at, step: 0 };
}

/** First emails (J0) sent by the sequence engine just before and during the held-out week. */
export const HOLDOUT_OUTBOUND: OutboundMessage[] = [
  first('001', 'Inès Moreau', 'ines.moreau@seraph.example', 'seraph.example', 'Seraph Systems', at('2026-12-10', '10:00')),
  first('002', 'Bruno Sanchez', 'bruno.sanchez@tidewell.example', 'tidewell.example', 'Tidewell', at('2026-12-10', '10:05')),
  first('003', 'Lotte Peeters', 'lotte.peeters@amberlane.example', 'amberlane.example', 'Amberlane', at('2026-12-10', '10:10')),
  first('004', 'Jade Bertin', 'jade.bertin@verdane.example', 'verdane.example', 'Verdane Studio', at('2026-12-10', '10:15')),
  first('005', 'Rémi Garcia', 'remi.garcia@juniperco.example', 'juniperco.example', 'Juniper & Co', at('2026-12-11', '10:00')),
  first('006', 'Olivier Masson', 'olivier.masson@corvid.example', 'corvid.example', 'Corvid Logistics', at('2026-12-11', '10:05')),
  first('007', 'Sylvie Bonnet', 'sylvie.bonnet@sablier.example', 'sablier.example', 'Sablier', at('2026-12-11', '10:10')),
  first('008', 'Noah Girard', 'noah.girard@brindle-labs.example', 'brindle-labs.example', 'Brindle Labs', at('2026-12-11', '10:15')),
  first('009', 'Céline Dupuis', 'celine.dupuis@quillon.example', 'quillon.example', 'Quillon', at('2026-12-14', '10:00')),
  first('010', 'Nadia Rahmani', 'nadia.rahmani@fennecpay.example', 'fennecpay.example', 'Fennec Pay', at('2026-12-18', '09:25')),
  first('011', 'Damien Lefort', 'damien.lefort@orvane.example', 'orvane.example', 'Orvane', at('2026-12-18', '09:40')),
];
const OUT = (n: number) => HOLDOUT_OUTBOUND[n - 1];

const PAULINE: [string, string] = ['Pauline Garnier', 'pauline.garnier@lumenatlas.example'];
const PAULINE_SUBJECT = 'CRM Lifecycle Manager – full remote (UE)';
const PAULINE_BODY =
  'Bonjour,\n\nLumen Atlas recrute un·e CRM Lifecycle Manager, en full remote depuis l’Union européenne, CDI, 50 à 56 k€.\nVotre expérience nous parle : auriez-vous 20 minutes cette semaine ?\n\nPauline Garnier\nTalent Acquisition, Lumen Atlas';
const HUGO_BODY =
  'Bonjour,\n\nNous recrutons un·e Product Ops Manager à Paris, en hybride (2 jours sur site), 52 k€. Seriez-vous partant·e pour un échange ?\n\nHugo Marin\nHead of People, Verdane Studio';

export const HOLDOUT: Case[] = [
  // Recruiters writing by email
  {
    event: email('h001', at('2026-12-14', '09:05'), PAULINE, PAULINE_SUBJECT, PAULINE_BODY),
    expected: expect('recruiter_approach', 'act_today', 'Company outside the reference list, full remote in the EU, salary above the floor, CRM family.', { company: 'lumenatlas.example', contact: 'pauline-garnier' }),
  },
  {
    event: email('h002', at('2026-12-14', '09:40'), ['Karim Benali', 'karim.benali@seraph.example'], 'RevOps Manager – Seraph Systems', 'Bonjour,\n\nSeraph Systems recrute un·e RevOps Manager, basé·e à Paris, en hybride (2 jours sur site par semaine), 55 k€.\nAuriez-vous un moment pour en discuter ?\n\nKarim Benali\nRecruteur, Seraph Systems'),
    expected: expect('recruiter_approach', 'act_today', 'Hybrid in Paris, inside the region; Seraph is being prospected and has no final answer yet.', { company: 'seraph.example', contact: 'karim-benali', flags: ['prospect_company'] }),
  },
  {
    event: email('h003', at('2026-12-14', '10:15'), ['Mathilde Blanc', 'mathilde.blanc@calanque.example'], 'Growth Marketing Manager – Marseille', 'Bonjour,\n\nCalanque Media recrute un·e Growth Marketing Manager en CDI, à Marseille, 5 jours sur site, 47 k€.\nLe poste vous intéresse-t-il ?\n\nMathilde Blanc\nRecrutement, Calanque Media'),
    expected: expect('recruiter_approach', 'decline', 'On site in Marseille, outside the region.', { company: 'calanque.example', contact: 'mathilde-blanc', flags: ['onsite_outside_region'] }),
  },
  {
    event: email('h004', at('2026-12-15', '09:10'), ['Théo Lambert', 'theo.lambert@juniperco.example'], 'Growth Marketing Manager (Bordeaux, hybride)', 'Bonjour,\n\nJuniper & Co ouvre un poste de Growth Marketing Manager à Bordeaux, en hybride : 3 jours par semaine à l’agence. 50 k€.\nSeriez-vous intéressé·e ?\n\nThéo Lambert\nAssocié, Juniper & Co'),
    expected: expect('recruiter_approach', 'decline', 'Hybrid in Bordeaux, outside the region; the message overrides what the reference list says about the company.', { company: 'juniperco.example', contact: 'theo-lambert', flags: ['hybrid_outside_region'] }),
  },
  {
    event: email('h005', at('2026-12-15', '09:45'), ['Claire Dumas', 'claire.dumas@brioche.example'], 'Chargé·e CRM – full remote', 'Bonjour,\n\nBrioche Digitale recherche un·e Chargé·e CRM en full remote depuis la France. Salaire : 32 k€ brut annuel.\nÊtes-vous disponible pour en parler ?\n\nClaire Dumas\nBrioche Digitale'),
    expected: expect('recruiter_approach', 'decline', 'Salary below the floor.', { company: 'brioche.example', contact: 'claire-dumas', flags: ['below_salary_floor'] }),
  },
  {
    event: email('h006', at('2026-12-16', '09:00'), ['Joris Bakker', 'joris@kestrel-ops.example'], 'Account Executive – remote EU', 'Hi,\n\nKestrel Ops is growing its sales team and hiring an Account Executive, remote within the EU, €60k base + commission.\nInterested in a chat?\n\nJoris Bakker\nKestrel Ops'),
    expected: expect('recruiter_approach', 'decline', 'A sales role, in none of the configured families.', { company: 'kestrel-ops.example', contact: 'joris-bakker', flags: ['outside_role_families'] }),
  },
  {
    event: email('h007', at('2026-12-17', '09:20'), ['Hannah Price', 'hannah.price@calderfinch.example'], 'Marketing Operations Manager – remote (UK)', 'Hi,\n\nCalder & Finch is hiring a Marketing Operations Manager. Remote within the UK; candidates must already have the right to work in the UK. £55,000.\nWould you like to know more?\n\nHannah Price\nTalent Acquisition, Calder & Finch'),
    expected: expect('recruiter_approach', 'decline', 'An existing right to work in the UK is required.', { company: 'calderfinch.example', contact: 'hannah-price', flags: ['uk_right_to_work'] }),
  },
  {
    event: email('h008', at('2026-12-17', '10:00'), ['Tyler Reed', 'tyler.reed@pinecrest.example'], 'GTM Engineer (Remote, US only)', 'Hi,\n\nPinecrest Data is hiring a GTM Engineer. Remote, US only, $120k base.\nOpen to a conversation?\n\nTyler Reed\nRecruiter, Pinecrest Data'),
    expected: expect('recruiter_approach', 'decline', 'Remote limited to the US.', { company: 'pinecrest.example', contact: 'tyler-reed', flags: ['outside_europe'] }),
  },
  {
    event: email('h009', at('2026-12-14', '11:00'), ['Sarah Collins', 'sarah.collins@halden-rec.example'], 'Marketing Automation Lead – Maple & Moss', 'Hi,\n\nI’m recruiting a Marketing Automation Lead for our client Maple & Moss. Fully remote across Europe, €60k base.\nWould you be open to a quick chat?\n\nSarah Collins\nSenior Consultant, Halden Recruitment'),
    expected: expect('recruiter_approach', 'act_today', 'Agency that names its client; role, place and salary known. "Senior" is the recruiter’s title, not the role’s.', { company: 'halden-rec.example', contact: 'sarah-collins', flags: ['agency', 'hiring_company:maplemoss.example'] }),
  },
  {
    event: email('h010', at('2026-12-17', '10:40'), ['Bastien Royer', 'bastien.royer@vireo-talent.example'], 'Opportunité Growth Ops – client confidentiel', 'Bonjour,\n\nJ’accompagne l’un de nos clients, un éditeur SaaS en forte croissance, sur le recrutement d’un·e Growth Ops Manager en full remote. Rémunération selon profil.\nÊtes-vous à l’écoute du marché ?\n\nBastien Royer\nConsultant en recrutement, Vireo Talent'),
    expected: expect('recruiter_approach', 'to_qualify', 'Agency outside the reference list, client not named, no salary.', { company: 'vireo-talent.example', contact: 'bastien-royer', missing: ['hiring_company', 'salary'], flags: ['agency'] }),
  },
  {
    event: email('h011', at('2026-12-14', '11:30'), ['Lucía Ortega', 'lucia.ortega@tidewell.example'], 'Head of Growth – remote Europe', 'Hola,\n\nTidewell is hiring a Head of Growth, remote across Europe, €75k + bonus. Would you consider a conversation?\n\nLucía Ortega\nPeople Partner, Tidewell'),
    expected: expect('recruiter_approach', 'to_qualify', 'Senior title: a human looks first. Tidewell is being prospected.', { company: 'tidewell.example', contact: 'lucia-ortega', flags: ['senior_title', 'prospect_company'] }),
  },
  {
    event: email('h012', at('2026-12-15', '10:20'), ['Cian Walsh', 'cian.walsh@maplemoss.example'], 'Growth Analyst role at Maple & Moss', 'Hi,\n\nWe’re hiring a Growth Analyst, €50k. I think your background could be a great fit, would you like to chat?\n\nCian Walsh\nTalent Partner, Maple & Moss'),
    expected: expect('recruiter_approach', 'to_qualify', 'No place given; the company is known as full remote, which does not prove the role is.', { company: 'maplemoss.example', contact: 'cian-walsh', missing: ['location'], flags: ['company_known_full_remote'] }),
  },
  {
    event: email('h013', at('2026-12-14', '14:00'), ['Talent Quillon', 'jobs@quillon.example'], 'Sales Ops Specialist – Quillon', 'Bonjour,\n\nNous recrutons un·e Sales Ops Specialist en full remote (France), 48 k€. Votre profil nous intéresse : répondez à ce message pour échanger.\n\nL’équipe Talent, Quillon'),
    expected: expect('recruiter_approach', 'to_qualify', 'Shared address with no person behind it. Quillon is being prospected.', { company: 'quillon.example', missing: ['contact_name'], flags: ['generic_sender', 'prospect_company'] }),
  },
  {
    event: email('h014', at('2026-12-18', '09:00'), ['Lucie Perrin', 'lucie.perrin@mares.example'], 'Poste à pourvoir', '', {}, ['fiche-de-poste.pdf']),
    expected: expect('recruiter_approach', 'to_qualify', 'Empty body with an attachment, which is not opened.', { company: 'mares.example', contact: 'lucie-perrin', missing: ['role', 'location', 'salary'], flags: ['attachment_only', 'company_known_full_remote'] }),
  },
  {
    event: email('h015', at('2026-12-16', '09:30'), PAULINE, `Re: ${PAULINE_SUBJECT}`, 'Bonjour,\n\nJe me permets de vous relancer au sujet du poste de CRM Lifecycle Manager. Le processus avance vite de notre côté : seriez-vous disponible jeudi ou vendredi ?\n\nPauline Garnier'),
    expected: expect('recruiter_approach', 'act_today', 'The recruiter writes again.', { company: 'lumenatlas.example', contact: 'pauline-garnier', flags: ['recruiter_follow_up'] }),
  },
  {
    event: email('h016', at('2026-12-17', '11:30'), ['Karim Benali', 'karim.benali@seraph.example'], 'Re: RevOps Manager – Seraph Systems', 'Bonjour,\n\nMerci pour votre retour. Seriez-vous disponible le jeudi 7 janvier à 14h pour un premier entretien avec notre VP Sales ?\n\nKarim Benali'),
    expected: expect('recruiter_approach', 'act_today', 'A dated interview slot to confirm.', { company: 'seraph.example', contact: 'karim-benali', flags: ['interview_invite'] }),
  },
  {
    event: email('h017', at('2026-12-17', '14:00'), ['Sarah Collins', 'sarah.collins@halden-rec.example'], 'Re: Marketing Automation Lead – Maple & Moss', 'Hi,\n\nThanks for getting back to me. You can pick a 30-minute slot here: https://cal.example/sarah-collins\n\nBest,\nSarah'),
    expected: expect('recruiter_approach', 'act_today', 'A booking link from the agency recruiter.', { company: 'halden-rec.example', contact: 'sarah-collins', flags: ['agency', 'hiring_company:maplemoss.example', 'interview_scheduling'] }),
  },
  {
    event: email('h041', at('2026-12-18', '15:30'), ['Pauline Garnier', 'p.garnier@lumenatlas.example'], `Re: ${PAULINE_SUBJECT}`, 'Bonjour,\n\nPetite précision : l’équipe est répartie entre Lisbonne et Madrid, mais le poste reste en full remote depuis l’UE. Toujours partant·e pour un appel la semaine prochaine ?\n\nPauline'),
    expected: expect('recruiter_approach', 'act_today', 'Same recruiter, another address on the same domain.', { company: 'lumenatlas.example', contact: 'pauline-garnier', flags: ['alias_address'] }),
  },
  {
    event: email('h042', at('2026-12-18', '16:00'), ['Adèle Morin', 'adele.morin@brindle.example'], 'Lifecycle Marketing Manager – Brindle Labs', 'Bonjour,\n\nBrindle Labs recrute un·e Lifecycle Marketing Manager, full remote en Europe, 52 k€.\nSeriez-vous disponible pour un premier échange ?\n\nAdèle Morin\nPeople Ops, Brindle Labs'),
    expected: expect('recruiter_approach', 'act_today', 'Secondary domain of Brindle Labs; Brindle is being prospected.', { company: 'brindle-labs.example', contact: 'adele-morin', flags: ['domain_alias', 'prospect_company'] }),
  },

  // LinkedIn notification emails
  {
    event: linkedin('h018', at('2026-12-15', '11:15'), 'message', 'Oriane Faure', 'Talent Acquisition chez Lumio Health', 'Bonjour, nous recrutons un·e Marketing Ops Manager en full remote (UE), 58 k€. Seriez-vous ouvert·e à en discuter ?'),
    expected: expect('linkedin_message', 'act_today', 'Recruiter message through LinkedIn; no email address known.', { company: 'lumio-health.example', contact: 'oriane-faure', missing: ['email'], flags: ['linkedin'] }),
  },
  {
    event: linkedin('h019', at('2026-12-16', '10:45'), 'accepted', 'Mathis Roy', 'Head of RevOps chez Pixelforge'),
    expected: expect('linkedin_invite_accepted', 'follow_up', 'Invitation accepted: first message within 2 business days.', { company: 'pixelforge.example', contact: 'mathis-roy', missing: ['email'], flags: ['linkedin'], due: '2026-12-18' }),
  },
  {
    event: linkedin('h020', at('2026-12-14', '12:00'), 'view', '', '', 'Une personne travaillant chez Kestrel Ops a consulté votre profil.'),
    expected: expect('linkedin_profile_view', 'none', 'Profile view: nothing to do.', { crm_write: false, flags: ['linkedin'] }),
  },
  {
    event: linkedin('h021', at('2026-12-17', '08:00'), 'digest'),
    expected: noise(['linkedin']),
  },

  // Answers to prospecting (to the first emails above, while their sequences run)
  {
    event: reply('h022', at('2026-12-15', '14:05'), ['Lotte Peeters', 'lotte.peeters@amberlane.example'], OUT(3), 'Bonjour,\n\nMerci pour votre message, le sujet nous intéresse. Pouvons-nous nous appeler mardi prochain ?\n\nLotte'),
    expected: expect('prospect_reply_positive', 'act_today', 'Yes, with a call to set up; no slot confirmed yet.', { company: 'amberlane.example', contact: 'lotte-peeters', flags: ['stop_sequence'] }),
  },
  {
    event: reply('h023', at('2026-12-16', '11:20'), ['Rémi Garcia', 'remi.garcia@juniperco.example'], OUT(5), 'Bonjour,\n\nCe n’est pas le bon moment pour nous. Relancez-moi après le 15 janvier, nous aurons bouclé notre budget.\n\nRémi Garcia'),
    expected: expect('prospect_reply_not_now', 'follow_up', 'Not now: after 15 January is the 16th, a Saturday, so Monday 18.', { company: 'juniperco.example', contact: 'remi-garcia', flags: ['stop_sequence'], due: '2027-01-18' }),
  },
  {
    event: reply('h024', at('2026-12-17', '15:00'), ['Olivier Masson', 'olivier.masson@corvid.example'], OUT(6), 'Bonjour,\n\nJe ne suis pas la bonne personne pour ce sujet. Voyez plutôt avec Julie Garnier (julie.garnier@corvid.example), qui dirige le marketing.\n\nCordialement,\nOlivier Masson'),
    expected: expect('prospect_reply_referral', 'act_today', 'Points to someone else at the company.', { company: 'corvid.example', contact: 'olivier-masson', flags: ['stop_sequence', 'referral:julie-garnier'] }),
  },
  {
    event: reply('h025', at('2026-12-16', '13:00'), ['Céline Dupuis', 'celine.dupuis@quillon.example'], OUT(9), 'Bonjour,\n\nMerci pour votre message, mais nous venons de recruter quelqu’un sur ce sujet.\n\nBonne continuation,\nCéline'),
    expected: expect('prospect_reply_negative', 'none', 'A clear no: the opportunity is closed.', { company: 'quillon.example', contact: 'celine-dupuis', flags: ['stop_sequence', 'closed_lost'] }),
  },
  {
    event: reply('h026', at('2026-12-17', '16:15'), ['Sylvie Bonnet', 'sylvie.bonnet@sablier.example'], OUT(7), 'STOP. Merci de ne plus me contacter.'),
    expected: expect('prospect_unsubscribe', 'none', 'Opt-out: suppression list.', { company: 'sablier.example', contact: 'sylvie-bonnet', flags: ['stop_sequence', 'suppress'] }),
  },
  {
    event: reply('h027', at('2026-12-18', '09:30'), ['Nadia Rahmani', 'nadia.rahmani@fennecpay.example'], OUT(10), 'Bonjour,\n\nJe suis absente jusqu’au 4 janvier inclus. En cas d’urgence, contactez l’accueil.\n\nNadia Rahmani', { subjectPrefix: 'Absence : ', headers: { 'auto-submitted': 'auto-replied' } }),
    expected: expect('auto_reply_ooo', 'follow_up', 'Out of office until 4 January: the next step moves to the next business day after it.', { company: 'fennecpay.example', contact: 'nadia-rahmani', flags: ['shift_sequence'], due: '2027-01-05' }),
  },
  {
    event: bounce('h028', at('2026-12-18', '09:41'), OUT(11)),
    expected: expect('bounce', 'to_qualify', 'The address bounced a minute after the first email: find another one.', { company: 'orvane.example', contact: 'damien-lefort', missing: ['valid_email'], flags: ['invalid_email', 'stop_sequence'] }),
  },
  {
    event: reply('h029', at('2026-12-18', '11:00'), ['Équipe marketing Tidewell', 'marketing@tidewell.example'], OUT(2), 'Bonjour,\n\nBruno Sanchez ne fait plus partie de l’équipe. Nous transmettons votre message à la personne qui suit ces sujets.\n\nL’équipe marketing, Tidewell'),
    expected: expect('third_party_reply', 'to_qualify', 'Someone else answered for the prospect: a human decides.', { company: 'tidewell.example', missing: ['contact_name'], flags: ['third_party_reply'] }),
  },

  // Forwards and repeats
  {
    event: email('h030', at('2026-12-15', '16:40'), [OPERATOR.name, OPERATOR.email], 'TR: Product Ops Manager – Verdane Studio', `-------- Message transféré --------\nDe : Hugo Marin <hugo.marin@verdane.example>\nDate : mar. 15 déc. 2026 à 16:02\nObjet : Product Ops Manager – Verdane Studio\n\n${HUGO_BODY}`),
    expected: expect('recruiter_approach', 'act_today', 'Forwarded by the operator; hybrid in Paris. "Head of" is the sender’s title, not the role’s.', { company: 'verdane.example', contact: 'hugo-marin', flags: ['forwarded', 'prospect_company'] }),
  },
  {
    event: email('h031', at('2026-12-16', '15:10'), [OPERATOR.name, OPERATOR.email], 'Fwd: Product Ops Manager – Verdane Studio', `---------- Forwarded message ---------\nFrom: Hugo Marin <hugo.marin@verdane.example>\nDate: Tue, Dec 15, 2026 at 4:02 PM\nSubject: Product Ops Manager – Verdane Studio\n\n${HUGO_BODY}`),
    expected: expect('recruiter_approach', 'none', 'The same message forwarded a second time: nothing new.', { crm_write: false, company: 'verdane.example', contact: 'hugo-marin', flags: ['forwarded', 'same_message_as:h030'] }),
  },
  {
    event: email('h032', at('2026-12-15', '08:00'), PAULINE, PAULINE_SUBJECT, PAULINE_BODY, { 'message-id': '<h001@lumenatlas.example>' }),
    expected: expect('recruiter_approach', 'none', 'Same Message-ID delivered again.', { crm_write: false, company: 'lumenatlas.example', contact: 'pauline-garnier', flags: ['exact_duplicate_message'] }),
  },

  // Quick entries from Telegram
  {
    event: telegram('h033', at('2026-12-16', '18:00'), '/contact Romane Petit, Growth Lead @ Lumen Atlas (lumenatlas.example), Paris — rencontrée au salon, veut un appel'),
    expected: expect('quick_entry', 'act_today', 'A request in the note.', { company: 'lumenatlas.example', contact: 'romane-petit', missing: ['email'] }),
  },
  {
    event: telegram('h034', at('2026-12-17', '19:00'), '/contact Louis — à rappeler'),
    expected: expect('quick_entry', 'to_qualify', 'A first name only, no company: nothing can be written.', { crm_write: false, missing: ['last_name', 'company'] }),
  },
  {
    event: telegram('h035', at('2026-12-14', '18:30'), '/contact Mathis Roy, Head of RevOps @ Pixelforge — invitation LinkedIn envoyée'),
    expected: expect('quick_entry', 'follow_up', 'LinkedIn invitation sent by hand: check again in 3 business days.', { company: 'pixelforge.example', contact: 'mathis-roy', missing: ['email'], flags: ['linkedin_invite_sent'], due: '2026-12-17' }),
  },
  {
    event: telegram('h036', at('2026-12-18', '12:00'), '/contact Oriane Faure @ Lumio Health — entretien le 8 janvier'),
    expected: expect('quick_entry', 'follow_up', 'Interview on 8 January; Lumio Health is in Austria.', { company: 'lumio-health.example', contact: 'oriane-faure', missing: ['email'], flags: ['interview', 'no_cold_email_country', 'linkedin_only'], due: '2027-01-08' }),
  },

  // Noise, scams and automatic messages
  {
    event: mailing('h037', at('2026-12-14', '07:00'), ['GTM Weekly', 'hello@gtmweekly.example'], 'GTM Weekly #48 : cinq workflows n8n à copier', 'Au programme cette semaine : cinq workflows n8n, deux outils d’enrichissement et une offre d’emploi sponsorisée.'),
    expected: noise(),
  },
  {
    event: email('h038', at('2026-12-16', '20:30'), ['Service Recrutement', 'contact@emploi-facile.example'], 'Poste à domicile : 900 € par semaine', 'Bonjour,\n\nVotre profil a été retenu pour un poste de saisie à domicile : 900 € par semaine, sans expérience.\nPour recevoir votre premier virement, envoyez-nous votre RIB et une copie de votre pièce d’identité.\n\nLe service recrutement'),
    expected: expect('noise', 'none', 'Scam pattern: never written to the CRM.', { crm_write: false, flags: ['suspicious'] }),
  },
  {
    event: email('h039', at('2026-12-18', '14:00'), ['Kestrel Ops Talent', 'no-reply@kestrel-ops.example'], 'Your application to Kestrel Ops', 'Hello,\n\nThank you for applying to the RevOps Analyst role. We have received your application and will get back to you within 10 days.\n\nKestrel Ops Talent team', { 'auto-submitted': 'auto-generated' }),
    expected: expect('application_ack', 'follow_up', 'Automatic acknowledgement: check again after the 10 days it announces.', { company: 'kestrel-ops.example', flags: ['application_ack'], due: '2026-12-28' }),
  },
  {
    event: email('h040', at('2026-12-15', '10:30'), ['Karim Benali', 'karim.benali@seraph.example'], 'Réponse automatique : RevOps Manager – Seraph Systems', 'Bonjour,\n\nJe suis absent jusqu’au 16 décembre inclus. Je vous répondrai à mon retour.\n\nKarim Benali', { 'auto-submitted': 'auto-replied' }),
    expected: expect('noise', 'none', 'Out-of-office reply from a recruiter, not from a prospect: nothing to do.', { crm_write: false }),
  },
];
