# J.A.R.V.I.S. 5.0 — Daily Integration Workflow

**Status:** Workflow baseline for Agent 11; no integration test run is claimed by creating this document.
**Authority:** `CONTRACTS_v1.md`, `DEPENDENCIES.md`, `IMPLEMENTATION_PLAN.md`, `01_MASTER_BUILD_PROMPT.md`, `09_RELEASE_AND_OPERATIONS.md`.
**Owner:** Agent 11 — Chief Architect & Integration Director.

## 1. Branch and worktree model

- `integration` branch is the daily integration target in the approved working repository/worktree.
- Ten implementation worktrees under `C:\Users\thenu\Jarvis 5.0\worktrees\wt-agent-01-foundation` … `wt-agent-10-security` remain agent-isolated.
- Shared `src/shared/contracts/` has one writer: Agent 11 only.
- `ao/shared-contracts/root` is not used for this workflow.
- No agent edits another agent's owned paths.
- One writer per file; conflicts are resolved by Agent 11; one-writer wins; re-request losing work.
- Repairs use isolated branch/worktree; no live in-place editing; no self-update of live code.
- No remote additions, remote rewrites, shared-history rewrites, force-push, commit, merge, or push without authorization. User authorization scope is explicit per task.

## 2. Worktree fetching

Git worktrees share repository metadata; local agent branches do not require adding a git remote per worktree. Do **not** `git remote add`, `git remote set-url`, `git remote remove`, or write repo-local git config.

Use:

```powershell
.\scripts\Fetch-AgentWorktrees.ps1 -Root 'C:\Users\thenu\Jarvis 5.0'
```

The helper discovers `wt-agent-*` worktrees from `git worktree list --porcelain`, expects ten, and runs `git -C <worktree> fetch origin`. It does not merge, rebase, push, or alter remotes. A discovered count other than ten is warning evidence; verify layout. Fetch failures must not be reported as success. Orchestrator worktrees and `ao/shared-contracts` are intentionally not selected.

Because linked worktrees share git metadata, run at most one fetch/metadata mutation at a time; do not run concurrent git config/remote changes.

## 3. Daily merge window

**14:00 Asia/Colombo.** No feature merge without 4-gate evidence. `NOT_RUN`, `FAIL`, or hidden `BLOCKED` is not `PASS`. Ready signals are evidence inputs, not merge authorization.

For each agent, Agent 11 reviews:

1. `git worktree list`, branch, `git status`, and diff since merge base;
2. ownership boundaries; no edits to `src/shared/contracts/` outside Agent 11; no unrelated changes; no secrets;
3. contract version compatibility; additive v1 vs breaking change; `CONTRACTS_v2.md` + migration note + notify all agents for breaking changes;
4. readiness signals and blockers in `DEPENDENCIES.md`;
5. typecheck + lint + build + unit + integration + security + regression evidence;
6. **Gate 1** `GATE_1_REQUIREMENT_MATCH` — requirement match + acceptance;
7. **Gate 2** `GATE_2_EXECUTION_PROOF` — execution proof + evidence, `NOT_RUN != PASS`;
8. **Gate 3** `GATE_3_INDEPENDENT_ADVERSARIAL_REVIEW` — independent reviewer, not author; security/adversarial evidence;
9. **Gate 4** `GATE_4_REGRESSION_AND_INTEGRATION` — regression + integration + connected workflows.

Gate result vocabulary is `PASS | FAIL | BLOCKED`. On `FAIL`, route to `VERIFYING`/`RUNNING`, add defect, repair in isolation, re-run affected work, then re-run **all four** gates after code change. No `FAIL`/hidden `BLOCKED`. `BLOCKED != COMPLETE`.

## 4. Conflict protocol

- stop; preserve local edits; check git status before/after checkout;
- serialize shared-resource writes or worktree-isolate; single-writer locks;
- contract changes only through Agent 11;
- one-writer wins; losing work re-requested;
- re-run affected gates after resolution;
- verify HEAD/branch/worktree; stop on unexpected changes;
- no `FETCH_HEAD` checkout; no rewriting shared history; no force-push unless explicitly instructed.

## 5. Ready signals to monitor

Canonical `DEPENDENCIES.md` signals; actual evidence required, no fabricated readiness:

- `CONTRACTS_READY` — Agent 11 contracts + docs + tracker; worktrees ready; contracts must be merged into consuming worktree before use.
- `IPC_BRIDGE_READY` — Agent 01 typed preload/main IPC + permission + ledger + DB foundation + scaffold green.
- `TASK_LEDGER_READY` — if emitted, durable task ledger + restart reconciliation evidence; not inferred from `IPC_BRIDGE_READY`.
- `MODEL_GATEWAY_READY` — Agent 03 adapters/registry/scheduler/worker runtime; offline doubles OK; live `CONFIGURATION_REQUIRED` without keys; exact model identities.
- `KNOWLEDGE_READY` — Agent 02 indexing + graph + FTS + events + wiring.
- `VOICE_READY` — Agent 04 Live session + exact Charon-or-mismatch + barge-in + reconnect + text fallback.
- `WINDOWS_TOOLS_READY` — Agent 05 ToolGateway + WindowsCapabilities + Apps/MCP.
- `MEMORY_READY` / `INCIDENTS_READY` — Agent 06 pipelines + incident/update engine.
- `WORKSHOP_READY` — Agent 07 canonical `TaskResult` + 4-gate rendering.
- `PHASE_8_GATES` / Phase 8 evidence — Agents 08/09/10 performance + functional + security evidence.
- `RELEASE_CANDIDATE` — Agent 11 only after all phases 4-gate + Agent 09 + Agent 10 + integration green; `RELEASE_CANDIDATE | PARTIAL | BLOCKED`; no hidden blocker.

`DISCOVERED != connected`, `CONNECTED != healthy`, `configured != connected`, `CONFIGURATION_REQUIRED`, `PERMISSION REQUIRED`, `HARDWARE LIMITED`, `BLOCKED`, `PARTIAL`, and `NOT IMPLEMENTED` remain explicit states. No ready signal invents credentials, live model access, connected apps, tests, or hardware support.

## 6. Signal scan without modifying agents

Read-only scan across agent worktrees for signals in committed files, local changes, and evidence artifacts; inspect `git status` separately. Examples:

```powershell
git -C 'C:\Users\thenu\Jarvis 5.0\worktrees\wt-agent-01-foundation' status --short
rg -n 'IPC_BRIDGE_READY|TASK_LEDGER_READY|MODEL_GATEWAY_READY|KNOWLEDGE_READY|VOICE_READY|WINDOWS_TOOLS_READY|MEMORY_READY|INCIDENTS_READY|WORKSHOP_READY|CONTRACTS_READY|BLOCKED' 'C:\Users\thenu\Jarvis 5.0\worktrees\wt-agent-01-foundation'
```

Do not edit another agent's worktree to manufacture a signal. Record actual evidence in `DEPENDENCIES.md` only when source/evidence supports it. Continuous/background monitoring requires a separate explicitly approved scheduler; this document does not claim an always-running monitor.

## 7. `DEPENDENCIES.md` updates

On every transition update readiness, blocked-on, provides, evidence, and cross-agent blocking. No secrets. No silent contract changes. Contract change requests go through Agent 11; shared change protocol in `DEPENDENCIES.md` applies. `NOT_RUN/BLOCKED != PASS`. No publish/push without authorization.
