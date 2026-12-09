# inbound-lead-routing

Work in progress. A routing chain for a job search run like an outbound pipeline: recruiter emails, replies to prospecting and quick notes are cleaned, matched to the right company and person, and given a next action with a deadline in a CRM.

Only fictional data is used in this repository.

## Status

| Step | State |
|---|---|
| Data model and 100 labelled fictional events | done |
| Routing chain (n8n): read, clean, match duplicates, enrich, score, queue | next |
| CRM write without duplicates, exception queue | to do |
| Deadlines and reminders | to do |
| Offline evaluation on the fictional set | to do |

## Run

Requires Node 22.18 or later (TypeScript runs without a build step).

```sh
node fixtures/build.ts   # rebuild the fixture files from fixtures/cases.ts
npm test                 # check the fixture set
```

## Layout

- `src/model.ts`: types for events, labels and CRM records
- `fixtures/`: the fictional world, the 100 cases and the generated files
- `config/example.json`: demo settings (the real ones stay in `.local/`, never committed)
- `docs/data-model.md`: queues, filters, due-date rules and fixture format
