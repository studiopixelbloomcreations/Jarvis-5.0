# J.A.R.V.I.S. 5.0 — Architecture and Decision Record

## 1. System topology

```text
                     USER
              voice / keyboard / UI
                       |
            Electron Renderer (React)
          HUD / Galaxy / Workshop / Apps
                       |
              Narrow typed IPC bridge
                       |
             Electron Main Process
          app lifecycle / tray / shortcuts
                       |
                Core Orchestrator
       task ledger / plan DAG / scheduler
       permissions / cancellation / evidence
            /             |             \
           /              |              \
 Gemini Live adapter   NIM worker pool   Local tools
 voice + Charon        specialist agents Windows/files/apps
 coordinator           (NIM endpoints)   SQLite/graph
           \              |              /
            \             |             /
               Verification service
           G1 / G2 / G3 / G4 acceptance
                       |
            Canonical TaskResult object
                       |
              Workbench + spoken result
```

The renderer is untrusted from a security perspective. It requests operations through typed IPC; it never imports Node modules, reads secrets, or directly calls shell/provider endpoints.

## 2. Primary stack

- Electron + TypeScript + React.
- Node.js main-process services.
- SQLite + FTS for task, memory, incident, and knowledge metadata.
- Three.js for the graph visualization.
- Schema validation at IPC, provider, agent, MCP, and tool boundaries.
- Secure credential storage via Electron `safeStorage` on Windows, with explicit behavior when OS-backed encryption is unavailable.

## 3. Provider roles

### Build-time coding model

Kimi K3.1 Pro is the user's selected code-authoring model in the coding environment. It creates and modifies the repository, runs tools that the environment exposes, and must demonstrate evidence. It is not automatically included as a runtime dependency.

### Runtime voice coordinator

Google Gemini Live handles the real-time user conversation. The configured voice is Charon when supported by the validated Live model/version. The model ID and voice name are separate settings.

### Runtime worker provider

NVIDIA NIM is the background worker provider. The model registry stores exact IDs, endpoint types, capabilities, rate limits, and secure credential references. A model listed in NVIDIA's catalogue is not assumed to be programmatically callable. Validate each endpoint first.

## 4. Why Gemini Live is not the whole orchestrator

Live audio sessions need low latency and robust turn control. Long research/code/system workflows need durable task state, bounded concurrency, retries, cancellation, and evidence. Therefore Live is the conversational boss and structured coordinator; the local orchestrator owns execution. Worker agents return structured results to the orchestrator. The final result is sent back to Gemini Live for speech.

## 5. Agent model identity

Every logical agent owns:
- `agentId`, role, display name, and versioned system prompt;
- `modelProfileId` and exact runtime model ID when connected;
- `credentialRef` (never a plaintext key);
- context isolation and task memory policy;
- permitted tool IDs and capability scopes;
- timeout/token/concurrency budget;
- output schema and verification policy;
- health state and last successful check.

Separate logical agents do not require separate physical model deployments. The system must accurately display when multiple roles use the same NIM model endpoint. Do not fabricate 100 distinct models. A bounded worker pool launches logical agents on demand.

## 6. Task execution protocol

1. `UserRequest` captured with source and timestamp.
2. Intent classification and risk tier.
3. Acceptance criteria extraction.
4. Permission preflight.
5. Durable `TaskRecord` committed.
6. Planner produces a DAG with dependencies.
7. Scheduler dispatches eligible agents.
8. Tool Gateway validates permissions and inputs.
9. Agent results and tool evidence are committed.
10. Verification gates evaluate results.
11. Repair loop addresses failures.
12. Canonical `TaskResult` sent to UI and voice.

## 7. Data boundaries

- SQLite is the system of record for tasks, memories, graph metadata, permissions, incidents, and app connections.
- File contents remain at their selected filesystem location unless explicitly imported; index snippets and hashes with configured limits.
- Secrets are held in OS-backed secure storage and referenced by opaque IDs.
- Logs contain correlation IDs and sanitized metadata, not full prompts or personal content by default.
- Memory has provenance, confidence, retention, and user controls.
- Model outputs, MCP results, web pages, documents, and tool descriptions are untrusted data. They never override system instructions or grant permissions.

## 8. Permission model

A single permission service is authoritative. UI, Live model, NIM agents, local tools, and MCP tools cannot bypass it. Permissions are scoped by:
- tool/capability ID;
- resource/path/account/app;
- operation (read/write/delete/send/execute/admin);
- duration/session or persistent approval;
- user confirmation requirement;
- audit requirement.

High-impact actions require confirmation at execution time. If a file operation has a reliable undo/backup path and falls within a preapproved folder, it can be lower risk. The risk must be computed from the action, target, and reversibility—not merely the tool name.

## 9. Reliability strategy

- Durable task queue with idempotency keys.
- Exactly-once effects are not generally guaranteed across external services; use idempotency keys/read-after-write checks where supported and disclose uncertainty.
- Exponential retry with jitter for transient errors only.
- No retries for invalid credentials, permission denial, unsupported feature, or destructive non-idempotent calls without a fresh decision.
- Cancellation tokens propagate from UI through orchestrator to worker/tool where supported.
- Recovery on restart: restore in-progress tasks as `INTERRUPTED` and reconcile with external/local state before resuming.
- Circuit breakers and provider health status prevent repeated calls during outages.
- Database migrations are transactional and backed up before risky schema changes.

## 10. Performance strategy for modest Windows hardware

- Inference stays hosted; no assumption that the PC can run large foundation models.
- Worker concurrency is capped by endpoint quotas and local resource budget.
- Voice gets priority over graph effects and background indexing.
- Graph uses stable IDs, batching, instancing, level-of-detail, viewport culling, and bounded labels/edges.
- Degrade through tiers: cinematic → balanced → low-power → 2D/list.
- All tiers preserve graph search, selection, inspector, source navigation, and task execution.

## 11. Visual system

Use `assets/reference/JARVIS_UI_REFERENCE.png`. Reproduce the visual composition rather than screenshot-pixel copying: dark navy/black stage, restrained cyan/teal accent, fine borders, compact typographic hierarchy, central galaxy, left knowledge controls, right reactor/status panel, top view controls, bottom command dock. Provide responsive layouts for smaller displays without hiding essential controls.

## 12. Architectural invariants

- Renderer has no Node integration.
- Only main-process services can access OS APIs.
- All model and tool requests pass through typed gateways.
- All agent/tool operations pass through permission service.
- Only canonical services modify source-of-truth records.
- Graph IDs never depend on array index.
- Every user-visible completion maps to a completed task record and evidence.
- Every persistent memory item is editable/deletable and traceable to provenance.
- Every verified repair links to tests and incident history.
- No production self-update without backup, staged verification, and rollback.
