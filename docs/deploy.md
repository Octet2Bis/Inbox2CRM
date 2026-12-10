# n8n on the VM

The workflows that will call the routing chain run in n8n, on a small Linux VM that already runs other jobs (a job radar every 15 minutes, a Telegram bot, a local language model). `deploy/vm/` installs n8n there without touching those jobs, and is driven from a Windows PC over SSH.

## Files

| File | Role |
|---|---|
| `deploy/vm/compose.yml` | n8n and its task runners (Docker Compose) |
| `deploy/vm/install-n8n.sh` | runs on the VM: `install`, `check` or `remove` |
| `deploy/vm/n8n-vm.ps1` | runs on the PC: sends the two files above, runs them, opens the editor through an SSH tunnel |

On the VM everything lives in `~/lead-routing`: the two files, and `.env` with the keys (written once, never committed).

## Choices

- **Docker.** n8n 3.0 and later is no longer published on npm; the supported self-hosted install is Docker. The Ubuntu packages `docker.io` and `docker-compose-v2` are installed when Docker is missing.
- **Task runners in their own container** (`n8nio/runners`), the setup the n8n documentation recommends from 3.0; Code nodes run there, not in the n8n process. Both images carry the same version tag.
- **No open port.** The editor listens on the VM's `127.0.0.1:5678` only. From the PC it is opened through an SSH tunnel (`-Action open`), so the VM's firewall stays as it is.
- **Room for the other jobs.** n8n is capped at 1 CPU and 1.5 GB of memory, the runners at half a CPU and 768 MB. Logs are rotated (3 files of 10 MB per container); executions older than 14 days are pruned.
- **Nothing sent home.** Anonymous usage statistics and version notifications are switched off.
- **Keys.** `N8N_ENCRYPTION_KEY` encrypts the credentials saved in n8n; the install writes it once and keeps it on every rerun. If `.env` is lost while the n8n data remains, the install reads the key back from n8n's own settings file instead of making a new one.
- **Package installs restart nothing** (`NEEDRESTART_SUSPEND=1`), so services already running on the VM are not restarted by apt.

## What the install changes on the VM

The Docker packages, the `~/lead-routing` folder, two containers (`lead-routing-n8n-1`, `lead-routing-runners-1`) and a Docker volume (`lead-routing_n8n-data`) for n8n's data. Nothing else: no other folder, cron line, pm2 process or service.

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

To move to another n8n version: change both image tags in `compose.yml`, then run `-Action install` again. `-Action remove` stops n8n and keeps its data; `-Action install` starts it again with the same data.

## Checked so far

On a throwaway Linux machine (x86, Docker 29), with stand-ins for `ssh` and `scp` so that the PowerShell script could run end to end:

- install from files with Windows line ends; n8n 3.5.5 answers on `/healthz` about 20 seconds after start;
- a workflow with a webhook and a Code node answers, so the runners container takes the Code node;
- the workflow is still there and active after `remove` then `install`, and after `.env` was deleted (key read back);
- the tunnel of `-Action open` reaches n8n, and closes when Enter is pressed;
- the address never appears in the console or the report; a VM that does not answer gives a plain message.

On the VM itself (ARM, Ubuntu), run by the operator from the PC: the install went through, and a `check` the next morning showed n8n answering, the cron job of the radar still writing, and the two pm2 processes online with no restart. The same check showed the pm2 boot unit in a failed state since a date before the install; the operator saved the pm2 process list and reset the unit, which restarts nothing. Whether the processes come back after a VM restart is only known at the next restart.
