# Offline evaluation

The replay (`npm run replay`) shows that the chain follows the labels of the 100 events its rules were written with. It does not show how the rules do on messages they have never seen. This page measures that on a second set, kept apart.

## How the held-out set was made

- 42 fictional events in `fixtures/holdout.ts`, written after the routing rules were frozen (commit `19802f0`): recruiter emails in French and English, LinkedIn notification emails, answers to prospecting, quick entries from Telegram, mailings, a scam, forwards and repeats.
- Each event was labelled by hand from [routing.md](routing.md) and [data-model.md](data-model.md), with the conventions of the main set.
- The set has its own first prospecting emails (`fixtures/holdout/outbound.jsonl`), so that replies, the out-of-office and the bounce arrive while the sequences run.
- Some cases have no equivalent in the main set: companies outside the reference list, an agency the chain does not know, an acknowledgement in English, signatures that hold a senior title, interview wording in other forms.
- The labels were committed (`5ce9a24`) before the chain was run on them. The results below come from that first run; no rule and no label was changed after it.

The same person wrote the rules and the labels, so both follow the same reading of the documentation. With 42 events, one event moves a ratio a lot, so results are given as counts.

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

## Results

<!-- results:start -->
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
<!-- results:end -->

Run with `npm run evaluate`. Measured on the rules of commit `19802f0`.

## What the differences show

- **"UE" and "Union européenne" are not read as Europe.** The three messages from Lumen Atlas (h001, h015, h041) say "full remote (UE)" and "depuis l'Union européenne". The chain marks the place as missing and sends them to `to_qualify` instead of `act_today`: they reach a human, a day or two later than they should.
- **"Après le" followed by a month is read as a day of the current month.** "Relancez-moi après le 15 janvier" (h023) gives 16 December, the day of the message, instead of 18 January.
- **An agency outside the reference list is not recognised** when it writes "J'accompagne l'un de nos clients" (h010). The queue is right, `to_qualify`, for another reason: the chain asks for the place, the label asks for the client. The label counts a bare "full remote" as a known place; the rules do not say whether a region is needed in that case.
- **Interview wording seen only in other forms is missed:** a slot written "jeudi 7 janvier à 14h" (h016), and a booking link introduced by "pick a slot here" (h017). The queue is right; the flag that tells the operator what to do is missing.

Against the simple routing, the chain keeps the "answer today" queue to the events that belong there, finds the declines and files events under the right company and contact. The simple routing sends more of the events labelled "answer today" to that queue, inside a queue that also holds declines, opt-outs and acknowledgements.

## After this measure

These differences are not fixed in the commit that measured them. Once the rules change because of them, this set no longer counts as unseen, and a new held-out set is needed to measure the change.
