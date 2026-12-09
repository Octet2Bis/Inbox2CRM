# Writing to the CRM

`src/crm.ts` turns each decision into a write plan, and `src/hubspot.ts` writes the plan to HubSpot. The plan is a plain object, so what will be written can be read and tested without any network call.

## What is written

| Record | Matched by | Written |
|---|---|---|
| Company | domain, or name when no domain is known | name, domain, city, country (from the reference data) |
| Contact | email; otherwise first name, last name and company | name, email, company, job title, sequence status |
| Deal | `ilr_engine_key`: `opp:<first event>` for a job opening, `prospect:<company>` for prospecting | name, pipeline, stage, origin, amount (yearly salary in euros) |
| Activity | one per event | the incoming email itself, or a note for LinkedIn notifications and quick entries |
| Task | one open task per deal, or per contact when there is no deal | the next action: queue label and name as subject; reason, missing fields and flags in the body; due time; priority |

Custom properties: `ilr_engine_key` and `ilr_origin` on deals, `ilr_sequence_status` on contacts. Stage ids come from the configuration (`crm.stages`); the demo file holds placeholders.

## Deadlines and priority

| Queue | Task due | Priority |
|---|---|---|
| `act_today` | 2 business days after the event, same time | high |
| `follow_up` | the due date, at the configured hour | medium |
| `to_qualify` | 3 business days after the event | low |
| `decline` | 3 business days after the event | low |
| `none` | no task; an opt-out or a clear no completes the open one | |

An event received on a weekend counts from Monday at the configured hour.

Each thread (a deal, or a contact when there is no deal) has one task, the next action. When a new event reaches a thread that already has one, the writer reads the task back first:

- the same kind of wait (another message from someone who still waits for an answer): the first deadline stands, and so do the status and priority the operator may have set; only the title and the notes change;
- a different next action, or a follow-up date: the task is rewritten with the new due time;
- a task the operator completed or deleted in the CRM: the next action gets its own deadline again (the completed task is opened again, a deleted one is created again).

The task title names the queue, the person and the company, and the role when the deal is a job opening, so that two openings with the same recruiter can be told apart.

## Stages

The chain proposes a stage; the writer reads the deal back first, because the operator may have moved it by hand. A deal never moves backwards, a won deal is never touched, a deal at the offer stage is not closed by the chain, and new activity can reopen a lost deal (a prospect who said no writes back).

- Job opening: `new` when it appears, `interview` on a dated slot or a booking link, `lost` when declined.
- Prospecting: `in_conversation` on a yes, a not now or a referral; `interview` when a meeting is confirmed; `lost` after a no or an opt-out and `no_response` after a bounce, only when nobody else at the company is still in the sequence or in conversation.

## No duplicates, safe retries

- Companies, contacts and deals are looked up before they are created (table above), so a lost write log does not create a second record.
- A write log remembers which events were written, the activity each one created and the open task of each thread: the same event sent twice is skipped.
- The sequence status `active` is only written when a contact is created, so a stop set by hand in the CRM stays.
- An event that fails half-way goes to the exception queue (`exceptions` in the write report) with the error. A retry reuses what was already written and completes the rest.

The tests run the fixture set through the chain and the writer against an in-memory stand-in for HubSpot (`src/memory-hubspot.ts`), and check the requests the HTTP client builds. Deadline alerts are described in [alerts.md](alerts.md).
