# n8n and the engine on the VM

The workflows that call the routing chain run in n8n, on a small Linux VM that already runs other jobs (a job radar every 15 minutes, a Telegram bot, a local language model). `deploy/vm/` installs n8n and the routing engine there without touching those jobs, and is driven from a Windows PC over SSH.

## Files

| File | Role |
|---|---|
| `deploy/vm/compose.yml` | n8n, its task runners and the engine (Docker Compose) |
| `deploy/vm/install-n8n.sh` | runs on the VM: `install`, `check` or `remove` |
| `deploy/vm/n8n-vm.ps1` | runs on the PC: sends the two files above, the engine code and the workflows, runs the install, opens the editor through an SSH tunnel |
| `src/server.ts`, `src/n8n-input.ts` | the engine: an HTTP service around the routing chain, and the reading of a mail as n8n's IMAP trigger gives it |
| `deploy/n8n/*.json` | the n8n workflows, imported by the install |
| `deploy/n8n/publish.txt` | the workflows the install switches on; the others stay off |

On the VM everything lives in `~/lead-routing`: the two files, `engine/` (the code of `src/`, with the fictional demo settings and companies for now), `workflows/`, and `.env` with the keys (written once, never committed).

## Choices

- **Docker.** n8n 3.0 and later is no longer published on npm; the supported self-hosted install is Docker. The Ubuntu packages `docker.io` and `docker-compose-v2` are installed when Docker is missing.
- **Task runners in their own container** (`n8nio/runners`), the setup the n8n documentation recommends from 3.0; Code nodes run there, not in the n8n process. Both images carry the same version tag.
- **No open port.** The editor listens on the VM's `127.0.0.1:5678` only. From the PC it is opened through an SSH tunnel (`-Action open`), so the VM's firewall stays as it is.
- **Room for the other jobs.** n8n is capped at 1 CPU and 1.5 GB of memory, the runners at half a CPU and 768 MB. Logs are rotated (3 files of 10 MB per container); executions older than 14 days are pruned.
- **Nothing sent home.** Anonymous usage statistics and version notifications are switched off.
- **Keys.** `N8N_ENCRYPTION_KEY` encrypts the credentials saved in n8n; the install writes it once and keeps it on every rerun. If `.env` is lost while the n8n data remains, the install reads the key back from n8n's own settings file instead of making a new one.
- **The engine is a service of its own** (`src/server.ts`, run by the official Node image, no dependency to install). n8n calls it at `http://engine:8080/route` with one event and gets its decision back. It sits on a Docker network that only n8n joins and that has no way out: no port is published, the task runners (where Code nodes run) cannot reach it, and it cannot reach the internet. Its code is mounted read-only; it is capped at a quarter of a CPU and 256 MB.
- **The engine keeps a journal.** Every event and first prospecting email it accepts is appended to a file in its Docker volume. On start it reads the journal again in order, so what the chain knows (contacts, opportunities, running sequences, messages already seen) survives a restart. An event id sent twice, as an n8n retry would, returns the first decision.
- **Workflows are files in the repository.** Each `deploy/n8n/*.json` has a fixed id: the install imports it, replacing the earlier version, never adding a copy. Credentials are never in the files: a node names the credential it needs, and the install points it to the credential of that name saved in n8n, if there is one. Only the workflows listed in `publish.txt` are switched on.
- **Mail as n8n reads it.** `POST /route/imap` turns one item of n8n's IMAP trigger (format "resolved") into an event; attachments are only listed by name, never opened. The demo has no mailbox workflow: it would need a real mailbox.
- **Package installs restart nothing** (`NEEDRESTART_SUSPEND=1`), so services already running on the VM are not restarted by apt.

## What the install changes on the VM

The Docker packages, the `~/lead-routing` folder, three containers (`lead-routing-n8n-1`, `lead-routing-runners-1`, `lead-routing-engine-1`), two Docker volumes (`lead-routing_n8n-data`, `lead-routing_engine-data`) and two Docker networks. Nothing else: no other folder, cron line, pm2 process or service.

To show that the other jobs still run, the install prints the same picture of the VM before and after, and `-Action check` prints it again later:

- load, memory, free disk;
- cron lines, pm2 processes with their restart count;
- for each folder of the home directory, the time of its last written file (a job that stopped writing shows here);
- the largest processes, and failed services.

## Commands (from the repository folder on the PC)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\vm\n8n-vm.ps1 -Action install -VmJson <file with "ip"> -SshKey <private key>
powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\vm\n8n-vm.ps1 -Action check   -VmJson <file with "ip"> -SshKey <private key>
powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\vm\n8n-vm.ps1 -Action open    -VmJson <file with "ip"> -SshKey <private key>
powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\vm\n8n-vm.ps1 -Action remove  -VmJson <file with "ip"> -SshKey <private key>
```

`-VmIp` can replace `-VmJson`; `-User` defaults to `ubuntu`. The VM address is shown as `<VM>` in the console and in the report (`n8n-vm-report.txt` on the Desktop).

To move to another n8n version: change both image tags in `compose.yml`, then run `-Action install` again. After a change to the engine or a workflow, run `-Action install` again too: it sends the code, restarts the engine and publishes the workflows. `-Action remove` stops everything and keeps the data; `-Action install` starts it again with the same data.

At the end of `install`, and on every `check`, one fictional event goes through the n8n webhook to the engine as a dry run: the engine reads it with an empty memory and keeps nothing, so the check never adds to the journal.

## Checked so far

On a throwaway Linux machine (x86, Docker 29), with stand-ins for `ssh` and `scp` so that the PowerShell script could run end to end:

- install from files with Windows line ends; n8n 3.5.5 answers on `/healthz` about 20 seconds after start;
- a workflow with a webhook and a Code node answers, so the runners container takes the Code node;
- the workflow is still there and active after `remove` then `install`, and after `.env` was deleted (key read back);
- the tunnel of `-Action open` reaches n8n, and closes when Enter is pressed;
- the address never appears in the console or the report; a VM that does not answer gives a plain message.

On the VM itself (ARM, Ubuntu), run by the operator from the PC: the install went through, and a `check` the next morning showed n8n answering, the cron job of the radar still writing, and the two pm2 processes online with no restart. The same check showed the pm2 boot unit in a failed state since a date before the install; the operator saved the pm2 process list and reset the unit, which restarts nothing. Whether the processes come back after a VM restart is only known at the next restart.

Then the engine, on the same throwaway machine (2026-12-10), from files with Windows line ends:

- `install` over the running n8n: the engine starts and answers, the workflow is imported and published, and the fictional event comes back through n8n with its decision;
- a second `install` replaces the workflow instead of adding a copy;
- an event routed through n8n is still known after the engine restarts (the same id returns `"repeat": true`);
- from the runners container the engine is not found, and from the engine the internet is not reachable;
- `check` shows the engine and the dry run.

The engine was then run on the VM by the operator: the fictional event came back through n8n with its decision, and the jobs already there kept running.

Then the reading of a mail as n8n gives it, on the throwaway machine (2026-12-10), with a local test mail server: a mail with an attachment, read by n8n's IMAP trigger, reached the engine as an event (sender, subject, date, Message-ID, attachment name). The item captured there is `test/imap-sample.json`. A test workflow was used for this; the demo itself ships none, since it would need a real mailbox.
