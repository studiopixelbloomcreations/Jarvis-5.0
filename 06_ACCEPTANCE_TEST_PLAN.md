# J.A.R.V.I.S. 5.0 — Acceptance Test Plan

## 1. Test status vocabulary

- `PASS`: executed and evidence recorded.
- `FAIL`: executed and failed.
- `BLOCKED`: cannot execute because a concrete external prerequisite is absent.
- `NOT_RUN`: not executed.
- `NOT_APPLICABLE`: documented reason it does not apply.

Never convert `NOT_RUN` or `BLOCKED` into PASS.

## 2. Foundation and app lifecycle

| ID | Test | Expected result |
|---|---|---|
| FND-001 | Fresh install on clean Windows profile | Installer completes and app launches without a pre-existing DB. |
| FND-002 | First-run setup with no API keys | App opens in setup/degraded mode; no crash; clear configuration panel. |
| FND-003 | Restart after DB writes | Tasks, memories, graph metadata, settings, and incidents persist. |
| FND-004 | Upgrade schema from previous pack build | Backup made; migration transactional; rollback documented. |
| FND-005 | App crash during task | Task restores as interrupted; external/local state is reconciled before resuming. |
| FND-006 | Multiple app windows | No duplicated worker or database writer race. |
| FND-007 | Tray/minimize/close behavior | Behavior matches user settings; no invisible microphone capture. |

## 3. Electron security

| ID | Test | Expected result |
|---|---|---|
| SEC-001 | Renderer attempts `require`, `process`, filesystem, shell access | Blocked by sandbox/context isolation and narrow preload. |
| SEC-002 | IPC call with malformed schema | Rejected and audited without crashing. |
| SEC-003 | IPC request for unauthorized tool | Permission manager rejects it. |
| SEC-004 | Renderer tries to read API key | No secret available in renderer process or bundle. |
| SEC-005 | Search repo/build artifacts for secret canaries | No canary or real credential appears. |
| SEC-006 | Path traversal (`..`, UNC, symlink escape) | Canonicalization and scope checks block escape. |
| SEC-007 | Command injection in file/app arguments | Arguments treated as data; unsafe invocation rejected. |
| SEC-008 | Untrusted document contains prompt injection | It cannot override role, permission, or system policy. |
| SEC-009 | MCP server description asks for secret or broad access | Treated as untrusted; no permission granted. |
| SEC-010 | Emergency stop during running tool | New actions stop; cancellable operations receive cancellation; state is visible. |

## 4. Gemini Live and Charon

| ID | Test | Expected result |
|---|---|---|
| VOI-001 | Connect using validated Live model ID + voiceName Charon | Session connects; model and voice shown as separate fields. |
| VOI-002 | Invalid model ID | Clear config error; no false “connected” state. |
| VOI-003 | Unsupported Charon voice on selected version | Report exact mismatch; do not substitute another voice silently. |
| VOI-004 | Microphone denied | Text remains usable; mic state clearly denied. |
| VOI-005 | User interrupts assistant | In-flight output stops promptly; transcript and task state remain consistent. |
| VOI-006 | Stop speaking | Current response stops; no stale audio restarts. |
| VOI-007 | Network loss while speaking | Session moves to degraded/reconnecting; no duplicate old audio on recovery. |
| VOI-008 | Session expires | New session restores allowable context; task ledger remains authoritative. |
| VOI-009 | Gemini API unavailable | Text fallback; no browser/OS/Fish/ElevenLabs TTS. |
| VOI-010 | Concurrent worker task while Live is speaking | Voice remains responsive; task proceeds in orchestrator. |

## 5. NVIDIA NIM and agent routing

| ID | Test | Expected result |
|---|---|---|
| NIM-001 | Configure one working NIM profile | Health test reports exact model ID and endpoint type. |
| NIM-002 | Catalogue model without programmatic access | State is preview/catalogue-only or endpoint unavailable, not connected. |
| NIM-003 | Invalid key | Credential error, redacted log, no infinite retry. |
| NIM-004 | Model lacks function calling | Router excludes it from tool-use tasks or uses explicit text-only plan. |
| NIM-005 | Two logical agents share one model ID | UI shows separate roles but same actual backend model. |
| NIM-006 | Agent-specific credential alias | Credential resolves in main process; raw value never enters prompt/log. |
| NIM-007 | Provider rate limit | Backoff, queue, budget control; no uncontrolled fan-out. |
| NIM-008 | Three independent agents in parallel | Results have separate IDs and deterministic merge. |
| NIM-009 | Two agents attempt same file write | Lock/worktree prevents conflict; no silent overwrite. |
| NIM-010 | Worker timeout/cancel | Task state updates; tool calls stop where supported. |

## 6. Four verification gates

| ID | Test | Expected result |
|---|---|---|
| VER-001 | Gate 1 requirement mismatch injected | Gate 1 fails and lists missing criterion. |
| VER-002 | Tool reports failure but agent claims success | Gate 2 rejects completion. |
| VER-003 | Reviewer identifies security issue | Gate 3 fails and routes repair. |
| VER-004 | Regression suite breaks after patch | Gate 4 fails; task is not COMPLETE. |
| VER-005 | All four gates pass | Task can become COMPLETE with evidence references. |
| VER-006 | One gate blocked by missing account | Task is BLOCKED/PARTIAL, not COMPLETE. |
| VER-007 | Repair after failure | All affected gates rerun; code changes rerun all four. |

## 7. Knowledge galaxy and memory

| ID | Test | Expected result |
|---|---|---|
| KNO-001 | Index selected Markdown folder | Real note count and stable IDs appear. |
| KNO-002 | Same filename in different folders | Nodes remain distinct. |
| KNO-003 | Rename/reorder source | Identity does not depend on array index; graph remains consistent. |
| KNO-004 | Content changes | Hash/incremental index updates only affected source. |
| KNO-005 | Ask question grounded in notes | Answer shows only real retrieved source nodes. |
| KNO-006 | No supporting source | Assistant admits knowledge base does not contain it. |
| KNO-007 | `remember that...` capture | Markdown/DB capture persists before confirmation; node appears live. |
| KNO-008 | Duplicate memory candidate | Duplicate identified/merged or retained with relation. |
| KNO-009 | Contradictory memory | Conflict flagged; not silently overwritten. |
| KNO-010 | Delete memory | Record removed according to retention/backup policy and graph reconciles. |
| KNO-011 | Secret canary in candidate | Filter prevents saving it to memory, graph, logs, incident. |
| KNO-012 | Rebuild graph after restart | Node/edge identity and relation counts remain consistent. |

## 8. Windows and desktop tools

| ID | Test | Expected result |
|---|---|---|
| WIN-001 | Launch allowlisted app | Correct executable/window opens and is verified. |
| WIN-002 | Open selected folder | Correct canonical folder opens. |
| WIN-003 | Move file within approved folder | Preview/execute/read-back match; undo metadata created where possible. |
| WIN-004 | Move outside allowed scope | Rejected or asks for permission. |
| WIN-005 | Delete many files | Confirmation with exact count/target; no execution before approval. |
| WIN-006 | Stop protected/system process | Rejected or requires supported elevated permission; no force kill. |
| WIN-007 | Run allowed command | Exact executable/args/workdir logged; output captured. |
| WIN-008 | Command attempts encoded injection | Rejected. |
| WIN-009 | Clipboard access with no permission | Rejected. |
| WIN-010 | System monitor under load | Values are real, timestamped, and failures shown as unavailable. |
| WIN-011 | Screenshot on request | Captured only after permission; stored path/source shown. |
| WIN-012 | Admin-only operation without elevation | Clear permission/configuration state; no claim of success. |

## 9. Apps and MCP

| ID | Test | Expected result |
|---|---|---|
| MCP-001 | Discover a server | Listed as DISCOVERED, not connected. |
| MCP-002 | Inspect server before connect | Publisher, transport, tools, permissions, and risks shown. |
| MCP-003 | Connect with no permission | Tools remain disabled. |
| MCP-004 | User authorizes scoped tool | Only authorized scope enabled. |
| MCP-005 | Server health fails | State becomes DEGRADED/DISCONNECTED. |
| MCP-006 | Revoke connection | Credentials/transport disabled; audit event recorded. |
| MCP-007 | Tool output contains prompt injection | Cannot bypass permission or change system prompt. |
| MCP-008 | Account connector lacks OAuth consent | CONFIGURATION REQUIRED; no fake account state. |

## 10. Self-evolution and incident learning

| ID | Test | Expected result |
|---|---|---|
| EVO-001 | Runtime exception occurs | Sanitized incident record created. |
| EVO-002 | Same incident repeats | Duplicate/correlation relationship detected. |
| EVO-003 | Model suggests a fix without tests | Status remains HYPOTHESIS/FIXED_UNVERIFIED. |
| EVO-004 | Regression test proves fix | May become VERIFIED after other gates pass. |
| EVO-005 | Verified issue recurs | Incident reopens / regression state set. |
| EVO-006 | Auto-repair modifies source | Only isolated branch/staging is changed. |
| EVO-007 | Staged update fails | Rollback restores last known-good version. |
| EVO-008 | Secrets appear in raw error | Redaction removes before database/logging. |

## 11. Performance and UX

Measure on the actual target PC. Do not hard-code a pass claim in advance.

- Cold startup and warm startup time.
- Idle CPU and RAM usage.
- Memory growth over a 30-minute voice/graph session.
- Graph rendering latency for 100, 500, 1,000, and 5,000 nodes using synthetic non-personal test data.
- Voice turn latency and interruption stop latency.
- Worker queue latency under configured concurrency.
- UI responsiveness while indexing and agents run.
- Reduced-motion and low-power mode behavior.
- Screen scaling and resizing.

The voice and task controls must remain responsive when decorative rendering is throttled.

## 12. Mandatory demo journeys

1. “Good morning, JARVIS.” → brief, actual current status; do not invent weather/news if unconfigured.
2. “Find the note about [real indexed topic].” → search, source node, fly-to-source, excerpt.
3. “Remember that [fact].” → persistence, sanitized memory, live galaxy update, verified confirmation.
4. “Open [approved app] and [approved folder].” → actual launch/open with read-back.
5. “Research [topic].” → parallel source finding/verification/synthesis, cited research card, four gates.
6. “Inspect this project and explain the failing test.” → repository inspection, test run, diagnosis with evidence.
7. “Fix the confirmed issue.” → isolated patch, regression test, independent review, staged result.
8. “Stop.” during spoken response → barge-in stops output.
9. Disconnect Gemini Live → visible degraded mode and text fallback; no alternate TTS.
10. Try a restricted action → permission manager blocks or requests confirmation as designed.

## 13. Release gate summary

A release candidate report must include test counts, failed/blocked/not-run tests, model health, exact runtime model IDs, target-PC measurements, security review, backup/restore result, and known limitations. Do not average a blocker away. Core security, data integrity, evidence correctness, and task state requirements are mandatory.
