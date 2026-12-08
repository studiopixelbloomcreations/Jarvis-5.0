<#
.SYNOPSIS
  Installs the version-explicit J.A.R.V.I.S. 5.0 commands and takes the generic
  "jarvis" name away from anything else on this machine.

.DESCRIPTION
  Commands installed (in %LOCALAPPDATA%\Jarvis5, added to your user PATH):

      jarvis5        start J.A.R.V.I.S. 5.0 and open the browser
      jarvis-5.0     exactly the same command, spelled with the version
      jarvis 5.0     works too: this installer places a shim for the generic name
                     "jarvis" ahead of anything else, so PowerShell resolves it to
                     THIS application (use -NoTakeOver to keep the generic name free)

  The takeover is a shadow, never a delete:
    * only files inside %LOCALAPPDATA%\Jarvis5 are ever written or removed;
    * every other command whose name starts with "jarv" is listed so you can see
      exactly what was there;
    * our folder is moved to the FRONT of your user PATH, so ours wins;
    * -Uninstall removes our folder from PATH and the other command is available
      again, untouched.

  To make the literal phrase "jarvis 5.0" work without a space in the command
  name, -ProfileFunction appends a small function to your PowerShell profile.

.PARAMETER NoTakeOver
  Do not install the generic "jarvis" shim and do not reorder PATH. You keep
  jarvis5 and jarvis-5.0 only.

.PARAMETER ProfileFunction
  Append a `jarvis` function to $PROFILE so typing `jarvis 5.0` (with the version
  argument) runs this app in PowerShell. -RemoveProfileFunction undoes it.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\install-jarvis-command.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\install-jarvis-command.ps1 -ProfileFunction

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\install-jarvis-command.ps1 -Uninstall
#>
[CmdletBinding()]
param(
  # Empty defaults on purpose: Windows PowerShell 5.1 does not populate
  # $PSScriptRoot while param() defaults are evaluated. Resolved in the body.
  [string]$Repo,
  [string]$BinDir,
  [switch]$Uninstall,
  [switch]$NoTakeOver,
  [switch]$ProfileFunction,
  [switch]$RemoveProfileFunction
)

$ErrorActionPreference = 'Stop'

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

$Marker = 'J.A.R.V.I.S. 5.0 launcher shim'   # every shim we write carries this
$LauncherLine = 'scripts\jarvis.ps1'

function Get-UserPath {
  if (-not $IsWindowsHost) { return '' }
  return [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Set-UserPath([string]$value) {
  if ($IsWindowsHost) { [Environment]::SetEnvironmentVariable('Path', $value, 'User') }
}

function Get-PathEntries([string]$value) {
  if ([string]::IsNullOrWhiteSpace($value)) { return @() }
  $sep = [string][IO.Path]::PathSeparator   # ';' on Windows, ':' elsewhere
  return @($value -split ([regex]::Escape($sep)) | Where-Object { $_ -ne '' })
}

function Test-SamePath([string]$a, [string]$b) {
  return ($a.TrimEnd('\') -ieq $b.TrimEnd('\'))
}

function Find-OtherJarvisCommands([string]$excludeDir) {
  # Two independent methods, because Get-Command alone misses bare shims on
  # some hosts: (1) the resolver, (2) a scan of every PATH folder.
  $results = @{}
  try {
    $cmds = Get-Command -Name 'jarv*' -ErrorAction SilentlyContinue
    foreach ($c in $cmds) {
      $src = $c.Source
      if (-not $src) { continue }
      if ($excludeDir -and $src.StartsWith($excludeDir, [StringComparison]::OrdinalIgnoreCase)) { continue }
      $results[$src.ToLowerInvariant()] = [pscustomobject]@{ Name = $c.Name; Source = $src; Kind = 'resolved' }
    }
  } catch {
    # a resolver failure must not stop the install
  }

  $exts = @('.cmd', '.bat', '.exe', '.ps1', '.com')
  $pathValue = [Environment]::GetEnvironmentVariable('PATH')
  foreach ($dir in (Get-PathEntries $pathValue)) {
    if (-not (Test-Path -LiteralPath $dir)) { continue }
    try {
      $files = Get-ChildItem -LiteralPath $dir -File -ErrorAction SilentlyContinue |
        Where-Object { $_.BaseName -like 'jarv*' }
      foreach ($f in $files) {
        if ($exts -notcontains $f.Extension.ToLowerInvariant()) { continue }
        if ($excludeDir -and $f.FullName.StartsWith($excludeDir, [StringComparison]::OrdinalIgnoreCase)) { continue }
        $key = $f.FullName.ToLowerInvariant()
        if (-not $results.ContainsKey($key)) {
          $results[$key] = [pscustomobject]@{ Name = $f.BaseName; Source = $f.FullName; Kind = 'on-path' }
        }
      }
    } catch {
      # unreadable folder: skip it
    }
  }

  return @($results.Values | Sort-Object Name)
}

function Write-Shim([string]$path, [string]$repoRoot) {
  $lines = @(
    '@echo off',
    ("rem {0} - generated by scripts\install-jarvis-command.ps1" -f $Marker),
    ("rem project: {0}" -f $repoRoot),
    'setlocal',
    ('powershell -NoProfile -ExecutionPolicy Bypass -File "{0}\scripts\jarvis.ps1" %*' -f $repoRoot),
    'exit /b %ERRORLEVEL%'
  )
  Set-Content -LiteralPath $path -Value $lines -Encoding ASCII
}

function Remove-OwnShim([string]$path, [string]$repoRoot) {
  if (-not (Test-Path -LiteralPath $path)) { return $false }
  $body = Get-Content -LiteralPath $path -Raw -ErrorAction SilentlyContinue
  if (-not $body) { return $false }
  $isOurs = $body.Contains($Marker) -or $body.Contains($repoRoot)
  if (-not $isOurs) {
    Write-Host ("  kept {0} (not written by this installer)" -f $path) -ForegroundColor DarkGray
    return $false
  }
  Remove-Item -LiteralPath $path -Force
  return $true
}

function Get-ProfilePath {
  # JARVIS_TEST_PROFILE lets the test suite point this at a scratch file.
  if ($env:JARVIS_TEST_PROFILE) { return $env:JARVIS_TEST_PROFILE }
  if ($PROFILE -and $PROFILE.CurrentUserAllHosts) { return $PROFILE.CurrentUserAllHosts }
  return $null
}

$ProfileGuardStart = '# >>> jarvis5 launcher >>>'
$ProfileGuardEnd = '# <<< jarvis5 launcher <<<'

function Update-Profile([bool]$add, [string]$shimPath) {
  $profilePath = Get-ProfilePath
  if (-not $profilePath) { Write-Host 'No PowerShell profile path available.' -ForegroundColor Yellow; return }
  $dir = Split-Path -Parent $profilePath
  if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $existing = ''
  if (Test-Path -LiteralPath $profilePath) { $existing = Get-Content -LiteralPath $profilePath -Raw }

  # strip any previous block first
  if ($existing -and $existing.Contains($ProfileGuardStart)) {
    $pattern = [regex]::Escape($ProfileGuardStart) + '[\s\S]*?' + [regex]::Escape($ProfileGuardEnd)
    $existing = [regex]::Replace($existing, $pattern, '').TrimEnd() + "`r`n"
  }

  if ($add) {
    $block = @(
      $ProfileGuardStart,
      '# Makes "jarvis" and "jarvis 5.0" run this installation.',
      # Braces are doubled because -f treats single braces as placeholders.
      ('function jarvis {{ & "{0}" @args }}' -f $shimPath),
      $ProfileGuardEnd
    ) -join "`r`n"
    $existing = ($existing + "`r`n" + $block + "`r`n")
    Set-Content -LiteralPath $profilePath -Value $existing -Encoding UTF8
    Write-Host ("Profile updated: {0}" -f $profilePath) -ForegroundColor Green
    Write-Host '  In PowerShell, "jarvis" and "jarvis 5.0" now run this app.' -ForegroundColor DarkGray
  } else {
    Set-Content -LiteralPath $profilePath -Value $existing -Encoding UTF8
    Write-Host ("Profile cleaned: {0}" -f $profilePath) -ForegroundColor Green
  }
}

# ------------------------------------------------------------------
# uninstall
# ------------------------------------------------------------------

if ($Uninstall) {
  $removed = 0
  if (Test-Path -LiteralPath $BinDir) {
    $removed = @(Get-ChildItem -LiteralPath $BinDir -File -ErrorAction SilentlyContinue).Count
    Remove-Item -LiteralPath $BinDir -Recurse -Force
    Write-Host ("Removed {0} ({1} file(s))" -f $BinDir, $removed) -ForegroundColor Green
  } else {
    Write-Host ("{0} does not exist; nothing to remove." -f $BinDir) -ForegroundColor DarkGray
  }

  $userPath = Get-UserPath
  if ($userPath) {
    $kept = @(Get-PathEntries $userPath | Where-Object { -not (Test-SamePath $_ $BinDir) })
    $newPath = ($kept -join ';')
    if ($newPath -ne $userPath) {
      Set-UserPath $newPath
      Write-Host 'Removed the folder from your user PATH.' -ForegroundColor Green
      Write-Host 'Any other "jarvis" command you had is available again (it was never modified).' -ForegroundColor DarkGray
    }
  }
  Update-Profile $false $null
  Write-Host ''
  Write-Host 'Open a new PowerShell window; the jarvis5 / jarvis-5.0 / jarvis commands are gone.' -ForegroundColor DarkGray
  return
}

# ------------------------------------------------------------------
# install
# ------------------------------------------------------------------ */

$Repo = (Resolve-Path -LiteralPath $Repo).Path
if (-not (Test-Path -LiteralPath (Join-Path $Repo 'package.json'))) {
  throw ("{0} does not look like the J.A.R.V.I.S. project (no package.json). Pass -Repo with the correct folder." -f $Repo)
}
$launcher = Join-Path $Repo $LauncherLine
if (-not (Test-Path -LiteralPath $launcher)) { throw "Launcher not found: $launcher" }

if (-not (Test-Path -LiteralPath $BinDir)) { New-Item -ItemType Directory -Path $BinDir -Force | Out-Null }

Write-Host ''
Write-Host 'J.A.R.V.I.S. 5.0 command installer' -ForegroundColor Cyan
Write-Host ("  project : {0}" -f $Repo) -ForegroundColor DarkGray
Write-Host ("  commands: {0}" -f $BinDir) -ForegroundColor DarkGray

# 1. version-explicit commands, always installed
$primary = Join-Path $BinDir 'jarvis5.cmd'
$dotted = Join-Path $BinDir 'jarvis-5.0.cmd'
Write-Shim $primary $Repo
Write-Shim $dotted $Repo
Write-Host ''
Write-Host 'Installed version-explicit commands:' -ForegroundColor Green
Write-Host '  jarvis5'
Write-Host '  jarvis-5.0'

# 2. what else is called something like jarvis on this machine?
$others = Find-OtherJarvisCommands $BinDir
$foreignJarvis = @($others | Where-Object { $_.Name -match '^jarvis(\.(cmd|bat|exe|ps1|com))?$' })
if ($others.Count -gt 0) {
  Write-Host ''
  Write-Host 'Other jarvis-like commands found on your PATH:' -ForegroundColor Yellow
  foreach ($o in $others) { Write-Host ("  {0,-22} {1}" -f $o.Name, $o.Source) -ForegroundColor DarkGray }
}

# 3. never silently overwrite a file we did not write
$generic = Join-Path $BinDir 'jarvis.cmd'
$foreignBackup = $null
if (Test-Path -LiteralPath $generic) {
  $existingBody = Get-Content -LiteralPath $generic -Raw -ErrorAction SilentlyContinue
  $ours = $existingBody -and ($existingBody.Contains($Marker) -or $existingBody.Contains($Repo))
  if (-not $ours) {
    $foreignBackup = $generic + '.foreign-backup'
    Copy-Item -LiteralPath $generic -Destination $foreignBackup -Force
    Write-Host ''
    Write-Host ("An unrelated jarvis.cmd was already in {0}; kept a copy as {1}" -f $BinDir, (Split-Path -Leaf $foreignBackup)) -ForegroundColor Yellow
  }
}

# 4. the generic name: shadow it (default) or leave it alone (-NoTakeOver)
if (-not $NoTakeOver) {
  Write-Shim $generic $Repo
  Write-Host ''
  Write-Host 'Took over the generic name "jarvis":' -ForegroundColor Green
  Write-Host ("  our shim: {0}" -f $generic) -ForegroundColor DarkGray
  if ($foreignJarvis.Count -gt 0) {
    foreach ($f in $foreignJarvis) {
      Write-Host ("  shadowed (NOT deleted): {0}" -f $f.Source) -ForegroundColor Yellow
    }
    Write-Host '  It is still installed; ours simply appears first on PATH.' -ForegroundColor DarkGray
    Write-Host '  Undo at any time: run this script with -Uninstall.' -ForegroundColor DarkGray
  } else {
    Write-Host '  Nothing else on PATH was using that name.' -ForegroundColor DarkGray
  }
  Write-Host '  So "jarvis" and "jarvis 5.0" both start J.A.R.V.I.S. 5.0.' -ForegroundColor DarkGray
} else {
  Write-Host ''
  Write-Host 'Left the generic name alone (-NoTakeOver): use jarvis5 or jarvis-5.0.' -ForegroundColor DarkGray
}

# 5. optional: literal "jarvis 5.0" phrase inside PowerShell
if ($ProfileFunction) {
  Update-Profile $true $primary
} elseif ($RemoveProfileFunction) {
  Update-Profile $false $null
}

# 6. PATH: our folder first, so the takeover actually wins
if (-not $IsWindowsHost) {
  Write-Host ''
  Write-Host 'Not running on Windows: PATH was not modified.' -ForegroundColor Yellow
  Write-Host ("Add this folder to PATH yourself: {0}" -f $BinDir) -ForegroundColor DarkGray
  Write-Host ''
  return
}

$userPath = Get-UserPath
$entries = @(Get-PathEntries $userPath | Where-Object { -not (Test-SamePath $_ $BinDir) })
$newPath = (@($BinDir) + $entries) -join ';'
if ($newPath -ne $userPath) {
  Set-UserPath $newPath
  Write-Host ''
  Write-Host ("Put {0} FIRST on your user PATH." -f $BinDir) -ForegroundColor Green
}

$env:Path = $BinDir + [IO.Path]::PathSeparator + [Environment]::GetEnvironmentVariable('PATH')

Write-Host ''
Write-Host 'Done. Open a NEW PowerShell window, then from any folder:' -ForegroundColor Cyan
Write-Host '  jarvis5           start J.A.R.V.I.S. 5.0 and open the browser' -ForegroundColor White
Write-Host '  jarvis-5.0        the same command' -ForegroundColor White
if (-not $NoTakeOver) {
  Write-Host '  jarvis            the same command (generic name now resolves here)' -ForegroundColor White
  Write-Host '  jarvis 5.0        also this app - the version argument is ignored' -ForegroundColor White
}
Write-Host '  jarvis5 status|logs|stop|restart|token|open|build' -ForegroundColor White
Write-Host ''
Write-Host 'Note: "start" is PowerShell''s alias for Start-Process, so "start jarvis 5.0"' -ForegroundColor DarkGray
Write-Host '      would launch a FILE named jarvis. Use the commands above.' -ForegroundColor DarkGray
Write-Host ''
