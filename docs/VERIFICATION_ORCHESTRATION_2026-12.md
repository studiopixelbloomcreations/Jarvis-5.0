# Orchestration acceptance report — December 2026

Scope: the central NVIDIA brain, dynamic specialist agents, and Gemini Live as
the conversation layer. Every claim below is tied to a command that was run on
this machine and to output that this file quotes.

## 1. What is configured (real values)

| Layer | Id | Source |
|---|---|---|
| Central brain | `nvidia/nemotron-3-ultra-550b-a55b` | `JARVIS_NIM_MAIN_MODEL` (NVIDIA NIM, `https://integrate.api.nvidia.com/v1/chat/completions`) |
| Conversation layer | `gemini-4-live` | `JARVIS_GEMINI_LIVE_MODEL` (Live API, `gemini-4-live` is the Stable Live model that replaced `gemini-3.8-live`) |
| Voice | `Charon` | `JARVIS_VOICE_NAME` — a prebuilt **voice name**, not a model id |

Verification of those ids was done against the providers' own documentation
before implementation:

* NVIDIA NIM API reference — endpoint, `max_tokens` ceiling 32768,
  `reasoning_effort` `none|medium|high` (default `high`), tool calling supported.
* Google AI Studio model card for `gemini-4-live` — Stable, Live API supported,
  audio in / audio+text out, 131,072 in / 65,536 out, function calling, 2,000+
  preset voices, `thinking_level` LOW/MEDIUM/HIGH with MINIMAL/omitted as the
  fast path, `gemini-3.8-live` explicitly superseded. `gemini-4-argon` is
  text-only and has no Live support, so it is not used.

Nothing is hardcoded from memory at runtime: the brain reads its model id from
configuration, and the Live layer proves the id is offered to the key
(`GET /v1beta/models`) before it opens a socket.

## 2. Tests — 121 automated assertions

```
npx vitest run    →   Test Files 16 passed (16)   Tests 121 passed (121)
```

New file `tests/brain.test.ts` (13 tests, all against the real product code; the
provider is a local stub because no NVIDIA key exists here):

* brain reports itself unconfigured (with the exact fix) when the credential is
  missing, and no run is invented;
* the main model is verified against the account catalogue and a mismatch is
  reported instead of a quiet substitution;
* an orchestrated task is `BLOCKED`, with zero recorded models, when the brain is
  unconfigured;
* plan → specialists → review runs end to end; each agent step records the model
  that ran it; planning, each specialist and the review are separately attributed;
* a novel task produces a **dynamic role** (`sp:dyn_*`) that did not exist in the
  catalogue, and the ledger marks `roleOrigin: "dynamic"`;
* specialists run in parallel (observed concurrency > 1) but never above the
  configured ceiling, and never twice;
* a provider outage yields `FAILED`/`BLOCKED` with a blocker and **no** answer;
* a provider that ignores the requested model id is caught: the ledger records the
  actual id and raises `INTERNAL_DEFECT`;
* a brain review that rejects the work prevents `COMPLETE` (`PARTIAL` +
  `GATE_FAILED`) and the rejection is stored in evidence;
* SSE streaming returns deltas in order and the model id the provider reported;
* tool calling returns the provider's `tool_calls` without executing them;
* the Live model id is verified against the key's catalogue, and a bogus id is
  reported rather than replaced;
* the Live session exposes exactly one tool (`delegate_to_jarvis`) that routes to
  the orchestrator.

## 3. End-to-end through the running backend — 23/23

`node scripts/e2e-orchestration.mjs` drives the real HTTP API (store credential →
point the brain profile at a provider → submit a task → follow the ledger →
restore). The provider endpoint is a local stub because no NVIDIA key exists on
this machine; everything above the provider is production code.

```
=== baseline (as configured) ===
  brain: nvidia/nemotron-3-ultra-550b-a55b  configured=false
  PASS  orchestration endpoint reports a single brain

=== wiring a local provider stub (no NVIDIA key on this machine) ===
  PASS  temporary credential stored in the vault
  PASS  brain profile pointed at the stub endpoint — http://127.0.0.1:39025
  PASS  brain now reports itself configured
  PASS  model id verified against the provider catalogue — 1 model(s) listed

=== real task through the API ===
  PASS  task accepted — 202 task_mxdfz6jk_99f1fb
  PASS  task settled — COMPLETE
  plan:
    A02                    DONE     model=nvidia/nemotron-3-ultra-550b-a55b
    sp:coding              DONE     model=nvidia/nemotron-3-ultra-550b-a55b
    sp:qa                  DONE     model=nvidia/nemotron-3-ultra-550b-a55b
  PASS  the brain decomposed the request into specialist agents — 2 specialists
  PASS  roles were selected dynamically (coding + qa)
  PASS  dependency ordering recorded (qa depends on coding)
  PASS  each agent step records the model that ran it — nvidia/nemotron-3-ultra-550b-a55b
  recorded model use:
    A02                    nvidia/nemotron-3-ultra-550b-a55b  (NVIDIA_NIM, nim.reasoning, 5 ms)
    sp:coding              nvidia/nemotron-3-ultra-550b-a55b  (NVIDIA_NIM, nim.reasoning, 4 ms)
    sp:qa                  nvidia/nemotron-3-ultra-550b-a55b  (NVIDIA_NIM, nim.reasoning, 3 ms)
    A35                    nvidia/nemotron-3-ultra-550b-a55b  (NVIDIA_NIM, nim.reasoning, 2 ms)
    A35                    nvidia/nemotron-3-ultra-550b-a55b  (NVIDIA_NIM, nim.reasoning, 3 ms)
  PASS  planning attributed to the brain
  PASS  each specialist attributed to its own role
  PASS  review attributed to the brain
  PASS  no agent reported a different model
  PASS  brain review recorded before completion — approved=true
  PASS  task status agrees with the review — COMPLETE
  gates: G1_REQUIREMENT_MATCH:PASS  G2_EXECUTION_PROOF:PASS  G3_INDEPENDENT_REVIEW:PASS  G4_REGRESSION:PASS
  PASS  all four gates ran
  spoken summary: "2 specialist agent(s) completed and the brain approved the synthesis."

=== provider call accounting ===
  PASS  one planning call — 1
  PASS  one call per specialist (no duplicate runs) — 2 specialist calls for 2 agents

=== restore previous configuration ===
  PASS  temporary stub credential removed
  PASS  brain restored to the configured endpoint — configured=false
  PASS  main model id unchanged by the test — nvidia/nemotron-3-ultra-550b-a55b

=== result: 23 passed, 0 failed ===
```

## 4. What could not be verified here, and why

`node scripts/verify-brain.mjs` is the switch that turns those gaps into
evidence the moment the owner supplies keys. On this machine it reports:

```
=== central brain ===
  main model        nvidia/nemotron-3-ultra-550b-a55b
  profile           nim.reasoning  (credential nvidia-nim-primary, present=false)
  roles in catalogue 15
  specialists/file  ≤4  concurrency 3  timeout 120000 ms
  review required   true
  routing           central-brain→nvidia/nemotron-3-ultra-550b-a55b | all-specialists→nvidia/nemotron-3-ultra-550b-a55b | voice→gemini-4-live
  PASS  one brain, one model, all roles
  PASS  voice is a separate layer

=== provider probe (real endpoint) ===
  CONFIGURATION_REQUIRED  NVIDIA credential not present in this shell (JARVIS_NIM_API_KEY) — export JARVIS_NIM_API_KEY=nvapi-… before running this script

=== orchestration pipeline (real task through the backend) ===
  CONFIGURATION_REQUIRED  orchestrated task — the server reports the brain as unconfigured: The NVIDIA credential is not in the vault, so orchestration cannot run.

  No task was submitted: without the brain the orchestrator reports BLOCKED and runs nothing. That is the correct behaviour, not a test failure.

=== gemini live (conversation layer) ===
  model  gemini-4-live
  voice  Charon   (voice name, never a model id)
  state  UNCONFIGURED
  CONFIGURATION_REQUIRED  live audio session — no Google credential in the vault (JARVIS_GEMINI_API_KEY or vault id google-gemini-primary)

=== result: 2 passed, 0 failed, 3 configuration-required ===
```

Honest position, unchanged from the previous report:

* **No NVIDIA key on this machine**, so no completion has ever been requested
  from `nvidia/nemotron-3-ultra-550b-a55b` here. The brain's behaviour, planning,
  agent routing, review, streaming, tool-calling and every failure path are
  verified against a stub provider; the moment `JARVIS_NIM_API_KEY` is present in
  the server environment, `verify-brain.mjs` performs the real calls and prints
  the model id the provider reports.
* **No Google key on this machine**, so no Live audio session has been opened.
  The Live model id, voice name and delegation contract are verified; `Charon`'s
  presence in the current 2,000+ voice library is checked by the session itself
  (`verifyLiveModel` + the API's own rejection) and reported, never silently
  swapped for another voice.
* **Windows-only adapters** remain `UNSUPPORTED` on this Linux host.
* Software GL rendering is 11–19 fps in the headless browser checks — adequate for
  assertions, not a performance benchmark.

## 5. Regression baseline after the change

| Check | Result |
|---|---|
| `npx vitest run` | 121/121 |
| `node scripts/verify-retrieval.mjs` | 28/28 |
| `node scripts/verify-mcp.mjs` | 19/19 |
| `node scripts/verify-validation.mjs` | 30/30 |
| `node scripts/e2e-browser.mjs` | 17/17 |
| `npm run config:check` | CONFIGURED (56 variables, 14 groups) |
| `node scripts/e2e-orchestration.mjs` | 23/23 |
| `npm run build` | clean |

## 6. Configuration survives a restart

`bootstrap.ts` re-applies `JARVIS_NIM_MAIN_MODEL`, the voice model, the voice
name, the thinking level and the concurrency/timeout/retry knobs to persisted
state on every start, and logs each applied value. The startup log of the build
used for this report:

```
"applied":["voice.voiceName","voice.reconnectAttempts","provider.gemini.baseUrl",
"model:gemini.live","voice.thinkingLevel","provider.nim.baseUrl","nim.mainModel",
"model:nim.fast (main brain)",...,"model:nim.vision (main brain)"]
```
