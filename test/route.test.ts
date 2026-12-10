// Checks of the routing chain: helpers on small inputs, a few events that are
// not in the fixtures, and the replay of the fixture set against its labels.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CompanyDirectory } from '../src/companies.ts';
import { loadConfig } from '../src/config.ts';
import { addBusinessDays, dueFromText, formatDay, returnFromAbsence } from '../src/dates.ts';
import { jobFacts, parseQuickEntry, roleFromSubject, unwrapForward } from '../src/extract.ts';
import type { CompanyReference, InboundEmail, InboundTelegram, OutboundMessage } from '../src/model.ts';
import { replayFixtures } from '../src/replay.ts';
import { Router } from '../src/route.ts';

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)), 'utf8');
const config = loadConfig(fileURLToPath(new URL('../config/example.json', import.meta.url)));
const companies = JSON.parse(fixture('companies.json')) as CompanyReference[];
const outbound = fixture('outbound.jsonl').split('\n').filter(Boolean).map((line) => JSON.parse(line) as OutboundMessage);
const directory = new CompanyDirectory(companies);
const day = (iso: string) => ({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)) });

function email(id: string, from: [string, string], subject: string, body: string, headers: Record<string, string> = {}): InboundEmail {
  return {
    id, channel: 'email', received_at: '2026-12-14T10:00:00+01:00', from: { name: from[0], email: from[1] },
    to: config.senders.mailbox, subject, body, headers: { 'message-id': `<${id}@test.example>`, ...headers },
  };
}

test('business days skip the weekend', () => {
  assert.equal(formatDay(addBusinessDays(day('2026-12-11'), 2)), '2026-12-15');
  assert.equal(formatDay(addBusinessDays(day('2026-12-05'), 1)), '2026-12-07');
});

test('due dates read from wording', () => {
  const wed = day('2026-12-09');
  assert.equal(formatDay(dueFromText('la semaine prochaine', wed)!), '2026-12-14');
  assert.equal(formatDay(dueFromText('call jeudi', wed)!), '2026-12-10');
  assert.equal(formatDay(dueFromText('entretien jeudi 10/12 à 11 h', wed)!), '2026-12-10');
  assert.equal(formatDay(dueFromText('en janvier : relancez-moi après le 6', wed)!), '2027-01-07');
  assert.equal(formatDay(dueFromText('reach out again in March', wed)!), '2027-03-01');
  assert.equal(formatDay(dueFromText('nous revenons vers vous sous 10 jours', wed)!), '2026-12-21');
  assert.equal(formatDay(returnFromAbsence('Je suis absente jusqu’au 15 décembre inclus', wed)!), '2026-12-16');
  assert.equal(dueFromText('merci pour votre message', wed), null);
});

test('forwarded messages are unwrapped, in French and in English', () => {
  const fr = unwrapForward('-------- Message transféré --------\nDe : Ada Lys <ada@lys.example>\nDate : lun.\nObjet : Poste CRM\n\nBonjour,\nTexte');
  assert.deepEqual(fr, { from: { name: 'Ada Lys', email: 'ada@lys.example' }, subject: 'Poste CRM', body: 'Bonjour,\nTexte' });
  const en = unwrapForward('---------- Forwarded message ---------\nFrom: Bo Ek <bo@ek.example>\nDate: Mon\nSubject: Hello\n\nHi');
  assert.equal(en?.from.email, 'bo@ek.example');
  assert.equal(unwrapForward('Bonjour, pas de transfert ici.'), null);
});

test('job facts: role, work mode, place and salary', () => {
  const lille = jobFacts({ subject: 'Responsable Sales Ops – Lille (sur site 4 j/5)', body: 'Poste à Lille, 4 jours sur 5 sur site, 47 k€.' }, config, directory);
  assert.equal(lille.role, 'Responsable Sales Ops');
  assert.equal(lille.mode, 'onsite');
  assert.equal(lille.inRegion, false);
  assert.equal(lille.salaryEur, 47000);
  const paris = jobFacts({ subject: 'Chargé·e Growth', body: 'À Paris, avec 2 jours de télétravail par semaine. 42 à 46 k€.' }, config, directory);
  assert.equal(paris.mode, 'hybrid');
  assert.equal(paris.inRegion, true);
  assert.equal(paris.salaryEur, 46000);
  const pounds = jobFacts({ subject: 'Ops role', body: 'Fully remote across EMEA, £48k.' }, config, directory);
  assert.equal(pounds.remoteScope, 'europe');
  assert.equal(pounds.currency, 'GBP');
  assert.equal(pounds.salaryEur, Math.round(48000 * config.filters.salary_fx_to_eur.GBP));
  const us = jobFacts({ subject: 'Lifecycle Marketing Manager (Remote – US)', body: 'US-based candidates only.' }, config, directory);
  assert.equal(us.remoteScope, 'us_only');
  assert.equal(roleFromSubject('Re: Poste Growth Ops Manager chez Brindle Labs (full remote, Europe)', config.filters.role_families), 'Growth Ops Manager');
  assert.equal(roleFromSubject('Votre profil – Quillon', config.filters.role_families), null);
});

test('quick entries are parsed with optional parts', () => {
  assert.deepEqual(parseQuickEntry('/contact Jonas Weber, COO @ Hartwell GmbH (hartwell.example), Berlin — prospect', directory), {
    name: 'Jonas Weber', title: 'COO', companyName: 'Hartwell GmbH', domain: 'hartwell.example', city: 'Berlin', email: null, note: 'prospect',
  });
  assert.equal(parseQuickEntry('/contact Brindle Labs — relancer Emma', directory)?.companyName, 'Brindle Labs');
  assert.equal(parseQuickEntry('/contact ana.silva@mares.example', directory)?.email, 'ana.silva@mares.example');
  assert.equal(parseQuickEntry('bonjour', directory), null);
});

test('a role outside the configured families is declined', () => {
  const router = new Router(config, companies, outbound);
  const d = router.route(email('t1', ['Sara Lind', 'sara.lind@acme.example'], 'Account Executive – remote Europe', 'Hi,\n\nWe are hiring an Account Executive, fully remote across Europe, €60k.\n\nSara Lind\nRecruiter, Acme'));
  assert.equal(d.queue, 'decline');
  assert.deepEqual(d.flags, ['outside_role_families']);
});

test('a message delivered twice is written once', () => {
  const router = new Router(config, companies, outbound);
  const body = 'Hello,\n\nWe are hiring a Growth Manager, hybrid with 2 days a week in our Paris office, €50k–55k.\n\nTom';
  const first = router.route(email('t2', ['Tom Ray', 'tom.ray@acme.example'], 'Growth Manager – Paris', body));
  const again = router.route({ ...email('t3', ['Tom Ray', 'tom.ray@acme.example'], 'Growth Manager – Paris', body), headers: { 'message-id': '<t2@test.example>' } });
  assert.equal(first.queue, 'act_today');
  assert.equal(again.queue, 'none');
  assert.equal(again.crm_write, false);
  assert.equal(again.duplicate_of, 't2');
});

test('replay of the fixture set matches every label', () => {
  const { differences } = replayFixtures(config);
  assert.deepEqual(differences, []);
});

test('"après le" with a month, and other ways to name Europe', () => {
  const wed = day('2026-12-16');
  assert.equal(formatDay(dueFromText('Recontactez-moi après le 3 mars', wed)!), '2027-03-04');
  assert.equal(formatDay(dueFromText('Please follow up after the 8th of January', wed)!), '2027-01-11');
  assert.equal(formatDay(dueFromText('after February 2 works for us', wed)!), '2027-02-03');
  assert.equal(formatDay(dueFromText('relancez-moi après le 10', wed)!), '2027-01-11', 'a day already past this month is next month');
  for (const wording of ['100 % télétravail, depuis un pays de l’UE', 'remote anywhere in the European Union', 'Remote (EEA)']) {
    assert.equal(jobFacts({ subject: 'CRM Manager', body: wording }, config, directory).remoteScope, 'europe', wording);
  }
  assert.equal(jobFacts({ subject: 'CRM Manager', body: 'full remote' }, config, directory).remoteScope, 'unspecified');
});

test('an agency outside the reference list, and other interview wording', () => {
  const router = new Router(config, companies, outbound);
  const agency = router.route(email('w1', ['Inès Caradec', 'ines@talentbridge.example'], 'Lifecycle Manager',
    'Bonjour,\n\nPour le compte de l’un de nos clients, nous cherchons un·e Lifecycle Manager à Paris, 2 jours de télétravail, 50 k€.\n\nInès'));
  assert.ok(agency.flags.includes('agency'));
  assert.deepEqual([agency.queue, agency.missing], ['to_qualify', ['hiring_company']]);

  const invite = router.route(email('w2', ['Inès Caradec', 'ines@talentbridge.example'], 'Re: Lifecycle Manager',
    'Le client propose un entretien le mardi 12 janvier à 10h30, cela vous convient-il ?'));
  assert.ok(invite.flags.includes('interview_invite'));

  const booking = router.route(email('w3', ['Inès Caradec', 'ines@talentbridge.example'], 'Re: Lifecycle Manager',
    'Choisissez un créneau qui vous arrange : https://meet.talentbridge.example/ines'));
  assert.ok(booking.flags.includes('interview_scheduling'));
});

test('a polite no, salaries written in full, and acknowledgements that count in weeks', () => {
  const router = new Router(config, companies, outbound);
  const no = router.route(email('x1', ['Nora Vidal', 'nora.vidal@tidewell.example'], 'Re: Une question sur la croissance de Tidewell',
    'Bonjour,\n\nNous n’avons aucun besoin sur ce sujet pour l’instant.\n\nNora', { 'in-reply-to': '<out-002@ops.example>' }));
  assert.deepEqual([no.type, no.queue], ['prospect_reply_negative', 'none']);

  const euros = jobFacts({ subject: 'Ops role', body: 'Full remote depuis la France, € 48 000 brut.' }, config, directory);
  assert.deepEqual([euros.salaryEur, euros.currency], [48000, 'EUR']);
  const dots = jobFacts({ subject: 'Ops role', body: 'Salaire : 45.000 euros.' }, config, directory);
  assert.equal(dots.salaryEur, 45000);

  assert.equal(formatDay(dueFromText('Nous revenons vers vous sous trois semaines.', day('2027-02-01'))!), '2027-02-22');
  assert.equal(formatDay(dueFromText('We will be in touch within a week.', day('2027-02-01'))!), '2027-02-08');
});

test('a company named without its domain is linked to a domain already seen, never invented', () => {
  const router = new Router(config, companies, outbound);
  const before = router.route(email('y1', ['LinkedIn', 'invitations@linkedin.com'], 'Lina Morel a accepté votre invitation',
    'Lina Morel\nHead of CRM chez Mistral Peak'));
  assert.equal(before.company, null, 'no domain seen yet for Mistral Peak');
  router.route(email('y2', ['Paul Girard', 'paul.girard@mistralpeak.example'], 'CRM Lead – full remote',
    'Bonjour,\n\nMistral Peak recrute un·e CRM Lead en full remote depuis la France, 55 k€.\n\nPaul Girard'));
  const quick: InboundTelegram = { id: 'y3', channel: 'telegram', received_at: '2026-12-14T19:00:00+01:00', text: '/contact Hugo Brun @ Mistral Peak — rencontré au salon' };
  assert.equal(router.route(quick).company, 'mistralpeak.example');

  const desk = router.route(email('y4', ['Accueil Tidewell', 'accueil@tidewell.example'], 'Re: Une question sur la croissance de Tidewell',
    'Bonjour,\n\nMme Vidal est absente ce mois-ci, écrivez plutôt à l’équipe marketing.\n\nL’accueil', { 'in-reply-to': '<out-002@ops.example>' }));
  assert.deepEqual([desk.type, desk.contact, desk.missing], ['third_party_reply', null, ['contact_name']]);
});

test('opt-outs in other words, quoted text, English out-of-office replies and LinkedIn "not now"', () => {
  const router = new Router(config, companies, outbound);
  const off = router.route(email('z1', ['Thomas Petit', 'thomas.petit@seraph.example'], 'Re: Une question sur la croissance de Seraph Systems',
    'Bonjour,\n\nMerci de me retirer de vos fichiers.\n\nThomas', { 'in-reply-to': '<out-001@ops.example>' }));
  assert.deepEqual([off.type, off.queue, off.flags.includes('suppress')], ['prospect_unsubscribe', 'none', true]);
  const dont = router.route(email('z2', ['Nora Vidal', 'nora.vidal@tidewell.example'], 'Re: Une question sur la croissance de Tidewell',
    'Please don’t email me again.', { 'in-reply-to': '<out-002@ops.example>' }));
  assert.equal(dont.type, 'prospect_unsubscribe');

  const quoted = router.route(email('z3', ['Sofiane Haddad', 'sofiane@fennecpay.example'], 'Re: Une question sur la croissance de Fennec Pay',
    'Oui, volontiers. Appelons-nous jeudi.\n\nLe lun. 30 nov. 2026 à 10:10, The operator <operator@ops.example> a écrit :\n> Bonjour Sofiane,\n> Pour ne plus recevoir ces messages, répondez STOP.',
    { 'in-reply-to': '<out-003@ops.example>' }));
  assert.deepEqual([quoted.type, quoted.queue], ['prospect_reply_positive', 'act_today'], 'the quoted opt-out notice is not read');

  const away = new Router(config, companies, outbound).route(email('z4', ['Elise Janssens', 'elise.janssens@amberlane.example'], 'Automatic reply: Une question sur la croissance de Amberlane',
    'I am away from the office until Friday 18 December.', { 'in-reply-to': '<out-004@ops.example>', 'auto-submitted': 'auto-replied' }));
  assert.deepEqual([away.type, away.due], ['auto_reply_ooo', '2026-12-21']);

  const later = new Router(config, companies, outbound).route(email('z5', ['Elise Janssens via LinkedIn', 'messages-noreply@linkedin.com'], 'Elise Janssens vous a envoyé un message',
    'Elise Janssens\nCMO at Amberlane\n\n« Pas pour le moment, peut-être en février. »\n\nRépondre sur LinkedIn'));
  assert.deepEqual([later.queue, later.due], ['follow_up', '2027-02-01']);
});

test('hybrid written as remote days, agencies acting on behalf of a client, confirmed calls and 24-hour times', () => {
  const hybrid = jobFacts({ subject: 'CRM Manager', body: 'Based in Berlin, with three home days per week.' }, config, directory);
  assert.deepEqual([hybrid.mode, hybrid.inRegion], ['hybrid', false]);
  const french = jobFacts({ subject: 'CRM Manager', body: 'Poste à Lyon, deux jours de télétravail.' }, config, directory);
  assert.equal(french.mode, 'hybrid');

  const router = new Router(config, companies, outbound);
  const first = router.route(email('w1', ['Ana Ruiz', 'ana@northgate-search.example'], 'Lifecycle Manager – remote (EU)',
    'Bonjour,\n\nJe recrute pour le compte d’un éditeur SaaS un·e Lifecycle Manager, full remote depuis l’UE, 55 k€.\n\nAna Ruiz'));
  assert.deepEqual([first.queue, first.flags, first.missing], ['to_qualify', ['agency'], ['hiring_company']]);
  const named = router.route(email('w2', ['Ana Ruiz', 'ana@northgate-search.example'], 'Re: Lifecycle Manager – remote (EU)',
    'Bonjour,\n\nLe client est Kestrel Ops. Would Tuesday 15 December at 14:30 suit you for a call?\n\nAna'));
  assert.deepEqual([named.queue, named.flags], ['act_today', ['agency', 'hiring_company:kestrel-ops.example', 'interview_invite']]);

  const yes = router.route(email('w3', ['Elise Janssens', 'elise.janssens@amberlane.example'], 'Re: Une question sur la croissance de Amberlane',
    'Bonjour,\n\nC’est confirmé pour mardi 10h.\n\nElise', { 'in-reply-to': '<out-004@ops.example>' }));
  assert.ok(yes.flags.includes('meeting'));
});
