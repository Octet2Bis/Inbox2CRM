# Deadline alerts

The engine follows its own tasks in the CRM and tells the operator, through a Telegram bot of their own, what is late and what is due. At each pass it reads the tasks back from the CRM: a task the operator completed, moved or re-prioritised there is taken as it stands.

## What is sent

| Message | When | Content |
|---|---|---|
| Daily summary | first pass after the summary time, on business days | late tasks (urgent ones first), tasks due today, urgent tasks coming up |
| New urgent task | first pass after a high-priority task appears, or is opened again by a new message | the task, its deadline, a link to the record |
| Urgent task late | first pass after its deadline | the task, and since when it is late |

Only urgent tasks (queue `act_today`) send a message during the day. Follow-ups, tasks to qualify and polite declines appear in the summary: on the day they are due, then as late from the next day.

## When nothing is sent

- before the summary time, from the quiet time, and on Saturdays and Sundays (by default);
- past the daily cap;
- when nothing changed: an urgent task is announced once for each deadline the engine writes, and reported late once for each due time.

What is held waits for the next summary, which lists everything late, due today and urgent. A day with nothing to report sends no summary.

A deadline moved by hand in the CRM does not announce the task again; the task is reported late at its new time. A second message from someone who already waits for an answer does not move the deadline (see [crm.md](crm.md)).

## Example

The first two messages of 3 December in `npm run alerts:preview -- --day 2026-12-03`, on the fictional events:

```text
--- 2026-12-03 08:30 ---
Point du jeu. 03/12

Aujourd'hui
• Relancer : Jonas Weber (Hartwell GmbH) · avant 09:00
• Répondre aujourd'hui : Camille Rousseau (Brindle Labs) · Growth Ops Manager · avant 09:12
• Répondre aujourd'hui : Thomas Petit (Seraph Systems) · avant 09:30
• Répondre aujourd'hui : Sanne de Vries (Kestrel Ops) · RevOps Analyst · avant 11:40
• Répondre aujourd'hui : Romain Faure (Tidewell) · avant 19:00

Urgent, à venir
• Répondre aujourd'hui : Ingrid Solberg (Nordlys Analytics) · GTM Engineer · avant ven. 04/12 08:55
• Répondre aujourd'hui : Sofiane Haddad (Fennec Pay) · avant ven. 04/12 09:00
• Répondre aujourd'hui : Chloé Bernard (Verdane Studio) · Chargé·e Growth · avant ven. 04/12 10:10
• Répondre aujourd'hui : Chloé Bernard (Verdane Studio) · CRM Manager · avant ven. 04/12 12:30
• Répondre aujourd'hui : Marion Petitjean (Amberlane) · Growth Marketing Manager · avant ven. 04/12 13:00
… et 2 autres

--- 2026-12-03 09:15 ---
Urgent, en retard
• Répondre aujourd'hui : Camille Rousseau (Brindle Labs) · Growth Ops Manager · depuis 09:12
```

The preview writes each event to an in-memory CRM when it arrives, runs a pass every 15 minutes and never completes a task, so it shows the most the operator would receive. `--day 2026-12-03` prints one day.

## Settings

`alerts` in the configuration:

| Setting | Demo value | Meaning |
|---|---|---|
| `language` | `fr` | wording of the messages, `fr` or `en` |
| `summary_time` | `08:30` | local time of the summary; nothing is sent before it |
| `quiet_from` | `20:00` | nothing is sent from this local time until the next summary |
| `business_days_only` | `true` | no message on Saturdays and Sundays |
| `max_messages_per_day` | `8` | daily cap, summary included |
| `max_lines_per_section` | `5` | task lines per section; the rest is counted on one line |

With `crm.portal_id` and `crm.ui_domain` set, each line links to the page of the deal, contact or company in HubSpot.

## Running a pass

`src/watch.ts` runs one pass: one batch read of the engine's tasks, the decision (`src/alerts.ts`), the send (`src/telegram.ts`), and an alert log that records what was said. It is meant to run every few minutes from a schedule. A failed send records nothing, so the next pass sends the same message.

The bot token and the chat id are private settings and stay out of the repository. The bot writes to that one chat only.

## Checks

The tests check the decision on hand-made tasks (summary content, quiet hours, weekends, the daily cap, a deadline moved by hand, a new message on a thread), then the pass against the in-memory HubSpot with tasks written from the fixture events, including a recruiter left without an answer. The Telegram and HubSpot requests are checked against a stubbed network.
