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
| n8n workflow calling the chain | to do |
| Offline evaluation on a separate set of events | to do |

## Run

Requires Node 22.18 or later (TypeScript runs without a build step).

```sh
node fixtures/build.ts   # rebuild the fixture files from fixtures/cases.ts
npm run replay           # run the chain on the fixtures and compare with the labels
npm run alerts:preview   # print the alerts the fictional events would send
npm test                 # check the fixture set, the helpers, the replay, the CRM writer and the alerts
```

## Layout

- `src/model.ts`: types for events, labels and CRM records
- `src/route.ts`: the routing chain, one decision per event
- `src/extract.ts`, `src/dates.ts`, `src/companies.ts`, `src/text.ts`: reading facts, dates and companies out of text
- `src/memory.ts`: what the chain remembers between events
- `src/replay.ts`: offline replay against the labels
- `src/crm.ts`, `src/hubspot.ts`: write plan for each decision, and the HubSpot writer
- `src/memory-hubspot.ts`: in-memory stand-in for HubSpot, used by the tests and the preview
- `src/alerts.ts`, `src/watch.ts`, `src/telegram.ts`: what to tell the operator and when, one watch pass, the Telegram client
- `src/preview-alerts.ts`: offline preview of the alerts on the fixtures
- `fixtures/`: the fictional world, the 100 cases and the generated files
- `config/example.json`: demo settings (the real ones stay in `.local/`, never committed)
- `docs/data-model.md`: queues, filters, due-date rules and fixture format
- `docs/routing.md`: the routing rules, flags and missing fields
- `docs/crm.md`: what is written to the CRM, and how duplicates are avoided
- `docs/alerts.md`: the deadline alerts
