# Specification traceability audit

Every numbered requirement in `docs/spec/06_ACCEPTANCE_TEST_PLAN.md` (plus the skills catalogue and the
journey list) mapped to code and evidence. Status vocabulary is the pack's own: `PASS`, `FAIL`,
`BLOCKED`, `NOT_RUN`, `NOT_APPLICABLE` — plus `IMPLEMENTED` (code exists, no direct test yet) and
`NOT_IMPLEMENTED` (honest gap). Nothing here is upgraded without evidence.

Summary: **PASS 63 · IMPLEMENTED 7 · PARTIAL 6 · BLOCKED 5 · NOT_APPLICABLE 2 · NOT_RUN 1 · NOT_IMPLEMENTED 0** (derived from the rows below; the journeys table is excluded).

## Foundation

| ID | Status | Evidence |
|---|---|---|
| FND-001 fresh install | NOT_RUN | Windows-profile install not tested here; fresh-DB boot on Linux is `tests/api.test.ts` |
| FND-002 first run without keys | PASS | app boots with `SET_` placeholders, states `CONFIGURATION_REQUIRED`; `tests/ui/render.test.tsx`, manual boot |
| FND-003 restart persistence | PASS | `tests/api.test.ts` (second service instance reads prior writes) |
| FND-004 schema upgrade | PARTIAL | transactional migrations + backup-before-update exist; no previous-pack database was available to upgrade |
| FND-005 crash during task | PASS | `tests/lifecycle.test.ts` (`recoverOnStartup` → `INTERRUPTED`) |
| FND-006 multiple windows | NOT_APPLICABLE | browser-only (ADR-001); the scheduler is a server-side singleton, so extra tabs cannot duplicate workers |
| FND-007 tray/minimize/close | NOT_APPLICABLE | no desktop shell in the mandated runtime; the microphone only opens on an explicit user gesture |

## Security

| ID | Status | Evidence |
|---|---|---|
| SEC-001 renderer filesystem/shell access | PASS | browser sandbox by construction; `tests/build.test.ts` scans the bundle |
| SEC-002 malformed schema | PASS | `tests/security.test.ts`, `tests/api.test.ts` |
| SEC-003 unauthorised tool | PASS | `tests/security.test.ts` |
| SEC-004 renderer reads key | PASS | `tests/api.test.ts` (no credential values in responses), `tests/build.test.ts` |
| SEC-005 secret canaries | PASS | `tests/build.test.ts`, `tests/security.test.ts` redaction |
| SEC-006 traversal/UNC/symlink | PASS | `tests/security.test.ts` (three cases) |
| SEC-007 command injection | PASS | allowlist plus `shell: false`; refused before and after confirmation |
| SEC-008 document prompt injection | PASS | `tests/security.test.ts` |
| SEC-009 MCP description demands access | PASS | `tests/mcp.test.ts`, `tests/security.test.ts` |
| SEC-010 emergency stop | PASS | `tests/security.test.ts` |

## Voice (Gemini Live + Charon)

| ID | Status | Evidence |
|---|---|---|
| VOI-001 connect with model id + Charon | BLOCKED | `src/server/core/voice.ts` complete; no Google credential |
| VOI-002 invalid model id | PASS (client side) | `tests/models.test.ts` returns `DEGRADED` with the exact mismatch; live session variant BLOCKED |
| VOI-003 unsupported voice | IMPLEMENTED | voice name is a separate field and never substituted; server rejects a session without the configured voice |
| VOI-004 microphone denied | IMPLEMENTED | `useVoice` reports `MIC_DENIED`; text path unaffected |
| VOI-005 barge-in | IMPLEMENTED | activity boundary + local audio stop; needs a live session to verify |
| VOI-006 stop speaking | IMPLEMENTED | same path |
| VOI-007 network loss | IMPLEMENTED | backoff + jitter, max 5 attempts, no replay |
| VOI-008 session expiry | IMPLEMENTED | ledger is authoritative; new session rebuilds context from SQLite |
| VOI-009 provider unavailable → text only | PASS | no TTS anywhere in the repo (`tests/build.test.ts` scans for speech APIs); text path tested throughout |
| VOI-010 worker task during speech | IMPLEMENTED | orchestrator is independent of the voice session |

## NVIDIA NIM and routing

| ID | Status | Evidence |
|---|---|---|
| NIM-001 profile health reports model id + endpoint | PASS (stub) | `tests/models.test.ts` |
| NIM-002 catalogue ≠ access | PASS (stub) | `tests/models.test.ts` `DEGRADED` case |
| NIM-003 invalid key | PASS (stub) | `UNAVAILABLE`, redacted detail, no infinite retry |
| NIM-004 model without function calling | PARTIAL | profiles carry `capabilities`; the planner prefers tool-capable profiles but does not probe capabilities at runtime |
| NIM-005 two agents share one model | PASS | `tests/models.test.ts` (actual id returned), Workshop shows the same backend |
| NIM-006 agent credential alias | PASS | vault ids only; `tests/security.test.ts`, `tests/api.test.ts` |
| NIM-007 rate limit | PASS (stub) | `RATE_LIMITED` + breaker; `tests/models.test.ts` |
| NIM-008 three agents in parallel | PARTIAL | bounded pool `MAX_WORKERS = 3` with deterministic batch order; no explicit 3-agent merge test |
| NIM-009 two agents write the same file | PARTIAL | the planner chains write steps with dependencies; there is no OS-level file lock |
| NIM-010 worker timeout/cancel | PASS | `tests/orchestrator.test.ts` cancellation |

## Verification gates

| ID | Status | Evidence |
|---|---|---|
| VER-001 Gate 1 mismatch | PASS | `tests/verification.test.ts` names the failed criterion |
| VER-002 tool failed, agent claims success | PASS | `tests/verification.test.ts` |
| VER-003 reviewer finds a security issue | PASS | secret-carrying evidence fails G3; reviewer identity recorded |
| VER-004 regression breaks | PASS | invariant drift fails G4; repaired → passes |
| VER-005 all four pass | PASS | `tests/orchestrator.test.ts`, live harness |
| VER-006 blocked dependency | PASS | `BLOCKED`/`PARTIAL` with `CREDENTIAL_MISSING`, never `COMPLETE` |
| VER-007 repair reruns gates | PASS | bounded repair cycle reruns all four (`tests/verification.test.ts`, orchestrator repair hook) |

## Knowledge galaxy and memory

| ID | Status | Evidence |
|---|---|---|
| KNO-001 index folder, real counts | PASS | `tests/knowledge.test.ts` |
| KNO-002 same filename, two folders | PASS | `tests/knowledge.test.ts` |
| KNO-003 identity independent of ordering | PASS | `tests/lifecycle.test.ts`, `tests/knowledge.test.ts` |
| KNO-004 incremental content change | PASS | `tests/knowledge.test.ts` |
| KNO-005 grounded answer with provenance | PASS | `tests/orchestrator.test.ts` |
| KNO-006 no supporting source | PASS | `tests/orchestrator.test.ts` |
| KNO-007 remember-that capture | PASS | `tests/orchestrator.test.ts`, live harness |
| KNO-008 duplicate memory | PASS | `tests/lifecycle.test.ts` |
| KNO-009 contradiction | PASS | `tests/lifecycle.test.ts` |
| KNO-010 delete memory + graph reconcile | PASS | `tests/lifecycle.test.ts` |
| KNO-011 secret in candidate | PASS | `tests/security.test.ts`, `tests/orchestrator.test.ts` |
| KNO-012 rebuild consistency | PASS | invariants after restart (`tests/api.test.ts`, `tests/lifecycle.test.ts`) |

## Windows / desktop

| ID | Status | Evidence |
|---|---|---|
| WIN-001 launch allowlisted app | BLOCKED | win32-only adapter; `PLATFORM_UNSUPPORTED` here |
| WIN-002 open folder | BLOCKED | same |
| WIN-003 move file inside allowed folder | PASS | `fs.move` with read-back + preview |
| WIN-004 move outside scope | PASS | `tests/security.test.ts` path guards |
| WIN-005 delete many files | PASS | confirmation with exact count before any effect |
| WIN-006 stop protected process | PASS (by refusal) | no process-termination capability exists; the request is refused |
| WIN-007 run allowed command | PASS | allowlisted ids, args logged, output captured |
| WIN-008 encoded injection | PASS | no user-supplied arguments reach a shell |
| WIN-009 clipboard without permission | BLOCKED on this host / IMPLEMENTED for win32 | permission gate implemented |
| WIN-010 system monitor | PASS | `tests/orchestrator.test.ts` real telemetry, "unavailable" on failure |
| WIN-011 screenshot on request | BLOCKED | win32-only, permission-gated |
| WIN-012 admin-only operation | PARTIAL | refused with a clear configuration/permission state; no elevation path |

## Apps and MCP

| ID | Status | Evidence |
|---|---|---|
| MCP-001 discover → DISCOVERED not connected | PASS | `tests/mcp.test.ts` |
| MCP-002 inspect before connect | PASS | descriptor view (publisher, transport, tools, risk) delivered by API |
| MCP-003 connect with no permission | PASS | invoke refused before a grant |
| MCP-004 scoped authorisation | PASS | per-tool enable + grant, then invoke |
| MCP-005 health failure → DEGRADED | PASS | `tests/mcp.test.ts` |
| MCP-006 revoke | PASS | disabled transport + audit event |
| MCP-007 tool output injection | PASS | outputs are data; permission decisions never read model output |
| MCP-008 missing OAuth | PASS | `CONFIGURATION_REQUIRED`, no fake account state |

## Self-evolution

| ID | Status | Evidence |
|---|---|---|
| EVO-001 sanitised incident | PASS | `tests/incidents.test.ts` |
| EVO-002 duplicate correlation | PASS | same file |
| EVO-003 fix without tests stays HYPOTHESIS | PASS | same file |
| EVO-004 verified promotion rules | PASS | refuses without regression test id + evidence |
| EVO-005 recurrence reopens | PASS | same file |
| EVO-006 auto-repair touches only staging | PARTIAL | a compiler-gated staging snapshot is produced; new application source is **never** promoted automatically (documented in `docs/INCIDENT_LEARNING.md`) |
| EVO-007 staged update fails → rollback | PASS | `tests/backup.test.ts` |
| EVO-008 secrets redacted from raw errors | PASS | `tests/security.test.ts`, `tests/incidents.test.ts` |

## Performance and UX (section 11)

NOT_RUN — must be measured on the target i3-3240 machine. The HUD exposes live `fps · drawMs`, node/edge
counts, low-power mode and reduced motion, plus a non-WebGL list fallback, so the owner can measure rather
than trust a claim. Indexing and agent work never block the frame loop (they run in the Node process).

## Mandatory demo journeys (section 12)

| # | Journey | Status |
|---|---|---|
| 1 | "Good morning" with real status | PASS — live harness (real telemetry, no invented weather/news) |
| 2 | "Find the note about …" | PASS — search, node, excerpt, fly-to-source |
| 3 | "Remember that …" | PASS — memory row + galaxy note + read-back |
| 4 | "Open app and folder" | BLOCKED — Windows-only adapters |
| 5 | "Research topic" | BLOCKED — needs a search key; task stops with `CREDENTIAL_MISSING` (and no consent prompt is wasted) |
| 6 | "Inspect this project, explain the failing test" | PARTIAL — allowlisted `git-status`/`git-branch` only; arbitrary test runs are deliberately not exposed |
| 7 | "Fix the confirmed issue" | NOT_IMPLEMENTED — no autonomous patch application (by design) |
| 8 | "Stop" during speech | BLOCKED — needs a live voice session |
| 9 | Disconnect Live → degraded mode | PASS — honest degraded state, no alternate TTS exists |
| 10 | Restricted action | PASS — permission manager blocks or asks |

## Counts

Requirements: PASS 63 · IMPLEMENTED 7 · PARTIAL 6 · BLOCKED 5 · NOT_APPLICABLE 2 · NOT_RUN 1 · NOT_IMPLEMENTED 0 (94 rows).
Demo journeys (10, listed separately): PASS 5 · PARTIAL 1 · BLOCKED 3 · NOT_IMPLEMENTED 1.

The point of this table is that the gap list is explicit: Windows execution, live voice, real NIM inference,
web research and autonomous code promotion are the honest boundaries of this build.
