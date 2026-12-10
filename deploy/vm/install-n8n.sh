#!/usr/bin/env bash
# install-n8n.sh: install, check or stop n8n on the VM (Docker: n8n, its task runners and the
# routing engine). Sent next to compose.yml, engine/ and workflows/ by n8n-vm.ps1 from the PC; it
# can also be run by hand on the VM.
#
#   bash install-n8n.sh install   Docker if missing, then n8n and the engine, then the workflows in
#                                 workflows/ (imported and published). Rerun it after any change.
#   bash install-n8n.sh check     n8n and engine health, one fictional event sent through n8n
#                                 (dry run, nothing kept), and the state of what else runs on the VM
#   bash install-n8n.sh set-telegram-token   read the /contact bot token on stdin, keep it in .env
#   bash install-n8n.sh remove    stop n8n; its data stays in the Docker volume
#
# Nothing else on the VM is changed: no other folder, cron line, pm2 process or service, and no
# port opened to the outside (n8n listens on 127.0.0.1). Package installs never restart services.
set -euo pipefail

ACTION="${1:-check}"
DIR="$(cd "$(dirname "$0")" && pwd)"
COMPOSE=(sudo -n docker compose --project-directory "$DIR" -f "$DIR/compose.yml")
APT=(sudo -n env DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 NEEDRESTART_MODE=l
  apt-get -o DPkg::Lock::Timeout=300 -y -q)
MIN_FREE_MB=5000
VOLUME=lead-routing_n8n-data # project name (compose.yml) + volume name

say() { printf '== %s\n' "$*"; }
note() { printf -- '-- %s\n' "$*"; }
die() { printf 'FAILED: %s\n' "$*"; exit 1; }

ago() { # seconds -> short text
  local s="$1"
  if [ "$s" -lt 7200 ]; then echo "$((s / 60)) min ago"
  elif [ "$s" -lt 172800 ]; then echo "$((s / 3600)) h ago"
  else echo "$((s / 86400)) days ago"; fi
}

# Read-only picture of the VM, printed before and after the install: what already ran there must
# still run afterwards.
snapshot() {
  note "load $(cut -d' ' -f1-3 /proc/loadavg)"
  free -m | awk 'NR == 2 { printf "-- memory %s MB used of %s, %s MB available\n", $3, $2, $7 }'
  df -Pm "$HOME" | awk 'NR == 2 { printf "-- disk %s MB free\n", $4 }'
  if crontab -l >/dev/null 2>&1; then
    crontab -l | grep -Ev '^[[:space:]]*(#|$)' | sed 's/^/-- cron /' || true
  fi
  if pgrep -f 'PM2.*God Daemon' >/dev/null 2>&1 && command -v pm2 >/dev/null 2>&1; then
    pm2 jlist 2>/dev/null | python3 -c '
import json, sys
raw = sys.stdin.read()
start = raw.find("[")
for p in (json.loads(raw[start:]) if start >= 0 else []):
    env = p.get("pm2_env", {})
    print("-- pm2 %s %s, restarts %s" % (p.get("name"), env.get("status"), env.get("restart_time")))
' 2>/dev/null || note "pm2 runs but its list could not be read"
  fi
  # The last write in each folder of the home directory: a job that stops writing shows here.
  local now d last
  now=$(date +%s)
  for d in "$HOME"/*/; do
    d="${d%/}"
    [ "$d" = "$DIR" ] && continue
    last=$(find "$d" -maxdepth 3 -type f -printf '%T@\n' 2>/dev/null | sort -n | tail -1 || true)
    [ -n "$last" ] || continue
    note "folder $(basename "$d") last write $(ago $((now - ${last%.*})))"
  done
  ps -eo rss=,comm= --sort=-rss | head -5 | awk '{ printf "-- process %s %d MB\n", $2, $1 / 1024 }' || true
  local failed
  failed=$(systemctl --failed --no-legend --plain 2>/dev/null | awk '{ print $1 }' | paste -sd ' ' - || true)
  note "failed services: ${failed:-none}"
}

n8n_container() { "${COMPOSE[@]}" ps -q n8n 2>/dev/null || true; }

preflight() {
  sudo -n true 2>/dev/null || die "sudo asks for a password on this VM; this script needs sudo without one"
  local free_mb
  free_mb=$(df -Pm /var/lib | awk 'NR == 2 { print $4 }')
  note "disk ${free_mb} MB free where Docker keeps its images (n8n and its runners take about 3 GB)"
  [ "$free_mb" -ge "$MIN_FREE_MB" ] || die "less than $MIN_FREE_MB MB free on /var/lib"
  if [ -n "$(ss -ltnH 'sport = :5678' 2>/dev/null || true)" ] && [ -z "$(n8n_container)" ]; then
    die "another program already listens on port 5678"
  fi
}

install_docker() {
  if sudo -n docker compose version >/dev/null 2>&1; then
    note "Docker $(sudo -n docker version --format '{{.Server.Version}}' 2>/dev/null || echo '?') already there"
    return
  fi
  # shellcheck disable=SC1091
  . /etc/os-release
  [ "${ID:-}" = ubuntu ] || die "this script installs Docker on Ubuntu only (found ${PRETTY_NAME:-an unknown system})"
  note "installing the Ubuntu packages docker.io and docker-compose-v2 (log: $DIR/apt.log)"
  "${APT[@]}" update >"$DIR/apt.log" 2>&1 || { tail -5 "$DIR/apt.log"; die "apt-get update failed"; }
  local packages=(docker.io docker-compose-v2)
  command -v docker >/dev/null 2>&1 && packages=(docker-compose-v2)
  "${APT[@]}" install --no-install-recommends "${packages[@]}" >>"$DIR/apt.log" 2>&1 ||
    { tail -5 "$DIR/apt.log"; die "apt-get could not install ${packages[*]}"; }
  sudo -n systemctl enable --now docker >/dev/null 2>&1 || true
  sudo -n docker compose version >/dev/null 2>&1 || die "docker compose is still missing after the install"
  note "Docker $(sudo -n docker version --format '{{.Server.Version}}' 2>/dev/null || echo '?') installed"
}

rand_hex() { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

write_keys() {
  local env="$DIR/.env"
  if [ -f "$env" ]; then
    grep -q '^N8N_ENCRYPTION_KEY=.' "$env" && grep -q '^N8N_RUNNERS_AUTH_TOKEN=.' "$env" ||
      die "$env lacks a key; fix it by hand rather than lose the credentials saved in n8n"
    note ".env kept (n8n needs the same key to read the credentials it saved)"
    return
  fi
  # No .env but n8n data from an earlier install: n8n only starts with the key that data was
  # written with, which n8n also keeps in its settings file. Reuse it.
  local key="" mountpoint
  mountpoint=$(sudo -n docker volume inspect -f '{{.Mountpoint}}' "$VOLUME" 2>/dev/null || true)
  if [ -n "$mountpoint" ] && sudo -n test -f "$mountpoint/config"; then
    key=$(sudo -n cat "$mountpoint/config" | python3 -c 'import json, sys; print(json.load(sys.stdin).get("encryptionKey", ""))' 2>/dev/null || true)
    [ -n "$key" ] || die "the n8n data of an earlier install has no readable key: restore $env, or delete the Docker volume $VOLUME to start empty"
    note "n8n data from an earlier install found: its key is reused"
  fi
  [ -n "$key" ] || key=$(rand_hex)
  (
    umask 077
    {
      echo "# Written once by install-n8n.sh. Keep this file: without N8N_ENCRYPTION_KEY,"
      echo "# n8n can no longer read the credentials it saved."
      echo "N8N_ENCRYPTION_KEY=$key"
      echo "N8N_RUNNERS_AUTH_TOKEN=$(rand_hex)"
    } >"$env"
  )
  note ".env written: the n8n key and the runners key, readable by this user only"
}

wait_for_n8n() {
  local i
  for i in $(seq 1 60); do
    curl -fsS --max-time 5 http://127.0.0.1:5678/healthz >/dev/null 2>&1 && return 0
    sleep 5
  done
  "${COMPOSE[@]}" ps || true
  "${COMPOSE[@]}" logs --tail 30 n8n || true
  die "n8n did not answer on 127.0.0.1:5678 within 5 minutes"
}

wait_for_engine() {
  local i
  for i in $(seq 1 24); do
    "${COMPOSE[@]}" exec -T engine node -e "fetch('http://127.0.0.1:8080/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" >/dev/null 2>&1 && return 0
    sleep 5
  done
  "${COMPOSE[@]}" logs --tail 30 engine || true
  die "the engine did not answer within 2 minutes"
}

show_engine() {
  local body
  if body=$("${COMPOSE[@]}" exec -T engine node -e "fetch('http://127.0.0.1:8080/healthz').then((r) => r.text()).then((t) => console.log(t), () => process.exit(1))" 2>/dev/null); then
    note "engine answers: $body"
  else
    note "the engine does not answer"
  fi
}

# Each workflows/*.json is imported (same id: replaced, not duplicated). A node that names a
# credential gets the id of the credential with that name saved in n8n, when there is one. Only
# the ids listed in workflows/publish.txt are published; the others stay off. n8n is restarted
# once so that it serves the published versions.
import_workflows() {
  local f id count=0 creds patched
  creds=$("${COMPOSE[@]}" exec -T n8n sh -c 'n8n export:credentials --all --output=/tmp/lr-creds.json >/dev/null 2>&1 && cat /tmp/lr-creds.json; rm -f /tmp/lr-creds.json' 2>/dev/null || true)
  [ -n "$creds" ] || creds='[]'
  for f in "$DIR"/workflows/*.json; do
    [ -f "$f" ] || continue
    id=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["id"])' "$f") || die "no id in $f"
    patched=$(CREDS="$creds" python3 - "$f" 2>"$DIR/.import-notes" <<'PY'
import json, os, sys
flow = json.load(open(sys.argv[1]))
saved = {(c.get("type"), c.get("name")): c.get("id") for c in json.loads(os.environ.get("CREDS") or "[]")}
missing = []
for node in flow.get("nodes", []):
    for kind, ref in (node.get("credentials") or {}).items():
        found = saved.get((kind, ref.get("name")))
        if found:
            ref["id"] = found
        else:
            missing.append(ref.get("name"))
print(json.dumps(flow))
for name in missing:
    print("missing credential: %s" % name, file=sys.stderr)
PY
) || die "could not read $(basename "$f")"
    sed 's/^/-- /' "$DIR/.import-notes"
    printf '%s' "$patched" | "${COMPOSE[@]}" exec -T n8n sh -c 'cat > /tmp/lr-workflow.json && n8n import:workflow --input=/tmp/lr-workflow.json >/dev/null 2>&1; s=$?; rm -f /tmp/lr-workflow.json; exit $s' ||
      die "n8n could not import $(basename "$f")"
    if grep -qx "$id" "$DIR/workflows/publish.txt" 2>/dev/null; then
      [ -s "$DIR/.import-notes" ] && die "$(basename "$f") is to be published but a credential is missing in n8n"
      "${COMPOSE[@]}" exec -T n8n n8n publish:workflow --id="$id" >/dev/null 2>&1 ||
        die "n8n could not publish $(basename "$f")"
      note "workflow $(basename "$f" .json) imported and published"
    else
      note "workflow $(basename "$f" .json) imported, left off"
    fi
    count=$((count + 1))
  done
  rm -f "$DIR/.import-notes"
  [ "$count" -gt 0 ] || { note "no workflow to import"; return; }
  "${COMPOSE[@]}" restart n8n >/dev/null
  wait_for_n8n
}

# Reads the /contact bot token on standard input (never on the command line) and keeps it in
# .env, then starts the poller with it.
set_telegram_token() {
  local env="$DIR/.env" token
  [ -f "$env" ] || die "run install first"
  IFS= read -r token || true
  token=$(printf '%s' "$token" | tr -d '\r[:space:]')
  printf '%s' "$token" | grep -Eq '^[0-9]{5,}:[A-Za-z0-9_-]{30,}$' || die "this does not look like a Telegram bot token"
  (
    umask 077
    grep -v '^TELEGRAM_BOT_TOKEN=' "$env" >"$env.new" || true
    printf 'TELEGRAM_BOT_TOKEN=%s\n' "$token" >>"$env.new"
    mv "$env.new" "$env"
  )
  note "token kept in .env"
  "${COMPOSE[@]}" up -d --no-deps --force-recreate telegram >/dev/null 2>&1 || die "the poller did not start"
  sleep 5
  "${COMPOSE[@]}" logs --tail 3 telegram | sed 's/^/-- /'
}

# One fictional event through the n8n webhook to the engine, as a dry run: the engine reads it
# with an empty memory and keeps nothing.
send_check_event() {
  local now body
  now=$(date +%Y-%m-%dT%H:%M:%S%:z)
  body=$(printf '{"id":"check-%s","channel":"email","received_at":"%s","from":{"name":"Camille Rousseau","email":"camille.rousseau@brindle-labs.example"},"to":"inbox@ops.example","subject":"Growth Ops Manager - full remote, Europe","body":"Bonjour,\\n\\nBrindle Labs recrute un Growth Ops Manager en full remote depuis l Europe, 50 k EUR.\\n\\nCamille Rousseau","headers":{}}' "$(date +%s)" "$now")
  local answer i ok=0
  # n8n registers the webhooks of published workflows a few seconds after it answers on /healthz.
  for i in $(seq 1 12); do
    answer=$(curl -fsS --max-time 20 -H 'content-type: application/json' -d "$body" 'http://127.0.0.1:5678/webhook/inbound?dry=1' 2>&1) && { ok=1; break; }
    sleep 5
  done
  if [ "$ok" = 1 ]; then
    note "fictional event through n8n: $(printf '%s' "$answer" | python3 -c 'import json, sys; d = json.load(sys.stdin); print("type %s, queue %s, company %s, dry run %s" % (d.get("type"), d.get("queue"), d.get("company"), d.get("dry_run")))' 2>/dev/null || printf '%s' "$answer" | head -c 300)"
  else
    note "the fictional event did not go through n8n: $answer"
    return 1
  fi
}

show_n8n() {
  local body
  if body=$(curl -fsS --max-time 5 http://127.0.0.1:5678/healthz 2>/dev/null); then
    note "n8n answers: $body"
  else
    note "n8n does not answer on 127.0.0.1:5678"
  fi
  ss -ltnH 'sport = :5678' 2>/dev/null | awk '{ print "-- listening on " $4 }' || true
  if sudo -n docker version >/dev/null 2>&1; then
    "${COMPOSE[@]}" ps || true
    local ids
    ids=$("${COMPOSE[@]}" ps -q 2>/dev/null | paste -sd ' ' - || true)
    if [ -n "$ids" ]; then
      # shellcheck disable=SC2086
      sudo -n docker stats --no-stream --format '-- {{.Name}} cpu {{.CPUPerc}}, memory {{.MemUsage}}' $ids || true
    fi
  fi
}

case "$ACTION" in
  install)
    say "Before"
    snapshot
    say "Checks"
    preflight
    say "Docker"
    install_docker
    say "Keys"
    write_keys
    say "n8n $(awk '/image: .*n8nio\/n8n:/ { sub(/.*:/, "", $2); print $2 }' "$DIR/compose.yml") and its task runners"
    # Images are downloaded only when missing (each tag is an exact version); one retry for a
    # passing network or Docker Hub limit.
    "${COMPOSE[@]}" up -d --quiet-pull --remove-orphans ||
      { note "retrying in 30 s"; sleep 30; "${COMPOSE[@]}" up -d --quiet-pull --remove-orphans; } ||
      die "docker compose could not download or start n8n (see the lines above)"
    wait_for_n8n
    say "Engine and workflows"
    # The engine reads its code once, at start: restart it so that it runs the code just sent.
    "${COMPOSE[@]}" restart engine >/dev/null
    wait_for_engine
    show_engine
    import_workflows
    send_check_event || die "n8n does not reach the engine (see the line above)"
    show_n8n
    say "After"
    snapshot
    say "end"
    ;;
  check)
    say "n8n"
    show_n8n
    show_engine
    send_check_event || true
    say "Rest of the VM"
    snapshot
    say "end"
    ;;
  set-telegram-token)
    say "Telegram /contact bot"
    set_telegram_token
    say "end"
    ;;
  remove)
    say "Stopping n8n and the engine"
    if sudo -n docker version >/dev/null 2>&1; then
      "${COMPOSE[@]}" down
      note "n8n and the engine stopped; their data stays in the Docker volumes"
    else
      note "Docker is not running: nothing to stop"
    fi
    say "end"
    ;;
  *)
    echo "usage: bash install-n8n.sh install|check|remove"
    exit 2
    ;;
esac
