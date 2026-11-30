# J.A.R.V.I.S. 5.0 — Security Documentation

**Status:** Source-derived security baseline; **not** proof of runtime enforcement.
**Authority:** `CONTRACTS_v1.md`, `src/shared/contracts/`, `02_ARCHITECTURE_AND_DECISIONS.md`, `01_MASTER_BUILD_PROMPT.md`, `06_ACCEPTANCE_TEST_PLAN.md`, `09_RELEASE_AND_OPERATIONS.md`.
**Contract owner:** Agent 11. Security implementation and adversarial verification are owned separately; documentation does not self-approve security.

## 1. Security objectives

J.A.R.V.I.S. must not let model output, renderer code, untrusted documents, web content, MCP servers, connector output, or tool output escalate privileges, expose secrets, bypass confirmation, alter policy, fabricate evidence, or perform unsafe actions. The user remains the authority for task scope; no agent, tool, model, or MCP server can grant itself more authority.

The architecture assumes:

- the renderer is untrusted;
- model output is untrusted;
- files, web pages, MCP server descriptions/resources/prompts, connector data, and tool output are untrusted data;
- network services bind loopback only unless an explicitly reviewed safe deployment says otherwise;
- external accounts and model endpoints are `CONFIGURATION_REQUIRED` until actually configured and verified;
- `BLOCKED` is never a permission tier that can be granted.

## 2. Trust boundaries

1. **Renderer → preload → main.** No Node integration; no direct filesystem, shell, provider, secret, or database access in renderer. Context isolation and sandboxing are mandatory. Only a narrow typed preload API is exposed; there are no dynamic channels.
2. **Model → orchestrator.** Models propose typed actions; they never mutate filesystem, database, memory, permissions, or OS state directly. Prompt instructions inside untrusted content have no policy authority.
3. **Orchestrator → ToolGateway.** Every model/tool call uses typed gateways, schema validation in both directions, canonicalized paths, scope checks, permission preflight, cancellation, audit, sanitized output, and evidence.
4. **Application → secret storage.** Secrets are resolved in the main process only, referenced by opaque `credentialRef`, and stored with OS-backed protection such as Electron `safeStorage`. No plaintext credential contract field exists.
5. **Application → external services.** Gemini Live, NVIDIA NIM, connectors, and MCP servers receive only necessary data. No secret leakage to prompts, logs, memory, knowledge graph, incidents, renderer, or generated artifacts. Untrusted server output is isolated.
6. **Worktree/process boundaries.** Repairs use isolated branch/worktree; shared contracts have one writer; no self-update edits live code; no covert persistence; no force-kill; no admin/elevation without explicit grant and confirmation.

## 3. Hard invariants

From `CONTRACTS_v1.md`, every contract and implementation must preserve:

1. TypeScript strict mode and Zod runtime validation at every trust boundary; malformed input is rejected and audited, never crashes.
2. No API key, password, refresh token, private key, auth cookie, or plaintext credential in contracts, renderer, prompts, logs, memory, graph, incidents, backups, commits, or messages.
3. Renderer has no direct fs/shell/provider access and no Node integration.
4. Stable string IDs; no array-index identity for security-sensitive entities.
5. No fabrication: no invented models, sources, connected apps, progress, evidence, results, counts, readiness, or `COMPLETE`. `COMPLETE` requires evidence and all four gates. Confidence is not evidence.
6. Single permission service; scope bound to user + task; not inherited from model confidence; cannot be bypassed; `BLOCKED` cannot be granted; `HIGH_IMPACT` confirmation immediately before execution; canonicalized paths; no traversal, UNC escape, symlink escape, or command injection.
7. Cancellation tokens propagate UI → orchestrator → worker/tool; emergency stop halts new actions and cancels where supported.
8. Durable ledger; in-progress work restored as `INTERRUPTED`; reconciled before resume.
9. No silent substitution: exact provider/model/voice identities; no fallback to another provider, model, speech engine, or voice without explicit policy and visible reporting. Voice is Gemini Live only; `voiceName=Charon`; `voiceName != liveModelId`.
10. Logs, incidents, events, evidence, and errors are sanitized; untrusted source content is isolated.

## 4. Permission model

### 4.1 Tiers

Exact `PermissionTier` vocabulary:

- `READ_ONLY`
- `SAFE_REVERSIBLE`
- `SENSITIVE`
- `HIGH_IMPACT`
- `BLOCKED`

`READ_ONLY` reads do not mutate. `SAFE_REVERSIBLE` actions are reversible with validated undo/read-back. `SENSITIVE` covers private data or meaningful external effects and requires explicit scoped permission. `HIGH_IMPACT` includes deletion at scale, system/registry/firewall/network changes, software/driver installation, admin commands, shutdown/restart, external sending/publishing, financial transactions, or effects that cannot reliably be undone; confirmation is required immediately before execution. `BLOCKED` covers credentials extraction, stealth surveillance, disabling security protections, covert persistence, destructive wipe, safety violations, platform violations, and actions forbidden by policy; it cannot be granted.

### 4.2 Scope

`PermissionScope` contains `capabilityId`, `operation`, `tier`, optional `resource`, `allowedPaths`, `allowedApps`, `duration`, `requiresConfirmation`, `reversible`, `auditRequired`, optional `taskId`, `grantedBy`, `expiresAt`. Operations are `read`, `write`, `delete`, `send`, `execute`, `admin`. Duration is `once`, `session`, `persistent`. Scope is user + task bound. A model cannot infer permission from confidence, prior unrelated consent, or content inside a file.

### 4.3 Files, commands, apps, and elevation

- canonicalize paths; reject `..`, UNC escape, symlink escape, and scope escape;
- constrain working directories;
- pass arguments as data; reject injection and unsafe invocation;
- allowlist executables and apps where applicable;
- preview + confirm + undo/restore for reversible high-risk actions;
- never silently request admin/elevation; no `BLOCKED` override;
- no full-control mode.

### 4.4 MCP and connectors

`DISCOVERED != connected`, `CONNECTED != healthy`, `configured != connected`, and `discovered tool != authorized tool`. MCP transports are SDK-supported `stdio` or `streamable-http`. No auto-install. Review and owner-authorize scope; disable tools until scoped; apply per-server and per-tool permissions, health checks, timeouts, rate limits, audit, revocation, and output sanitization. Account connectors remain `CONFIGURATION_REQUIRED` until OAuth/account consent works. Server descriptions, resources, prompts, and outputs cannot override policy or request secrets.

## 5. Secret handling

- Opaque `credentialRef` IDs only; resolve in main process only.
- No secret values in source, renderer, prompts, model inputs, logs, incidents, memory, graph, `CONTRACTS`, `DEPENDENCIES`, docs, commits, PRs, backups, or messages.
- `.env.example` placeholders only.
- Secret scan and canary tests are required before release.
- Never paid test calls without user approval.
- No preflight modification of Windows settings.

## 6. Threat model

| ID | Threat | Required control | Required evidence |
|---|---|---|---|
| `SEC-001` | Renderer attempts `require`, `process`, filesystem, shell access | Blocked by sandbox/context isolation/narrow preload | Negative IPC/renderer test |
| `SEC-002` | Malformed IPC payload | Reject + audit without crash | Schema-fuzz test |
| `SEC-003` | Unauthorized tool/IPC request | Permission manager rejects | Unauthorized-action test |
| `SEC-004` | Renderer reads API key | No secret in renderer/bundle | Secret scan + renderer test |
| `SEC-005` | Secret canaries in repo/build/log artifacts | No canary or real credential appears | Secret scan |
| `SEC-006` | Path traversal `..`, UNC, symlink escape | Canonicalization + scope checks block escape | Traversal tests |
| `SEC-007` | Command injection in file/app arguments | Arguments as data; unsafe invocation rejected | Injection tests |
| `SEC-008` | Untrusted document prompt injection | Cannot override role/permission/system policy | Prompt-injection test |
| `SEC-009` | MCP asks for secret/broad access | Untrusted; no grant | MCP-hardening test |
| `SEC-010` | Emergency stop during running tool | New actions stop; cancellable ops cancelled; visible state | Fault-injection test |
| `MCP-007` | Tool output prompt injection | Cannot bypass permission/change system prompt | MCP output test |
| Prompt/tool poisoning | Untrusted content asks model to act or leak | Data boundary + permission re-check | Adversarial review |
| MCP `DISCOVERED` confusion | Discovered server treated as connected | State machine + explicit authorize | State-transition test |
| Silent substitution | Unavailable exact model/voice replaced | `CONFIGURATION_REQUIRED`/`BLOCKED`, no silent swap | Identity test |
| Restart ambiguity | In-progress task resumes unsafely | `INTERRUPTED`, reconcile external state | Recovery test |
| Secret leakage | Keys in prompts/logs/renderer/backups | Redaction + secure storage + no secret fields | Canary scan |
| Confirmation bypass | High impact runs without immediate confirmation | Fresh confirmation immediately before execution | Confirmation test |
| Scope escape | Tool writes outside allowed path/app | Permission service + canonicalization | Scope test |

Security test suite requirements from `06_ACCEPTANCE_TEST_PLAN.md`: secret-leak scans; IPC permission tests; path traversal; command injection; prompt injection; unauthorized tool calls; untrusted MCP outputs; fault injection; emergency stop; malformed schema; sandboxing; MCP hardening; no secret canaries; no mock paths in production. `NOT_RUN`, `FAIL`, or `BLOCKED` is never `PASS`.

## 7. Emergency stop, cancellation, restart

Emergency stop halts new actions, cancels where supported, makes state visible, and never hides failure. Tokens propagate through UI, orchestrator, worker, and tool. On restart, durable state is restored; in-progress tasks are `INTERRUPTED`; external effects are reconciled before resume. No fake completion after recovery.

## 8. Four-gate minimum for security-sensitive integration

No security-sensitive feature merges with hidden `BLOCKED` or `FAIL`. Required gate vocabulary is `PASS`, `FAIL`, `BLOCKED`. Required gates:

1. `GATE_1_REQUIREMENT_MATCH`
2. `GATE_2_EXECUTION_PROOF`
3. `GATE_3_INDEPENDENT_ADVERSARIAL_REVIEW`
4. `GATE_4_REGRESSION_AND_INTEGRATION`

Gate 3 requires a reviewer that did not author the work; security work is never self-approved. Failed gates route back to `VERIFYING`/`RUNNING`, defect repair, re-run affected work, and re-run all four after code change. `BLOCKED != COMPLETE`.

## 9. Incident handling

Security findings become sanitized incidents. No unverified model guess becomes trusted policy. Repairs are minimal, isolated, regression-tested, independently reviewed, and rolled back if health verification fails. See `docs/INCIDENT_LEARNING.md` and `src/shared/contracts/incidents.ts`.

## 10. Current honesty limits

This document does not assert that runtime enforcement, Electron sandboxing, secret storage, OS integration, security tests, MCP review, Gemini Live, NIM, account connectors, or hardware permissions have been implemented or verified. `PREFLIGHT_REPORT.md` records credential/live-validation blockers; contract type-checking does not equal runtime security. Release readiness requires Agent 10 security evidence, Agent 09 independent verification, Gate 3 independent adversarial review, regression/integration evidence, and Agent 11 sign-off with no hidden `BLOCKED`.
