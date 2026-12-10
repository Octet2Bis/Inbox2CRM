# Offline evaluation

The replay (`npm run replay`) shows that the chain follows the labels of the 100 events its rules were written with. It does not show how the rules do on messages they have never seen. This page measures that on three sets kept apart, each written after the rules it measures were frozen.

## How the held-out sets were made

- Each set is fictional and labelled by hand from [routing.md](routing.md) and [data-model.md](data-model.md), with the conventions of the main set.
- Each set has its own first prospecting emails, so that replies, out-of-office messages and bounces arrive while the sequences run.
- Each set was committed before the chain was run on it. The results below come from that first run: no rule and no label changed between the commit and the run.
- Set 1 (`fixtures/holdout.ts`, 42 events, commit `5ce9a24`) measures the rules of `19802f0`. Set 2 (`fixtures/holdout-2.ts`, 41 events, commit `cd8bbcf`) measures the rules of `e203cb7`, which fixed what set 1 found. Set 3 (`fixtures/holdout-3.ts`, 43 events, commit `61ddee4`) measures the rules of `63cf058`, which fixed what set 2 found.
- Both hold cases with no equivalent in the main set: companies outside the reference list, agencies the chain does not know, wordings in other forms, acknowledgements and opt-outs in English.

The same person wrote the rules and the labels, so both follow the same reading of the documentation; set 2 was also written after reading the results of set 1. With about 40 events, one event moves a ratio a lot, so results are given as counts.

## Simple routing used for comparison

`src/baseline.ts` stands for what an inbox filter and the default settings of a sequencer give, without reading the text of a message:

1. Telegram quick entry: a task for the next business day, nothing parsed.
2. Message-ID already seen: dropped.
3. LinkedIn notification: a message goes to `act_today`, anything else is dropped.
4. Bounce: the sequence of the address that bounced stops.
5. Automated mail (`List-Unsubscribe`, `Auto-Submitted`, no-reply address): dropped.
6. Reply to a prospecting email: the sequence stops, the reply goes to `act_today`.
7. Any other email: `act_today`, filed under the sender's domain and name.

It does not try to find the type, the missing fields, the flags or the earlier events of the same person.

## Set 1, rules of 19802f0

<!-- results:holdout:start -->
Held-out set: 42 events.

| Measure | Chain | Simple routing |
|---|---:|---:|
| Queue right | 39/42 | 19/42 |
| "Answer today" events that reach that queue | 10/13 | 12/13 |
| Events in "answer today" that belong there | 10/10 | 12/29 |
| Declines found | 6/6 | 0/6 |
| Events declined that should not be | 0 | 0 |
| Sequence stops found | 6/6 | 6/6 |
| Sequence stops that should not be | 0 | 1 |
| Opt-outs put on the suppression list | 1/1 | 0/1 |
| Events kept out of the CRM, as labelled | 8/8 | 5/8 |
| Events written to the CRM, as labelled | 34/34 | 31/34 |
| Company right | 42/42 | 32/42 |
| Contact right | 42/42 | 32/42 |
| Follow-up date right | 5/6 | 0/6 |
| Type right | 42/42 | not attempted |
| Missing fields right | 38/42 | not attempted |
| Flags right (all of them) | 39/42 | not attempted |
| Earlier event of the same contact right | 42/42 | not attempted |

Queues chosen by the chain:

| Label \ decision | act_today | follow_up | to_qualify | decline | none |
|---|---:|---:|---:|---:|---:|
| act_today | 10 | 0 | 3 | 0 | 0 |
| follow_up | 0 | 6 | 0 | 0 | 0 |
| to_qualify | 0 | 0 | 8 | 0 | 0 |
| decline | 0 | 0 | 0 | 6 | 0 |
| none | 0 | 0 | 0 | 0 | 9 |

Queues chosen by the simple routing:

| Label \ decision | act_today | follow_up | to_qualify | decline | none |
|---|---:|---:|---:|---:|---:|
| act_today | 12 | 1 | 0 | 0 | 0 |
| follow_up | 1 | 2 | 0 | 0 | 3 |
| to_qualify | 6 | 1 | 0 | 0 | 1 |
| decline | 6 | 0 | 0 | 0 | 0 |
| none | 4 | 0 | 0 | 0 | 5 |

Every difference between the chain and the labels:

| Event | Field | Label | Chain |
|---|---|---|---|
| h001 | queue | act_today | to_qualify |
| h001 | missing | (none) | location |
| h015 | queue | act_today | to_qualify |
| h015 | missing | (none) | location |
| h023 | due | 2027-01-18 | 2026-12-16 |
| h010 | missing | hiring_company, salary | location, salary |
| h010 | flags | agency | (none) |
| h016 | flags | interview_invite | (none) |
| h017 | flags | agency, hiring_company:maplemoss.example, interview_scheduling | agency, hiring_company:maplemoss.example |
| h041 | queue | act_today | to_qualify |
| h041 | missing | (none) | location |

For reference, the chain on the main set (100 events, the rules were written with them in view):

| Field | type | queue | crm_write | company | contact | duplicate_of | due | missing | flags |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Right | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 |
<!-- results:holdout:end -->

Run with `npm run evaluate`.

What the differences showed:

- **"UE" and "Union européenne" are not read as Europe.** The three messages from Lumen Atlas (h001, h015, h041) say "full remote (UE)" and "depuis l'Union européenne". The chain marks the place as missing and sends them to `to_qualify` instead of `act_today`: they reach a human, a day or two later than they should.
- **"Après le" followed by a month is read as a day of the current month.** "Relancez-moi après le 15 janvier" (h023) gives 16 December, the day of the message, instead of 18 January.
- **An agency outside the reference list is not recognised** when it writes "J'accompagne l'un de nos clients" (h010). The queue is right, `to_qualify`, for another reason: the chain asks for the place, the label asks for the client.
- **Interview wording seen only in other forms is missed:** a slot written "jeudi 7 janvier à 14h" (h016), and a booking link introduced by "pick a slot here" (h017). The queue is right; the flag that tells the operator what to do is missing.

These four were fixed after the measure, in `e203cb7`. The rule for a remote job with no region is now written in [routing.md](routing.md): the place is asked for unless the company is a European company of the reference list. That is what the chain did for h010, where the label counted a bare "full remote" as a known place.

## Set 2, rules of e203cb7

<!-- results:holdout-2:start -->
Held-out set: 41 events.

| Measure | Chain | Simple routing |
|---|---:|---:|
| Queue right | 39/41 | 21/41 |
| "Answer today" events that reach that queue | 15/15 | 14/15 |
| Events in "answer today" that belong there | 15/16 | 14/28 |
| Declines found | 5/5 | 0/5 |
| Events declined that should not be | 0 | 0 |
| Sequence stops found | 7/7 | 6/7 |
| Sequence stops that should not be | 0 | 1 |
| Opt-outs put on the suppression list | 1/1 | 0/1 |
| Events kept out of the CRM, as labelled | 7/7 | 4/7 |
| Events written to the CRM, as labelled | 33/34 | 31/34 |
| Company right | 38/41 | 31/41 |
| Contact right | 40/41 | 31/41 |
| Follow-up date right | 6/7 | 0/7 |
| Type right | 39/41 | not attempted |
| Missing fields right | 40/41 | not attempted |
| Flags right (all of them) | 37/41 | not attempted |
| Earlier event of the same contact right | 41/41 | not attempted |

Queues chosen by the chain:

| Label \ decision | act_today | follow_up | to_qualify | decline | none |
|---|---:|---:|---:|---:|---:|
| act_today | 15 | 0 | 0 | 0 | 0 |
| follow_up | 0 | 6 | 0 | 0 | 1 |
| to_qualify | 0 | 0 | 6 | 0 | 0 |
| decline | 0 | 0 | 0 | 5 | 0 |
| none | 1 | 0 | 0 | 0 | 7 |

Queues chosen by the simple routing:

| Label \ decision | act_today | follow_up | to_qualify | decline | none |
|---|---:|---:|---:|---:|---:|
| act_today | 14 | 1 | 0 | 0 | 0 |
| follow_up | 1 | 3 | 0 | 0 | 3 |
| to_qualify | 4 | 1 | 0 | 0 | 1 |
| decline | 5 | 0 | 0 | 0 | 0 |
| none | 4 | 0 | 0 | 0 | 4 |

Every difference between the chain and the labels:

| Event | Field | Label | Chain |
|---|---|---|---|
| g020 | company | (none) | name:quietfield |
| g033 | company | quietfield.example | name:quietfield |
| g039 | type | application_ack | noise |
| g039 | queue | follow_up | none |
| g039 | crm_write | true | false |
| g039 | company | pixelforge.example | (none) |
| g039 | due | 2027-01-20 | (none) |
| g039 | flags | application_ack | (none) |
| g013 | flags | gbp_salary | (none) |
| g027 | type | prospect_reply_negative | prospect_reply_positive |
| g027 | queue | none | act_today |
| g027 | flags | stop_sequence, closed_lost | stop_sequence |
| g015 | flags | recruiter_follow_up, interview_invite | (none) |
| g031 | contact | (none) | accueil-fennec-pay |
| g031 | missing | contact_name | (none) |

For reference, the chain on the main set (100 events, the rules were written with them in view):

| Field | type | queue | crm_write | company | contact | duplicate_of | due | missing | flags |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Right | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 |
<!-- results:holdout-2:end -->

Run with `npm run evaluate -- --set holdout-2`.

What the differences show:

- **A "no" worded without the usual phrases is read as a yes.** "Ce n'est pas un besoin chez nous" (g027) goes to `act_today` instead of closing the opportunity. The sequence still stops; the operator finds a "no" among the replies to answer.
- **An acknowledgement worded "Thanks for applying… will reply within two weeks" is dropped as noise** (g039): no follow-up task, where the label expects one on 20 January.
- **"Je me permets de revenir vers vous" with a dated slot is seen neither as a follow-up nor as an invitation** (g015). The queue is right; the flags that say what to do are missing.
- **A salary written "£52,000" is not read** (g013). The salary counts as unknown, which keeps the event, but the flag for a salary in pounds is missing.
- **A company known only by its name gets a key made from that name** (g020, g033). Before its domain is seen, the label expects no company; after its domain was seen in another message (g005), the chain does not connect the name to it.
- **A reply from a reception address ("accueil@") is filed under a contact named after the address** (g031), instead of asking for the person's name.

Against the simple routing, the picture is close to set 1: the chain's "answer today" queue holds the events that belong there but one (g027), it finds the declines, the opt-out and the sequence stops, and files most events under the right company and contact.

## After these measures

The differences found on set 2 are not fixed in the commit that measured them. Fixing them makes set 2 a seen set, and a new held-out set is needed to measure the fixes.

The six set-2 differences were fixed afterwards (a polite no, an English acknowledgement counting in weeks, "je me permets de revenir vers vous" with a dated call, a salary written in full, a company named without its domain, a front-desk reply). Sets 1 and 2 are seen sets from then on: their scores no longer measure anything, and the fixes are measured on set 3 below.

One set-1 label disagrees with a rule chosen after that set was frozen: h010 (an agency outside the reference list, client unnamed, "full remote" with no region) is labelled with the place known, while the rule documented in [routing.md](routing.md) asks for the place when the company is not a European company of the reference list. The label is left as it was frozen.

## Set 3, rules of 63cf058

Written after the set-2 fixes and labelled before the chain was run on it. It holds new wordings for the cases fixed after set 2 (a polite no, an acknowledgement counting in days, a recruiter writing again, salaries in full, companies named without a domain, a shared reply address) and cases not seen in the earlier sets: a required right to work in the UK, a role outside the configured families, a city in the region that is not in the configured list, a hiring manager writing after the recruiter, a "not now" sent through LinkedIn.

<!-- results:holdout-3:start -->
Held-out set: 43 events.

| Measure | Chain | Simple routing |
|---|---:|---:|
| Queue right | 37/43 | 21/43 |
| "Answer today" events that reach that queue | 14/15 | 14/15 |
| Events in "answer today" that belong there | 14/18 | 14/30 |
| Declines found | 3/4 | 0/4 |
| Events declined that should not be | 0 | 0 |
| Sequence stops found | 8/8 | 7/8 |
| Sequence stops that should not be | 0 | 2 |
| Opt-outs put on the suppression list | 0/1 | 0/1 |
| Events kept out of the CRM, as labelled | 6/6 | 4/6 |
| Events written to the CRM, as labelled | 36/37 | 34/37 |
| Company right | 42/43 | 32/43 |
| Contact right | 42/43 | 32/43 |
| Follow-up date right | 6/8 | 1/8 |
| Type right | 41/43 | not attempted |
| Missing fields right | 40/43 | not attempted |
| Flags right (all of them) | 35/43 | not attempted |
| Earlier event of the same contact right | 43/43 | not attempted |

Queues chosen by the chain:

| Label \ decision | act_today | follow_up | to_qualify | decline | none |
|---|---:|---:|---:|---:|---:|
| act_today | 14 | 0 | 1 | 0 | 0 |
| follow_up | 1 | 6 | 0 | 0 | 1 |
| to_qualify | 1 | 0 | 6 | 0 | 0 |
| decline | 1 | 0 | 0 | 3 | 0 |
| none | 1 | 0 | 0 | 0 | 8 |

Queues chosen by the simple routing:

| Label \ decision | act_today | follow_up | to_qualify | decline | none |
|---|---:|---:|---:|---:|---:|
| act_today | 14 | 1 | 0 | 0 | 0 |
| follow_up | 2 | 3 | 0 | 0 | 3 |
| to_qualify | 6 | 0 | 0 | 0 | 1 |
| decline | 4 | 0 | 0 | 0 | 0 |
| none | 4 | 1 | 0 | 0 | 4 |

Every difference between the chain and the labels:

| Event | Field | Label | Chain |
|---|---|---|---|
| m003 | queue | decline | act_today |
| m003 | flags | hybrid_outside_region | (none) |
| m004 | queue | to_qualify | act_today |
| m004 | missing | hiring_company | (none) |
| m004 | flags | agency | (none) |
| m023 | flags | stop_sequence, meeting | stop_sequence |
| m008 | queue | act_today | to_qualify |
| m008 | missing | (none) | location |
| m025 | type | prospect_unsubscribe | prospect_reply_positive |
| m025 | queue | none | act_today |
| m025 | flags | stop_sequence, suppress | stop_sequence |
| m027 | type | auto_reply_ooo | noise |
| m027 | queue | follow_up | none |
| m027 | crm_write | true | false |
| m027 | company | pixelforge.example | (none) |
| m027 | contact | nina-kowalska | (none) |
| m027 | due | 2027-01-26 | (none) |
| m027 | flags | shift_sequence | (none) |
| m020 | queue | follow_up | act_today |
| m020 | due | 2027-04-01 | (none) |
| m014 | flags | recruiter_follow_up, interview_invite | recruiter_follow_up |
| m015 | flags | agency, hiring_company:nordlys.example, interview_invite | interview_invite |
| m017 | missing | role, location, salary | location, salary |
| m042 | flags | opted_out_contact_wrote_back | (none) |

For reference, the chain on the main set (100 events, the rules were written with them in view):

| Field | type | queue | crm_write | company | contact | duplicate_of | due | missing | flags |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Right | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 |
<!-- results:holdout-3:end -->

Run with `npm run evaluate -- --set holdout-3`.

What the differences show:

- **An opt-out worded "Kindly take me off your list" is read as a yes** (m025). The sequence stops, but the address is not put on the suppression list and the reply lands in `act_today`. When the same person writes again three days later (m042), the chain does not know about the opt-out. This is the most serious difference of the three sets: an opt-out has to hold whatever its wording.
- **An out-of-office reply in English ("I'm out of the office until Monday 25 January") is dropped as noise** (m027). The next step of the sequence is not moved, so it would be sent while the person is away.
- **Two wordings for a place are missed.** "Based in our Barcelona office with two remote days a week" (m003) is not read as hybrid, so a role outside the region reaches `act_today` instead of being declined. Puteaux (m008) is in Île-de-France but not in the configured list of cities, so the place is asked for: the list of cities in the configuration is a limit of its own.
- **An agency that writes "je recrute pour le compte d'une scale-up" is not recognised** (m004): the event reaches `act_today` although the client is unknown. When it names its client later with "mon client" (m015), the agency and its client are still missed; the queue is right.
- **A "not now" sent through LinkedIn is read as a message to answer** (m020): `act_today` instead of a follow-up on 1 April.
- **Some flags are missed with the queue right:** a confirmed call worded "je vous confirme notre call" (m023, no `meeting`) and a slot asked as "would Friday 15 January at 10:00 work" (m014, no `interview_invite`).
- **One label is open to question:** for the empty email with an attachment (m017), the label lists the role as missing, but the subject names it ("Marketing Ops"). The chain's reading can be defended. The label is left as it was frozen.

Against the simple routing, the chain's queues are right far more often, it finds three of the four declines with none wrong, and it files almost every event under the right company and contact. Its "answer today" queue holds four events that belong elsewhere (m003, m004, m020, m025), against sixteen for the simple routing.

These differences are not fixed in the commit that measured them. Fixing them makes set 3 a seen set too.

## After set 3

The set-3 differences were fixed afterwards: more opt-out wordings, with the quoted message of a reply no longer read (it often holds the opt-out notice of the first email, which would turn every reply into an opt-out); English out-of-office wording; hybrid written as remote days; agencies working "pour le compte de" a client, remembered for their later messages; "not now" wordings; confirmed calls; times written "14:30". The demo list of cities in the region was made longer. The m017 label was not changed. Set 3 is a seen set from then on.

The next measure is meant to come from real traffic during a first week of use, reviewed by hand, rather than from a fourth set written by the same person.
