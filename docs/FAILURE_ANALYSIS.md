# Failure analysis register — the two uploaded failed tasks

Source of truth: `uploads/task_mxdnywgr_8522c0-result.json` and `uploads/task_mxdo0u9n_5bbb29-result.json`.
Both were produced by the *previous* build and both ended `PARTIAL`. This document records what actually
failed, why, what was changed, and the evidence that the same request now succeeds.

---

## 1. Task A — `task_mxdnywgr_8522c0`

| Field | Value |
| --- | --- |
| Request | `create me a fil named hi … save in project root` |
| Final status | `PARTIAL` |
| Plan | one specialist, `file_creator`, tool `fs.write` |
| Brain review | `approved: false`, confidence LOW |
| Blocker | `GATE_FAILED` — brain did not approve; G1 1/3 criteria failed; G3 independent review failed |
| Evidence produced | plan, specialist prose, review — **no tool output of any kind** |

### What the specialist actually did

Nothing. It was a single text completion. It wrote that it *would* run `fs.list` and `fs.read`, then
described results for both — including file names that did not exist on disk. The reviewer caught it
(`unsupportedClaims`: claims with no evidence of creation) and refused to approve, which is why the task
ended `PARTIAL` rather than a false `COMPLETE`.

### Root cause (verified, not inferred)

1. **Execution**: the orchestrator had no tool-executing agent at all. `runSpecialist()` called the model
   once and stored the text. There was no loop in which a proposed tool call could be executed, no tool
   result to read, and therefore nothing to verify.
2. **Verification**: correct behaviour, wrong place. The reviewer detected the fabrication but had no
   mechanism to make anything actually happen afterwards — the failure was reported, not repaired.

**Failure class:** `EXECUTION` (primary) + `VERIFICATION` (detection without repair).

---

## 2. Task B — `task_mxdo0u9n_5bbb29`

| Field | Value |
| --- | --- |
| Request | `Create a file named "my_jarvis" and add some content to it.` |
| Final status | `PARTIAL` |
| Plan | one specialist, `coding`, tool set empty in practice |
| Brain review | `approved: false`, confidence LOW |
| Blocker | `GATE_FAILED`; reviewer issue: *"Specialist described intention to list and read the file but no actual filesystem commands were executed"* |
| Evidence produced | plan, specialist prose, review — no tool output |

### Root cause

Identical to Task A, one step further along: the specialist produced a `FINDINGS / EVIDENCE / RISKS /
UNRESOLVED` block in which `EVIDENCE` contained the *intention* to execute. The word "EVIDENCE" in a model
answer is not evidence. The reviewer rejected it for exactly that reason.

**Failure class:** `EXECUTION` + `EVIDENCE_INTEGRITY`.

---

## 3. Common failure signature (what the failure memory now deduplicates on)

```
category: AGENT_FAILURE
toolOrSkill: <the specialist's bound tool or null>
message: "claimed completion without a successful tool call"
```

Both cases map to the same signature, which is why the new failure memory reports the second one as
*recurring* rather than as a new problem.

---

## 4. What was built in response

| Component | File | Purpose |
| --- | --- | --- |
| Tool-executing agent runtime | `src/server/core/agentRuntime.ts` | A real loop: the model proposes one tool call, the gateway executes it under the permission gate, the **real** result enters the transcript, and the loop continues until the model yields or the iteration budget is spent. A `final` answer with zero successful tool calls is rejected as a failure. |
| Persistent failure memory | `src/server/core/failures.ts`, migration `004_self_evolution` | Records every meaningful failure with a signature, recurrence flag, root cause, repair attempt, repair result and verification state. All strings pass through `redact()` before storage. |
| Plan-bound execution | `src/server/core/orchestrator.ts` | A specialist executes tools when the plan binds them to it; a specialist that only inherited its role's capability list still reasons, so analysis steps are not forced into the loop. |
| Honesty guards | `agentRuntime.ts` | No `final` without a successful call; an agent with no tools may not accept a mutating objective; identical failures get one corrective turn and then an honest stop. |

---

## 5. Replay evidence (the same requests, against the real provider)

Run on 2026-12-07 against the live server (`nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` via
`https://integrate.api.nvidia.com/v1`).

**Task B replayed — task `task_mxdoucty_0267f0` → `COMPLETE`:**

| Evidence row | Content |
| --- | --- |
| `file_readback` · `fs.list (File Creator)` | first call rejected by schema (`path: Required`), second call `{path:"."}` → *"Listed 4 entries in /home/user/jarvis/data/workspace"* |
| `file_readback` · `fs.write (File Creator)` | `{"path":"my_jarvis","content":"Hello world"}` → *"Wrote 11 bytes to /home/user/jarvis/data/workspace/my_jarvis"* |
| `model_response` · conclusion | *"Created file …/my_jarvis with content 'Hello world' (size 11) via fs.write"* |
| `db_readback` · outcome | `review: {approved: true, confidence: HIGH, unsupportedClaims: []}` |
| Gates | G1 PASS, G2 PASS, G3 PASS, G4 PASS |
| Filesystem | `data/workspace/my_jarvis` exists, 11 bytes |

The first `fs.list` failure is itself useful: the agent read the real schema error, corrected the input,
and continued. That is only possible because a real error came back.

**Task A replayed — task `task_mxdpxovg_c4653f` → `COMPLETE`:** one `fs.write` call, readback 67 bytes,
`review: {approved: true, confidence: HIGH}`, all four gates PASS. Because the owner's request did not
specify the contents, the agent wrote a short sentence and said so in its conclusion, which is now an
explicit rule in the executor prompt.

---

## 6. Residual risk

- A planner that binds **no** tools to an action-shaped objective still produces a reasoning-only
  specialist. That is reported honestly (reviewer refuses approval, task ends `PARTIAL`) rather than
  faked — but it is a planner defect, and it is now recorded in the failure memory so recurrence is
  visible.
- The executor's iteration budget is 6 by default (max 12). A task needing more calls fails with
  *"used all N tool iterations"* rather than silently truncating.

## 7. Reproduction commands

```bash
npm start                                            # or: node scripts/jarvis.mjs
node scripts/e2e-selfevolve.mjs                      # 30 scenarios, live server
curl -s -H "authorization: Bearer $(cat data/token.txt)" localhost:4173/api/failures | head -c 800
```
