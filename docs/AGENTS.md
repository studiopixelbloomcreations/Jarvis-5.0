# Agents — one brain, dynamic specialist roles

**A role is not a model.** Every agent runs on the single configured central
brain (`JARVIS_NIM_MAIN_MODEL`, default `nvidia/nemotron-3-ultra-550b-a55b`)
through the single NVIDIA credential; what differs between agents is the role
instruction, the context slice it is given and the tools it may use.

The right rail and the Workshop always show the *actual* model reported by the
provider for each step, and the task ledger records planning, each specialist and
the review separately.

There are two layers of roles:

* **Catalogue roles** (`src/server/core/roles.ts`, 15 of them): research, coding,
  debug, code review, planning, analysis, documentation, QA, database, frontend,
  backend, security, integration, knowledge, writing. Each has a standing
  instruction, a tool permission set and a verification rule.
* **Dynamic roles**: for a task the catalogue does not cover, the brain creates a
  role at plan time (`dyn_*`). It is recorded with `roleOrigin: "dynamic"` so the
  UI shows that the specialist was invented for that task.

See `docs/ORCHESTRATION.md` for the full pipeline, lifecycle limits and failure
semantics.

## Profiles (why five still exist)

The profiles below remain because tools and health checks are addressed by
profile. By default they all resolve to the same main brain model. An explicit
`JARVIS_NIM_MODEL_*` override is the only way to make one differ, and the startup
log names such a profile as an explicit override.

## Profiles

| Profile | Purpose | Default model id |
|---|---|---|
| `nim.fast` | classification, extraction, short summaries | `JARVIS_NIM_MAIN_MODEL` (shared brain) |
| `nim.reasoning` | planning, analysis, synthesis, review | `JARVIS_NIM_MAIN_MODEL` (shared brain) |
| `nim.coding` | code reading/writing/review | `JARVIS_NIM_MAIN_MODEL` (shared brain) |
| `nim.tooluse` | structured tool calling | `JARVIS_NIM_MAIN_MODEL` (shared brain) |
| `nim.vision` | screenshots/images | `JARVIS_NIM_MAIN_MODEL` (shared brain) |
| `gemini.live` | conversational coordinator + audio | `SET_VALIDATED_GEMINI_LIVE_MODEL_ID` + voice name `Charon` |

Where two roles share a profile they share the same deployment — the UI says so instead of pretending there are dozens of distinct models.

## Roster

| ID | Agent | Class | Executor | Tools |
|---|---|---|---|---|
| A00 | Live Coordinator | conversation, task handoff, spoken summary | gemini.live | — (no direct tool authority) |
| A01 | Intent Classifier | classify request/risk/ambiguity | local | — |
| A02 | Task Planner | criteria + DAG, owns Gate 1 | local | — |
| A03 | Scheduler | worker assignment, budgets, cancellation | local | — |
| A04 | Context Curator | minimal retrieval context | local | knowledge.search, note.read |
| A05 | Permission Analyst | explains decisions (cannot grant) | local | — |
| A06 | Progress Reporter | ledger → status text | local | — |
| A10 | Research Lead | question decomposition | nim.reasoning | web.search, web.fetch |
| A11 | Source Finder | search + collect sources | nim.tooluse | web.search, web.fetch |
| A12 | Source Verifier | existence/date/claim support | nim.reasoning | web.fetch |
| A13 | Evidence Synthesizer | cited synthesis | nim.reasoning | — |
| A14 | Browser Operator | page extraction | nim.tooluse | web.fetch |
| A15 | Document Analyst | document extraction | nim.reasoning | note.read, knowledge.search |
| A16 | Data Analyst | calculations, validation | nim.reasoning | calc.evaluate |
| A17 | Knowledge Curator | entities, dedup, links | local | knowledge.search, note.read |
| A20 | Windows Operator | desktop execution + read-back | local | desktop.launch_app, shell.exec |
| A21 | System Monitor | telemetry | local | system.telemetry, process.list |
| A22 | File Organizer | file ops inside allowed roots | local | fs.list/read/write/move/mkdir |
| A23 | App Launcher | launch allowlisted apps | local | desktop.launch_app |
| A24 | Settings Assistant | supported settings inspection | local | system.telemetry |
| A25 | Productivity Assistant | notes, reminders, captures | local | note.create, reminder.create, memory.capture |
| A26 | Calendar Connector | needs OAuth | nim.tooluse | — |
| A27 | Mail Assistant | needs OAuth; sending requires confirmation | nim.tooluse | — |
| A28 | Media Assistant | media control where available | nim.tooluse | — |
| A30 | Software Architect | architecture/review | nim.reasoning | — |
| A31 | Frontend Engineer | React/UI work | nim.coding | — |
| A32 | Backend Engineer | Node services | nim.coding | — |
| A33 | Database Engineer | schema/migrations/FTS | nim.coding | — |
| A34 | Integration Engineer | provider adapters | nim.coding | — |
| A35 | Code Reviewer | independent review (never its own work) | nim.reasoning | — |
| A36 | Test Engineer | tests, owns Gate 2 | local | shell.exec |
| A37 | Defect Triage | reproduction + hypothesis | nim.reasoning | — |
| A38 | Repair Engineer | isolated patches only | nim.coding | — |
| A39 | Documentation Engineer | docs/runbooks | nim.fast | — |
| A40 | Security Reviewer | threat model, injection, secrets | nim.reasoning | — |
| A41 | Privacy Reviewer | personal data, retention | nim.reasoning | — |
| A42 | MCP Discovery | registry discovery + cache | local | — |
| A43 | MCP Integration | connect/health/revoke | local | — |
| A44 | Performance Engineer | profiling | nim.reasoning | — |
| A45 | Recovery Engineer | backup/restore/rollback | local | backup.create |
| A46 | Release Manager | release gates | nim.reasoning | — |
| A47 | Accessibility Reviewer | keyboard/contrast/motion | nim.reasoning | — |
| A50 | Memory Curator | memory candidates, dedup, contradiction | local | memory.capture |
| A51 | Incident Learner | sanitises incidents; never promotes unverified fixes | local | — |
| A52 | Regression Guardian | incident↔test linkage, Gate 4 | local | — |
| A53 | Update Engineer | staged updates + rollback metadata | local | update.stage |
| A54 | Vision Analyst | screenshot analysis | nim.vision | desktop.screenshot |
| A55 | Creative Assistant | drafting | nim.primary | — |

## Rules enforced in code

- `ToolGateway` is the only execution path; the permission service is consulted for every call (`src/server/tools/index.ts`).
- A step's agent cannot exceed its `allowedTools` because the planner only binds tools it declares.
- G3 records `reviewerAgentId`; when no NIM reviewer exists it is `local:policy-reviewer` and the gate says so.
- Roles with `executor: 'local'` never make a model call, so they work with zero credentials.
