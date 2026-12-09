// Fictional companies and first messages used by the fixtures.
// Every domain uses the reserved .example TLD (RFC 2606): none of these
// companies or people exist. linkedin.com only appears as a notification sender.

import type { CompanyReference, OutboundMessage } from '../src/model.ts';

export const INBOX = 'inbox@ops.example';
export const OPERATOR = { name: 'The operator', email: 'operator@ops.example' };

export const COMPANIES: CompanyReference[] = [
  { key: 'brindle-labs.example', name: 'Brindle Labs', aliases: ['Brindle Labs SAS', 'Brindle'], domains: ['brindle-labs.example', 'brindle.example'], country: 'FR', city: 'Paris', remote_policy: 'full_remote', size: 45, sector: 'B2B SaaS' },
  { key: 'orvane.example', name: 'Orvane', aliases: ['Orvane SA'], domains: ['orvane.example'], country: 'FR', city: 'Lyon', remote_policy: 'onsite', size: 120, sector: 'Retail software' },
  { key: 'kestrel-ops.example', name: 'Kestrel Ops', aliases: ['Kestrel Ops B.V.'], domains: ['kestrel-ops.example'], country: 'NL', city: 'Amsterdam', remote_policy: 'full_remote', size: 80, sector: 'Logistics SaaS' },
  { key: 'talentis.example', name: 'Talentis Conseil', aliases: ['Talentis'], domains: ['talentis.example'], country: 'FR', city: 'Paris', remote_policy: 'agency', size: 15, sector: 'Recruitment agency' },
  { key: 'hartwell.example', name: 'Hartwell GmbH', aliases: ['Hartwell'], domains: ['hartwell.example'], country: 'DE', city: 'Berlin', remote_policy: 'hybrid', size: 200, sector: 'Industrial software' },
  { key: 'lumio-health.example', name: 'Lumio Health', aliases: ['Lumio Health GmbH', 'Lumio'], domains: ['lumio-health.example'], country: 'AT', city: 'Vienna', remote_policy: 'hybrid', size: 60, sector: 'Health tech' },
  { key: 'pinecrest.example', name: 'Pinecrest Data', aliases: ['Pinecrest'], domains: ['pinecrest.example'], country: 'US', city: 'Denver', remote_policy: 'remote_us', size: 300, sector: 'Data platform' },
  { key: 'nordlys.example', name: 'Nordlys Analytics', aliases: ['Nordlys'], domains: ['nordlys.example'], country: 'NO', city: 'Oslo', remote_policy: 'full_remote', size: 70, sector: 'Analytics' },
  { key: 'calderfinch.example', name: 'Calder & Finch', aliases: ['Calder and Finch'], domains: ['calderfinch.example'], country: 'GB', city: 'London', remote_policy: 'hybrid', size: 150, sector: 'E-commerce' },
  { key: 'verdane.example', name: 'Verdane Studio', aliases: ['Verdane'], domains: ['verdane.example'], country: 'FR', city: 'Paris', remote_policy: 'hybrid', size: 35, sector: 'Design studio' },
  { key: 'quillon.example', name: 'Quillon', aliases: ['Quillon SAS'], domains: ['quillon.example'], country: 'FR', city: 'Nantes', remote_policy: 'full_remote', size: 20, sector: 'Fintech' },
  { key: 'maplemoss.example', name: 'Maple & Moss', aliases: ['Maple and Moss'], domains: ['maplemoss.example'], country: 'IE', city: 'Dublin', remote_policy: 'full_remote', size: 90, sector: 'Consumer apps' },
  { key: 'seraph.example', name: 'Seraph Systems', aliases: ['Seraph'], domains: ['seraph.example'], country: 'FR', city: 'Paris', remote_policy: 'hybrid', size: 110, sector: 'Cybersecurity' },
  { key: 'tidewell.example', name: 'Tidewell', aliases: ['Tidewell S.L.'], domains: ['tidewell.example'], country: 'ES', city: 'Barcelona', remote_policy: 'full_remote', size: 50, sector: 'Travel tech' },
  { key: 'fennecpay.example', name: 'Fennec Pay', aliases: ['FennecPay'], domains: ['fennecpay.example'], country: 'FR', city: 'Paris', remote_policy: 'hybrid', size: 140, sector: 'Payments' },
  { key: 'amberlane.example', name: 'Amberlane', aliases: ['Amberlane SRL'], domains: ['amberlane.example'], country: 'BE', city: 'Brussels', remote_policy: 'full_remote', size: 65, sector: 'HR tech' },
  { key: 'corvid.example', name: 'Corvid Logistics', aliases: ['Corvid'], domains: ['corvid.example'], country: 'FR', city: 'Lille', remote_policy: 'onsite', size: 400, sector: 'Logistics' },
  { key: 'halden-rec.example', name: 'Halden Recruitment', aliases: ['Halden'], domains: ['halden-rec.example'], country: 'GB', city: 'Manchester', remote_policy: 'agency', size: 25, sector: 'Recruitment agency' },
  { key: 'juniperco.example', name: 'Juniper & Co', aliases: ['Juniper and Co', 'Juniper'], domains: ['juniperco.example'], country: 'FR', city: 'Bordeaux', remote_policy: 'full_remote', size: 30, sector: 'Marketing agency' },
  { key: 'sablier.example', name: 'Sablier', aliases: ['Sablier SAS'], domains: ['sablier.example'], country: 'FR', city: 'Paris', remote_policy: 'hybrid', size: 55, sector: 'E-commerce' },
  { key: 'pixelforge.example', name: 'Pixelforge', aliases: ['Pixelforge sp. z o.o.'], domains: ['pixelforge.example'], country: 'PL', city: 'Kraków', remote_policy: 'full_remote', size: 40, sector: 'Game tools' },
  { key: 'mares.example', name: 'Marés Digital', aliases: ['Mares Digital', 'Marés'], domains: ['mares.example'], country: 'PT', city: 'Lisbon', remote_policy: 'full_remote', size: 25, sector: 'Digital agency' },
];

const SUBJECT = (company: string) => `Une question sur la croissance de ${company}`;

/** First emails (J0) already sent by the sequence engine before the fixture period. */
export const OUTBOUND: OutboundMessage[] = [
  { message_id: '<out-001@ops.example>', contact: 'thomas-petit', name: 'Thomas Petit', email: 'thomas.petit@seraph.example', company: 'seraph.example', subject: SUBJECT('Seraph Systems'), sent_at: '2026-11-30T10:00:00+01:00', step: 0 },
  { message_id: '<out-002@ops.example>', contact: 'nora-vidal', name: 'Nora Vidal', email: 'nora.vidal@tidewell.example', company: 'tidewell.example', subject: SUBJECT('Tidewell'), sent_at: '2026-11-30T10:05:00+01:00', step: 0 },
  { message_id: '<out-003@ops.example>', contact: 'sofiane-haddad', name: 'Sofiane Haddad', email: 'sofiane@fennecpay.example', company: 'fennecpay.example', subject: SUBJECT('Fennec Pay'), sent_at: '2026-11-30T10:10:00+01:00', step: 0 },
  { message_id: '<out-004@ops.example>', contact: 'elise-janssens', name: 'Elise Janssens', email: 'elise.janssens@amberlane.example', company: 'amberlane.example', subject: SUBJECT('Amberlane'), sent_at: '2026-12-01T10:00:00+01:00', step: 0 },
  { message_id: '<out-005@ops.example>', contact: 'paul-mercier', name: 'Paul Mercier', email: 'paul.mercier@juniperco.example', company: 'juniperco.example', subject: SUBJECT('Juniper & Co'), sent_at: '2026-12-01T10:05:00+01:00', step: 0 },
  { message_id: '<out-006@ops.example>', contact: 'laura-chevalier', name: 'Laura Chevalier', email: 'laura.chevalier@sablier.example', company: 'sablier.example', subject: SUBJECT('Sablier'), sent_at: '2026-12-01T10:10:00+01:00', step: 0 },
  { message_id: '<out-007@ops.example>', contact: 'marc-dubois', name: 'Marc Dubois', email: 'marc.dubois@corvid.example', company: 'corvid.example', subject: SUBJECT('Corvid Logistics'), sent_at: '2026-12-02T10:00:00+01:00', step: 0 },
  { message_id: '<out-008@ops.example>', contact: 'clara-nguyen', name: 'Clara Nguyen', email: 'clara.nguyen@verdane.example', company: 'verdane.example', subject: SUBJECT('Verdane Studio'), sent_at: '2026-12-02T10:05:00+01:00', step: 0 },
  { message_id: '<out-009@ops.example>', contact: 'yann-le-goff', name: 'Yann Le Goff', email: 'yann.legoff@quillon.example', company: 'quillon.example', subject: SUBJECT('Quillon'), sent_at: '2026-12-02T10:10:00+01:00', step: 0 },
  { message_id: '<out-010@ops.example>', contact: 'emma-laurent', name: 'Emma Laurent', email: 'emma.laurent@brindle-labs.example', company: 'brindle-labs.example', subject: SUBJECT('Brindle Labs'), sent_at: '2026-12-03T10:00:00+01:00', step: 0 },
  { message_id: '<out-011@ops.example>', contact: 'ben-carter', name: 'Ben Carter', email: 'ben.carter@kestrel-ops.example', company: 'kestrel-ops.example', subject: 'A question about growth at Kestrel Ops', sent_at: '2026-12-03T10:05:00+01:00', step: 0 },
  { message_id: '<out-012@ops.example>', contact: 'zoe-martin', name: 'Zoé Martin', email: 'zoe.martin@juniperco.example', company: 'juniperco.example', subject: SUBJECT('Juniper & Co'), sent_at: '2026-12-03T10:10:00+01:00', step: 0 },
  { message_id: '<out-013@ops.example>', contact: 'agathe-simon', name: 'Agathe Simon', email: 'agathe.simon@seraph.example', company: 'seraph.example', subject: SUBJECT('Seraph Systems'), sent_at: '2026-12-03T10:15:00+01:00', step: 0 },
  { message_id: '<out-014@ops.example>', contact: 'helene-roux', name: 'Hélène Roux', email: 'h.roux@tidewell.example', company: 'tidewell.example', subject: SUBJECT('Tidewell'), sent_at: '2026-12-04T10:00:00+01:00', step: 0 },
  { message_id: '<out-015@ops.example>', contact: 'gaspard-leroy', name: 'Gaspard Leroy', email: 'gaspard.leroy@sablier.example', company: 'sablier.example', subject: SUBJECT('Sablier'), sent_at: '2026-12-04T10:05:00+01:00', step: 0 },
];
