#!/usr/bin/env python3
"""Dataset batch 5 — Tasks-and-Planning (5) + Mixed-Content (5)."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from emit import emit  # noqa: E402

ROOT = sys.argv[1] if len(sys.argv) > 1 else "data/workspace/JARVIS-Validation-Dataset"

NOTES = [
    {
        "id": "JV-TSK-01",
        "folder": "Tasks-and-Planning",
        "slug": "sprint-backlog-for-cycle-14",
        "title": "Sprint Backlog for Cycle 14",
        "tags": ["sprint", "backlog", "planning", "tasks"],
        "created": "2025-11-11",
        "summary": "Cycle 14 backlog with estimates, the one item deliberately left unestimated, and the three tasks that must not slip if the cycle is to end on its exit criterion.",
        "body": """
## Cycle 14 — goal

**Exit criterion:** the worker pool runs four concurrent workers for one hour without a
teardown failure, and every edge in a 5,000-note corpus carries a provenance value.

## Backlog

| # | Item | Estimate | Owner | Must not slip |
| --- | --- | --- | --- | --- |
| 1 | Isolate worker teardown race | 2 d | engineering | **Yes** |
| 2 | Windows junction path normalisation | 1 d | infrastructure | **Yes** |
| 3 | Provenance backfill for existing edges | 2 d | engineering | **Yes** |
| 4 | Indexing counter in the status API | 1 d | engineering | No |
| 5 | Graph node cap at 1,500 | 1 d | frontend | No |
| 6 | Radial layout prototype | 3 d | frontend | No |
| 7 | Documentation pass on the runbook | 0.5 d | infrastructure | No |
| 8 | Investigate flaky FTS rebuild test | ? | engineering | No |

Item 8 is deliberately unestimated. It has failed intermittently four times in three weeks and
nobody has looked at it closely enough to size it. An invented estimate would be worse than an
honest blank — it would be a commitment to a number nobody believes.

## Sequencing

1. Items 1 and 2 in parallel, day 1–2. Item 1 is on the critical path.
2. Item 3 starts day 3, once provenance format is frozen — frozen at the standup, see
   [[Standup Notes for 12 November]].
3. Items 4 and 5 follow item 1, since both touch the status/rendering paths that the worker pool
   feeds.
4. Item 6 is a prototype and may be cut without affecting the exit criterion.

## Capacity

Three engineers × 10 working days = 30 engineer-days, minus 4 days for the on-call rotation and
1 day for the incident review retro, leaves 25. The estimated items total 10.5 days, leaving
room for item 8 and the usual unplanned work.

That slack is not a licence to add scope. It is the buffer that keeps the exit criterion
realistic.

## Definition of done

- [ ] Tests pass on Windows and Linux
- [ ] No path outside the workspace root can be reached by any code path
- [ ] Provenance format documented in the specification
- [ ] Runbook updated if operational behaviour changed

## Carried over from cycle 13

- Billing API estimate (blocked externally, tracked in [[Weekly Dependency Map]])
- Search ranking refinements (moved to cycle 15)

## Related

- [[Project Atlas Delivery Timeline]] — cycle 14 sits inside cycle 3 of the project plan.
- [[Launch Readiness Checklist]] — the gates this work feeds.
""",
    },
    {
        "id": "JV-TSK-02",
        "folder": "Tasks-and-Planning",
        "slug": "launch-readiness-checklist",
        "title": "Launch Readiness Checklist",
        "tags": ["launch", "checklist", "readiness", "operations"],
        "created": "2025-11-13",
        "summary": "Eight gate categories with pass conditions, evidence requirements and the three gates that have historically been signed off without evidence.",
        "body": """
## Rule

Every gate requires **evidence attached**, not an assertion. "Tested" is not evidence; a test run
log with a date is.

## Gates

### 1. Functional

- [ ] All acceptance criteria in [[Project Atlas Specification]] met, each demonstrated
- [ ] Indexing correct on a 5,000-note synthetic corpus
- [ ] Search returns ranked results with stable relevance at 60k notes

### 2. Security

- [ ] Path confinement verified for symlinks, junctions and relative traversal
- [ ] No credentials in logs, verified by scanning a full day of log output
- [ ] Emergency stop verified to halt all tool execution

### 3. Reliability

- [ ] Two consecutive weeks without a P1
- [ ] Crash during indexing leaves the database consistent, tested by killing mid-run
- [ ] Recovery after an unclean shutdown verified

### 4. Performance

- [ ] 50k notes index in under 4 minutes
- [ ] Search p95 under 10 ms at 60k notes
- [ ] Graph interactive at the 1,500-node cap

### 5. Operational

- [ ] [[Deployment Runbook Draft]] rehearsed, including rollback
- [ ] Rollback under 10 minutes, timed
- [ ] On-call rotation confirmed for the two weeks after launch

### 6. Data

- [ ] Backup and restore verified by restoring into a clean environment
- [ ] Retention policy stated and implemented
- [ ] No orphaned edges after a delete, verified by query

### 7. Communication

- [ ] User-facing limitations documented, including the FTS tokeniser limitation
- [ ] Support briefed on the three most likely first-week questions
- [ ] Rollback communication template prepared

### 8. Supply

- [ ] No single-source dependency on the launch path — see [[Supplier Risk Register]]
- [ ] Second fulfilment carrier at 20% of volume before launch day

## The gates that get signed off without evidence

Historically, three:

1. **"Rollback rehearsed"** — signed off after reading the runbook. Now requires a timed,
   logged rehearsal.
2. **"Backup verified"** — signed off because a backup job ran. Now requires a restore test.
3. **"Security reviewed"** — signed off on the strength of a checklist. Now requires the
   junction-point test result attached.

The pattern is the same in all three: the artefact of the process was accepted as evidence of the
outcome. That is exactly the failure in [[Incident Review: Checkout Outage]], where a green
dashboard was accepted as evidence of health.

## Sign-off

Two signatures: engineering lead and operations lead. Either can block; neither can unblock
alone. A blocked gate is escalated, not overridden by the same person who blocked it.

## Related

- [[Project Atlas Delivery Timeline]] — the plan these gates sit at the end of.
- [[Sprint Backlog for Cycle 14]] — where the outstanding items live.
""",
    },
    {
        "id": "JV-TSK-03",
        "folder": "Tasks-and-Planning",
        "slug": "weekly-dependency-map",
        "title": "Weekly Dependency Map",
        "tags": ["planning", "dependencies", "coordination", "weekly"],
        "created": "2025-11-17",
        "summary": "Week of 17 November: four cross-team dependencies drawn as a graph, the one that is already late, and the decision deadline for each.",
        "body": """
## Map

```
[ billing: seat-change API ] ──► [ checkout: post-purchase edits ]
            │
            └──► [ reporting: revenue per account ]

[ infrastructure: junction fix ] ──► [ security gate ] ──► [ launch ]

[ frontend: radiance layout ] ──► [ graph cap ] ──► [ perf gate ]

[ supplier: second carrier ] ──► [ fulfilment capacity ] ──► [ launch ]
```

## Dependency table

| # | From | To | Needed by | Decision deadline | Status |
| --- | --- | --- | --- | --- | --- |
| D1 | Billing API for seat changes | Checkout post-purchase edits | 5 Dec | 21 Nov | **Late** — no estimate |
| D2 | Junction path fix | Security gate | 12 Dec | 28 Nov | On track |
| D3 | Radial layout | Performance gate | 19 Dec | 12 Dec | At risk — prototype only |
| D4 | Second carrier at 20% | Launch supply gate | 30 Jan | 9 Jan | Not started |

## The late one (D1)

Billing has not estimated the seat-change API. It blocks two downstream items and the decision
deadline is 21 November — four days from now.

Escalation path: if no estimate by 21 Nov, checkout ships without post-purchase seat edits and
routes them through support. That is a worse product decision but a bounded one, and it protects
the launch date.

**This is a decision with a date on it, not a request.** Requests without dates are how
dependencies become late silently.

## Notes on the map

- Arrows point from the blocker to the blocked item, not the other way round. The reverse
  convention caused a month of confusion on the previous team.
- D4 is included even though it is six weeks out, because the supplier qualification takes six
  weeks and has not started.
- Nothing in this map is a person's name; ownership lives in
  [[Sprint Backlog for Cycle 14]].

## Review

Mondays, 15 minutes, with all four owning teams present. Any dependency whose decision deadline
has passed is escalated in that meeting, not by email afterwards.

## Related

- [[Project Atlas Delivery Timeline]] — the plan this map derisks.
- [[Quarterly OKRs for Q4]] — the objectives these dependencies serve.
- [[Launch Readiness Checklist]] — the gates downstream of D2 and D4.
""",
    },
    {
        "id": "JV-TSK-04",
        "folder": "Tasks-and-Planning",
        "slug": "month-end-administrative-tasks",
        "title": "Month-End Administrative Tasks",
        "tags": ["admin", "tasks", "monthly", "routine"],
        "created": "2025-11-24",
        "summary": "Recurring month-end list: money, documents, maintenance and renewals, ordered by what breaks if it is skipped rather than by when it is due.",
        "body": """
## Ordered by consequence, not by date

1. **Anything with a late fee** — payment deadlines first
2. **Anything that expires** — insurance, certificates, domains
3. **Anything that fails silently** — backups, smoke alarms, subscription renewals
4. **Anything that only costs time** — filing, receipts, tidying

The ordering matters because a month with a bad week gets the top two done and the bottom two
skipped, which is the correct trade.

## Money

- [ ] Reconcile the card statement against receipts
- [ ] Move the monthly transfer to the repair reserve (240 this month —
      see [[Household Budget Review Q4]])
- [ ] Check for duplicate subscriptions; cap is five active
- [ ] File receipts in the year folder

## Documents and renewals

- [ ] Domain renewal check (expires March)
- [ ] Travel insurance — renew before the January trip in
      [[Travel Plan: Coastline Trip]]
- [ ] Back up the document folder to the offline drive, then verify the copy opens
- [ ] Shred anything older than seven years

## Home maintenance

- [ ] Boiler service booked for March (books out by January)
- [ ] Roof survey quotation filed — 420, budgeted
- [ ] Smoke alarm test, both floors
- [ ] Replace the water filter

## Digital hygiene

- [ ] Rotate the two shared passwords that are on a 90-day cycle
- [ ] Review app permissions granted in the last month
- [ ] Empty the downloads folder
- [ ] Run the disk check on the backup drive

## The silent-failure category

These are the ones I have actually been bitten by:

| Item | Failure mode | Detection |
| --- | --- | --- |
| Backup drive | Mounts but writes fail silently | Open a restored file monthly |
| Subscription renewal | Charges a card that expired | Statement reconciliation |
| Smoke alarm | Battery chirp goes unnoticed in an empty room | Monthly test, not annual |
| Domain | Expiry email lands in spam | Calendar reminder 60 days out |

## Time estimate

About 90 minutes if nothing is broken, which is why it gets skipped. Splitting it across two
Sundays (money + documents, then maintenance + digital) has been more reliable than one long
block.

## Related

- [[Household Budget Review Q4]] — quarterly superset of the money section.
- [[Weekly Planning Ritual]] — the weekly pass that prevents this list from growing.
""",
    },
    {
        "id": "JV-TSK-05",
        "folder": "Tasks-and-Planning",
        "slug": "study-plan-statistics-module",
        "title": "Study Plan: Statistics Module",
        "tags": ["study", "statistics", "plan", "learning"],
        "created": "2025-11-21",
        "summary": "Nine-week study plan for the statistics module: weekly topics, problem counts, the two weeks with no new material, and the fallback if a week is missed.",
        "body": """
## Structure

Nine weeks, four sessions per week of 45 minutes. Two of those weeks introduce no new material —
they exist because the first draft had none and the backlog became unmanageable by week 5.

| Week | Topic | Problems | New material |
| --- | --- | --- | --- |
| 1 | Distributions and when to use them | 12 | Yes |
| 2 | Sampling and study design | 10 | Yes |
| 3 | **Consolidation** — weeks 1–2 | 15 mixed | No |
| 4 | Estimation and confidence intervals | 14 | Yes |
| 5 | Hypothesis testing | 16 | Yes |
| 6 | Errors, power and multiple comparisons | 12 | Yes |
| 7 | **Consolidation** — weeks 4–6 | 18 mixed | No |
| 8 | Regression basics | 14 | Yes |
| 9 | Diagnostics and interpretation | 10 + mock exam | Yes |

## Session shape

1. **10 min** — recall from memory: definitions and validity conditions, no notes.
2. **25 min** — new problems, one at a time, no solution peeking.
3. **10 min** — check answers, write down *why* each error happened.

The last step is the one that pays. Writing "I forgot the denominator" is a note; writing "I
treated the sample proportion as a population parameter" is a fix.

## Recurring review

Every topic returns on the interval ladder in
[[Spaced Repetition Schedule for Statistics]] — 1, 3, 7, 15 and 30 days. Wednesday sessions are
reserved for review only, which is why there are four sessions and not three.

## Question sources

- Course problem sets (weeks 1–9)
- [[Exam Question Bank: Statistics]] for stages 3–5 of the ladder
- One applied problem per week from a real dataset, no toy data

## If a week is missed

Do not attempt to do two weeks in one. Instead:

1. Skip the problem count, keep the recall session.
2. Push the topic to the next consolidation week.
3. Drop the lowest-value topic — in this plan, week 8's regression depth.

The failure mode to avoid is a "catch-up week" that contains three topics and produces no
retention. That happened in the previous attempt and cost four weeks of momentum.

## Progress so far

- Week 1–4 complete, on schedule.
- Week 5 slipped by three days due to work, absorbed by week 6's lighter load.
- Retention at stage 4: 47/61 items passed first attempt (see the ladder note).

## Related

- [[Course Outline: Applied Data Literacy]] — the course this plan was adapted from, with the
  consolidation weeks added.
- [[Exam Question Bank: Statistics]] — the question source.
- [[Sleep Hygiene Protocol]] — the study-week protocol that keeps session quality up.
""",
    },
    {
        "id": "JV-MIX-01",
        "folder": "Mixed-Content",
        "slug": "brainstorm-offline-first-note-capture",
        "title": "Brainstorm: Offline-First Note Capture",
        "tags": ["brainstorm", "offline", "architecture", "ideas"],
        "created": "2025-10-26",
        "summary": "Unfiltered brainstorm on an offline-first capture tool: nine ideas, three that survive scrutiny, and the one question that decides the architecture.",
        "body": """
## The question that decides everything

> **Do capture devices need to agree on ordering, or only on content?**

If only content, then merge is a set union and last-writer-wins per note is enough. If ordering
matters, every device needs causality, and the design gets substantially harder. Everything below
depends on this answer, and I do not have it yet.

## Ideas, unfiltered

1. Append-only log per device, reconciled on connect.
2. CRDT per note, merge by field.
3. Central authority with an offline queue.
4. Plain files plus a sync daemon that resolves conflicts by file version.
5. Capture to a single inbox file, append-only, never edited.
6. Bluetooth proximity sync between my own devices only.
7. Git as the transport, with one branch per device and a rebase step.
8. Email-to-note as a fallback channel.
9. No sync at all: one device, one authoritative store.

## The three that survive

### Idea 5 — append-only inbox

Cheapest possible design. Every capture appends one line to `inbox.md` with a timestamp and a
device tag. Conflicts are impossible because nothing is edited, only appended. Reconciliation is a
sort.

Cost: the inbox grows. Mitigation: a weekly promotion pass — which already exists in
[[Personal Knowledge System Design]].

### Idea 3 — central authority with an offline queue

Simplest mental model, and the queue pattern is well understood. But the queue has to survive a
device being offline for a month, and the failure mode is silent divergence rather than a visible
conflict.

### Idea 9 — no sync

Genuinely tempting. The number of times I have needed a note captured on a different device, in
the last year, is under ten. That is a weak requirement to build a sync layer for.

## The two that fail on inspection

- **Idea 2 (CRDT per note)** — heavy dependency for a problem I may not have. Deferred until
  conflict experience exists, not before.
- **Idea 4 (plain files plus daemon)** — the daemon is the thing that will break, and it will
  break on the machine I am not looking at.

## Rejected outright

- **Idea 7 (git as transport)** — merge conflicts in prose, resolved by rebase, is a support
  burden disguised as elegance.
- **Idea 6 (Bluetooth sync)** — solves the wrong problem: my devices are usually not near each
  other.

## Next step

Prototype idea 5 for two weeks. If the inbox stays under 200 lines and the promotion pass takes
under 15 minutes weekly, stop there. That is a result, not a compromise.

## Related

- [[WebSocket Reconnection Strategy]] — the replay-versus-snapshot trade-off, where the same
  question appears in a live-session context and the answer is different.
- [[Project Atlas Specification]] — the ingestion pipeline the capture tool would feed.
""",
    },
    {
        "id": "JV-MIX-02",
        "folder": "Mixed-Content",
        "slug": "comparative-analysis-note-graph-databases",
        "title": "Comparative Analysis: Note Graph Databases",
        "tags": ["comparison", "database", "graph", "analysis"],
        "created": "2025-11-02",
        "summary": "Side-by-side comparison of SQLite with recursive CTEs, Postgres with recursive queries, and two graph databases for note-graph storage, scored against the actual query shapes.",
        "body": """
## Criteria that matter here

1. Traversal at depth 1–2 (the actual workload, not depth 6).
2. Single-writer local operation.
3. Full-text search in the same store, or a credible adjacency.
4. Backup as one file.
5. Operational cost on a desktop machine.

## Comparison

| | SQLite + CTE | Postgres + CTE | Graph DB (native) | Graph DB (embedded) |
| --- | --- | --- | --- | --- |
| Depth-1 traversal | 0.6 ms | 1.2 ms | 0.4 ms | 0.5 ms |
| Depth-4 traversal | 45 ms | 22 ms | 3 ms | 4 ms |
| FTS in store | Yes (FTS5) | Yes (tsvector) | Weak / external | Weak / external |
| Single file backup | Yes | No | No | Varies |
| Desktop operational cost | None | Server process | Server process | Low |
| Maturity | Very high | Very high | High | Medium |

## Findings

- At the depths this product actually queries, the graph databases' advantage is real but
  irrelevant: 0.4 ms versus 0.6 ms is not a user-visible difference.
- At depth 4 the gap becomes an order of magnitude, and depth 4 is one redesign away from being a
  real requirement. That is why the comparison is recorded rather than discarded.
- The decisive column is not performance at all — it is backup and operational cost. A desktop
  product that requires a server process is a different product.

## What would change the conclusion

- Traversal depth 4+ becoming a primary use case (score would flip).
- Note count above ~300k (SQLite traversal index would need re-measurement).
- Multi-user access (single-writer assumption gone; Postgres becomes the default).

The first of those is the plausible one, and it is why the reversal conditions are written down in
[[Decision Record: Database for Atlas]].

## Method notes

- Depth-1 and depth-4 figures measured on a synthetic 60k-note graph with a realistic degree
  distribution (median 2, hub maximum 4,100).
- FTS excluded from traversal timings; measured separately, because including it produces
  meaningless composites.
- Graph DB figures are from the vendors' own benchmarks *and* a spot check on two of them. The
  spot check agreed within 30%; treat the table as indicative, not authoritative.

## Related

- [[Decision Record: Database for Atlas]] — the decision this analysis informs.
- [[SQLite Index Strategy for Local Notes]] — the schema and indexes behind the SQLite column.
- [[Query Latency Findings]] — the same percentile-not-mean discipline applied to a much larger
  dataset.
""",
    },
    {
        "id": "JV-MIX-03",
        "folder": "Mixed-Content",
        "slug": "reference-sheet-ocean-chemistry-terms",
        "title": "Reference Sheet: Ocean Chemistry Terms",
        "tags": ["reference", "chemistry", "ocean", "glossary"],
        "created": "2025-11-06",
        "summary": "Quick reference for the carbonate chemistry vocabulary: alkalinity, saturation state, aragonite, and the four terms that are routinely confused with each other.",
        "body": """
## Core terms

| Term | Meaning | Common confusion |
| --- | --- | --- |
| Alkalinity | Charge balance of bases that neutralise acid | Not the same as pH, and not a measure of "baseness" |
| pH | Negative log of hydrogen ion activity | Activity, not concentration, strictly |
| pCO₂ | Partial pressure of CO₂ in the water | Distinct from atmospheric pCO₂, though they equilibrate |
| DIC | Dissolved inorganic carbon: CO₂ + HCO₃⁻ + CO₃²⁻ | Not the same as total carbon |
| Saturation state (Ω) | Ion product divided by the solubility product | Not a concentration; it is a ratio |
| Aragonite | A calcium carbonate polymorph | More soluble than calcite |
| Calcite | The other common polymorph | Less soluble; formed by different organisms |

## The four that get confused

### 1. Alkalinity vs pH

Alkalinity is a charge balance; pH is an activity. Adding CO₂ lowers pH and leaves alkalinity
essentially unchanged. Adding a strong base raises both. If you can explain that sentence, you
have the distinction.

### 2. DIC vs total carbon

DIC counts the three dissolved inorganic species. Total carbon also includes particulate and
organic carbon. Measurements labelled "total carbon" in older papers are sometimes DIC and
sometimes not — a genuine source of error when comparing datasets.

### 3. Saturation state vs concentration

Ω > 1 means the mineral is thermodynamically favoured to precipitate; it says nothing about the
rate at which it does. A saturated solution with no nucleation sites stays saturated indefinitely.

### 4. Aragonite vs calcite saturation

Reported Ω is meaningless without the polymorph. Aragonite saturation is lower at the same
conditions. Papers that say "saturation state" without qualification are usually reporting
calcite, which flatters the result for aragonite-forming organisms.

## Useful approximations

- A 0.1 unit drop in pH corresponds to roughly a 30% increase in hydrogen ion activity.
- Doubling atmospheric CO₂ lowers surface ocean pH by about 0.3 units at equilibrium.
- Aragonite saturation below 1 means shells made of aragonite dissolve, all else equal.

## Measurement caveats

- pH measured spectrophotometrically and pH measured with a glass electrode differ in systematic
  ways; do not mix series without a correction.
- Alkalinity is conservative under evaporation and CO₂ exchange, which makes it the more stable
  variable for long time series. This is why it is often the reported quantity.

## Related

- [[Ocean Acidification Mechanisms]] — the narrative explanation these terms support.
- [[Plate Tectonics of the Kestrel Rift]] — where lacustrine carbonate horizons raised a
  terminology question I needed this sheet to answer.
""",
    },
    {
        "id": "JV-MIX-04",
        "folder": "Mixed-Content",
        "slug": "contradiction-log-budgets-and-depth-estimates",
        "title": "Contradiction Log: Budgets and Depth Estimates",
        "tags": ["contradiction", "log", "verification", "atlas", "kestrel"],
        "created": "2025-11-18",
        "summary": "Two open contradictions recorded side by side — the Atlas budget (42,000 vs 48,000 credits) and the Kestrel sediment depth (2.4 vs 3.1 km) — with owners, evidence status and resolution rules.",
        "body": """
## Purpose

When two internal notes disagree, the disagreement is recorded rather than quietly resolved by
whichever note was edited last. This log exists so that JARVIS, or a colleague, or future me, can
see that a conflict is known and owned.

## Open contradictions

### C1 — Atlas budget: 42,000 vs 48,000 credits

| | Figure A | Figure B |
| --- | --- | --- |
| Value | **42,000** | **48,000** |
| Source note | [[Project Atlas Specification]] | [[Stakeholder Sync: Atlas Kickoff]] |
| Basis | Written approval at project start | Stated verbally in a meeting, "approved in principle" |
| Document trail | Exists | None produced |
| Recorded | 8 Oct | 7 Oct |

**Status: unresolved.** Nov 18 update — the document trail was requested on 14 Oct and has not
materialised. Two later documents have adopted the 42,000 figure
([[Quarterly OKRs for Q4]], [[Project Atlas Risk Register]]), which is document-trail momentum,
not evidence.

**Resolution rule:** the figure with a document wins. If neither produces one by 30 Nov, the
lower figure governs, because it is the one the plan was built against.

**Impact if 42,000 is wrong:** the worker-pool contingency disappears; risk R3 becomes an active
budget overrun rather than a variance.

### C2 — Kestrel sediment depth at site K-7: 2.4 km vs 3.1 km

| | Estimate A | Estimate B |
| --- | --- | --- |
| Value | **2.4 km** | **3.1 km** |
| Source note | [[Plate Tectonics of the Kestrel Rift]] | [[Field Notes: Kestrel Rift Survey]] |
| Method | Reflection survey + regional velocity model + gravity | Refraction line, 240 m, 12 geophones |
| Stated uncertainty | ±0.2 km | ±0.35 km |
| Sensitivity | Depends on velocity model | Insensitive to shallow velocity, except evaporite |

**Status: unresolved, resolution plan active.** Three candidate explanations are listed in the
tectonics note; the walkaway VSP is the decisive test.

**Resolution rule:** do not average. Neither estimate is discarded until a measurement
distinguishes them. A 29% disagreement outside stated uncertainties is a finding, not noise —
the same rule applied to instrument calibration in
[[Research Method: Detector Calibration]].

## Resolved contradictions

| # | Subject | Resolution | Date |
| --- | --- | --- | --- |
| R1 | Index ceiling: 50k vs 25k notes | 50k, with a per-root cap; the 25k figure was an early draft | 12 Oct |
| R2 | Launch month: December vs February | February; December was a wish, not a plan | 20 Oct |

## Related — designed to test detection

These pairs are similar enough on the surface that a retrieval system should distinguish them. If
a system reports them as the same note, that is a defect worth knowing about:

- [[Project Atlas Specification]] vs [[Project Atlas Risk Register]] — same project, different
  artefact types.
- [[Postgres Index Strategy for Audit Tables]] vs [[SQLite Index Strategy for Local Notes]] —
  opposite conclusions, both correct, because the constraints differ.
- [[Decision Record: Database for Atlas]] vs [[Pricing Decision for Orbit Tier]] — both decision
  records, unrelated subject matter.

## Related

- [[Weekly Dependency Map]] — C1 is the escalation path for the budget decision.
- [[Quarterly OKRs for Q4]] — assumes 42,000.
""",
    },
    {
        "id": "JV-MIX-05",
        "folder": "Mixed-Content",
        "slug": "glossary-agent-orchestration-terms",
        "title": "Glossary: Agent Orchestration Terms",
        "tags": ["glossary", "agents", "orchestration", "reference"],
        "created": "2025-11-22",
        "summary": "Working definitions for delegation, budgets, provenance and observability in a multi-agent system, written to make the difference between real and simulated agent activity unambiguous.",
        "body": """
## Why a glossary

Two people in a design discussion were using "agent" to mean three different things: a language
model call, a persistent worker, and a role description. Every subsequent sentence was confused.
Definitions first, architecture second.

## Terms

### Agent

A bounded unit of work that (a) has an objective, (b) may call tools, (c) produces a report, and
(d) has a budget. A role description is not an agent. A prompt is not an agent. If it cannot
fail, exhaust a budget or report, it is a function.

### Orchestrator

The component that decides which agents run, in what order, and with what budget. In this system
the orchestrator is a single model, not a swarm of peers — see [[Project Atlas Specification]] for
the single-writer principle applied to state.

### Delegation

An agent creating a sub-agent with a narrower objective and a slice of its own budget. Delegation
must be bounded by depth, fan-out and total spend; unbounded delegation is a fork bomb with extra
steps.

### Fan-out limit

The maximum number of direct sub-agents a parent may create. A limit of 100 is generous; the
point is that a *limit exists*, not its value.

### Depth limit

How many levels of delegation are permitted. Depth 1 (orchestrator → specialist) is usually
enough. Depth 3+ is a sign the objectives were not decomposed properly at the top.

### Budget

A hard ceiling on tokens, tool calls, wall-clock time or money for one agent, enforced by the
orchestrator, not by the agent's good intentions. An agent that can exceed its budget does not
have one.

### Provenance

A record of how a fact, node or edge came to exist: which agent, which source, which tool, at
what time. Without provenance, a knowledge graph cannot distinguish an extracted fact from an
invented one.

### Validation

A separate step that checks an agent's output against its objective before the output is allowed
to change state. Validation that is performed by the same step that produced the output is not
validation.

### Observability

The property that every claim of progress corresponds to an event that actually occurred. The
inverse — a progress indicator driven by a timer — is not observability, it is decoration.

### Simulated agent

An agent whose output is generated without calling a model or a tool. Forbidden in this system.
Reason: a simulated agent produces plausible text indistinguishable from a real one, so it
corrupts every downstream measurement that relies on it.

## Anti-patterns named so they can be refused

| Anti-pattern | Symptom | Refusal |
| --- | --- | --- |
| Agent theatre | Dashboard shows agents "thinking" with no model calls | Require an event per step |
| Fake percentage | Progress bar advancing on a timer | Indeterminate or real counter |
| Unbounded fan-out | 400 sub-agents for a 3-note task | Explicit fan-out limit |
| Silent truncation | Budget exceeded, output quietly shortened | Report exhaustion as a result |
| Role cosplay | "Sales Agent", "HR Agent" as fixed roles | Roles created per request |

## Related

- [[Project Atlas Specification]] — the system these terms describe.
- [[Decision Record: Database for Atlas]] — provenance as a storage requirement.
- [[Design Review: Galaxy Panel]] — where the no-fake-progress rule was adopted.
- [[Personal Knowledge System Design]] — the single-user version of the same provenance idea.
""",
    },
]


if __name__ == "__main__":
    written, problems = emit(NOTES, ROOT)
    print(f"batch 5: wrote {written} note(s)")
    for problem in problems:
        print("  !", problem)
