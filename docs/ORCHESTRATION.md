# Orchestration — one brain, dynamic specialists, one voice

This document describes the intelligence layer that replaced the old
"one agent per fixed role, each with its own model profile" arrangement.

## 1. The shape of it

```
  owner speaks
        │
        ▼
  Gemini Live  (conversation layer: hears, speaks, can be interrupted)
        │  delegate_to_jarvis(instruction)     ── spoken status back ──┐
        ▼                                                             │
  Orchestrator  (task ledger, permissions, dependencies, evidence)    │
        │                                                             │
        ▼                                                             │
  NVIDIA Nemotron  (the single central brain) ────────────────────────┘
        │ plan → create/select roles → coordinate → review → answer
        ▼
  Specialist agents  (same model, different instruction + context + tool permissions)
        │
        ▼
  Tools → evidence → four verification gates → final answer
```

There is exactly **one** model doing the thinking (`JARVIS_NIM_MAIN_MODEL`,
default `nvidia/nemotron-3-ultra-550b-a55b`) and exactly **one** conversation
layer (`JARVIS_GEMINI_LIVE_MODEL`, default `gemini-4-live`). The brain is not an
entry in a model list; it is the thing that decides.

## 2. What the owner configures

Two things, once:

```ini
JARVIS_NIM_API_KEY=nvapi-...
JARVIS_NIM_MAIN_MODEL=nvidia/nemotron-3-ultra-550b-a55b

JARVIS_GEMINI_API_KEY=AIza...
JARVIS_GEMINI_LIVE_MODEL=gemini-4-live
JARVIS_VOICE_NAME=Charon
```

There is no per-agent model screen, no per-task model choice, no agent → model
mapping to maintain, and no second credential. `bootstrap.ts` writes
`JARVIS_NIM_MAIN_MODEL` into every NIM profile unless an explicit
`JARVIS_NIM_MODEL_*` override is set. The startup log states, per profile,
whether it uses the main brain or an explicit override.

## 3. Roles are not models

`src/server/core/roles.ts` holds a catalogue of 15 specialist roles: research,
coding, debug, code review, planning, analysis, documentation, QA, database,
frontend, backend, security, integration, knowledge and writing. Each role is a
system instruction, a tool permission set and a verification rule.

The brain may also **create a role that does not exist** for a novel task: the
plan returns `"role": "new"` with a name, remit and instruction, and the
orchestrator materialises it as a dynamic role (`dyn_*`). Dynamic roles are
recorded with `roleOrigin: "dynamic"` in evidence and in the task plan, so the
UI shows that the specialist was invented for that task.

## 4. Lifecycle and limits

| Control | Variable | Default |
|---|---|---|
| Max specialists per task | `JARVIS_AGENT_MAX_SPECIALISTS` | 4 |
| Specialists run in parallel | `JARVIS_AGENT_CONCURRENCY` | 3 |
| Wall-clock ceiling per task | `JARVIS_AGENT_TIMEOUT_MS` | 120000 |
| Retries on transient provider failure | `JARVIS_AGENT_MAX_RETRIES` | 1 |
| Brain must review before completion | `JARVIS_ORCHESTRATOR_REVIEW` | true |
| Provider reasoning effort | `JARVIS_NIM_REASONING_EFFORT` | high |
| Live thinking level | `JARVIS_VOICE_THINKING_LEVEL` | MINIMAL |

* Specialists are created per task and discarded when the task settles; they are
  not a persistent pool, so dozens never accumulate.
* Each specialist runs at most once per task. A dependency that failed is not
  retried automatically; dependants run against whatever the dependency
  produced and the failure is reported.
* Cancellation is checked between batches; steps that never ran are recorded as
  `SKIPPED` with the reason.

## 5. Recorded routing

Every model call records the **model id the provider reported**, not the model
id that was requested:

* `TextCallResult.modelId` — what the provider said it ran;
* `TextCallResult.requestedModelId` — what we asked for;
* a mismatch raises an `INTERNAL_DEFECT` blocker and the ledger keeps the actual
  id, so "we claimed Nemotron but ran something else" cannot happen silently.

`GET /api/orchestration` returns the live routing table:

```json
{ "role": "all-specialists", "resolve": "nim.reasoning",
  "modelId": "nvidia/nemotron-3-ultra-550b-a55b",
  "note": "Specialist roles differ by instruction, context and tool permissions only." }
```

## 6. Verification

Nothing is reported `COMPLETE` unless all four gates pass **and** the brain
approved the synthesis. The acceptance criteria for an orchestrated task are:

1. the central brain decomposed the request and recorded its plan;
2. every selected specialist either completed or was reported as failed;
3. the brain approved the agents' output (`"approved": true` in the ledger).

A rejected review, a disabled review or a provider failure therefore yields
`PARTIAL` (some work done, explicitly unverified) or `BLOCKED`/`FAILED` (nothing
usable). The brain's review is independent of the gate-3 adversarial reviewer,
which runs over the evidence digest separately.

## 7. Failure semantics

| Situation | What happens |
|---|---|
| No NVIDIA credential | Brain reports unconfigured; orchestrated tasks are `BLOCKED` with the exact variable to set. Nothing is invented. |
| NVIDIA 5xx / timeout | Retried per `JARVIS_AGENT_MAX_RETRIES`, then the step fails; blockers carry the HTTP status. |
| 429 rate limit | Recorded as `RATE_LIMITED`; no provider swap. |
| Model id not in the account's catalogue | Reported by `POST /api/orchestration/registry`; the id is never silently replaced. |
| Provider returns a different model | Recorded as the actual model plus an `INTERNAL_DEFECT` blocker. |
| One specialist fails | The rest continue; the task is `PARTIAL`, the failure is listed. |
| Review rejects the work | `GATE_FAILED` blocker, status `PARTIAL`, never `COMPLETE`. |
| Live session drops | Exponential reconnect up to `JARVIS_VOICE_RECONNECT_ATTEMPTS`, then `DEGRADED`. No other voice provider is used. |
| Live model not offered to the key | `UNCONFIGURED` with the id named; no substitution. |
| Owner interrupts (barge-in) | Model audio forwarding stops immediately; the task keeps running and its verified result is spoken afterwards. |

## 8. Voice bridge

`Gemini Live` is given exactly one tool: `delegate_to_jarvis`. It may not call
any other tool. The call returns `{ accepted, taskId }` and the model is told not
to claim completion. When the task settles, the voice service sends the
orchestrator's verified `spokenSummary` (plus any blockers) back into the Live
session as text, and the model speaks it. Live may answer conversational
questions directly without touching the orchestrator at all.

## 9. Where the code lives

| File | Responsibility |
|---|---|
| `src/server/core/brain.ts` | Plan, specialist execution, review, registry, direct answer, streaming. |
| `src/server/core/roles.ts` | Role catalogue, dynamic role creation, deterministic keyword matching. |
| `src/server/core/models.ts` | Provider gateway: completion, streaming, tool calls, model catalogue, breaker. |
| `src/server/core/orchestrator.ts` | `brain_orchestrate` step: scheduling, cancellation, timeout, ledger, evidence, gates. |
| `src/server/core/voice.ts` | Live session, `delegate_to_jarvis`, spoken status, model verification. |
| `src/server/core/planner.ts` | `agent.task` intent and the plan shape for orchestrated work. |
| `src/server/core/bootstrap.ts` | One credential, one model, all profiles. |
