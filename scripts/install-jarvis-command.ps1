<#
.SYNOPSIS
  Installs the "jarvis" command so it works from any folder and any shell.

.DESCRIPTION
  Creates  %LOCALAPPDATA%\Jarvis5\jarvis.cmd  pointing at this repository, and
  adds that folder to your *user* PATH (no administrator rights needed).

  After running this once, open a NEW PowerShell window and type:

      jarvis              start J.A.R.V.I.S. 5.0 and open the browser
      jarvis 5.0          same thing (a bare version token is ignored)
      jarvis stop|status|logs|restart|token

  Nothing is installed globally in a system folder and nothing is written to the
  registry beyond your user PATH variable. Remove it later with -Uninstall.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\install-jarvis-command.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\install-jarvis-command.ps1 -Uninstall
#>
[CmdletBinding()]
param(
  # Deliberately empty defaults: in Windows PowerShell 5.1 $PSScriptRoot is not
  # populated while param() defaults are evaluated, so resolving it here would
  # produce an empty path. Both are resolved in the body below.
  [string]$Repo,
  [string]$BinDir,
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'

# Resolve the project root and the shim folder now that the script is running.
if (-not $PSScriptRoot) {
  $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
} else {
  $scriptDir = $PSScriptRoot
}
if (-not $Repo) {
  if (-not $scriptDir) { throw 'Cannot determine where this script lives. Pass -Repo "C:\Users\thenu\Jarvis 5.0.1".' }
  $Repo = Split-Path -Parent $scriptDir
}
if (-not $BinDir) {
  $localAppData = [Environment]::GetFolderPath('LocalApplicationData')
  if (-not $localAppData) { $localAppData = $env:LOCALAPPDATA }
  if (-not $localAppData) { throw 'LOCALAPPDATA is not set. Pass -BinDir explicitly.' }
  $BinDir = Join-Path $localAppData 'Jarvis5'
}

$IsWindowsHost = $true
if ($PSVersionTable.PSEdition -eq 'Core' -and $PSVersionTable.Platform) {
  $IsWindowsHost = ($PSVersionTable.Platform -eq 'Win32NT')
}

function Get-UserPath {
  return [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Set-UserPath([string]$value) {
  if ($IsWindowsHost) { [Environment]::SetEnvironmentVariable('Path', $value, 'User') }
}

function Test-PathContains([string]$pathValue, [string]$entry) {
  if (-not $pathValue) { return $false }
  $parts = $pathValue -split ';' | Where-Object { $_ -ne '' }
  foreach ($p in $parts) {
    if ($p.TrimEnd('\') -ieq $entry.TrimEnd('\')) { return $true }
  }
  return $false
}

if ($Uninstall) {
  if (Test-Path $BinDir) {
    Remove-Item $BinDir -Recurse -Force
    Write-Host ("Removed {0}" -f $BinDir) -ForegroundColor Green
  }
  $userPath = if ($IsWindowsHost) { Get-UserPath } else { '' }
  if ($userPath) {
    $kept = ($userPath -split ';' | Where-Object { $_ -ne '' -and $_.TrimEnd('\') -ine $BinDir.TrimEnd('\') }) -join ';'
    if ($kept -ne $userPath) {
      Set-UserPath $kept
      Write-Host 'Removed the folder from your user PATH.' -ForegroundColor Green
    }
  }
  Write-Host 'Open a new PowerShell window; the "jarvis" command is gone.' -ForegroundColor DarkGray
  return
}

$Repo = (Resolve-Path -LiteralPath $Repo).Path
if (-not (Test-Path -LiteralPath (Join-Path $Repo 'package.json'))) {
  throw ("{0} does not look like the J.A.R.V.I.S. project (no package.json). Pass -Repo with the correct folder." -f $Repo)
}
$launcher = Join-Path $Repo 'scripts\jarvis.ps1'
$template = Join-Path $Repo 'scripts\jarvis.cmd.template'

if (-not (Test-Path -LiteralPath $launcher)) { throw "Launcher not found: $launcher" }
if (-not (Test-Path -LiteralPath $template)) { throw "Shim template not found: $template" }

if (-not (Test-Path $BinDir)) { New-Item -ItemType Directory -Path $BinDir -Force | Out-Null }

$content = (Get-Content $template -Raw).Replace('__JARVIS_REPO__', $Repo)
$shim = Join-Path $BinDir 'jarvis.cmd'
Set-Content -Path $shim -Value $content -Encoding ASCII

# A second name for people who prefer typing the version every time.
Copy-Item $shim (Join-Path $BinDir 'jarvis5.cmd') -Force

if (-not $IsWindowsHost) {
  Write-Host 'Not running on Windows: PATH was not modified.' -ForegroundColor Yellow
  Write-Host ("Add this folder to PATH yourself: {0}" -f $BinDir) -ForegroundColor DarkGray
  Write-Host ''
  return
}

$userPath = Get-UserPath
if (-not (Test-PathContains $userPath $BinDir)) {
  $newPath = if ([string]::IsNullOrWhiteSpace($userPath)) { $BinDir } else { "$userPath;$BinDir" }
  Set-UserPath $newPath
  Write-Host ("Added {0} to your user PATH." -f $BinDir) -ForegroundColor Green
} else {
  Write-Host ("{0} is already on your user PATH." -f $BinDir) -ForegroundColor DarkGray
}

# Make it usable in *this* window too.
$env:Path = "$BinDir;$env:Path"

Write-Host ''
Write-Host 'Installed.' -ForegroundColor Green
Write-Host ("  command : {0}" -f $shim)
Write-Host ("  project : {0}" -f $Repo)
Write-Host ''
Write-Host 'Open a NEW PowerShell window and type:' -ForegroundColor Cyan
Write-Host '  jarvis            start it and open the browser' -ForegroundColor White
Write-Host '  jarvis 5.0        the same command (the version token is ignored)' -ForegroundColor White
Write-Host '  jarvis status     is it running, on which port, which brain model' -ForegroundColor White
Write-Host '  jarvis stop       stop it' -ForegroundColor White
Write-Host '  jarvis logs       last 60 log lines' -ForegroundColor White
Write-Host ''
Write-Host 'Note: "start" in PowerShell is the built-in alias of Start-Process, so' -ForegroundColor DarkGray
Write-Host '      "start jarvis 5.0" would launch a file called "jarvis". Type' -ForegroundColor DarkGray
Write-Host '      "jarvis" (or "jarvis 5.0") instead - that is the whole command.' -ForegroundColor DarkGray
Write-Host ''
