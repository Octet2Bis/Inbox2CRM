<#
.SYNOPSIS
  Installs, checks, opens or stops n8n on the VM, from a Windows PC, over SSH.

.DESCRIPTION
  install  Sends compose.yml, install-n8n.sh, the engine code (src, demo settings and companies)
           and the n8n workflows to ~/lead-routing on the VM and runs the install: Docker if
           missing, then n8n and its task runners (listening on the VM's 127.0.0.1 only), the
           engine (reached by n8n only), and the workflows, imported and published. A fictional
           event is then sent through n8n to the engine as a dry run.
           Prints what already runs on the VM before and after (cron jobs, pm2 processes, last
           write in each home folder), so a job that stopped would show.
  check    n8n and engine health, the same fictional dry run, and the same picture of the VM.
  open     Opens the n8n editor in the browser through an SSH tunnel (http://localhost:5678).
  telegram-token  Reads the /contact bot token from the line TokenName=... of the file given with
           -SecretsEnv and sends it to the VM over SSH (standard input, never on a command line,
           never printed). The VM keeps it in ~/lead-routing/.env and starts the poller.
  remove   Stops n8n. Its data stays on the VM; install starts it again.

  The VM address comes from -VmIp, or from the "ip" field of the JSON file given with -VmJson.
  It is shown as <VM> in everything printed or saved. Report: n8n-vm-report.txt on the Desktop.
  Windows PowerShell 5.1 or later, and the OpenSSH client that ships with Windows.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\vm\n8n-vm.ps1 -Action install -VmJson C:\path\vm.json -SshKey C:\Users\me\.ssh\vm_key
#>
param(
  [ValidateSet('install', 'check', 'open', 'telegram-token', 'remove')] [string] $Action = 'check',
  [string] $VmIp = '',
  [string] $VmJson = '',
  [string] $SshKey = (Join-Path $env:USERPROFILE '.ssh\id_ed25519'),
  [string] $User = 'ubuntu',
  [int] $LocalPort = 5678,
  [string] $Report = (Join-Path ([Environment]::GetFolderPath('Desktop')) 'n8n-vm-report.txt'),
  [string] $SecretsEnv = '',
  [string] $TokenName = 'LEAD_TELEGRAM_BOT_TOKEN'
)
$ErrorActionPreference = 'Continue'
$Remote = 'lead-routing'
$log = New-Object System.Collections.Generic.List[string]

if (-not $VmIp -and $VmJson -and (Test-Path $VmJson)) {
  try { $VmIp = [string](Get-Content $VmJson -Raw | ConvertFrom-Json).ip } catch { $VmIp = '' }
}

function Hide([string] $text) { if ($VmIp) { return $text.Replace($VmIp, '<VM>') } return $text }
function Save { Set-Content -Path $Report -Value ($log -join "`r`n") -Encoding UTF8 }
function Say([string] $msg) { Write-Host $msg -ForegroundColor Cyan; $log.Add("== $msg") }
function Note($lines) { foreach ($l in @($lines)) { $s = Hide "$l"; Write-Host $s; $log.Add($s) } }
function Fail([string] $msg) {
  $msg = Hide $msg
  Write-Host $msg -ForegroundColor Red
  $log.Add("FAILED: $msg")
  Save
  Write-Host "Report: $Report" -ForegroundColor Yellow
  exit 1
}
function Done([string] $msg) { $log.Add("DONE: $msg"); Save; Write-Host "Done: $msg" -ForegroundColor Green; Write-Host "Report: $Report" }

$log.Add("n8n-vm.ps1 -Action $Action, $(Get-Date -Format 'yyyy-MM-dd HH:mm')")
if (-not $VmIp) { Fail 'VM address missing: give -VmIp, or -VmJson with a file that has an "ip" field.' }
if (-not (Test-Path $SshKey)) { Fail "SSH key not found: $SshKey" }
if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) { Fail 'ssh not found: add the OpenSSH client (Windows Settings, Optional features).' }

$opts = @('-i', $SshKey, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=30', '-o', 'LogLevel=ERROR')
$target = "$User@$VmIp"
# One remote command, no double quotes inside it (Windows PowerShell 5.1 would mangle them).
function Vm([string] $cmd) { ssh @opts $target $cmd 2>&1 | ForEach-Object { "$_" } }

function Test-LocalPort([int] $port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try { $client.Connect('127.0.0.1', $port); return $true } catch { return $false } finally { $client.Close() }
}

Say 'Does the VM answer?'
$probe = @(Vm 'echo ok')
if (-not ($probe -contains 'ok')) { Note $probe; Fail 'The VM does not answer over SSH (is it running? is it the right key?).' }
Note 'VM: ok'

switch ($Action) {
  'install' {
    $repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
    # Folder on the VM -> files sent there. The engine gets its code and the fictional demo data only.
    $send = [ordered]@{
      "$Remote" = @((Join-Path $PSScriptRoot 'compose.yml'), (Join-Path $PSScriptRoot 'install-n8n.sh'))
      "$Remote/engine" = @((Join-Path $repo 'package.json'))
      "$Remote/engine/src" = @(Get-ChildItem (Join-Path $repo 'src') -Filter '*.ts' | ForEach-Object { $_.FullName })
      "$Remote/engine/config" = @((Join-Path $repo 'config\example.json'))
      "$Remote/engine/fixtures" = @((Join-Path $repo 'fixtures\companies.json'))
      "$Remote/workflows" = @(Get-ChildItem (Join-Path $repo 'deploy\n8n') | Where-Object { $_.Extension -eq '.json' -or $_.Name -eq 'publish.txt' } | ForEach-Object { $_.FullName })
    }
    foreach ($f in ($send.Values | ForEach-Object { $_ })) { if (-not (Test-Path $f)) { Fail "Missing file: $f" } }
    Say "Sending the files to ~/$Remote"
    # Old engine code and workflows are removed first; the folders themselves stay (Docker mounts them).
    Note (Vm "mkdir -p $Remote/engine/src $Remote/engine/config $Remote/engine/fixtures $Remote/workflows && rm -f $Remote/engine/src/*.ts $Remote/workflows/*.json $Remote/workflows/publish.txt && echo folders ready")
    foreach ($dest in $send.Keys) {
      $files = $send[$dest]
      scp @opts @files "${target}:$dest/" 2>&1 | ForEach-Object { Note "$_" }
      if ($LASTEXITCODE -ne 0) { Fail "scp to ~/$dest failed." }
    }
    Note "$(($send.Values | ForEach-Object { $_ }).Count) files sent"
    # A Windows checkout can carry CRLF line ends: bash and compose need LF.
    Note (Vm "sed -i 's/\r$//' $Remote/install-n8n.sh $Remote/compose.yml $Remote/workflows/publish.txt && echo files sent")
    Say 'Install on the VM: Docker if missing, then n8n, the engine and the workflows (a few minutes the first time)'
    $out = @(Vm "bash $Remote/install-n8n.sh install")
    Note $out
    if (-not ($out -match '^== end')) { Fail 'The install did not reach its end: see the lines above.' }
    Done 'n8n and the engine run on the VM. Compare the Before and After lines above.'
  }
  'check' {
    $out = @(Vm "if [ -f $Remote/install-n8n.sh ]; then bash $Remote/install-n8n.sh check; else echo not installed yet; fi")
    Note $out
    if (-not ($out -match '^== end')) { Fail 'n8n is not installed on the VM yet (run -Action install).' }
    Done 'check finished.'
  }
  'open' {
    if (Test-LocalPort $LocalPort) {
      # Most likely the tunnel of an earlier run, still open in its own window.
      Start-Process "http://localhost:$LocalPort"
      Done "Port $LocalPort already answers on this PC (a tunnel left open?): opened it in the browser."
      exit 0
    }
    $sshArgs = "-i `"$SshKey`" -o StrictHostKeyChecking=accept-new -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o LogLevel=ERROR -N -L ${LocalPort}:127.0.0.1:5678 $target"
    # Its own minimized window: closing that window also closes the tunnel.
    $tunnel = Start-Process -FilePath 'ssh' -ArgumentList $sshArgs -PassThru -WindowStyle Minimized
    $open = $false
    for ($i = 0; $i -lt 30; $i++) {
      Start-Sleep -Milliseconds 500
      if ($tunnel.HasExited) { break }
      if (Test-LocalPort $LocalPort) { $open = $true; break }
    }
    if (-not $open) {
      if (-not $tunnel.HasExited) { Stop-Process -Id $tunnel.Id -Force -ErrorAction SilentlyContinue }
      Fail 'The tunnel did not open (is n8n installed? run -Action check).'
    }
    Start-Process "http://localhost:$LocalPort"
    Note "Tunnel open: n8n is at http://localhost:$LocalPort in your browser."
    $log.Add('DONE: tunnel opened'); Save
    Read-Host 'Leave this window open while you use n8n. Press Enter to close the tunnel'
    Stop-Process -Id $tunnel.Id -Force -ErrorAction SilentlyContinue
    Write-Host 'Tunnel closed.'
  }
  'telegram-token' {
    if (-not $SecretsEnv -or -not (Test-Path $SecretsEnv)) { Fail 'Give -SecretsEnv with the file that holds the token line.' }
    $line = Get-Content $SecretsEnv | Where-Object { $_ -match "^\s*$TokenName\s*=" } | Select-Object -First 1
    if (-not $line) { Fail "No line $TokenName=... in $SecretsEnv" }
    $token = ($line -replace "^\s*$TokenName\s*=\s*", '').Trim().Trim('"').Trim("'")
    Say 'Sending the token to the VM (not shown)'
    $out = @($token | ssh @opts $target "bash $Remote/install-n8n.sh set-telegram-token" 2>&1 | ForEach-Object { "$_" })
    $token = $null
    Note $out
    if (-not ($out -match '^== end')) { Fail 'The token was not saved: see the lines above.' }
    Done 'The /contact bot is read by the VM. Send /start to it, then a /contact line.'
  }
  'remove' {
    $out = @(Vm "if [ -f $Remote/install-n8n.sh ]; then bash $Remote/install-n8n.sh remove; else echo not installed; fi")
    Note $out
    if (-not ($out -match '^== end')) { Fail 'Nothing to stop: n8n is not installed on the VM.' }
    Done 'n8n stopped. Its data stays on the VM; -Action install starts it again.'
  }
}
