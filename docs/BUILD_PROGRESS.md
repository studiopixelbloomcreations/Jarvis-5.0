# Build journal — phases, repairs, decisions

## Phase 0 — pack review
Read `docs/spec/00…09`, extracted the numbered acceptance IDs, the skills catalogue, the journey list, the
agent roster requirement, the model rules (Charon is a voice, never a model id) and the security invariants.
Resolved the Electron conflict in favour of the owner's browser-only override (ADR-001).

## Phase 1 — skeleton and safety rails
`env` (validated config), `logging` (redaction first, so no later log can leak), `vault` (AES-256-GCM),
`paths` (canonicalisation against allowed roots), `db` (WAL SQLite, transactional migration, mappers),
`events` (WS bus), `capabilities` (typed capability registry), `permissions` (five tiers + emergency stop).

## Phase 2 — knowledge, memory, incidents
Markdown indexing with `sha1(realpath)` ids, FTS5 with a repair path, wikilink edges, invariants;
memory classes with secret filtering, duplicate/contradiction detection, soft delete, export;
incident lifecycle with HYPOTHESIS vs VERIFIED and a regression-test requirement.

## Phase 3 — tools, models, agents
ToolGateway (schema → precondition → permission → execute → audit → evidence), 20 tools across
fs/knowledge/shell/system/desktop/web/backup; ModelGateway with per-profile limiter, breaker and
metadata-only health checks; 48-role roster with local vs NIM executors.

## Phase 4 — orchestrator and gates
Deterministic planner (intent → criteria → DAG), bounded parallel scheduler, cancellation, confirmation
transport, evidence ledger, four gates with bounded repair, canonical `TaskResult`, startup recovery.

## Phase 5 — MCP, voice, updates, services, HTTP
MCP client built on the official `@modelcontextprotocol/sdk` (stdio + streamable-http), Gemini Live adapter with barge-in and backoff,
staged updates with compiler gate and rollback, service container, Express app with SPA fallback and
WS hub, owner-token auth.

## Phase 6 — HUD
Galaxy (instanced nodes, additive edges, fit/orbit/top, filters, hubs, path trace, fly-to-source,
low-power and list fallback), reactor with real voice state, left/right rails, dock, Workshop with gates
and evidence, Apps/MCP panel, Memory, Incidents, Settings.

## Phase 7 — proof loop (this is where most defects were found)
1. `tsc` × 3 clean; `vite build` clean; server boot; smoke tests over HTTP.
2. **Defect:** every task crashed the process — SQLite rows leaked through camelCase interfaces
   (`criteria_json` → `JSON.parse(undefined)`). **Fix:** explicit row mappers in `db.ts`.
3. **Defect:** G4 always failed (`fts_in_sync`, 9 vs 7 rows). **Fix:** realpath-based note ids, row-id
   reuse on upsert, `repairFts()`, edge repair hook.
4. **Defect:** G2 rejected extractive answers. **Fix:** mark extractive outputs and accept them while still
   reporting `CREDENTIAL_MISSING` as a non-fatal blocker (no fake model output).
5. Live harness: five tasks `COMPLETE` with 4×PASS; research task `WAITING_FOR_PERMISSION` (correct).
6. Test suite v1: 58/62. **Defect:** the staging test ran `npm test` inside itself (recursion, 300 s hang).
   **Fix:** the gate uses the compiler and refuses to re-enter the runner. **Defect:** an unallowlisted
   command returned `CONFIRM_REQUIRED` before `DENIED` — the test now asserts both stages, which is the
   correct behaviour (consent cannot authorise an unlisted binary). **Defect:** evidence FK violation in a
   gate test and an over-strict audit check in G4 — fixed at the source, not by weakening the assertion.
7. Added provider tests against a local stub (health semantics, breaker, model echo), lifecycle tests
   (recovery, memory classes, file deletion), and jsdom HUD tests. **82/82 passing.**
8. Second proof loop after the first green run: found and fixed four further defects — duplicate capture notes
   (capture is now idempotent by body hash), status counts bounded by the render limit (new cheap
   `totals()`), gate failures mislabelled `INTERNAL_DEFECT` when a dependency was the cause (now the real
   blocker code is propagated), and a name mismatch that prevented G4 from repairing dangling graph edges
   (`endsWith` matching + `repairLinks()`); startup now also reconciles rows for files deleted while the app
   was offline. Suite grew from 82 to 86 tests, all passing.
9. **Environment limit:** Playwright cannot launch here (missing `libnspr4`/`libnss3`, no root to install).
   Recorded as BLOCKED; the browser-facing logic is covered by jsdom tests and HTTP-level checks instead.

## Phase 8 — docs and audit
`README`, `ARCHITECTURE` (with ADRs), `AGENTS`, `SKILLS`, `SECURITY`, `MODEL_SETUP`,
`INCIDENT_LEARNING`, `TEST_PLAN`, `RELEASE_CHECKLIST`, `AUDIT`, this journal.

## Standing rules that shaped the build
No mocks in the product, no placeholder success states, no secrets in the bundle, no unverified claims.
Every "not verified" line in the docs is a real limitation of this environment, not a shortcut.

## Phase 9 — repository mirroring
The workspace mirrors to `https://github.com/studiopixelbloomcreations/Jarvis-5.0` (branch `master`).
Authentication is an SSH deploy key (`~/.ssh/jarvis_deploy`, write access, repo-scoped). `scripts/sync.sh`
reapplies the identity and remote on every run because the workspace snapshot does not preserve
`.git/config`, commits pending work, and pushes only when local HEAD differs from the remote branch.
`.git/hooks/post-commit` invokes it after every commit, so no edit can be left un-pushed; its output is
appended to `.git/sync.log`.

Verified after the key was registered: `ssh -T git@github.com` → *successfully authenticated*,
`npm run sync` → `pushed to …/tree/master`, remote `refs/heads/master` == local `HEAD`,
and a fresh clone contains 10 commits / 119 files, `better-sqlite3 ^12.11.1`, `engines >=20 <27`,
with zero runtime artefacts (`data/`, `dist/`, `node_modules/` are ignored).

## December 2026 — configuration repair and functional validation

* One validated configuration module (`core/config.ts`, 48 variables) with `npm run config:check`
  (statuses CONFIGURED / DEFAULTED / OPTIONAL / SEALED / MISSING / INVALID) and `npm run doctor`.
* Notes gained tags, front-matter identity and a full lifecycle (edit, move, delete to trash,
  restore) with REST routes, tools and audit entries.
* Migration `002_note_tags` applied to the live database after a verified `VACUUM INTO` backup.
* 55-note corpus imported through the real import path: 55 inserted, 96 edges, idempotent re-import.
* Four verification suites (knowledge, retrieval, MCP, browser) plus 107 unit/integration tests.
* Browser verification changed from BLOCKED to VERIFIED after installing Chromium's system
  libraries; the run is documented in `docs/VALIDATION_2026-12.md`.


## December 2026 — central NVIDIA brain, dynamic specialists, Gemini Live

* The intelligence layer is now one brain: `nvidia/nemotron-3-ultra-550b-a55b`
  through one credential. Specialist agents are that model with a role
  instruction, a context slice and a tool permission set — no per-agent key, no
  per-agent model screen.
* `roles.ts` adds a 15-role catalogue plus dynamic role creation for tasks the
  catalogue does not cover.
* `brain.ts` adds planning (JSON plan over the role catalogue), specialist
  execution with retries, independent review, model-catalogue verification and a
  direct conversational path.
* The orchestrator gained a `brain_orchestrate` step: real scheduling with
  dependency ordering, a concurrency ceiling, a wall-clock deadline, per-agent
  ledger rows, per-agent model attribution, and a review gate that can block
  completion.
* Gemini Live is the conversation layer: one tool (`delegate_to_jarvis`) routes
  work to the orchestrator, and the verified result is spoken back. The Live model
  id is checked against the key's catalogue before a socket opens.
* Configuration grew from 48 to 56 variables, all documented, all defaulted.
* Test count 107 → 121; new `scripts/verify-brain.mjs` and
  `scripts/e2e-orchestration.mjs`; see `docs/VERIFICATION_ORCHESTRATION_2026-12.md`.
