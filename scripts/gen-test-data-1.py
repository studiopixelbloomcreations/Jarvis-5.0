# Dataset definition, part 1 — folders 01-03. Written by scripts/generate-test-data.mjs
NOTES_1 = [
 # ---------------- 01-Personal ----------------
 dict(folder="01-Personal", slug="weekly-review-ritual", title="Weekly Review Ritual", category="Personal",
      tags="routine,reflection,planning", created="2026-01-04",
      body="""# Weekly Review Ritual

Every Sunday at 19:00 I run the same 35-minute review. The point is not to feel productive;
it is to make sure nothing important is living only in my head.

## The four questions
1. What actually happened this week (facts, not feelings)?
2. What did I say I would do and did not?
3. What is the single most useful thing I can do next week?
4. What am I avoiding, and why?

## Checklist
- [x] Empty the inbox to zero
- [x] Reconcile the expense sheet
- [x] Review [[Quarterly Financial Snapshot]]
- [ ] Pick one book for the week
- [ ] Prune the backlog to five items

## Notes
I keep the review under 40 minutes on purpose. If it grows longer it becomes a second job,
and then I stop doing it — that has happened twice (2024 and 2025).

Related: [[Morning Routine Field Notes]], [[Deep Work Blocks]]"""),

 dict(folder="01-Personal", slug="morning-routine-field-notes", title="Morning Routine Field Notes", category="Personal",
      tags="routine,health,energy", created="2026-01-11",
      body="""# Morning Routine Field Notes

Six weeks of trying a fixed morning sequence, logging energy at 10:00 and 15:00.

| Element | Minutes | Effect on 10:00 energy | Kept? |
|---|---|---|---|
| Daylight before screens | 10 | Strong positive | yes |
| Water before coffee | 2 | Mild positive | yes |
| Stretching | 8 | Neutral | yes |
| Cold shower | 3 | Positive but unpleasant | no |
| Journaling | 10 | Positive on mood, not energy | yes |
| News reading | 15 | Clear negative | no |

## Conclusion
The two changes worth keeping are the ones that cost almost nothing: daylight first and
news last. Everything after 08:00 is noise compared with those two.

Linked: [[Weekly Review Ritual]], [[Sleep Debt Ledger]]"""),

 dict(folder="01-Personal", slug="sleep-debt-ledger", title="Sleep Debt Ledger", category="Personal",
      tags="health,sleep,tracking", created="2026-01-18",
      body="""# Sleep Debt Ledger

A blunt log of hours slept versus hours needed, kept because I kept insisting I was "fine".

```
week  hours  debt(h)
W02   45.5   -3.5
W03   47.0   -2.0
W04   41.5   -7.5
W05   46.5   -2.5
```

Rule I adopted after week 04: any debt below −5 hours cancels strength training for two days.
Week 04 proved the point — the session I forced through was the worst of the quarter.

## Observations
- Debt accumulates on weeknights, never weekends.
- Late screens correlate with the worst nights, not stress.
- A 20-minute nap fixes the afternoon, not the week.

See also [[Morning Routine Field Notes]]."""),

 dict(folder="01-Personal", slug="quarterly-financial-snapshot", title="Quarterly Financial Snapshot", category="Personal",
      tags="finance,budget,quarterly", created="2026-02-01",
      body="""# Quarterly Financial Snapshot

Illustrative figures for a fictional household budget, reviewed every quarter.

| Category | Q4 2025 | Q1 2026 | Change |
|---|---|---|---|
| Housing | 1,150 | 1,150 | 0% |
| Food | 420 | 465 | +10.7% |
| Transport | 180 | 150 | −16.7% |
| Subscriptions | 96 | 61 | −36.5% |
| Savings rate | 18% | 21% | +3pp |

## Actions
- [x] Cancel the two overlapping streaming services
- [x] Move the annual insurance payment to a monthly accrual
- [ ] Re-quote the home insurance in April
- [ ] Set the savings transfer to the day after payday

Context: [[Weekly Review Ritual]] is where these numbers get checked.""")
,
 dict(folder="01-Personal", slug="reading-queue-2026", title="Reading Queue 2026", category="Personal",
      tags="reading,books,queue", created="2026-02-08",
      body="""# Reading Queue 2026

Twelve books, four themes. Deliberately shorter than last year's list of thirty — I finished six of those.

## Systems thinking
1. Thinking in Systems — Meadows (in progress, 60%)
2. The Fifth Discipline — Senge

## Craft
3. The Design of Everyday Things — Norman
4. Refactoring — Fowler (reference, not cover-to-cover)

## Science
5. The Vital Question — Lane
6. Entangled Life — Sheldrake

## Fiction (one per quarter)
7. Piranesi — Clarke
8. The Left Hand of Darkness — Le Guin

Rule: no new purchases until the queue drops below four titles.

Linked: [[Deep Work Blocks]] for when the reading actually happens."""),

 dict(folder="01-Personal", slug="deep-work-blocks", title="Deep Work Blocks", category="Personal",
      tags="focus,productivity,schedule", created="2026-02-15",
      body="""# Deep Work Blocks

Two 90-minute blocks per day, protected. Everything else is shallow by design.

| Block | Time | Location | Rule |
|---|---|---|---|
| D1 | 08:30–10:00 | Desk, no network | Phone in another room |
| D2 | 14:00–15:30 | Library or desk | Notifications off |

## What breaks a block
- Meetings scheduled over it (fix: decline by default)
- "Quick" checks that become 40 minutes
- Starting without a written next action

## Tracking
Score each block: A (no interruption), B (one), C (abandoned). Anything below 70% A over
two weeks means the environment changed, not the discipline.

Related: [[Morning Routine Field Notes]], [[Focus Metrics for Study Sessions]]"""),

 # ---------------- 02-Technology ----------------
 dict(folder="02-Technology", slug="local-first-architecture-overview", title="Local-First Architecture Overview", category="Technology",
      tags="architecture,local-first,sync", created="2026-01-06",
      body="""# Local-First Architecture Overview

Local-first software keeps the authoritative copy on the user's device and treats the network
as an enhancement, not a requirement.

## Core properties
1. Data lives locally; the app works offline by construction.
2. Sync is asynchronous and eventually consistent.
3. Conflicts are resolved deterministically (CRDTs) or surfaced to the user.
4. The server is a relay and backup, not the source of truth.

## Where it breaks down
- Multi-device editing without a merge strategy produces silent data loss.
- Schema migrations must handle devices that have been offline for months.

## Implementation notes
```text
write path:  UI -> local log -> apply optimistically -> enqueue sync op
read path:   UI -> local snapshot (never blocks on network)
sync:        pull deltas -> merge -> publish change events
```

Compare with [[Event Sourcing Basics]] and [[CRDT Conflict Resolution Notes]]."""),

 dict(folder="02-Technology", slug="crdt-conflict-resolution-notes", title="CRDT Conflict Resolution Notes", category="Technology",
      tags="distributed-systems,crdt,conflict", created="2026-01-13",
      body="""# CRDT Conflict Resolution Notes

Notes from implementing a small text CRDT for a shared to-do list.

## Why CRDTs
Last-writer-wins loses data under concurrent edits. A CRDT guarantees convergence without a
coordinator, which is exactly what an offline-first client needs.

## Two families
| Family | Ordering | Cost | Good for |
|---|---|---|---|
| State-based (CvRDT) | merge function must be commutative | large payloads | small, rarely-changing state |
| Operation-based (CmRDT) | causal delivery required | small messages | text, lists |

## Lesson learned
The hard part was not the merge algorithm; it was garbage collection of tombstones.
An unbounded tombstone set turned a 40 KB document into a 3 MB one in six weeks.

See [[Local-First Architecture Overview]] for the surrounding design."""),

 dict(folder="02-Technology", slug="sqlite-wal-mode-tradeoffs", title="SQLite WAL Mode Tradeoffs", category="Technology",
      tags="sqlite,database,performance", created="2026-01-20",
      body="""# SQLite WAL Mode Tradeoffs

Write-ahead logging is the default choice for a local application database. It is not free.

## Gains
- Readers do not block writers and writers do not block readers.
- Fewer fsyncs per commit in most workloads.
- Crash recovery is faster than rollback-journal mode.

## Costs
- `-wal` and `-shm` files must travel with the database when copying it.
- Long-lived read transactions can prevent checkpointing and grow the WAL without bound.
- Network filesystems (SMB/NFS) are unsafe — WAL relies on shared memory.

## Operational rules
```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;   -- good durability/throughput balance
PRAGMA wal_autocheckpoint = 1000;
```
Always checkpoint before a backup: `PRAGMA wal_checkpoint(TRUNCATE);` or use `VACUUM INTO`.

Related: [[Backup and Restore Runbook]]."""),

 dict(folder="02-Technology", slug="event-sourcing-basics", title="Event Sourcing Basics", category="Technology",
      tags="architecture,event-sourcing,patterns", created="2026-01-27",
      body="""# Event Sourcing Basics

Store the sequence of things that happened; derive current state by replay.

## Shape
```text
append(event) -> log[0..n]
state = fold(events)
```

## When it pays off
- Audit is a first-class requirement.
- Multiple read models need the same history.
- Time travel or replayable bug fixes matter.

## When it hurts
- Simple CRUD becomes a projection pipeline.
- Schema evolution of old events is permanent work.
- "Just read the current value" needs a projection, not a table.

## Practical compromise
Keep a normalised current-state table alongside the event log. Write both in one transaction;
rebuild the table from the log if they ever diverge.

See also [[Local-First Architecture Overview]]."""),

 dict(folder="02-Technology", slug="nvidia-nim-integration-notes", title="NVIDIA NIM Integration Notes", category="Technology",
      tags="ai,nvidia,nim,api", created="2026-02-03",
      body="""# NVIDIA NIM Integration Notes

Working notes for calling hosted NIM endpoints from a local Node service.

## Request shape
```json
{
  "model": "<exact-model-id>",
  "messages": [{"role": "user", "content": "..."}],
  "max_tokens": 900,
  "temperature": 0.3
}
```

## Rules that saved time
1. Never infer a model id from a marketing name; read it from `/v1/models` for your own key.
2. Treat catalogue presence as different from programmatic access — they diverge.
3. Handle 429 explicitly with a bounded queue, not blind retries.
4. Health checks should call `/models` (metadata only) rather than spending tokens.

## Failure modes observed
- 401 on a rotated key (fails fast, good).
- 404 when the model id is valid for another account tier.
- Long tail latency for large `max_tokens` values.

Linked: [[Model Routing Policy]], [[Rate Limit Handling Playbook]]."""),

 dict(folder="02-Technology", slug="model-routing-policy", title="Model Routing Policy", category="Technology",
      tags="ai,routing,models,policy", created="2026-02-10",
      body="""# Model Routing Policy

How work is assigned to models when several are available.

| Task type | Profile | Why |
|---|---|---|
| Classification, extraction | fast | cheap, short context |
| Planning, synthesis | reasoning | needs coherence over long inputs |
| Code reading/writing | coding | trained on repositories |
| Structured tool calls | tooluse | reliable JSON output |
| Image understanding | vision | only profile with image input |
| Conversation and audio | live | the only speech-capable path |

## Rules
- A role is not a model. Two roles may share one deployment; say so in the UI.
- Never silently fall back from a failed provider to a different one.
- Missing credential is a configuration state, not an error to retry.
- Record the **actual** model id that produced each output.

Cross-reference: [[NVIDIA NIM Integration Notes]], [[Rate Limit Handling Playbook]]."""),

 dict(folder="02-Technology", slug="rate-limit-handling-playbook", title="Rate Limit Handling Playbook", category="Technology",
      tags="api,reliability,backoff", created="2026-02-17",
      body="""# Rate Limit Handling Playbook

A short playbook for 429s and quota exhaustion.

## Policy
1. Read `Retry-After` when present; otherwise exponential backoff with full jitter.
2. Cap concurrency per provider profile (start at 2).
3. After three consecutive failures, open a circuit breaker for 30 seconds.
4. Surface the breaker state to the caller as `RATE_LIMITED`, not a generic error.
5. Never fan out retries across workers — that converts a rate limit into an outage.

```ts
const delay = Math.min(cap, base * 2 ** attempt) * (0.5 + Math.random() / 2);
```

## What we refuse to do
- Queue unboundedly: a 10k-item queue hides the real constraint.
- Silently downgrade to a cheaper model: output quality changes without notice.

Related: [[NVIDIA NIM Integration Notes]].""")
]
