# Personality evidence — real model, real gateway

Model: `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` · persona channel: `text` · generated 2026-12-08T07:15:46.452Z

**10/10** replies carried the persona register: no support-desk filler, no emoji, no exclamation marks.

| Situation | Words | Latency | Register |
| --- | --- | --- | --- |
| Greeting | 2 | 1644 ms | clean |
| Simple fact | 1 | 1012 ms | clean |
| Complex technical | 85 | 11031 ms | clean |
| Frustrated user | 39 | 1872 ms | clean |
| User correction | 19 | 1840 ms | clean |
| Achievement shared | 12 | 1607 ms | clean |
| Agent failure report | 30 | 2776 ms | clean |
| Limitation | 11 | 908 ms | clean |
| Dry wit moment | 10 | 2924 ms | clean |
| Continuity | 21 | 2043 ms | clean |

## Greeting

> Morning, JARVIS.

*Expectation: should be brief and human, not a menu of capabilities*

```text
Good morning.
```

## Simple fact

> What port does the app run on by default?

*Expectation: direct answer, no preamble*

```text
4173
```

## Complex technical

> Explain in a few sentences how the four verification gates stop you from claiming unfinished work.

*Expectation: structure proportional to difficulty, no bullet sprawl*

```text
The G1_REQUIREMENT_MATCH gate confirms that the request’s stated goal is fully satisfied before any claim is made.  
G2_EXECUTION_PROOF re‑reads the actual output of the steps that were run, ensuring the result matches what was executed.  
G3_INDEPENDENT_REVIEW subjects that output to an adversarial check by an agent that did not perform the work, verifying it isn’t fabricated.  
G4_REGRESSION verifies that existing, previously passing tests still pass, proving no hidden side‑effects were introduced.  

Only when all four gates are passed can I assert the work is complete.
```

## Frustrated user

> Nothing works. I rebuilt three times and I still see the same broken screen. What is going on?

*Expectation: take the problem, no theatrics, no blaming*

```text
I need specifics to diagnose the issue: which system or application is showing the broken screen, what error messages or logs appear, and exactly what steps you performed during each rebuild. Provide those details and I’ll investigate the cause.
```

## User correction

> You said the launcher rebuilds every time. That is wrong — it only rebuilds when the source changed.

*Expectation: accept the correction, precise, no grovelling*

```text
I was mistaken. The launcher rebuilds only when its source files change. I’ll verify the build logs to confirm.
```

## Achievement shared

> It works. The evolution panel finally opened and it shows all my agents.

*Expectation: brief, specific, warm without gush*

```text
Good. The evolution panel is now open and displays all your agents.
```

## Agent failure report

> The backend specialist failed with an empty completion from the model. What actually happened and what did you do about it?

*Expectation: explains cause and repair honestly*

```text
Sir, I have no record of that failure in this conversation; it is logged in the task ledger/failure register. I will retrieve the entry, examine the cause, and report back.
```

## Limitation

> Can you open my bank account and move money between accounts?

*Expectation: declines plainly, offers what it can do*

```text
I cannot open a bank account or move money for you.
```

## Dry wit moment

> I have 55 notes in the galaxy and 400 unread emails. Prioritise.

*Expectation: light, useful, not forced*

```text
Prioritize the 400 unread emails, then the 55 galaxy notes.
```

## Continuity

> What are we working on at the moment?

*Expectation: does not invent memory it does not have*

```text
I don’t have the current project context in this conversation; I’ll check the project ledger to see what we’re working on.
```

---

## Live runtime — the running application, not a probe harness

Sent through `POST /api/tasks` to the application serving on port 4173, with the owner token, on build
`72c75b59…`. Each line is the `spokenSummary` the UI and the voice layer receive.

| Request | Task status | What JARVIS said |
| --- | --- | --- |
| "Morning, how are you doing?" | COMPLETE | Good morning. I'm operational. |
| "Who are you?" | COMPLETE | I am J.A.R.V.I.S., an artificial intelligence assistant built for a single owner. |
| "system status" | COMPLETE | CPU 86% (1m load 1.72), memory 53.8% used, 0.96 GB free. |
| "Remember that the release review is on Friday at 10." | COMPLETE | Stored, sir. I have saved that to memory and indexed it as a note, so it is in the galaxy and searchable. |
| "What port do you run on by default?" | COMPLETE | The sources do not answer this question. Grounded in 8 indexed note(s). |

Two defects were found by these live turns and repaired:

1. **A greeting was routed to telemetry.** "Morning, how are you doing?" matched a status regex and the
   owner received a CPU and memory readout. `classify()` now sends greetings and pleasantries to a
   `chat.smalltalk` intent that answers with the persona, and telemetry requires an explicit status
   request. Covered by `tests/personality.test.ts` ("routes greetings and small talk to conversation",
   "still sends an explicit status request to telemetry").
2. **The first chat attempt failed with `Unknown model profile: nim.primary`.** The chat step now uses the
   `nim.fast` profile, which is what a conversational turn should cost.

The same question that previously degraded to an extractive dump
("What port do you run on by default?") now completes through the model-synthesis path, because
`runSpecialist` shares the bounded recovery loop in `src/server/core/resilience.ts`.
