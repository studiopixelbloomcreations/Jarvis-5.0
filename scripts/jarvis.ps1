<#
.SYNOPSIS
  J.A.R.V.I.S. 5.0 launcher: start, stop, restart, status, logs, open, token, build.

.DESCRIPTION
  Starts the built backend (which also serves the browser UI) in the background,
  waits until it answers on /api/health, then opens your default browser.

  Written for Windows PowerShell 5.1 (the one that ships with Windows) and also
  works in PowerShell 7. No PowerShell 7-only syntax is used.

.EXAMPLES
  jarvis5               # start (and open the browser)
  jarvis-5.0            # same command
  jarvis 5.0            # same: a bare version argument is ignored
  jarvis5 status        # is it running, on which port, which brain model
  jarvis5 logs          # last 60 log lines
  jarvis5 stop          # stop the background process
  jarvis5 restart
  jarvis5 check         # show source/build fingerprints and whether the running process is current
  jarvis5 token         # print the owner token to pair a browser
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)][string]$Command = 'start',
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest = @()
)

$ErrorActionPreference = 'Stop'

# The script lives in <root>\scripts, so the project root is its parent.
# $PSScriptRoot is empty in a few invocation modes (ISE, dot-sourcing), so fall
# back to the command path rather than handing an empty string to Split-Path.
$scriptDir = $PSScriptRoot
if (-not $scriptDir) { $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $scriptDir) { throw 'Cannot determine where jarvis.ps1 lives. Run it with: powershell -File <path>\scripts\jarvis.ps1' }
$Root = Split-Path -Parent $scriptDir
$DataDir = Join-Path $Root 'data'
$LogDir = Join-Path $DataDir 'logs'
$PidFile = Join-Path $DataDir 'jarvis.pid'
$ServerEntry = Join-Path $Root 'dist\server\src\server\index.js'

function Get-Port {
  if ($env:JARVIS_PORT -and $env:JARVIS_PORT -match '^\d+$') { return [int]$env:JARVIS_PORT }
  $envFile = Join-Path $Root '.env'
  $port = 4173
  if (Test-Path $envFile) {
    foreach ($line in Get-Content $envFile) {
      if ($line -match '^\s*JARVIS_PORT\s*=\s*(\d+)') { $port = [int]$matches[1] }
    }
  }
  return $port
}

$Port = Get-Port
$BaseUrl = "http://127.0.0.1:$Port"
$ApiUrl = "$BaseUrl/api"

function Test-Health {
  try {
    $r = Invoke-WebRequest -Uri "$ApiUrl/health" -UseBasicParsing -TimeoutSec 2
    return ($r.StatusCode -eq 200)
  } catch {
    return $false
  }
}

function Get-OwnerToken {
  $f = Join-Path $DataDir 'token.txt'
  if (Test-Path $f) { return (Get-Content $f -Raw).Trim() }
  return ''
}

function Get-BrainLine {
  $token = Get-OwnerToken
  if (-not $token) { return 'brain: owner token not generated yet' }
  try {
    $h = @{ Authorization = "Bearer $token" }
    $o = Invoke-RestMethod -Uri "$ApiUrl/orchestration" -Headers $h -TimeoutSec 5
    $state = if ($o.brain.configured) { 'configured' } else { 'CONFIGURATION_REQUIRED' }
    return ("brain: {0} ({1})  voice: {2}" -f $o.brain.mainModel, $state, $o.routing[2].modelId)
  } catch {
    return 'brain: status unavailable'
  }
}

function Get-ListenerPid {
  try {
    $c = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop | Select-Object -First 1
    if ($c) { return [int]$c.OwningProcess }
  } catch {
    # Older Windows or no permission: fall back to the pid file.
  }
  if (Test-Path $PidFile) {
    try { return [int]((Get-Content $PidFile -Raw).Trim()) } catch { return 0 }
  }
  return 0
}

function Ensure-Node {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) {
    throw 'Node.js is not on PATH. Install Node 20 or 22 LTS, reopen PowerShell, then retry.'
  }
}

function Invoke-Launcher {
  # All build/restart logic lives in scripts/jarvis.mjs: source-fingerprint change detection,
  # conditional verified build with rollback, old-instance shutdown and post-start verification.
  $launcherScript = Join-Path $Root 'scripts\jarvis.mjs'
  if (-not (Test-Path $launcherScript)) { throw "Missing $launcherScript - the checkout is incomplete; pull again." }
  Push-Location $Root
  try {
    # Out-Host keeps the launcher's own output on the console instead of turning it into the
    # function's return value: only the exit code comes back to the caller.
    & node $launcherScript @Args | Out-Host
    $code = $LASTEXITCODE
  } finally {
    Pop-Location
  }
  return [int]$code
}

function Ensure-LogDir {
  if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
}

function Open-Browser {
  if ($env:JARVIS_NO_BROWSER -eq '1') {
    Write-Host ("Open {0} in your browser." -f $BaseUrl) -ForegroundColor DarkGray
    return
  }
  try { Start-Process "$BaseUrl" | Out-Null } catch { Write-Host ("Open {0} in your browser." -f $BaseUrl) }
}

function Show-Pairing {
  $token = Get-OwnerToken
  Write-Host ''
  Write-Host ("  J.A.R.V.I.S. 5.0 is running at {0}" -f $BaseUrl) -ForegroundColor Green
  if ($token) {
    Write-Host ("  Owner token (paste it once to pair the browser): {0}" -f $token) -ForegroundColor Yellow
  }
  Write-Host ("  {0}" -f (Get-BrainLine)) -ForegroundColor DarkGray
  Write-Host ''
}

function Start-Jarvis {
  Ensure-Node
  # Never trust what is running: the launcher rebuilds if the source moved, stops any previous
  # instance of THIS project, starts the current build and verifies that the process answering
  # /api/health is that build.
  $code = Invoke-Launcher '--background'
  if ($code -eq 2) {
    Write-Host 'The port is held by another program. Nothing was killed. Set JARVIS_PORT and retry.' -ForegroundColor Yellow
    return
  }
  if ($code -ne 0) {
    Write-Host ("Launcher failed (exit {0}). Nothing was started from a stale build." -f $code) -ForegroundColor Red
    return
  }
  Show-Pairing
  Open-Browser
}

function Stop-Jarvis {
  $target = Get-ListenerPid
  if ($target -le 0) {
    Write-Host 'Nothing is listening; J.A.R.V.I.S. does not appear to be running.' -ForegroundColor DarkGray
    if (Test-Path $PidFile) { Remove-Item $PidFile -Force }
    return
  }
  try {
    Stop-Process -Id $target -Force -ErrorAction Stop
    Write-Host ("Stopped pid {0}." -f $target) -ForegroundColor Green
  } catch {
    Write-Host ("Could not stop pid {0}: {1}" -f $target, $_.Exception.Message) -ForegroundColor Red
    Write-Host 'Try an elevated PowerShell window.' -ForegroundColor DarkGray
  }
  if (Test-Path $PidFile) { Remove-Item $PidFile -Force }
}

function Show-Status {
  if (Test-Health) {
    $target = Get-ListenerPid
    Write-Host ("RUNNING at {0} (pid {1})" -f $BaseUrl, $target) -ForegroundColor Green
    Write-Host ("  {0}" -f (Get-BrainLine)) -ForegroundColor DarkGray
    $log = Get-ChildItem -Path $LogDir -Filter 'server-*.log' -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -notlike '*.err.log' } |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($log) { Write-Host ("  log: {0}" -f $log.FullName) -ForegroundColor DarkGray }
  } else {
    Write-Host 'NOT RUNNING' -ForegroundColor Yellow
    Write-Host '  start it with: jarvis' -ForegroundColor DarkGray
  }
}

function Show-Logs {
  if (-not (Test-Path $LogDir)) { Write-Host 'No logs yet.' -ForegroundColor DarkGray; return }
  $log = Get-ChildItem -Path $LogDir -Filter 'server-*.log' -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -notlike '*.err.log' } |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $log) { Write-Host 'No logs yet.' -ForegroundColor DarkGray; return }
  Write-Host ("=== {0} (last 60 lines) ===" -f $log.FullName) -ForegroundColor Cyan
  Get-Content $log.FullName -Tail 60
}

function Show-Help {
  Write-Host ''
  Write-Host 'J.A.R.V.I.S. 5.0 launcher' -ForegroundColor Cyan
  Write-Host '  jarvis5             start, then open the browser'
  Write-Host '  jarvis-5.0          same command, spelled with the version'
  Write-Host '  jarvis 5.0          same (the version argument is ignored)'
  Write-Host '  jarvis5 start|stop|restart|status|check|logs|open|token|build'
  Write-Host ''
  Write-Host '  github.com/studiopixelbloomcreations/Jarvis-5.0'
  Write-Host ''
}

# A bare version token (5, 5.0, 5.0.1) means "start".
if ($Command -match '^\d+(\.\d+)*$') { $Command = 'start' }
$Command = $Command.ToLowerInvariant()

switch ($Command) {
  'start'   { Start-Jarvis }
  'run'     { Start-Jarvis }
  'up'      { Start-Jarvis }
  'stop'    { [void](Invoke-Launcher '--stop') }
  'down'    { [void](Invoke-Launcher '--stop') }
  'restart' { [void](Invoke-Launcher '--background' '--restart') }
  'status'  { [void](Invoke-Launcher '--status') }
  'check'   { [void](Invoke-Launcher '--check') }
  'logs'    { Show-Logs }
  'open'    { if (Test-Health) { Open-Browser; Write-Host ("Opened {0}" -f $BaseUrl) } else { Write-Host 'Not running. Use: jarvis' -ForegroundColor Yellow } }
  'token'   { $t = Get-OwnerToken; if ($t) { Write-Host $t } else { Write-Host 'No token yet; start the app once so it can generate data\token.txt.' -ForegroundColor Yellow } }
  'build'   { [void](Invoke-Launcher '--build-only' '--force') }
  'help'    { Show-Help }
  '-h'      { Show-Help }
  '--help'  { Show-Help }
  default   {
    Write-Host ("Unknown command: {0}" -f $Command) -ForegroundColor Yellow
    Show-Help
    exit 1
  }
}
