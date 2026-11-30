<#
.SYNOPSIS
    Fetch origin in each of the ten J.A.R.V.I.S. agent worktrees.

.DESCRIPTION
    Discovers `wt-agent-*` entries with `git worktree list --porcelain`.
    Does not add, remove, or rewrite git remotes/config. Does not merge.
    Run from any worktree in the same repository; pass -Root for a specific main checkout.

.PARAMETER Root
    Repository worktree used to list worktrees. Defaults to C:\Users\thenu\Jarvis 5.0.
#>
[CmdletBinding()]
param(
    [string]$Root = 'C:\Users\thenu\Jarvis 5.0'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $Root)) {
    throw "Repository root not found: $Root"
}

$porcelain = git -C $Root worktree list --porcelain
$agentWorktrees = @(
    $porcelain |
        ForEach-Object {
            if ($_ -match '^worktree (.+)$') { $Matches[1] }
        } |
        Where-Object {
            (Split-Path -Leaf $_) -like 'wt-agent-*'
        } |
        Sort-Object -Unique
)

if ($agentWorktrees.Count -ne 10) {
    Write-Warning "Expected 10 agent worktrees, discovered $($agentWorktrees.Count). Continuing; verify worktree layout."
}

$failed = @()
foreach ($worktree in $agentWorktrees) {
    Write-Host "Fetching origin in $worktree"
    try {
        git -C $worktree fetch origin
        if ($LASTEXITCODE -ne 0) {
            $failed += $worktree
        }
    }
    catch {
        $failed += $worktree
        Write-Warning "Fetch failed for $worktree : $($_.Exception.Message)"
    }
}

[pscustomobject]@{
    Root = $Root
    DiscoveredAgentWorktrees = $agentWorktrees.Count
    FetchFailures = $failed.Count
    FailedWorktrees = $failed
} | Format-List

if ($failed.Count -gt 0) {
    exit 1
}
