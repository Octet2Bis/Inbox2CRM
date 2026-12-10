# inbound-lead-routing

Routes what comes back to an outbound team (replies to sequences, inbound requests, partner introductions, out-of-office messages, bounces, opt-outs, LinkedIn notifications) to a CRM queue, with a next action and a deadline, without creating the same company or person twice.

The demo runs on a fictional case: one person running a job search like prospecting, where recruiters play the part of inbound leads. All the data in this repository is fictional.

## Why

An outbound team does not only send. Everything that comes back lands in shared inboxes, among newsletters and automated mail, and read one by one:

- the few messages that need an answer within a day or two sit among the rest;
- the same person, writing from another address or through LinkedIn, ends up as a second contact;
- a partner's first message, which does not name its client yet, and its later message naming it become two separate threads;
- "not now, come back in March" or "out of office until the 15th" should move the sequence, and is left to memory;
- an opt-out should stop every sequence and stay on a suppression list.

The chain reads each message once, decides what it is and what to do with it, files it under the right company, person and opportunity, and gives it a deadline. The qualification rules (where, minimum value, target segment) come from a settings file.

## How it works

```mermaid
flowchart TD
    IN["<b>Incoming message</b><br/>email, LinkedIn,<br/>reply to a sequence,<br/>quick note"]
    READ["<b>Read</b><br/>type of message,<br/>who writes, company,<br/>place, amount, dates"]
    MATCH["<b>Match</b><br/>same company,<br/>same person,<br/>same opportunity,<br/>already seen"]
    RULES["<b>Qualification rules</b><br/>from a settings file:<br/>where, minimum value,<br/>target segment"]
    Q1["<b>act_today</b><br/>answer within<br/>2 business days"]
    Q2["<b>follow_up</b><br/>a dated next step"]
    Q3["<b>to_qualify</b><br/>a person decides"]
    Q4["<b>decline</b><br/>closed, reason kept"]
    Q5["<b>none</b><br/>noise or repeat,<br/>kept out of the CRM"]
    CRM["<b>CRM write</b><br/>one company,<br/>one contact,<br/>one open task per thread"]
    AL["<b>Alerts</b><br/>new urgent task<br/>daily summary<br/>task late"]

    IN --> READ --> MATCH --> RULES
    RULES --> Q1
    RULES --> Q2
    RULES --> Q3
    RULES --> Q4
    RULES --> Q5
    Q1 --> CRM
    Q2 --> CRM
    Q3 --> CRM
    Q4 --> CRM
    CRM --> AL

    classDef key fill:#e3eefb,stroke:#2f6fd0,stroke-width:2px,color:#111
    classDef out fill:#f3f3f3,stroke:#999,color:#333
    class MATCH,RULES key
    class Q5 out
```

Replies also act on the sequence that sent the first email: a reply, a bounce or an opt-out stops it, an out-of-office moves its next step after the return date, and an opt-out goes on a suppression list.

## The demo case

| In a sales team | In the demo |
|---|---|
| Inbound request from a prospect | A recruiter writing about a role |
| Partner bringing a client it does not name yet | An agency presenting a role for an unnamed client |
| Qualification rules: territory, minimum deal size, target segments | Remote or region, salary floor, role families |
| Replies to sequences, out-of-office, bounces, opt-outs | The same, on the prospecting emails of the demo |
| Deal | Opportunity: a role, or a prospecting thread |

Some of the fictional messages, and what the chain does with them:

| Message | Queue | What the chain does |
|---|---|---|
| In-house recruiter: Growth Ops Manager, full remote from Europe, salary above the floor | `act_today` | New company, contact and opportunity; task due in 2 business days |
| The same recruiter, a few hours later, through LinkedIn | `act_today` | Filed under the same contact; the first deadline stands |
| Agency: "marketing automation role, confidential client" | `to_qualify` | The hiring company is unknown: a person decides |
| The same agency, now naming the client | `act_today` | Joined to the first opportunity, which is now complete |
| CRM Manager in Lyon, on site | `decline` | Neither remote nor in the region set in the settings; reason kept |
| Reply to prospecting: "not now, come back in March" | `follow_up` | Sequence stopped; next step on 1 March |
| Out of office until 15 December | `follow_up` | Next step of the sequence moved to 16 December |
| Reply to prospecting: "please do not contact me again" | `none` | Sequence stopped, address on the suppression list, no task |
| Job alert, "12 new offers" | `none` | Kept out of the CRM |
| The same message delivered twice | `none` | Recognised by its Message-ID; nothing new written |

## Offline evaluation

The rules were written with 100 labelled fictional messages in view, so agreeing with those shows nothing about new messages. Three more sets were written and labelled by hand, each committed before the chain was run on it, and compared with a simple routing that stands for an inbox filter and the defaults of a sequencer (it does not read the text of a message).

| First run on each set | Set 1 (42) | Set 2 (41) | Set 3 (43) |
|---|---|---|---|
| Queue right, chain / simple routing | 39 / 19 | 39 / 21 | 37 / 21 |
| Messages in `act_today` that belong there, chain | 10 of 10 | 15 of 16 | 14 of 18 |
| Messages in `act_today` that belong there, simple routing | 12 of 29 | 14 of 28 | 14 of 30 |
| Declines found, chain / simple routing | 6/6 · 0/6 | 5/5 · 0/5 | 3/4 · 0/4 |
| Company right, chain / simple routing | 42 / 32 | 38 / 31 | 42 / 32 |

The differences each set showed were fixed after its run, and the next set measured those fixes. The same person wrote the rules and the labels. Details, confusion tables and each difference: [docs/evaluation.md](docs/evaluation.md).

## Where it runs

```mermaid
flowchart LR
    SRC["Message sent<br/>to a webhook"] --> N8N["<b>n8n</b><br/>workflows kept as files<br/>in the repository"]
    N8N -->|"one event"| ENG["<b>Routing engine</b><br/>HTTP service,<br/>journal kept<br/>across restarts"]
    ENG -->|"decision"| N8N

    classDef key fill:#e3eefb,stroke:#2f6fd0,stroke-width:2px,color:#111
    class ENG key
```

`deploy/` runs n8n and the engine in Docker on a small Linux machine. The engine sits on a network that only n8n joins and has no way out to the internet; the editor is reached through an SSH tunnel, with no open port. See [docs/deploy.md](docs/deploy.md).

## Run

Requires Node 22.18 or later (TypeScript runs without a build step).

```sh
node fixtures/build.ts   # rebuild the fixture files from fixtures/cases.ts and the held-out sets
npm run replay           # run the chain on the 100 messages and compare with the labels
npm run evaluate         # chain and simple routing on held-out set 1 (-- --set holdout-2 or holdout-3 for the others)
npm run alerts:preview   # print the alerts the fictional messages would send
npm test                 # fixture sets, helpers, replay, CRM writer, alerts, evaluation
```

## Layout

| Path | What it holds |
|---|---|
| `src/route.ts` | The routing chain, one decision per message |
| `src/extract.ts`, `src/dates.ts`, `src/companies.ts`, `src/text.ts` | Reading facts, dates and companies out of text |
| `src/memory.ts` | What the chain remembers between messages |
| `src/crm.ts`, `src/hubspot.ts`, `src/memory-hubspot.ts` | Write plan for each decision, the HubSpot writer, and the in-memory stand-in used by the tests and the preview |
| `src/alerts.ts`, `src/watch.ts`, `src/telegram.ts` | What to tell the operator and when, one watch pass, the Telegram client |
| `src/replay.ts`, `src/evaluate.ts`, `src/baseline.ts` | Replay against the labels, evaluation on the held-out sets, the simple routing |
| `src/server.ts`, `src/n8n-input.ts` | The engine as an HTTP service for n8n; a mail as n8n reads it, turned into an event |
| `fixtures/` | The fictional world, the 100 labelled messages, the three held-out sets |
| `config/example.json` | Demo settings (an operator's own settings stay in `.local/`, never committed) |
| `deploy/vm/`, `deploy/n8n/` | Docker Compose file and install scripts; the n8n workflows |
| `docs/` | [Data model](docs/data-model.md), [routing rules](docs/routing.md), [CRM write](docs/crm.md), [alerts](docs/alerts.md), [evaluation](docs/evaluation.md), [deployment](docs/deploy.md) |
