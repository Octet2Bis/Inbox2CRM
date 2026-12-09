# inbound-lead-routing

Work in progress. A routing chain for a job search run like an outbound pipeline: recruiter emails, replies to prospecting and quick notes are cleaned, matched to the right company and person, and given a next action with a deadline in a CRM.

Only fictional data is used in this repository.

## Status

| Step | State |
|---|---|
| Data model and 100 labelled fictional events | done |
| Routing chain (TypeScript): read, clean, match duplicates, enrich, filter, queue, due date | done |
| CRM write without duplicates (HubSpot), exception queue | written and checked against a simulated HubSpot; first run on a real account next |
| n8n workflow calling the chain, deadlines and reminders | to do |
| Offline evaluation on a separate set of events | to do |

## Run

Requires Node 22.18 or later (TypeScript runs without a build step).

```sh
node fixtures/build.ts   # rebuild the fixture files from fixtures/cases.ts
npm run replay           # run the chain on the fixtures and compare with the labels
npm test                 # check the fixture set, the helpers, the replay and the CRM writer
```

## Layout

- `src/model.ts`: types for events, labels and CRM records
- `src/route.ts`: the routing chain, one decision per event
- `src/extract.ts`, `src/dates.ts`, `src/companies.ts`, `src/text.ts`: reading facts, dates and companies out of text
- `src/memory.ts`: what the chain remembers between events
- `src/replay.ts`: offline replay against the labels
- `src/crm.ts`, `src/hubspot.ts`: write plan for each decision, and the HubSpot writer
- `fixtures/`: the fictional world, the 100 cases and the generated files
- `config/example.json`: demo settings (the real ones stay in `.local/`, never committed)
- `docs/data-model.md`: queues, filters, due-date rules and fixture format
- `docs/routing.md`: the routing rules, flags and missing fields
- `docs/crm.md`: what is written to the CRM, and how duplicates are avoided
