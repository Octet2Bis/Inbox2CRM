# Data model and fixtures

This page describes what the routing chain reads, what it writes to the CRM, and how the labelled fixtures are built. Everything here uses fictional data.

## Inputs

The chain reads two kinds of events (types in `src/model.ts`):

| Channel | How it arrives | Examples |
|---|---|---|
| `email` | A dedicated mailbox that only receives what the operator redirects or forwards to it | recruiter emails, replies to prospecting, LinkedIn notification emails, bounces, out-of-office replies |
| `telegram` | A `/contact` quick entry typed in a private Telegram bot | "met at a meetup", "LinkedIn invitation sent", "interview on Thursday" |

LinkedIn is never read or automated. The chain only sees the notification emails LinkedIn sends, and what the operator types.

## Records written to the CRM

| Object | Key | Notes |
|---|---|---|
| Company | main domain, or normalised name when no domain is known | aliases and secondary domains point to the same key |
| Contact | email when known, otherwise name + company key | status: `active`, `opted_out`, `invalid_email` |
| Opportunity | contact + subject of the exchange | kind: `recruiter_approach`, `prospecting`, `referral`; carries the queue, the next action and the due date |
| Touch | event id | one per real message; a message delivered twice creates one touch |
| Sequence enrollment | contact | steps at J0, J+4, J+9; stops on reply, opt-out, bounce or a manual stop |

Every enriched field keeps its provenance: the source (`event:<id>`, `enrichment:<source>`, `operator`), a confidence between 0 and 1, and a status (`raw`, `verified`, `enriched`, `missing`).

## Queues

The queue says what the operator has to do next with an event.

| Queue | Meaning | Default deadline |
|---|---|---|
| `act_today` | Someone is waiting for an answer | 2 business days |
| `follow_up` | Nothing to answer now; come back on the due date | the due date |
| `to_qualify` | Missing or ambiguous information; a human decides | 3 business days |
| `decline` | Does not pass the filters; a polite answer is enough | 3 business days |
| `none` | No action: noise, opt-out, exact repeat, enrichment only | none |

Business days skip Saturdays and Sundays; an event received on a weekend counts from Monday. The rules that pick the queue are listed in [routing.md](routing.md). Deadlines and filters are set in `config/example.json` for the demo. The operator's real settings live in `.local/config.json`, which is never committed.

## Filters used by the labels

Filters come first, ranking second. With the demo settings, a recruiter approach passes when:

- the role belongs to one of the role families in the configuration;
- the job is remote within Europe (EU, EMEA), or located in the configured region (Île-de-France in the demo);
- the fixed salary, when stated, is above the floor (an unknown salary is kept);
- it does not require a right to work the operator does not have (UK only, US only).

A title listed in `titles_needing_review` (Senior, Head of...) goes to `to_qualify` rather than `decline`: a direct approach deserves a human look.

## Due dates

All dates are in Europe/Paris. A due date that falls on a weekend moves to the next Monday.

| Wording or event | Due date |
|---|---|
| a weekday ("lundi", "jeudi") | next occurrence after the event date |
| an explicit date ("jeudi 10/12") | that date |
| "la semaine prochaine", "next week" | Monday of the following week |
| "en février", "in March" | first business day of that month |
| "après le 6" | the 7th (next month if the 6th has passed), or the next business day |
| "après le 15 janvier", "after January 15" | the 16th of that month, or the next business day |
| out of office "jusqu'au 15 décembre inclus" | next business day after that date |
| "sous 10 jours", "within two weeks" (application acknowledgement) | that many calendar days later (a week is 7 days) |
| quick entry with no date | 1 business day later |
| LinkedIn invitation sent | 3 business days later |
| LinkedIn invitation accepted | 2 business days later |
| LinkedIn message sent | J+4 |
| acknowledgement or out-of-office reply with no date | 5 business days |

## Fixtures

`fixtures/cases.ts` holds 100 fictional events, each with its expected outcome written by hand. `node fixtures/build.ts` sorts them by time and writes:

- `events.jsonl`: the events, as the chain will receive them;
- `labels.jsonl`: the expected type, queue, company, contact cluster, missing fields, flags and due date for each event;
- `outbound.jsonl`: the first prospecting emails already sent, so that replies and bounces can be matched;
- `companies.json`: the reference data the enrichment step can read offline.

`duplicate_of` is not typed by hand: it is derived from the contact cluster, and points to the first event of the same person.

`fixtures/holdout.ts` (42 events), `fixtures/holdout-2.ts` (41 events) and `fixtures/holdout-3.ts` (43 events) are held-out sets with their own first prospecting emails, each written after the rules it measures were frozen and labelled before the chain was run on it. They are written to `fixtures/holdout/`, `fixtures/holdout-2/` and `fixtures/holdout-3/` and only read by the evaluation ([evaluation.md](evaluation.md)).

The set covers recruiter emails (in-house and agencies), LinkedIn notifications, replies to prospecting (positive, not now, referral, opt-out, out of office, bounce, third party), quick entries, mailings, and harder cases: forwarded messages, an address change after a rebrand, a message delivered twice, a scam, an empty body with an attachment, a contact who opted out and then wrote back.

All domains use the reserved `.example` top-level domain (RFC 2606), so no address belongs to a real company or person. `linkedin.com` only appears as the sender of notification emails. `test/fixtures.test.ts` checks this, along with the links between events, the due-date rules and the label rules.
