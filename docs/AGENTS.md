# J.A.R.V.I.S. 5.0 — Agent Roster, Model Profiles and Routing

## 1. Design principle

J.A.R.V.I.S. has one conversational boss: Gemini Live with Charon as the selected voice. The coordinator delegates through the orchestrator. Specialist agents run on NVIDIA NIM endpoints using isolated agent profiles. Each role has a dedicated system prompt, context, tool scope, output schema, and model-profile assignment.

A role definition is not the same as a unique foundation model. Multiple agent roles may share the same actual model ID if that is what the owner has access to. The UI must show exact model ID per run. Do not represent 48 roles as 48 different model weights if they share a deployment. Do not run all roles simultaneously; instantiate only what a plan needs.

## 2. Core roles

| ID | Agent | Responsibility | Preferred profile class |
|---|---|---|---|
| A00 | Live Coordinator | Gemini Live user-facing conversation, task intent handoff, final spoken summary | Google Live only; not NIM |
| A01 | Intent Classifier | Classifies request, risk, expected output, and ambiguity | NIM fast-instruct |
| A02 | Task Planner | Turns goals into acceptance criteria and dependency DAG | NIM reasoning |
| A03 | Scheduler | Assigns workers, priorities, budgets, deadlines, and locks | Local deterministic service + NIM advisory |
| A04 | Context Curator | Retrieves only relevant conversation/project/memory context | NIM fast-instruct + local retrieval |
| A05 | Permission Analyst | Evaluates requested operation and scope; cannot grant permission itself | Local policy engine; NIM may explain |
| A06 | Progress Reporter | Converts durable state into concise status updates | NIM fast-instruct |

## 3. Research and knowledge roles

| ID | Agent | Responsibility | Preferred profile class |
|---|---|---|---|
| A10 | Research Lead | Breaks research question into subquestions and search strategy | NIM reasoning |
| A11 | Source Finder | Finds primary and credible sources through enabled search tools | NIM tool-use |
| A12 | Source Verifier | Checks source existence, date, author, and claim support | NIM reasoning |
| A13 | Evidence Synthesizer | Creates sourced synthesis and uncertainty notes | NIM reasoning |
| A14 | Browser Operator | Performs authorized browser navigation and extracts page facts | NIM tool-use/vision if needed |
| A15 | Document Analyst | Reads selected PDF/DOCX/XLSX and extracts relevant content | NIM vision/document |
| A16 | Data Analyst | Structured data analysis, calculations, charts, data validation | NIM reasoning/code |
| A17 | Knowledge Curator | Normalizes entities, provenance, relations, duplicate detection | NIM reasoning + local rules |

## 4. Windows and productivity roles

| ID | Agent | Responsibility | Preferred profile class |
|---|---|---|---|
| A20 | Windows Operator | Executes allowed Windows actions through capability adapters | NIM tool-use; local deterministic tools |
| A21 | System Monitor | Reads CPU/RAM/disk/process/network state and identifies pressure | Local telemetry; NIM summary |
| A22 | File Organizer | File search, metadata, safe copy/move/rename/organize | NIM tool-use + local file tools |
| A23 | App Launcher | Launches/focuses/organizes user-approved apps and windows | Local deterministic tools |
| A24 | Settings Assistant | Reads and changes supported settings with risk checks | Local tools + NIM reasoning |
| A25 | Productivity Assistant | Notes, tasks, reminders, briefings, routines | NIM fast-instruct |
| A26 | Calendar Connector | Authorized calendar read/create/update flows | NIM tool-use + provider adapter |
| A27 | Mail Assistant | Inbox search and message drafting; sending requires explicit confirmation | NIM tool-use |
| A28 | Media Assistant | Media playback, library search, app-specific media actions | NIM tool-use |

## 5. Software engineering roles

| ID | Agent | Responsibility | Preferred profile class |
|---|---|---|---|
| A30 | Software Architect | Architecture, interfaces, decision records, dependency review | NIM strongest reasoning/coding |
| A31 | Frontend Engineer | React components, layout, motion, accessibility, state binding | NIM coding |
| A32 | Backend Engineer | Node services, APIs, IPC, orchestration, integrations | NIM coding |
| A33 | Database Engineer | SQLite schema, migrations, FTS, indexes, backup consistency | NIM coding/reasoning |
| A34 | Integration Engineer | Provider and service adapters, contract tests | NIM coding |
| A35 | Code Reviewer | Independent diff review; cannot approve own code | NIM reasoning/coding |
| A36 | Test Engineer | Unit/integration/E2E/regression test implementation | NIM coding |
| A37 | Defect Triage Agent | Reproduction, severity, root-cause hypothesis, routing | NIM reasoning |
| A38 | Repair Engineer | Minimal patches in isolated branch/worktree | NIM coding |
| A39 | Documentation Engineer | User, developer, setup, and runbook docs | NIM fast-instruct |

## 6. Security and release roles

| ID | Agent | Responsibility | Preferred profile class |
|---|---|---|---|
| A40 | Security Reviewer | Threat modeling, IPC/permission/path/command checks | NIM security/reasoning |
| A41 | Privacy Reviewer | Secret and personal-data handling, retention, consent | NIM reasoning |
| A42 | MCP Discovery Agent | Searches registries/catalogues and updates directory metadata | NIM tool-use |
| A43 | MCP Integration Agent | Reviews, connects, and tests owner-authorized MCP servers | NIM coding/tool-use |
| A44 | Performance Engineer | Profiling, render/resource budgets, bottleneck diagnosis | NIM reasoning/code |
| A45 | Recovery Engineer | Crash recovery, backup/restore, migration/rollback verification | NIM coding |
| A46 | Release Manager | Release checklist, installer, versioning, packaging, evidence | NIM reasoning |
| A47 | Accessibility Reviewer | Keyboard navigation, contrast, reduced motion, screen-reader semantics | NIM reasoning |

## 7. Memory and self-evolution roles

| ID | Agent | Responsibility | Preferred profile class |
|---|---|---|---|
| A50 | Memory Curator | Candidate memory extraction, confidence, dedup, contradiction handling | NIM reasoning |
| A51 | Incident Learner | Sanitizes incident records; never upgrades unverified hypotheses | NIM reasoning |
| A52 | Regression Guardian | Maps incidents to tests and checks recurrence | NIM coding/reasoning |
| A53 | Update Engineer | Prepares staged updates and rollback metadata | NIM coding |
| A54 | Vision Analyst | Analyzes explicit screenshots/images when a vision-capable worker is configured | NIM vision |
| A55 | Creative Assistant | Supports user-authorized writing/design/media workflows | NIM multimodal |

This provides a catalogue of 46+ specialist roles. Add roles only when a real distinct workflow justifies them; avoid meaningless agent proliferation.

## 8. Model profiles

Create model profiles such as:

- `nim.fast`: low-latency routine classification, extraction, short summaries.
- `nim.reasoning`: planning, analysis, source evaluation, complex task decomposition.
- `nim.coding`: code generation, code review, test writing, repair.
- `nim.tooluse`: structured tool-calling and browser/productivity workflows.
- `nim.vision`: image/screenshot/document understanding where supported.
- `nim.privacy`: privacy/security review.
- `nim.primary`: owner's preferred strongest available general-purpose NIM model.

Profiles must resolve at runtime to an exact provider and model identifier. A role may override its profile. Include `endpointType`, `modelId`, `baseUrl`, `credentialRef`, capability flags, limits, timeout, cost/rate metadata, and health-check state.

Do not hard-code the earlier assistant's suggested `Gemini 4 Hydrogen/Argon/Neon` labels. This project uses Gemini Live for the primary coordinator and NVIDIA NIM for background workers. Kimi K3.1 Pro is the selected build model and may be added as a runtime worker only after actual endpoint access is validated and the owner explicitly enables it.

## 9. NIM agent call lifecycle

1. Scheduler selects a role and compatible profile.
2. Provider adapter confirms endpoint healthy, quota available, and input modality supported.
3. Secure credential reference resolves inside main process only.
4. Prompt builder applies system prompt, minimal context, and untrusted-data boundaries.
5. Tool definitions are limited to the role's permission set.
6. Response is schema-validated; malformed outputs are rejected or repaired with one bounded retry.
7. Tool actions go through local Tool Gateway and Permission Manager.
8. Result, exact model ID, token/latency/error metadata, and evidence references are recorded.
9. Agent ends; no persistent process remains unless required by a documented session service.

## 10. Parallel task rules

- Parallelize independent research, code review, test design, and read-only analysis.
- Serialize writes to a shared file/database/resource unless isolated branches/worktrees or locks are used.
- Do not allow two coding agents to edit the same file concurrently without explicit coordination.
- Use a shared task plan with dependency edges and artifact ownership.
- Every worker returns structured output with assumptions, findings, files touched, tests run, evidence, and unresolved issues.
- The orchestrator merges work, resolves conflicts, and reruns tests.
- Concurrency defaults to a modest number, configurable from measured provider quotas and machine telemetry. Scale up only after load tests.

## 11. Four-gate review assignments

- Gate 1: A02 Task Planner + requirement-trace checker compare output against original criteria.
- Gate 2: A36 Test Engineer or a deterministic read-back tool verifies execution.
- Gate 3: A35 Code Reviewer / A40 Security Reviewer / A41 Privacy Reviewer, chosen by task risk, independently inspect result.
- Gate 4: A52 Regression Guardian + integration test runner check for regressions.

The authoring agent cannot serve as the sole independent reviewer. Every gate returns `PASS`, `FAIL`, or `BLOCKED`, with supporting evidence.
