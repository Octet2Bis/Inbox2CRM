# inbound-lead-routing

Work in progress. A routing chain for a job search run like an outbound pipeline: recruiter emails, replies to prospecting and quick notes are cleaned, matched to the right company and person, and given a next action with a deadline in a CRM.

Only fictional data is used in this repository.

## Status

| Step | State |
|---|---|
| Data model and 100 labelled fictional events | done |
| Routing chain (TypeScript): read, clean, match duplicates, enrich, filter, queue, due date | done |
| CRM write without duplicates (HubSpot), exception queue | written and checked against a simulated HubSpot; first run on a real account next |
| Deadlines and alerts on Telegram: daily summary, new urgent task, task late | written and checked offline; first run with a real bot next |
| n8n on the VM: Docker, editor reached through an SSH tunnel, the jobs already on the VM left as they are | installed on the VM; the jobs already running there were checked before and after ([docs/deploy.md](docs/deploy.md)) |
| n8n workflow calling the chain: the engine as an HTTP service next to n8n, reached by n8n only, with a journal that survives restarts | running on the VM with fictional data ([docs/deploy.md](docs/deploy.md)) |
| Reading the dedicated mailbox (IMAP) and the /contact Telegram bot | written and run on a test machine; waiting for the operator's mailbox and bot |
| Offline evaluation on held-out sets (42, 41 and 43 events), against a simple routing | done: results and the differences found in [docs/evaluation.md](docs/evaluation.md) |

## Run

Requires Node 22.18 or later (TypeScript runs without a build step).

```sh
node fixtures/build.ts   # rebuild the fixture files from fixtures/cases.ts and the held-out sets
npm run replay           # run the chain on the fixtures and compare with the labels
npm run evaluate         # run the chain and a simple routing on the first held-out set (-- --set holdout-2 or holdout-3 for the others)
npm run alerts:preview   # print the alerts the fictional events would send
npm test                 # check the fixture sets, the helpers, the replay, the CRM writer, the alerts and the evaluation
```

## Layout

- `src/model.ts`: types for events, labels and CRM records
- `src/route.ts`: the routing chain, one decision per event
- `src/extract.ts`, `src/dates.ts`, `src/companies.ts`, `src/text.ts`: reading facts, dates and companies out of text
- `src/memory.ts`: what the chain remembers between events
- `src/replay.ts`: offline replay against the labels
- `src/evaluate.ts`, `src/baseline.ts`: evaluation on the held-out set, and the simple routing it is compared with
- `src/crm.ts`, `src/hubspot.ts`: write plan for each decision, and the HubSpot writer
- `src/memory-hubspot.ts`: in-memory stand-in for HubSpot, used by the tests and the preview
- `src/alerts.ts`, `src/watch.ts`, `src/telegram.ts`: what to tell the operator and when, one watch pass, the Telegram client
- `src/preview-alerts.ts`: offline preview of the alerts on the fixtures
- `src/server.ts`: the engine as an HTTP service for n8n, with its journal
- `src/n8n-input.ts`, `src/telegram-poll.ts`: a mail as n8n reads it, turned into an event; the /contact bot poller
- `fixtures/`: the fictional world, the 100 cases and the generated files
- `fixtures/holdout.ts`, `fixtures/holdout-2.ts`, `fixtures/holdout-3.ts` and their folders: the held-out cases, kept apart for the evaluation
- `config/example.json`: demo settings (the real ones stay in `.local/`, never committed)
- `deploy/vm/`: n8n and the engine on the VM (Compose file, install script for the VM, PowerShell script for the PC)
- `deploy/n8n/`: the n8n workflows, as files
- `docs/data-model.md`: queues, filters, due-date rules and fixture format
- `docs/routing.md`: the routing rules, flags and missing fields
- `docs/crm.md`: what is written to the CRM, and how duplicates are avoided
- `docs/alerts.md`: the deadline alerts
- `docs/evaluation.md`: how the held-out set was made, and the results
- `docs/deploy.md`: how n8n and the engine are installed on the VM, and what was checked
