# Architecture

## 1. Topology (as built)

```text
Browser (React + TypeScript + Three.js)
   HUD rails · galaxy · dock · workshop · apps · settings · memory · incidents
        │  fetch /api/*  (Bearer owner token, same-origin only)
        │  WebSocket /ws (token in query, origin checked)
        ▼
Local Node service (Express + ws)  ── single process, binds 0.0.0.0:$PORT
   routes → Orchestrator (task ledger, plan DAG, scheduler, cancellation)
              ├─ InsightService → read-only projections: global search, graph communities
              │     and bridges, knowledge hygiene, playbooks, telemetry, task timeline
              ├─ ToolGateway → PermissionService → tools (fs, knowledge, shell,
              │     memory, telemetry, web, desktop, backup, MCP)
              ├─ ModelGateway → NVIDIA NIM / Google Gemini adapters
              ├─ KnowledgeService → notes + FTS5 + links + graph snapshot
              ├─ IncidentService · UpdateService · VoiceService (Gemini Live bridge)
              └─ VerificationService → G1 · G2 · G3 · G4
        ▼
SQLite (WAL) — tasks, steps, evidence, gates, notes, links, memories,
incidents, audit, grants, confirmations, MCP, model profiles, settings,
reminders, conversations
```

The renderer is untrusted: it holds no credential, cannot call a provider directly and receives only typed JSON/WS events. All provider traffic terminates in the Node process.

## 2. Decisions

### ADR-001 — Browser-only runtime (supersedes the Electron shell)
*Context.* `docs/spec/01_MASTER_BUILD_PROMPT.md` §3 specifies Electron. The owner's later executive override (§6, "MASTER SPECIFICATION COMPLIANCE IS MANDATORY") states: *"The browser-only runtime remains mandatory: React + TypeScript frontend, local Node.js backend, authenticated HTTP and WebSocket … Do not introduce Electron or Tauri."*
*Decision.* The later, more specific instruction wins. The runtime is a React SPA served by the local Node service, with authenticated HTTP + WebSocket.
*Consequences.* `safeStorage` is unavailable, so credentials use an AES-256-GCM vault with a local key file (0600) or `JARVIS_VAULT_KEY`. OS-level desktop actions (launch app, clipboard, screenshot) are executed by the Node service and are gated to `win32`. Verified by `tests/build.test.ts` (no Electron/Tauri dependency).

### ADR-002 — Deterministic planner before any model
The intent router and planner are local code, so the assistant executes authorised work with **no model access at all**. Model-backed steps are marked `executor: 'nim'` and only run when a profile is configured. A missing credential yields `WAITING_FOR_CONFIGURATION`/`BLOCKED`, never a fabricated answer.

### ADR-003 — Four gates as deterministic services, not four model calls
G1 evaluates each acceptance criterion; G2 re-reads state independently; G3 runs adversarial policy checks (and optionally an independent NIM reviewer, A35); G4 runs regression/integration invariants. All four record evidence. This makes "COMPLETE" falsifiable without a model in the loop.

### ADR-004 — SQLite is the single source of truth
The UI renders a projection of `/api/graph`; graph events carry counts only. Node ids are `sha1(canonical absolute path)` — never array indexes, never scan-root-relative.

### ADR-005 — No in-place self-modification
Incidents, hypotheses and verified fixes live in SQLite. Updates are staged outside the live tree, gated by a compiler check, and rollback restores a checked backup. New source files are never applied automatically.

### ADR-006 — Bounded concurrency and honest provider states
Worker pool `MAX_WORKERS = 3`, per-profile limiter, 3-failure circuit breaker with a 30 s window. A profile is `HEALTHY` only after a metadata-only (`/models`) check with the owner's key; a catalogue listing is explicitly not access.

### ADR-007 — Analytics are computed from the ledger, never stored as claims
Search, graph communities, hygiene, playbooks, telemetry and the task timeline are read-only
projections computed at request time (`InsightService`). There is no analytics table to drift from
the source rows and no cached snapshot that can go stale. A playbook is marked verified only when a
failure row itself carries a verification; a metric with no samples is `null`, not `0`. The UI
renders the projection as received.

## 3. Data flow for one task

1. `POST /api/tasks` → `Orchestrator.submit` writes a `PLANNING` task row and returns immediately.
2. `buildPlan()` derives intent, risk, acceptance criteria and a dependency DAG.
3. Steps run with bounded parallelism; every tool call passes `ToolGateway` → `PermissionService` → tool → audit.
4. `CONFIRM_REQUIRED` moves the task to `WAITING_FOR_PERMISSION` and emits a WS event; the UI approves/declines; the decision is persisted.
5. `VerificationService.runAll` runs G1–G4; failures create incidents and a bounded repair cycle (max 2).
6. `finalise()` writes the canonical `TaskResult` (status, items, artifacts, evidence, agents, models, gates, blockers) and publishes it. The UI card and the spoken summary are two renderings of the same object.

## 4. Security boundaries

- Renderer: no Node APIs, no secrets, no provider URLs.
- IPC surface = HTTP + WS, both authenticated by the owner token; state-changing requests reject cross-origin `Origin` headers.
- Paths canonicalised against allowed roots (symlink + `..` + NUL + UNC protection).
- Shell: fixed command ids only; no user-supplied arguments, `shell: false`.
- Secrets: AES-256-GCM vault, IDs only in the DB/API, redaction on every log line, secret scan in G3 and in memory capture.
- Untrusted input (documents, web pages, MCP descriptions) never changes role, permission or system policy; the Live session is denied direct tool authority.

## 5. Performance envelope

Hosted inference only. `MAX_WORKERS = 3`, graph labels capped (18 normally / 8 in low-power), pixel ratio capped, instanced node mesh, additive line edges, animation paused when the tab is hidden. Frame stats are exposed in the right rail (`fps · drawMs`) so the owner can verify behaviour on their own machine rather than trusting a claim.

## 6. Failure behaviour

| Failure | Behaviour |
|---|---|
| Provider 401/429/outage | `CONFIGURATION_REQUIRED`/`UNAVAILABLE`/`RATE_LIMITED` + circuit breaker; task records the blocker |
| Live session drop | state `RECONNECTING`, exponential backoff + jitter, max 5 attempts, then `DEGRADED`; text stays usable; audio is never replayed |
| Verification failure | incident + bounded repair + re-run; result cannot be `COMPLETE` |
| Process killed mid-task | `recoverOnStartup()` marks non-terminal tasks `INTERRUPTED` |
| Disk/full DB | tool returns `ERROR` with the sanitised message; audit retained |
