// A third set of 41 fictional inbound events, kept apart for the second
// evaluation. They were written after the fixes of commit e203cb7, which came
// from the first evaluation, and labelled by hand from docs/routing.md and
// docs/data-model.md before the chain was run on them.
// Same fictional companies as the main set (fixtures/world.ts) plus companies
// outside the reference list, with its own first prospecting emails, read with
// an empty memory. Dates: Mon 4 to Fri 8 Jan 2027, Europe/Paris.

import type { OutboundMessage } from '../src/model.ts';
import type { Case } from './cases.ts';
import { at, bounce, email, expect, linkedin, mailing, noise, reply, telegram } from './helpers.ts';
import { OPERATOR } from './world.ts';

function first(n: string, name: string, address: string, company: string, companyName: string, sent_at: string): OutboundMessage {
  const contact = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return { message_id: `<gout-${n}@ops.example>`, contact, name, email: address, company, subject: `Une question sur la croissance de ${companyName}`, sent_at, step: 0 };
}

/** First emails (J0) sent by the sequence engine during the week. */
export const HOLDOUT_2_OUTBOUND: OutboundMessage[] = [
  first('001', 'Mélodie Arnaud', 'melodie.arnaud@amberlane.example', 'amberlane.example', 'Amberlane', at('2027-01-04', '10:00')),
  first('002', 'Karl Svensson', 'karl.svensson@nordlys.example', 'nordlys.example', 'Nordlys Analytics', at('2027-01-04', '10:05')),
  first('003', 'Pierre Gauthier', 'pierre.gauthier@verdane.example', 'verdane.example', 'Verdane Studio', at('2027-01-04', '10:10')),
  first('004', 'Laure Besson', 'laure.besson@corvid.example', 'corvid.example', 'Corvid Logistics', at('2027-01-04', '10:15')),
  first('005', 'Hugo Perrot', 'hugo.perrot@brindle-labs.example', 'brindle-labs.example', 'Brindle Labs', at('2027-01-05', '10:00')),
  first('006', 'Anaïs Leclerc', 'anais.leclerc@tidewell.example', 'tidewell.example', 'Tidewell', at('2027-01-05', '10:05')),
  first('007', 'Victor Hamon', 'victor.hamon@fennecpay.example', 'fennecpay.example', 'Fennec Pay', at('2027-01-05', '10:10')),
  first('008', 'Élodie Marchal', 'elodie.marchal@sablier.example', 'sablier.example', 'Sablier', at('2027-01-06', '09:00')),
  first('009', 'Samuel Roche', 'samuel.roche@juniperco.example', 'juniperco.example', 'Juniper & Co', at('2027-01-07', '09:30')),
  first('010', 'Inès Barbier', 'ines.barbier@seraph.example', 'seraph.example', 'Seraph Systems', at('2027-01-07', '09:45')),
];
const OUT = (n: number) => HOLDOUT_2_OUTBOUND[n - 1];

const YASMINE: [string, string] = ['Yasmine Haddou', 'yasmine.haddou@ortolan.example'];
const OLIVER: [string, string] = ['Oliver Grant', 'oliver.grant@calderfinch.example'];
const OLIVER_SUBJECT = 'CRM Manager – remote UK or Ireland';
const OLIVER_BODY = 'Hi,\n\nCalder & Finch is hiring a CRM Manager to own our lifecycle programmes. The role is remote from the UK or Ireland, £52,000.\nWould you be up for a chat?\n\nOliver Grant\nTalent Lead, Calder & Finch';
const CAMILLE_SUBJECT = 'Sales Ops Analyst – full remote';
const CAMILLE_BODY = 'Bonjour,\n\nPour l’un de nos clients, un éditeur logiciel nantais (Quillon), nous recherchons un·e Sales Ops Analyst en full remote depuis la France, 45 k€.\nÊtes-vous ouvert·e à un échange ?\n\nCamille Dorval\nConsultante, Talentis Conseil';

export const HOLDOUT_2: Case[] = [
  // Recruiters writing by email
  {
    event: email('g001', at('2027-01-04', '09:10'), YASMINE, 'Responsable CRM & Automation – Ortolan', 'Bonjour,\n\nOrtolan Software recrute un·e Responsable CRM & Automation, en full remote depuis n’importe quel pays de l’Union européenne. 48 à 52 k€ selon expérience.\nAuriez-vous un moment cette semaine ?\n\nYasmine Haddou\nTalent Acquisition, Ortolan Software'),
    expected: expect('recruiter_approach', 'act_today', 'Remote from any EU country, salary above the floor, CRM family.', { company: 'ortolan.example', contact: 'yasmine-haddou' }),
  },
  {
    event: email('g002', at('2027-01-04', '10:05'), ['Felix Wagner', 'felix.wagner@hartwell.example'], 'Marketing Operations Manager – Berlin (hybrid)', 'Hello,\n\nHartwell is looking for a Marketing Operations Manager in Berlin. Hybrid: three days a week in the office. €65k.\nWould this be of interest?\n\nFelix Wagner\nPeople & Culture, Hartwell GmbH'),
    expected: expect('recruiter_approach', 'decline', 'Hybrid in Berlin, outside the region.', { company: 'hartwell.example', contact: 'felix-wagner', flags: ['hybrid_outside_region'] }),
  },
  {
    event: email('g003', at('2027-01-04', '11:20'), ['Chiara Bassi', 'chiara.bassi@nordlys.example'], 'RevOps Specialist – remote (CET ± 2h)', 'Hi,\n\nNordlys is hiring a RevOps Specialist. Fully remote, from any country within CET ± 2 hours. €52k.\nShall we set up a call?\n\nChiara Bassi\nTalent Partner, Nordlys Analytics'),
    expected: expect('recruiter_approach', 'act_today', 'No region word, but Nordlys is a European company of the reference list; Nordlys is being prospected.', { company: 'nordlys.example', contact: 'chiara-bassi', flags: ['prospect_company'] }),
  },
  {
    event: email('g004', at('2027-01-04', '14:30'), ['Hélène Vasseur', 'helene.vasseur@fennecpay.example'], 'Lifecycle Marketing Lead – Paris (hybride)', 'Bonjour,\n\nFennec Pay recrute un·e Lifecycle Marketing Lead : 2 jours de présence par semaine dans nos bureaux de Paris 9e, 55-60 k€ selon profil.\nSeriez-vous intéressé·e ?\n\nHélène Vasseur\nRecrutement, Fennec Pay'),
    expected: expect('recruiter_approach', 'act_today', 'Hybrid in Paris; the first email to Fennec Pay goes out the next day.', { company: 'fennecpay.example', contact: 'helene-vasseur' }),
  },
  {
    event: email('g005', at('2027-01-05', '09:00'), ['Marco Ricci', 'marco@quietfield.example'], 'Growth Marketing Manager – Milan office', 'Hi,\n\nQuietfield is hiring a Growth Marketing Manager for our Milan office, on site five days a week. €50k.\nInterested?\n\nMarco Ricci\nHead of Talent, Quietfield'),
    expected: expect('recruiter_approach', 'decline', 'On site in Milan, outside the region.', { company: 'quietfield.example', contact: 'marco-ricci', flags: ['onsite_outside_region'] }),
  },
  {
    event: email('g006', at('2027-01-05', '10:40'), ['Sophie Lenoir', 'sophie.lenoir@orvane.example'], 'Chargé·e de marketing automation – Lyon', 'Bonjour,\n\nOrvane recrute un·e Chargé·e de marketing automation. Poste basé à Lyon, sur site, 38 k€.\nLe poste vous intéresse-t-il ?\n\nSophie Lenoir\nRH, Orvane'),
    expected: expect('recruiter_approach', 'decline', 'On site in Lyon: the place fails before the salary.', { company: 'orvane.example', contact: 'sophie-lenoir', flags: ['onsite_outside_region'] }),
  },
  {
    event: email('g007', at('2027-01-05', '11:15'), ['James Okafor', 'james.okafor@pinecrest.example'], 'Lifecycle Marketing Manager (Remote, EMEA)', 'Hi,\n\nPinecrest Data is building its EMEA team and hiring a Lifecycle Marketing Manager, remote across EMEA, €58k.\nOpen to a conversation?\n\nJames Okafor\nRecruiter, Pinecrest Data'),
    expected: expect('recruiter_approach', 'act_today', 'Remote across EMEA; the message overrides what the reference list says about the company.', { company: 'pinecrest.example', contact: 'james-okafor' }),
  },
  {
    event: email('g008', at('2027-01-05', '15:00'), ['Lena Hoffmann', 'lena.hoffmann@lumio-health.example'], 'Senior CRM Manager – remote (Austria/Germany)', 'Hello,\n\nLumio Health is hiring a Senior CRM Manager, remote from Austria or Germany, €70k.\nWould you like to hear more?\n\nLena Hoffmann\nTalent Acquisition, Lumio Health'),
    expected: expect('recruiter_approach', 'to_qualify', 'Senior title: a human looks first.', { company: 'lumio-health.example', contact: 'lena-hoffmann', flags: ['senior_title'] }),
  },
  {
    event: email('g009', at('2027-01-06', '09:30'), ['Camille Dorval', 'c.dorval@talentis.example'], CAMILLE_SUBJECT, CAMILLE_BODY),
    expected: expect('recruiter_approach', 'act_today', 'Agency of the reference list naming its client.', { company: 'talentis.example', contact: 'camille-dorval', flags: ['agency', 'hiring_company:quillon.example'] }),
  },
  {
    event: email('g010', at('2027-01-06', '10:15'), ['Peter Lindqvist', 'peter@crestline-search.example'], 'GTM Engineer – fully remote, Europe', 'Hi,\n\nOn behalf of a client in the fintech space, I’m looking for a GTM Engineer, fully remote within Europe, €70k plus equity.\nCould we talk this week?\n\nPeter Lindqvist\nCrestline Search'),
    expected: expect('recruiter_approach', 'to_qualify', 'Agency outside the reference list; its client is not named.', { company: 'crestline-search.example', contact: 'peter-lindqvist', missing: ['hiring_company'], flags: ['agency'] }),
  },
  {
    event: email('g011', at('2027-01-06', '11:40'), ['Aurélie Martin', 'aurelie@cobalt-studio.example'], 'Product Ops Manager — remote', 'Bonjour,\n\nCobalt Studio ouvre un poste de Product Ops Manager. Le poste est en remote total, ouvert aux candidats basés en Europe de l’Ouest, 50 k€.\nOn en parle ?\n\nAurélie Martin\nCobalt Studio'),
    expected: expect('recruiter_approach', 'act_today', 'Remote within Western Europe.', { company: 'cobalt-studio.example', contact: 'aurelie-martin' }),
  },
  {
    event: email('g012', at('2027-01-06', '14:00'), ['Diane Fournier', 'diane.fournier@sablier.example'], 'Head of CRM – Sablier', 'Bonjour,\n\nSablier recrute son ou sa Head of CRM, à Paris, en hybride (3 jours sur site), 75 k€.\nAuriez-vous un moment pour en parler ?\n\nDiane Fournier\nTalent, Sablier'),
    expected: expect('recruiter_approach', 'to_qualify', 'Senior title; Sablier received its first email this morning.', { company: 'sablier.example', contact: 'diane-fournier', flags: ['senior_title', 'prospect_company'] }),
  },
  {
    event: email('g013', at('2027-01-07', '09:20'), OLIVER, OLIVER_SUBJECT, OLIVER_BODY),
    expected: expect('recruiter_approach', 'act_today', 'Remote from the UK or Ireland is not UK only; salary in pounds, above the floor.', { company: 'calderfinch.example', contact: 'oliver-grant', flags: ['gbp_salary'] }),
  },
  {
    event: email('g014', at('2027-01-07', '10:00'), ['Recrutement Brioche', 'recrutement@brioche.example'], 'Chargé·e CRM – CDI', 'Bonjour,\n\nNous recrutons un·e Chargé·e CRM en CDI, poste en full remote, 30 k€ brut annuel.\nRépondez à ce message si le poste vous intéresse.\n\nL’équipe recrutement, Brioche Digitale'),
    expected: expect('recruiter_approach', 'decline', 'Salary below the floor; shared address with no person behind it.', { company: 'brioche.example', missing: ['contact_name'], flags: ['below_salary_floor'] }),
  },
  {
    event: email('g015', at('2027-01-07', '16:30'), YASMINE, 'Re: Responsable CRM & Automation – Ortolan', 'Bonjour,\n\nJe me permets de revenir vers vous : seriez-vous disponible lundi 11 janvier à 11h pour un premier échange avec notre CMO ?\n\nYasmine'),
    expected: expect('recruiter_approach', 'act_today', 'The recruiter writes again with a dated slot to confirm.', { company: 'ortolan.example', contact: 'yasmine-haddou', flags: ['recruiter_follow_up', 'interview_invite'] }),
  },
  {
    event: email('g016', at('2027-01-08', '09:45'), ['James Okafor', 'james.okafor@pinecrest.example'], 'Re: Lifecycle Marketing Manager (Remote, EMEA)', 'Thanks for your reply! Here’s my calendar, grab any 30-minute slot next week: https://pinecrest.example/meet/james\n\nJames'),
    expected: expect('recruiter_approach', 'act_today', 'A link to pick a slot.', { company: 'pinecrest.example', contact: 'james-okafor', flags: ['interview_scheduling'] }),
  },
  {
    event: email('g017', at('2027-01-08', '11:00'), ['Chiara Bassi', 'chiara@nordlys.example'], 'Quick question', 'Hi again,\n\nQuick question on the RevOps Specialist role: would you be open to a 6-month freelance contract first?\n\nChiara'),
    expected: expect('recruiter_approach', 'act_today', 'Same recruiter from a shorter address on the same domain.', { company: 'nordlys.example', contact: 'chiara-bassi', flags: ['alias_address'] }),
  },
  {
    event: email('g018', at('2027-01-08', '15:20'), ['Sophie Lenoir', 'sophie.lenoir@orvane.example'], 'Re: Chargé·e de marketing automation – Lyon', 'Bonjour,\n\nBonne nouvelle : le poste peut finalement s’ouvrir à 2 jours de télétravail par semaine, toujours basé à Lyon.\nCela change-t-il votre réponse ?\n\nSophie'),
    expected: expect('recruiter_approach', 'decline', 'Now hybrid, still in Lyon: declined again for the new reason.', { company: 'orvane.example', contact: 'sophie-lenoir', flags: ['hybrid_outside_region'] }),
  },

  // LinkedIn notification emails
  {
    event: linkedin('g019', at('2027-01-04', '12:30'), 'message', 'Nadia Ferreira', 'Recruiter at Marés Digital', 'Hi! We are hiring a Marketing Automation Specialist, remote from Portugal or Spain, €45k. Interested?'),
    expected: expect('linkedin_message', 'act_today', 'Recruiter message through LinkedIn; no email address known.', { company: 'mares.example', contact: 'nadia-ferreira', missing: ['email'], flags: ['linkedin'] }),
  },
  {
    event: linkedin('g020', at('2027-01-05', '08:15'), 'accepted', 'Sofia Marchetti', 'VP Marketing chez Quietfield'),
    expected: expect('linkedin_invite_accepted', 'follow_up', 'Invitation accepted; Quietfield is not known yet at this point.', { contact: 'sofia-marchetti', missing: ['email'], flags: ['linkedin'], due: '2027-01-07' }),
  },
  {
    event: linkedin('g021', at('2027-01-06', '13:00'), 'view', '', '', '3 recruteurs ont consulté votre profil cette semaine.'),
    expected: expect('linkedin_profile_view', 'none', 'Profile views: no person, no action.', { crm_write: false, flags: ['linkedin'] }),
  },
  {
    event: linkedin('g022', at('2027-01-07', '08:00'), 'digest'),
    expected: noise(['linkedin']),
  },
  {
    event: linkedin('g023', at('2027-01-07', '12:10'), 'message', 'Karl Svensson', 'Head of Growth at Nordlys Analytics', 'Thanks for the email, happy to chat. Could you send me a few times next week?'),
    expected: expect('linkedin_message', 'act_today', 'A prospect answers on LinkedIn: the email sequence stops too.', { company: 'nordlys.example', contact: 'karl-svensson', flags: ['linkedin', 'known_prospect', 'stop_sequence'] }),
  },

  // Answers to prospecting
  {
    event: reply('g024', at('2027-01-05', '16:20'), ['Pierre Gauthier', 'pierre.gauthier@verdane.example'], OUT(3), 'Bonjour,\n\nSujet intéressant. Je vous propose jeudi 7 janvier à 15h, en visio ?\n\nPierre'),
    expected: expect('prospect_reply_positive', 'act_today', 'Yes, with a slot proposed by the prospect, not confirmed yet.', { company: 'verdane.example', contact: 'pierre-gauthier', flags: ['stop_sequence'] }),
  },
  {
    event: reply('g025', at('2027-01-06', '10:30'), ['Laure Besson', 'laure.besson@corvid.example'], OUT(4), 'Bonjour,\n\nCe n’est pas prioritaire pour nous en ce moment. Recontactez-moi en mars.\n\nLaure Besson'),
    expected: expect('prospect_reply_not_now', 'follow_up', 'Not now: first business day of March.', { company: 'corvid.example', contact: 'laure-besson', flags: ['stop_sequence'], due: '2027-03-01' }),
  },
  {
    event: reply('g026', at('2027-01-06', '15:45'), ['Hugo Perrot', 'hugo.perrot@brindle-labs.example'], OUT(5), 'Bonjour,\n\nJe ne suis plus en charge du marketing : c’est Clémence Duval (clemence.duval@brindle-labs.example) qui a repris le sujet.\n\nHugo'),
    expected: expect('prospect_reply_referral', 'act_today', 'Points to a colleague, with her address.', { company: 'brindle-labs.example', contact: 'hugo-perrot', flags: ['stop_sequence', 'referral:clemence-duval'] }),
  },
  {
    event: reply('g027', at('2027-01-07', '11:00'), ['Anaïs Leclerc', 'anais.leclerc@tidewell.example'], OUT(6), 'Bonjour,\n\nMerci, mais ce n’est pas un besoin chez nous.\n\nBonne journée,\nAnaïs'),
    expected: expect('prospect_reply_negative', 'none', 'A clear no: the opportunity is closed.', { company: 'tidewell.example', contact: 'anais-leclerc', flags: ['stop_sequence', 'closed_lost'] }),
  },
  {
    event: reply('g028', at('2027-01-07', '09:31'), ['Samuel Roche', 'samuel.roche@juniperco.example'], OUT(9), 'Bonjour,\n\nJe suis en congé jusqu’au lundi 18 janvier. Je traiterai votre message à mon retour.\n\nSamuel Roche', { subjectPrefix: 'Réponse automatique : ', headers: { 'auto-submitted': 'auto-replied' } }),
    expected: expect('auto_reply_ooo', 'follow_up', 'Out of office until Monday 18 January: the next step moves to the next business day after it.', { company: 'juniperco.example', contact: 'samuel-roche', flags: ['shift_sequence'], due: '2027-01-19' }),
  },
  {
    event: bounce('g029', at('2027-01-07', '09:46'), OUT(10)),
    expected: expect('bounce', 'to_qualify', 'The address bounced: find another one.', { company: 'seraph.example', contact: 'ines-barbier', missing: ['valid_email'], flags: ['invalid_email', 'stop_sequence'] }),
  },
  {
    event: reply('g030', at('2027-01-08', '10:00'), ['Mélodie Arnaud', 'melodie.arnaud@amberlane.example'], OUT(1), 'Please remove me from your mailing list.'),
    expected: expect('prospect_unsubscribe', 'none', 'Opt-out in English: suppression list.', { company: 'amberlane.example', contact: 'melodie-arnaud', flags: ['stop_sequence', 'suppress'] }),
  },
  {
    event: reply('g031', at('2027-01-08', '14:10'), ['Accueil Fennec Pay', 'accueil@fennecpay.example'], OUT(7), 'Bonjour,\n\nM. Hamon est en congé paternité jusqu’en mars. Je vous invite à écrire à notre équipe marketing.\n\nL’accueil, Fennec Pay'),
    expected: expect('third_party_reply', 'to_qualify', 'Someone else answered for the prospect: a human decides.', { company: 'fennecpay.example', missing: ['contact_name'], flags: ['third_party_reply'] }),
  },

  // Quick entries from Telegram
  {
    event: telegram('g032', at('2027-01-04', '19:00'), '/contact Clara Weiss, Marketing Director @ Hartwell GmbH (hartwell.example), Berlin — invitation LinkedIn envoyée'),
    expected: expect('quick_entry', 'follow_up', 'Invitation sent: check again in 3 business days. Hartwell is in Germany.', { company: 'hartwell.example', contact: 'clara-weiss', missing: ['email'], flags: ['linkedin_invite_sent', 'no_cold_email_country', 'linkedin_only'], due: '2027-01-07' }),
  },
  {
    event: telegram('g033', at('2027-01-05', '20:15'), '/contact Romain Faure @ Quietfield — rencontré au meetup, recommandé par Marco'),
    expected: expect('quick_entry', 'act_today', 'A recommended contact at a company first seen this morning.', { company: 'quietfield.example', contact: 'romain-faure', missing: ['email'], flags: ['referral'] }),
  },
  {
    event: telegram('g034', at('2027-01-06', '18:30'), '/contact Clémence Duval @ Brindle Labs — rendez-vous le 12 janvier'),
    expected: expect('quick_entry', 'follow_up', 'A dated meeting; her address came with the referral.', { company: 'brindle-labs.example', contact: 'clemence-duval', flags: ['meeting'], due: '2027-01-12' }),
  },
  {
    event: telegram('g035', at('2027-01-07', '19:30'), '/contact Sarah, rencontrée au salon'),
    expected: expect('quick_entry', 'to_qualify', 'A first name only, no company: nothing can be written.', { crm_write: false, missing: ['last_name', 'company'] }),
  },
  {
    event: telegram('g036', at('2027-01-08', '18:00'), '/contact Oliver Grant @ Calder & Finch — entretien le 14 janvier à 15h'),
    expected: expect('quick_entry', 'follow_up', 'Interview on 14 January.', { company: 'calderfinch.example', contact: 'oliver-grant', flags: ['interview'], due: '2027-01-14' }),
  },

  // Noise, scams, automatic messages and repeats
  {
    event: mailing('g037', at('2027-01-04', '07:30'), ['RevOps Digest', 'digest@revopsweekly.example'], 'RevOps Digest : les tendances 2027', 'Cette semaine : dix prédictions pour 2027 et un modèle de tableau de bord à télécharger.'),
    expected: noise(),
  },
  {
    event: email('g038', at('2027-01-05', '13:00'), ['Opportunité Pro', 'job@travail-maison.example'], 'Travaillez depuis chez vous : 450 € par jour', 'Bonjour,\n\nNous recherchons des assistants à domicile, 450 € par jour, sans expérience. Envoyez-nous une copie de votre carte bancaire pour activer votre compte.\n\nL’équipe'),
    expected: expect('noise', 'none', 'Scam pattern: never written to the CRM.', { crm_write: false, flags: ['suspicious'] }),
  },
  {
    event: email('g039', at('2027-01-06', '16:00'), ['Pixelforge Careers', 'careers@pixelforge.example'], 'Thanks for applying to Pixelforge', 'Hi,\n\nThanks for applying! Our team reviews every application and will reply within two weeks.\n\nPixelforge Careers', { 'auto-submitted': 'auto-generated' }),
    expected: expect('application_ack', 'follow_up', 'Automatic acknowledgement: check again after the two weeks it announces.', { company: 'pixelforge.example', flags: ['application_ack'], due: '2027-01-20' }),
  },
  {
    event: email('g040', at('2027-01-07', '17:00'), [OPERATOR.name, OPERATOR.email], `Fwd: ${OLIVER_SUBJECT}`, `---------- Forwarded message ---------\nFrom: Oliver Grant <oliver.grant@calderfinch.example>\nDate: Thu, Jan 7, 2027 at 9:20 AM\nSubject: ${OLIVER_SUBJECT}\n\n${OLIVER_BODY}`),
    expected: expect('recruiter_approach', 'none', 'Manual forward of a message already received: nothing new.', { crm_write: false, company: 'calderfinch.example', contact: 'oliver-grant', flags: ['forwarded', 'same_message_as:g013'] }),
  },
  {
    event: email('g041', at('2027-01-08', '08:00'), ['Camille Dorval', 'c.dorval@talentis.example'], CAMILLE_SUBJECT, CAMILLE_BODY, { 'message-id': '<g009@talentis.example>' }),
    expected: expect('recruiter_approach', 'none', 'Same Message-ID delivered again.', { crm_write: false, company: 'talentis.example', contact: 'camille-dorval', flags: ['exact_duplicate_message'] }),
  },
];
