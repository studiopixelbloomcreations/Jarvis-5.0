# J.A.R.V.I.S. 5.0 — Supreme Engineering Directive: final report

Date: 2026-12-07 · Version: 5.0.0 · Project path: `/home/user/jarvis`
Structure follows §20 of the master build prompt (14 items), then the 15 directive parts.

---

## 1. Overall result

**PARTIAL** — every part of the directive is implemented and has runtime evidence, but three items in the
master prompt cannot be closed in this environment (Windows control, MCP connectivity, a fresh Gemini Live
session). Calling it `RELEASE_CANDIDATE` would overstate those three. Details in §13.

---

## 2. Build commits

| Commit | Summary |
| --- | --- |
| `8297376` | Port collisions surfaced (doctor probe, server EADDRINUSE handler, `npm run stop`) |
| `4c9ca73` | Specialists execute tools for real; persistent failure memory |
| `f331aec` | Agent swarm registry, declarative skill engine, persistent recovery, honesty guard |
| `001f319` | Knowledge-graph restyle (canvas-only) |
| `166113f` | Evolution panel (agents, skills, failures, recovery) |
| `a7c2d62` | Per-task tool-audit gate, plan-bound execution, owner request in the agent prompt |

---

## 3. Features implemented, with artifact paths

| Feature | Files | Proof |
| --- | --- | --- |
| Tool-executing agents | `src/server/core/agentRuntime.ts` | Replay of the uploaded failures → `COMPLETE`, real `fs.write`, file on disk (`FAILURE_ANALYSIS.md` §5) |
| Failure memory | `src/server/core/failures.ts`, migration `004_self_evolution` | `GET /api/failures` — 14 records, 1 recurring, redaction scan clean |
| Agent registry / swarm | `src/server/core/agentRegistry.ts` | `GET /api/swarm/agents` — 15 catalogue + dynamic/user agents, 8 states, 100-child cap, depth 5 |
| Skill engine | `src/server/core/skills.ts` | 9 skills recorded: 3 `PUBLISHED` (tests 3/3, verified), 6 `FAILED` with the exact reason |
| Recovery engine | `src/server/core/recovery.ts` | Row survived a restart (`resumed:1`), retried once, then `ESCALATED` with the blocker |
| Transparency UI | `src/renderer/panels/EvolutionPanel.tsx` | `docs/screenshots/graph-restyle/evolution-*.png` |
| Knowledge-graph restyle | `src/renderer/components/Galaxy.tsx` | `docs/screenshots/graph-restyle/{before,after}-galaxy.png` |
| Launcher | `scripts/jarvis.mjs` | Four observed behaviours, §11 below |
| Visual/style audit | `scripts/visual-audit.mjs`, `scripts/style-audit.mjs` | `style-diff.json` |

---

## 4. Tests executed (all timestamps 2026-12-07)

| Suite | Command | Result |
| --- | --- | --- |
| Unit/integration | `npx vitest run` | **138 passed, 0 failed** (~7.6 s) |
| Browser E2E | `node scripts/e2e-browser.mjs` | **21 passed, 0 failed** (1 skip) |
| Self-evolution scenarios 1–30 | `node scripts/e2e-selfevolve.mjs` | **30 passed, 0 failed** (`docs/scenario-results.json`, 20:29 UTC) |
| Style regression | `node scripts/style-audit.mjs --diff` | graph/workshop/memory/settings/incidents: same element counts; 0 style changes (2 `span.mono` text-only diffs) |

Scenario coverage (S01–S30): failure memory queryable/annotated/redacted/recurring (S01–S04); catalogue
registration and state vocabulary (S05–S06); user creation, subagent spawn, depth, unknown-tool stripping,
duplicate rejection, catalogue protection (S07–S12); real tool execution, evidence rows, durable task,
state, statistics (S13–S17); no-tools agent cannot claim action (S18); skill lifecycle, sandbox tests,
unpublished refusal, verification, publish, real use, shell refusal, unknown tool (S19–S26); recovery
durability, explicit tick, honest terminal state (S27–S29); aggregate transparency (S30).

---

## 5. Four-gate verification

Live replay of the uploaded request (`task_mxdoucty_0267f0`):

```
G1_REQUIREMENT_MATCH  PASS  All 3 acceptance criteria matched.
G2_EXECUTION_PROOF    PASS  Independently re-read the result of 1 executed step(s).
G3_INDEPENDENT_REVIEW PASS  Adversarial policy review found no violating condition.
G4_REGRESSION         PASS  Regression and integration invariants hold.
```

G4's tool-audit check was made stricter in `a7c2d62`: it is now scoped to the task and to tool-produced
evidence kinds, so it cannot be satisfied by unrelated audit rows.

---

## 6. Models and endpoints actually used

| Purpose | Provider | Model id | Endpoint |
| --- | --- | --- | --- |
| Central brain, all specialists, reviewer | NVIDIA NIM | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | `https://integrate.api.nvidia.com/v1` |
| Live coordinator (configured) | Google Gemini Live | `gemini-3.8-live`, voice `Charon` | `https://generativelanguage.googleapis.com` |

Both credentials are present in the vault (`credentialPresent: true`). No model nickname is used as a
model id anywhere in configuration.

---

## 7. Gemini Live / Charon status

Configured, credential present, voice state `IDLE — Ready`. **No Live session was opened in this session**,
so the voice path stays IMPLEMENTED BUT NOT VERIFIED here. It was verified in the earlier accepted build.

---

## 8. NVIDIA NIM workers

One deployment serves the brain and every specialist (stated explicitly in `/api/status` notes). Profiles
`nim.fast`, `nim.reasoning`, `nim.coding`, `nim.tooluse`, `nim.vision` all resolve to the single main
model, as the owner's access allows. Concurrency is bounded (`JARVIS_NIM_MAX_CONCURRENCY`,
`JARVIS_AGENT_CONCURRENCY`). Health: live calls succeeded during the replays.

---

## 9. MCP: discovered vs connected vs healthy

`0 discovered / 0 connected / 0 healthy`. The service, tables and grant model exist; nothing is connected
in this environment, therefore nothing is claimed.

---

## 10. Performance measurements

Measured in the sandbox under **software rasterisation** (SwiftShader), 1600×950:

| Metric | Before restyle | After restyle |
| --- | --- | --- |
| GRAPH FPS | 11 | 9 |
| draw ms | 0.44 | 0.58 |

These numbers are dominated by the software GL rasteriser and are **not** representative of a GPU host;
they are reported because they were measured, not as a performance claim. The restyle adds a single
draw call for the halo point cloud and 520 background points. On a real GPU the frame budget is set by
the 116-node instanced mesh, unchanged by this work.

---

## 11. Launcher (`jarvis`) — observed behaviour

| Behaviour | Observation |
| --- | --- |
| Change detection is source-based | Editing a note (`data/workspace/…`) → `changed: false, needBuild: false` |
| Conditional rebuild | Editing `src/` → `source fingerprint … changed` → `build ok: tsc=0 vite=0, artifacts present` |
| Verified build + rollback | Introducing a TS error → `build failed (tsc=2, vite=1) …; rolled back to data/launcher/artifacts/…`, running server untouched |
| Duplicate shutdown is project-scoped | A foreign process on the port → `port 4299 is held by a process that is not this project (dataDir=/tmp); refusing to kill it` |
| Always the current build | Every start stops the previous instance and starts the stamped build; a pulled source tree therefore can never leave the old process answering the browser |
| Post-start proof | After start the launcher compares `/api/health.build.fingerprint` with the fingerprint it just built; a mismatch prints `STARTED THE WRONG BUILD` and exits 3 |
| Wrappers delegate | `scripts/jarvis.ps1` and `scripts/jarvis.sh` no longer build or spawn on their own: `start/stop/restart/status/check/build` all call `scripts/jarvis.mjs` |
| Cross-platform | PID discovery via `netstat` (Windows) or `ss`/`lsof`; build via the project's own `tsc`/`vite` with `process.execPath` — no `npx`, no shell |
| Exit codes | 0 current · 1 build failure (rolled back, nothing started) · 2 port held by another program · 3 wrong build answered |

---

## 12. Incidents, verified fixes, unresolved defects

- **Fixed and verified:** both uploaded failures (specialist fabrication) — see `FAILURE_ANALYSIS.md`.
- **Fixed:** recovery escalated on the first failure when `JARVIS_AGENT_MAX_RETRIES=1` because the enqueue
  path counted the failure it had just recorded.
- **Fixed:** G4's tool-audit check keyed off global audit rows; now per task and tool-evidence-scoped.
- **Unresolved (by design, reported honestly):** a planner that binds no tools to an action-shaped
  objective yields a reasoning-only specialist; the reviewer refuses approval and the task ends `PARTIAL`.

---

## 13. Blocked / not implemented items

| Item | Class | Exact user action needed |
| --- | --- | --- |
| Windows desktop control | `BLOCKED BY EXTERNAL DEPENDENCY` | Run on Windows; the `desktop.*` tools are capability-gated and will then report `SUPPORTED` |
| MCP connectors | `CONFIGURATION REQUIRED` | Add an MCP server in Apps & MCP; discovery and grants are already implemented |
| Gemini Live end-to-end | `CONFIGURATION REQUIRED` (verification only) | Open the voice session once (mic on) — the credential is present |
| 48+ role catalogue | `NOT IMPLEMENTED` | Owner decision: 15 roles cover the shipped tool set |
| Performance on target hardware | `NOT VERIFIED` | Run `node scripts/visual-audit.mjs` on the Windows machine |

---

## 14. Backup / restore / rollback

- `fs.write` takes a `.bak-<ts>` backup before overwriting (observed in replay evidence).
- `scripts/backup.mjs` + `backup.create` / `backup.list` tools exist and are exercised by the browser suite.
- Build rollback is proven (§11). A database restore was not re-tested in this session.

---

## 15. Directive parts, in the owner's numbering

1. **Failure analysis** — `docs/FAILURE_ANALYSIS.md`.
2. **Graph-only restyle** — canvas-only changes; style audit proves the other screens are byte-identical in
   computed style and element count. Independent implementation; no code copied from the reference repo.
3. **Failure memory** — signature dedupe, recurrence, root cause, repair + verification annotation, redaction.
4. **Agent swarm** — ≤100 direct subagents, depth 5, 8 states, real tool execution, per-agent statistics.
5. **User agents** — create/edit/delete from the Evolution panel, same permission gate as everything else.
6. **Skill engine** — 12-stage lifecycle; nothing runs before `PUBLISHED`; shell excluded by policy.
7. **Recovery** — durable rows, backoff + jitter, bounded attempts, escalation, boot resume.
8. **Task records** — durable, evidence-backed, blockers name the exact external cause.
9. **Transparency UI** — Evolution panel in the existing dock, real numbers only.
10. **Launcher** — fingerprint, conditional + verified rebuild, rollback, project-scoped duplicate shutdown.
11. **Security** — sandboxed skills, redaction, per-decision audit, budgets, backups, build rollback.
12. **Scenarios 1–30** — 30/30 with runtime evidence.
13. **No fake success** — enforced in code (no `final` without a tool call; mutating objective refused
    without tools), not merely promised.
14. **Keys** — vault only; never in tracked files, logs, reports or the renderer.
15. **Autonomy** — all work above was executed in this session; nothing claimed from a stopped process.
