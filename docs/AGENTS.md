# Agents — 48 specialist roles

Model ids are resolved at runtime from `model_profiles`. **A role is not a model.** The right rail and the Workshop always show the *actual* model id and provider used per step.

## Profiles

| Profile | Purpose | Default model id |
|---|---|---|
| `nim.fast` | classification, extraction, short summaries | `SET_VALIDATED_NIM_MODEL_ID` (must be replaced) |
| `nim.reasoning` | planning, analysis, synthesis, review | `SET_VALIDATED_NIM_MODEL_ID` |
| `nim.coding` | code reading/writing/review | `SET_VALIDATED_NIM_MODEL_ID` |
| `nim.tooluse` | structured tool calling | `SET_VALIDATED_NIM_MODEL_ID` |
| `nim.vision` | screenshots/images | `SET_VALIDATED_NIM_MODEL_ID` |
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
