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

function Ensure-Build {
  if (Test-Path $ServerEntry) { return }
  Write-Host 'First run: no build found, building (this takes a minute)...' -ForegroundColor Cyan
  Push-Location $Root
  try {
    $npm = Get-Command npm -ErrorAction SilentlyContinue
    if (-not $npm) { throw 'npm is not on PATH; cannot build. Reinstall Node.js with npm included.' }
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build failed (exit $LASTEXITCODE)." }
  } finally {
    Pop-Location
  }
  if (-not (Test-Path $ServerEntry)) { throw "Build finished but $ServerEntry is missing." }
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
  if (Test-Health) {
    Write-Host 'Already running.' -ForegroundColor DarkGray
    Show-Pairing
    Open-Browser
    return
  }
  Ensure-Node
  Ensure-Build
  Ensure-LogDir

  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $outLog = Join-Path $LogDir "server-$stamp.log"
  $errLog = Join-Path $LogDir "server-$stamp.err.log"

  Write-Host ("Starting J.A.R.V.I.S. 5.0 on port {0}..." -f $Port) -ForegroundColor Cyan
  $isWindowsHost = $true
  if ($PSVersionTable.PSEdition -eq 'Core' -and $PSVersionTable.Platform) {
    $isWindowsHost = ($PSVersionTable.Platform -eq 'Win32NT')
  }
  $spArgs = @{
    FilePath               = 'node'
    ArgumentList           = @('dist/server/src/server/index.js')
    WorkingDirectory       = $Root
    RedirectStandardOutput = $outLog
    RedirectStandardError  = $errLog
    PassThru               = $true
  }
  if ($isWindowsHost) { $spArgs['WindowStyle'] = 'Hidden' }
  $proc = Start-Process @spArgs

  Set-Content -Path $PidFile -Value $proc.Id -Encoding ASCII

  $deadline = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 400
    if ($proc.HasExited) {
      Write-Host ('The server exited immediately (code {0}). Last log lines:' -f $proc.ExitCode) -ForegroundColor Red
      if (Test-Path $outLog) { Get-Content $outLog -Tail 20 }
      if (Test-Path $errLog) { Get-Content $errLog -Tail 20 }
      throw 'Start failed. Fix the error above, or run "npm run doctor" for a diagnosis.'
    }
    if (Test-Health) {
      Write-Host ("Started (pid {0}). Logs: {1}" -f $proc.Id, $outLog) -ForegroundColor DarkGray
      Show-Pairing
      Open-Browser
      return
    }
  }
  Write-Host 'The process started but /api/health did not answer within 60 seconds.' -ForegroundColor Red
  if (Test-Path $outLog) { Get-Content $outLog -Tail 20 }
  throw 'Start timed out.'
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
  Write-Host '  jarvis5 start|stop|restart|status|logs|open|token|build'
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
  'stop'    { Stop-Jarvis }
  'down'    { Stop-Jarvis }
  'restart' { Stop-Jarvis; Start-Sleep -Seconds 1; Start-Jarvis }
  'status'  { Show-Status }
  'logs'    { Show-Logs }
  'open'    { if (Test-Health) { Open-Browser; Write-Host ("Opened {0}" -f $BaseUrl) } else { Write-Host 'Not running. Use: jarvis' -ForegroundColor Yellow } }
  'token'   { $t = Get-OwnerToken; if ($t) { Write-Host $t } else { Write-Host 'No token yet; start the app once so it can generate data\token.txt.' -ForegroundColor Yellow } }
  'build'   {
    Push-Location $Root
    try { & npm run build } finally { Pop-Location }
  }
  'help'    { Show-Help }
  '-h'      { Show-Help }
  '--help'  { Show-Help }
  default   {
    Write-Host ("Unknown command: {0}" -f $Command) -ForegroundColor Yellow
    Show-Help
    exit 1
  }
}
