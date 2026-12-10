# Routing rules

One event in, one decision out: type, queue, company, contact, missing fields, flags and due date. `src/route.ts` applies the rules below in order, and the first one that applies decides. What the chain remembers between events (contacts, opportunities, prospects, messages already seen) lives in `src/memory.ts`; in production it will be read back from the CRM.

No model is called. Every rule is a pattern or a lookup, so each decision can be traced to the words that caused it, and the `reason` field says which rule decided.

## Emails

1. **Same Message-ID as an earlier email**: same type as the first delivery, queue `none`, no CRM write.
2. **LinkedIn notification**: a message, an accepted invitation, a profile view, or anything else (noise). LinkedIn itself is never read.
3. **Bounce**: the original message is found from `Original-Message-ID`; queue `to_qualify`, the address is marked invalid and the sequence stops.
4. **Sent by the operator**: the forwarded message inside is read instead. If the same sender, subject and body were already received, nothing new is written.
5. **List-Unsubscribe header**: noise.
6. **Scam pattern** (pay per week, bank details): noise, never written to the CRM.
7. **Auto-Submitted header**: an out-of-office reply from a prospect moves the next step to the business day after the return date; an application acknowledgement is checked again on the date it announces; anything else is noise.
8. **Reply to a prospecting email** (by `In-Reply-To`, or by the sender's address): if someone else at the company answers, a human decides. Otherwise the answer is read, in this order: opt-out, referral, no, not now, yes. Only the new part of the reply is read: the quoted message below it (lines starting with `>`, "Le … a écrit :", "On … wrote:", an Outlook header block) is cut, because it often holds the opt-out notice of the first email.
9. **Anything else from a person**: a recruiter approach.

## Recruiter approaches

Facts read from the subject and the body (signature removed): role, work mode (remote, hybrid, on site, with the number of days on site), city, salary (top of the range, converted to euros with the rates in the configuration) and, for an agency, the client it names.

A remote job is placed in Europe when the text names a configured region, a European country, or the EU in another form ("UE", "Union européenne", "European Union", EEA). With no region at all, the place counts as known only when the company is a European company of the reference list; otherwise it is asked for.

Hybrid is also read from remote days ("two remote days a week", "deux jours de télétravail"): five minus those days are on site. A city counts as in the region when it is in the configured list (`region.cities`); a city in the region but missing from that list makes the place unknown, so the event goes to `to_qualify`. Times are read as "14h30", "2:30 pm" or "14:30".

Salaries are read as "48 k€", "£48k", or written in full ("£52,000", "48 000 €").

A company outside the reference list that is named without its domain ("@ Quietfield" in a quick entry, "chez Quietfield" in a LinkedIn notification) is linked to a domain already seen in an earlier event when the domain is the name run together (`quietfield.example`). With no such domain, no company is set: a name alone would risk a second record for the same company once its domain shows up. A reply from a front desk (`accueil@`, `reception@`) is not filed as a person.

A sender is an agency when the reference list says so, or, for a company outside it, when the message says it recruits for a client ("l'un de nos clients", "pour le compte d'une scale-up", "mon client", "my client", "on behalf of"). A company outside the list that said so once stays an agency for its later messages.

The event is attached to an existing opportunity when it is in the same thread (`In-Reply-To`, or a `Re:` subject), when it comes from the person who opened it, or when it comes from someone else at a company with an open opportunity. A different role is a new opportunity. The facts of a follow-up are merged into the opportunity, and the filters run again on the merged facts: a recruiter who writes again about a declined role is declined again, unless the new message changes the reason.

Filters come first; the first one that fails declines the event:

| Flag | Declined when |
|---|---|
| `outside_europe` | remote is limited to the US |
| `uk_right_to_work` | an existing right to work in the UK is required |
| `onsite_outside_region` | on site, in a city outside the configured region |
| `hybrid_outside_region` | hybrid, in a city outside the configured region |
| `below_salary_floor` | the stated salary is below the floor |
| `outside_role_families` | the role is in none of the configured families |

An approach that passes goes to `to_qualify` when the title is senior, when the role, the place or an agency's client is unknown, when the sender is a shared address, or when the body is empty with an attachment. Otherwise it goes to `act_today`.

LinkedIn messages follow the same path, using the quoted text of the notification.

## Answers to prospecting

| Answer | Queue | Notes |
|---|---|---|
| opt-out ("STOP", "ne plus me contacter", "retirez-moi de vos fichiers", "take me off", "don't email me") | `none` | suppression list; the person is never put back in a sequence |
| referral (an address at the same company, or "voyez avec", "je transfère à") | `act_today` | the person named is added as a contact |
| no ("nous venons de recruter", "ce n'est pas un besoin chez nous") | `none` | the opportunity is closed |
| not now ("relancez-moi après le 6", "pas pour le moment", "not the right moment, maybe in April") | `follow_up` | due on the date given |
| yes | `act_today` | a confirmed slot adds `meeting` ("je vous confirme notre call", "c'est confirmé pour mardi") |

The same reading applies when a prospect answers through LinkedIn.

## Quick entries (`/contact`)

Format: `/contact Name, Title @ Company (domain), City — note`. Every part but the first is optional; `/contact Company — note` and `/contact email` are accepted.

1. A first name only, with no company: `to_qualify`, nothing written.
2. An email added to a known contact, and nothing else: `none`.
3. A contact whose opportunity was waiting to be qualified: `act_today`, the operator lifted the blocking reason.
4. A date in the note: `follow_up` on that date (`interview` or `meeting` when the note says so).
5. A LinkedIn step done by hand: invitation sent (3 business days), invitation accepted (2 business days), first message sent (J+4).
6. A request or a referral in the note ("veut", "demande", "recommandée par"): `act_today`.
7. Otherwise: `follow_up` on the next business day.

A company in a country listed in `no_cold_email_countries` gets `no_cold_email_country` and `linkedin_only`.

## Flags

| Flag | Meaning |
|---|---|
| `stop_sequence` | the sequence was running and stops now |
| `suppress` | add the address to the suppression list |
| `closed_lost` | the prospect said no |
| `in_conversation` | "not now" from a prospect already in conversation |
| `reopened` | a prospect who said "not now" comes back with a yes |
| `opted_out_contact_wrote_back` | someone who opted out writes first: answer, but no sequence |
| `meeting` | a meeting is confirmed or noted |
| `referral:<contact>` | the prospect points to someone else |
| `referral` | quick entry: the contact was recommended |
| `shift_sequence` | out of office: the next step moves after the return date |
| `invalid_email` | the address bounced |
| `third_party_reply` | someone else answered for the prospect |
| `application_ack` | automatic acknowledgement of an application |
| `agency` | the sender works for a recruitment agency (reference list, or a company outside it that recruits for a client) |
| `hiring_company:<company>` | the client an agency names |
| `same_opportunity_as:<event>` | another person writes about an opportunity already open |
| `hiring_manager` | another person at the company writes about its open role |
| `recruiter_follow_up` | the recruiter writes again ("je me permets de vous relancer", "je me permets de revenir vers vous") |
| `interview_invite` | a dated slot with a time, to confirm, named as an interview, or asking if the operator is available for a call |
| `interview_scheduling` | a booking link, or a link offered to pick a slot |
| `gbp_salary` | salary stated in pounds, converted with the configured rate |
| `prospect_company` | a new opening at a company being prospected (first email sent, no final answer) |
| `company_previously_declined` | a new opening at a company where an earlier one was declined |
| `company_known_full_remote` | the place is missing; the company is known as full remote, which does not prove the role is |
| `generic_sender` | a shared address with no person behind it |
| `attachment_only` | empty body with an attachment; attachments are not opened |
| `alias_address` | the same person writes from another address on the same domain |
| `domain_alias` | the sender's domain is a secondary domain of a known company |
| `forwarded` | forwarded by the operator; the original sender is read from the body |
| `same_message_as:<event>` | a manual forward of a message already received |
| `exact_duplicate_message` | the same Message-ID delivered twice |
| `linkedin` | read from a LinkedIn notification email |
| `known_prospect` | the person is in a running sequence |
| `linkedin_invite_sent`, `linkedin_invite_accepted`, `linkedin_message_sent` | LinkedIn step done by hand |
| `no_cold_email_country`, `linkedin_only` | no cold email in the company's country |
| `enrichment_only` | adds a missing email to a known contact |
| `requalified` | the operator says the blocking reason is gone |
| `interview` | quick entry about an interview |
| `senior_title` | the title needs a human look before any answer |
| `suspicious` | scam pattern |

A declined event carries only its channel (`linkedin`, `forwarded`), `agency` when it applies, and the reason.

## Missing fields

Gaps about the person are always listed: `email` (known from LinkedIn only), `valid_email` (bounce), `contact_name` (shared address or third party), `last_name` and `company` (quick entry too vague to create a record). Gaps about the job (`role`, `location`, `salary`, `hiring_company`) are listed only when the event goes to `to_qualify`: they are what the operator has to find out.

## Replay

`npm run replay` runs the chain over `fixtures/events.jsonl` and compares each decision with `fixtures/labels.jsonl`, field by field (missing fields and flags as sets). It prints the agreement per field, the queue table and every difference; `npm test` fails if a difference remains.

The rules were written with these 100 events in view. Agreement on them shows that the code follows the labels; it does not show how the rules do on messages they have never seen. That is measured on a separate set, written after the rules were frozen: see [evaluation.md](evaluation.md).

## Label adjustments

While the rules were written, eight labels turned out to contradict the flag definitions above. They were corrected in `fixtures/cases.ts`:

| Events | Change | Same rule already labelled on |
|---|---|---|
| e008, e024, e091, e093, e096 | `prospect_company` added | e097 |
| e093 | `company_known_full_remote` and `company_previously_declined` added | e096, e100 |
| e095 | `interview_invite` added | e022 |
| e014 | `salary` added to missing | e004, e093 |
| e078 | `linkedin` replaced by `linkedin_invite_accepted` | e066, e069, e070 |
