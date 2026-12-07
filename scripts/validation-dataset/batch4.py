#!/usr/bin/env python3
"""Dataset batch 4 — Research (5) + Meeting-Notes (5)."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from emit import emit  # noqa: E402

ROOT = sys.argv[1] if len(sys.argv) > 1 else "data/workspace/JARVIS-Validation-Dataset"

NOTES = [
    {
        "id": "JV-RSR-01",
        "folder": "Research",
        "slug": "literature-review-gene-editing-safety",
        "title": "Literature Review: Gene Editing Safety",
        "tags": ["research", "literature", "genetics", "safety", "review"],
        "created": "2025-10-12",
        "summary": "Structured review of 24 fictional and composite sources on editing fidelity, grouped by detection method, with the methodological gaps that make cross-study comparison unreliable.",
        "body": """
## Review question

What do published studies actually establish about off-target editing rates, and how much of the
apparent disagreement between them is methodological rather than biological?

## Inclusion criteria

- Primary experimental work, not reviews.
- Reports an off-target detection method explicitly.
- States cell type and delivery method.
- Published within the last six years.

24 sources met the criteria. Six were excluded for reporting "off-target rate" without naming a
method.

## Grouping by detection method

| Method group | Sources | Reported range | Comment |
| --- | --- | --- | --- |
| In-silico prediction only | 9 | 0–3 sites per guide | Measures predicted sites, not observed edits |
| GUIDE-seq family | 7 | 1–12 sites per guide | Detects breaks, misses non-cutting binding |
| Whole-genome sequencing | 5 | 0–0.4% variant frequency | Coverage-dependent, blind to large events |
| Long-read structural variant | 3 | 2–17 large deletions | Smallest group, largest effect sizes |

## The pattern that matters

The three studies reporting the highest rates all used long-read structural variant calling.
The nine reporting the lowest all used prediction only. **The apparent three-orders-of-magnitude
spread between studies is almost entirely explained by method choice**, not by differences in
enzyme or cell type.

That is the central finding of this review, and it is uncomfortable: it means the field's
aggregate "off-target rate" is not a quantity.

## Secondary findings

1. **Delivery duration dominates.** Ribonucleoprotein delivery consistently shows lower
   off-target activity than plasmid delivery, across every method group. Effect size similar to
   switching enzyme variant.
2. **Base editors and prime editors shift the error profile** rather than shrinking it: fewer
   double-strand breaks, more bystander edits.
3. **Reporting of repair outcomes is inconsistent.** Only 6 of 24 sources report large deletions,
   and 4 of those 6 report them as a limitation rather than a result.

## Gaps

- No head-to-head study using identical cells, delivery and both unbiased detection methods.
- Long-term consequences of large deletions essentially unstudied.
- Chromatin accessibility is invoked as an explanation far more often than it is measured.

## Confidence

High confidence in the methodological observation (it is arithmetic on the source table).
Low confidence in any absolute rate, for the reasons above.

## Related

- [[CRISPR Off-Target Effects: A Summary]] — the condensed version of this review.
- [[Query Latency Findings]] — a different field, the same methodological lesson about
  aggregate numbers hiding distributions.
- [[Comparative Analysis: Note Graph Databases]] — an earlier comparison exercise using the
  same inclusion/exclusion discipline.
""",
    },
    {
        "id": "JV-RSR-02",
        "folder": "Research",
        "slug": "hypothesis-light-timing-and-alertness",
        "title": "Hypothesis: Light Timing and Alertness",
        "tags": ["research", "hypothesis", "sleep", "experiment", "design"],
        "created": "2025-10-23",
        "summary": "A falsifiable single-subject hypothesis about morning light timing and afternoon alertness, with the measurement plan, the confounders and what result would kill it.",
        "body": """
## Hypothesis

**H1:** Ten minutes of outdoor light within 60 minutes of waking increases subjective afternoon
alertness (measured at 15:00) compared with no outdoor light before noon, holding caffeine and
sleep duration constant.

Stated in the falsifiable direction: alertness is higher on light days than on dark days by a
margin larger than the day-to-day noise.

## Why single-subject

Practicality, not preference. A controlled trial needs a cohort and a light-controlled
environment; I have neither. A single-subject alternating design can still detect a large effect,
and it is honest about its scope: **this tests whether the effect exists for me, not whether it
exists in general.**

## Design

| Element | Choice |
| --- | --- |
| Days | 28, alternating: light day / dark day |
| Randomisation | Coin flip each morning, recorded before the intervention |
| Measurement | Alertness 1–7 at 15:00, plus a 3-minute reaction-time task |
| Held constant | Caffeine before noon, wake time, sleep duration |
| Analysis | Difference in means with a permutation test; also compare medians |

Alternating rather than blocked, because blocking confounds with weather and week structure.

## Confounders I cannot control

1. **Weather.** A dark day may be dark because it is raining, and rain affects mood.
2. **Meeting load.** Afternoon alertness drops on heavy-meeting days, which I do not control.
3. **Season drift.** 28 days in late autumn means daylight is changing throughout.

Mitigation for 1 and 2: record both, and report the analysis with and without high-meeting days.

## What would falsify it

- Mean difference below 0.3 points on the 7-point scale, with the permutation test p > 0.1.
- Effect present at 15:00 but absent on the reaction-time task in the same direction.
- Effect explained entirely by the sleep-duration covariate.

## What would support it

- Difference of 0.8 points or more, consistent in sign across at least 10 of 14 pairs.
- Reaction time faster by 25 ms or more in the same direction.

## Known limitation to state up front

Expectation effects. A subjective scale, self-administered, on an unblinded intervention, will
drift toward the hypothesis. The reaction-time task is the mitigation, which is why it is not
optional.

## Background

Mechanism and evidence base: [[Circadian Rhythm and Light Exposure]].
Practical application during study weeks: [[Sleep Hygiene Protocol]].

## Status

Designed, not run. Starting after the current study block, per
[[Study Plan: Statistics Module]] — no new experiments mid-block.
""",
    },
    {
        "id": "JV-RSR-03",
        "folder": "Research",
        "slug": "research-method-detector-calibration",
        "title": "Research Method: Detector Calibration",
        "tags": ["research", "method", "calibration", "physics", "instrumentation"],
        "created": "2025-10-29",
        "summary": "How nanosecond timing offsets are established in a large sensor array: three independent calibration sources, the residual disagreement between them, and the rule for resolving it.",
        "body": """
## Why calibration is the measurement

In a timing-based detector, the interesting quantity is routinely smaller than the instrument's
drift. A 5 ns timing offset across a 100 m baseline corresponds to roughly 1.5 m of position
error, which is comparable to the reconstruction resolution. Calibration is not a preliminary; it
is the measurement.

## Three independent sources

### 1. Controlled light flashers

LED flashers at known positions emit calibrated pulses. Gives the relative timing between
neighbouring sensors, and a coarse absolute reference. Limitation: the pulse shape depends on
temperature, which drifts overnight.

### 2. Throughgoing muon bundles

Cosmic muons cross the array at known angles with a well-understood light yield. Gives absolute
timing over baselines longer than the flasher spacing. Limitation: the rate is low at depth, so
accumulating statistics takes weeks.

### 3. Known-geometry reference tracks

Events whose geometry is fixed by the detector's own structure — for example, tracks passing
through a calibration column. Gives a closure test on the other two.

## Procedure

1. **Charge calibration first.** Timing means nothing if the amplitude response is wrong; the
   time-walk correction depends on amplitude.
2. **Relative timing within a string**, using flashers. Target residual under 1 ns.
3. **Absolute timing across strings**, using muons. Target under 2 ns.
4. **Closure test** with reference tracks. If the closure fails by more than 3 ns, one of the
   previous steps is wrong.

## Residual disagreement, and what it means

| Pair | Residual | Interpretation |
| --- | --- | --- |
| Flasher vs muon, summer | 1.2 ns | Within tolerance |
| Flasher vs muon, winter | 3.4 ns | Temperature-dependent pulse shape, unresolved |
| Muon vs reference tracks | 1.9 ns | Within tolerance |

The winter discrepancy is the honest open issue in this method. Two candidate causes — cable
propagation delay drifting with temperature, or the flasher LED's own pulse shape changing — are
not yet distinguishable with existing data.

## Rule for resolution

When two calibration sources disagree beyond tolerance, neither is averaged into the other.
The disagreement is recorded, the affected data period is flagged, and the analysis is reported
with and without it. Averaging a systematic into a central value is how a systematic becomes
invisible.

This is the same rule applied to the Kestrel depth estimate in
[[Contradiction Log: Budgets and Depth Estimates]], where two methods disagree by 29% and the
disagreement is treated as a finding rather than noise.

## Related

- [[Neutrino Detection at Ice Volume Scales]] — the detector this procedure calibrates.
- [[Plate Tectonics of the Kestrel Rift]] — reinterpretation of an instrument disagreement.
""",
    },
    {
        "id": "JV-RSR-04",
        "folder": "Research",
        "slug": "field-notes-kestrel-rift-survey",
        "title": "Field Notes: Kestrel Rift Survey",
        "tags": ["fieldwork", "geology", "kestrel", "measurement", "notes"],
        "created": "2025-11-05",
        "summary": "Nine days of fieldwork at the Kestrel Rift, including the refraction result of 3.1 km at K-7 that conflicts with the basin model's 2.4 km and is not yet explained.",
        "body": """
## Logistics

Nine days, four sites, two-person team. Base camp at the northern access road. Weather: two days
lost to wind, one to equipment failure (refraction cable, replaced from the southern depot).

## Site log

### K-5 — eastern margin

Exposed fault plane, slickensides consistent with dip-slip plus a minor strike component.
Orientation recorded with a compass clinometer: strike 021°, dip 62° east-southeast. Consistent
with the regional extension direction in [[Plate Tectonics of the Kestrel Rift]].

### K-6 — axial lake margin

Lacustrine muds, thinly laminated, undisturbed to 1.8 m depth in the trenched section. Two
carbonate horizons sampled. Nothing surprising.

### K-7 — the problem site

Refraction line, 240 m, 12 geophones at 20 m spacing. Result: **sediment thickness 3.1 km**,
with a two-layer velocity model above the refractor (1.9 km/s then 3.4 km/s).

The basin model predicts 2.4 km at this site, from reflection data plus a regional velocity model.

### K-9 — southern termination

Coarse clastics, angular unconformity with the pre-rift sequence. Good exposure, no measurement
conflict.

## The K-7 discrepancy

| Quantity | Reflection + regional model | This refraction line |
| --- | --- | --- |
| Sediment thickness | 2.4 km | 3.1 km |
| Stated uncertainty | ±0.2 km | ±0.35 km |
| Agreement | **No** — 29% apart | |

My reading of the evidence:

- The refraction estimate is relatively insensitive to the shallow velocity model, which is its
  main strength here.
- But a shallow high-velocity evaporite, if present, would inflate it. The pre-rift sequence in
  the model does include evaporites.
- The reflection survey cannot image through evaporite, so it could genuinely be missing fill.

**I do not think the discrepancy should be resolved by splitting the difference.** 2.75 km would
be a number with no evidence behind it.

## Sample log

| Sample | Site | Depth | Material |
| --- | --- | --- | --- |
| KR-01 | K-5 | surface | Fault gouge |
| KR-02 | K-6 | 1.2 m | Lacustrine mud |
| KR-03 | K-6 | 1.8 m | Carbonate horizon |
| KR-04 | K-9 | surface | Coarse sandstone |
| KR-05 | K-7 | surface | Weathered basement fragment |

## Actions

- [ ] Request reprocessing of the reflection line with the evaporite layer explicit
- [ ] Walkaway VSP at K-7 to measure velocity directly
- [ ] Update the contradiction log with the resolution owner
- [ ] Digitise the K-5 orientation data into the structural database

## Related

- [[Plate Tectonics of the Kestrel Rift]] — the model this contradicts.
- [[Contradiction Log: Budgets and Depth Estimates]] — where the open discrepancy is tracked.
- [[Research Method: Detector Calibration]] — the disagreement-is-a-finding rule, applied here.
- [[Ocean Acidification Mechanisms]] — the carbonate horizons sampled at K-6 prompted this
  cross-read; the chemistry of lacustrine carbonates is a different regime and I needed the
  vocabulary.
""",
    },
    {
        "id": "JV-RSR-05",
        "folder": "Research",
        "slug": "query-latency-findings",
        "title": "Query Latency Findings",
        "tags": ["performance", "measurement", "database", "findings"],
        "created": "2025-11-10",
        "summary": "Measurement run supporting the audit index redesign: percentile distributions rather than averages, the load generator, and the two queries whose cost was hidden by the mean.",
        "body": """
## What was measured

Six read patterns against a 40M-row audit table, on a warm cache, with a load generator that
replayed one week of production query shapes (1,000 rpm, 12 concurrent sessions).

## Method

- 10-minute runs per configuration, three repetitions, median of medians.
- Reported as p50 / p95 / p99, never as a mean. The mean was 40% below p95 in every run, which
  is exactly why the earlier "average latency is fine" report was wrong.
- Cache state recorded (warm after a full scan), because a cold run triples every figure.

## Results, before indexing

| Query | p50 | p95 | p99 | Mean |
| --- | --- | --- | --- | --- |
| Actor timeline | 780 ms | 2,840 ms | 4,100 ms | 1,150 ms |
| Target range | 910 ms | 3,120 ms | 5,600 ms | 1,340 ms |
| Per-day action count | 2,100 ms | 6,700 ms | 9,200 ms | 3,050 ms |
| Detail text search | 4,400 ms | 11,000 ms | 14,200 ms | 5,900 ms |
| Export slice | 220 ms | 640 ms | 890 ms | 310 ms |
| Single row by id | 0.4 ms | 0.9 ms | 1.4 ms | 0.5 ms |

## Results, after indexing

| Query | p50 | p95 | p99 | Change at p95 |
| --- | --- | --- | --- | --- |
| Actor timeline | 1.2 ms | 4 ms | 9 ms | 710× |
| Target range | 3 ms | 11 ms | 22 ms | 284× |
| Per-day action count | 60 ms | 210 ms | 340 ms | 32× |
| Detail text search | 3,900 ms | 9,800 ms | 13,100 ms | ~unchanged |

The last row is the important one: text search barely moved, because the GIN index was dropped.
That was the correct call — see [[Postgres Index Strategy for Audit Tables]] — but the honest
report is that one workload got no faster and is instead served by a nightly digest.

## What the distribution revealed

Two queries looked acceptable in the mean and were terrible at p99:

1. **Per-day action count** — mean 3,050 ms hid a p99 of 9,200 ms, driven by queries that
   straddled a month boundary.
2. **Target range** — a small number of target ids appear in hundreds of thousands of rows
   (bulk-import artefacts), and those queries dominated the tail.

Neither was visible in an average. Both were obvious in a percentile table within one run.

## Artefacts and caveats

- The load generator's concurrency (12) is below production peak (~40), so absolute figures
  understate production latency.
- Warm cache throughout; production runs cold on first access after a deploy.
- Bulk-import artefact rows were left in deliberately. Removing them would have flattered the
  results and hidden the real tail.

## Reproducing

Generator, schema and the exact query set are described in the appendix of the measurement
record; the design conclusions are in [[Postgres Index Strategy for Audit Tables]] and the
alternative approach for a small local store is in
[[Comparative Analysis: Note Graph Databases]].

## Related

- [[Postgres Index Strategy for Audit Tables]] — the decision these numbers support.
- [[Project Atlas Delivery Timeline]] — Atlas search targets are set relative to these figures.
""",
    },
    {
        "id": "JV-MTG-01",
        "folder": "Meeting-Notes",
        "slug": "standup-notes-for-12-november",
        "title": "Standup Notes for 12 November",
        "tags": ["meeting", "standup", "sprint", "notes"],
        "created": "2025-11-12",
        "summary": "Twelve-minute standup: worker pool blocked on a flaky test, edge provenance format frozen, one dependency escalated to the billing team.",
        "body": """
## Attendance

Five of six. Apologies: frontend (dentist), represented by written update below.

## Yesterday

- **Engineering** — worker pool now stable at 3 concurrent workers for 40 minutes; a fourth
  worker exposes a race in the queue teardown. Reproduced twice out of five runs.
- **Infrastructure** — path confinement tests written and passing for symlinks; junction points
  on Windows still untested.
- **Frontend** — graph panel renders 1,200 nodes at 42 fps; degrades to 22 fps at 2,000.

## Today

- Engineering: isolate the teardown race; time-box to one day.
- Infrastructure: Windows junction test, then the case-insensitive path normalisation.
- Frontend: node-cap behaviour and a clustering spike.

## Blockers

1. **Flaky teardown test** — believed to be a missing join on the worker handles. Time-boxed to
   one day; if unresolved, ship with 3 workers and a documented ceiling. This is the R2 risk in
   [[Project Atlas Risk Register]] materialising.
2. **Billing team dependency** — post-purchase seat changes need a billing API change, and we
   have no estimate. Escalated to the programme sync.

## Decisions taken in the standup

- **Edge provenance format frozen as of today.** No changes without a full re-index. Recorded
  because cycle 5 depends on it — see [[Project Atlas Delivery Timeline]].
- **Node cap at 1,500 rendered nodes** for the first release, clustering deferred.

## Written update — frontend

> Graph panel: interaction at 1,200 nodes is acceptable. Beyond 2,000 the hit-testing cost is
> the problem, not rendering. Proposal: cap the rendered set and make search the primary
> navigation. Please confirm before I build clustering.

Action: engineering to confirm the cap by end of day. This ties into
[[Design Review: Galaxy Panel]] where the rendering approach was chosen.

## Follow-ups

- [ ] Engineering: teardown race isolated or time-box expires — 13 Nov
- [ ] Infrastructure: junction test — 13 Nov
- [ ] Project lead: billing estimate requested in writing — 14 Nov
- [ ] Sprint board updated with the cap decision — today, per
      [[Sprint Backlog for Cycle 14]]
""",
    },
    {
        "id": "JV-MTG-02",
        "folder": "Meeting-Notes",
        "slug": "design-review-galaxy-panel",
        "title": "Design Review: Galaxy Panel",
        "tags": ["meeting", "design", "review", "galaxy", "frontend"],
        "created": "2025-11-14",
        "summary": "Design review that rejected a force-directed layout for the first release, chose a deterministic radial layout with capped node count, and banned timer-driven progress indicators.",
        "body": """
## Purpose

Review the graph panel design against the Atlas specification's requirement that the galaxy
renders only persisted nodes with real provenance.

## What was presented

Three options:

1. **Force-directed simulation** — attractive, organic, physically plausible.
2. **Deterministic radial layout** — hubs at the centre, neighbours on rings by category.
3. **Layered DAG** — good for flows, poor for a knowledge graph with cycles.

A live prototype of option 1 was demonstrated.

## Findings

### Option 1 rejected for the first release

- Layout is non-deterministic: the same graph looks different on every load, which makes
  visual comparison across sessions meaningless.
- Simulation cost grows with edges; at 2,000 nodes the prototype spent 60% of frame time in the
  simulation.
- Nodes drift for several seconds after load, which reads as "still loading" even when it is not.

### Option 2 accepted

- Deterministic: the same graph renders identically every time.
- Ring-by-category makes the category hubs legible without labels.
- Cost is linear in nodes, and the cap at 1,500 nodes keeps frame time under 8 ms.

### Option 3 rejected

Cycles are a normal feature of a knowledge graph. Flattening them into layers is a lie about the
data's structure.

## The progress-indicator decision

A proposal to animate the indexing progress bar on a timer was rejected outright.

> **Rule:** progress must be derived from a counter that reflects real work. If the counter is
> unavailable, show an indeterminate state — not a fake percentage.

This is risk R10 in [[Project Atlas Risk Register]] and the direct lesson of
[[Incident Review: Checkout Outage]], where a dashboard reported healthy while requests failed.

## Actions

- [ ] Frontend: replace the simulation with the radial layout — one cycle
- [ ] Frontend: hard cap at 1,500 nodes with a visible "showing 1,500 of N" notice
- [ ] Engineering: expose an indexing counter in the status API — needed for real progress
- [ ] Design: ring spacing at three category counts (4, 10, 18)

## Unresolved

Should edges be coloured by provenance origin, or weighted by confidence? No decision; the
review ran out of time. Proposal for next review: colour by origin, thickness by confidence.

## Related

- [[Project Atlas Specification]] — the requirement this design serves.
- [[Standup Notes for 12 November]] — where the cap was first agreed.
- [[WebSocket Reconnection Strategy]] — why the panel must tolerate a snapshot rather than a
  full event replay on reconnect.
""",
    },
    {
        "id": "JV-MTG-03",
        "folder": "Meeting-Notes",
        "slug": "incident-review-checkout-outage",
        "title": "Incident Review: Checkout Outage",
        "tags": ["incident", "postmortem", "checkout", "reliability"],
        "created": "2025-11-16",
        "summary": "Blameless review of a 47-minute checkout outage: retry storm after a partial dependency failure, why the dashboard stayed green, and the five corrective actions with owners.",
        "body": """
## Summary

Checkout returned errors for 47 minutes on 15 November, 14:03–14:50. 1,840 sessions affected,
approximately 210 abandoned purchases. No data loss.

## Timeline (all times local)

| Time | Event |
| --- | --- |
| 13:58 | Payment provider begins degraded responses (30% timeouts) |
| 14:03 | Checkout error rate crosses 5% |
| 14:06 | Client retries begin, 3 attempts, no jitter |
| 14:09 | Error rate reaches 62%; provider now rate-limiting us |
| 14:12 | On-call alerted — first alert, four minutes after threshold |
| 14:18 | Dashboard still reports healthy |
| 14:22 | Manual log inspection reveals the retry storm |
| 14:31 | Retry policy disabled by config flag (no deploy) |
| 14:50 | Error rate back under 1% |

## Root cause

A partial dependency failure met a client retry policy with no jitter and no circuit breaker.
Three retries per session, multiplied across all sessions, tripled load on a provider already in
trouble and triggered its rate limiter.

**The retry policy turned a degradation into an outage.** This is the same failure shape noted
in [[WebSocket Reconnection Strategy]]: retries without jitter do not improve reliability, they
synchronise failure.

## Why the dashboard stayed green

The health check asserted "the checkout service is up", which was true — it was returning HTTP 500
promptly. The dashboard measured liveness, not correctness. Two people looked at a green
dashboard during an active outage.

> **Corrective principle:** a health check that cannot fail when the product is failing is not a
> health check.

This is the origin of risk R10 in [[Project Atlas Risk Register]] and the reason
[[Design Review: Galaxy Panel]] bans timer-driven progress.

## Corrective actions

| # | Action | Owner | Due | Status |
| --- | --- | --- | --- | --- |
| 1 | Add full jitter to all client retries | engineering | 22 Nov | Done |
| 2 | Circuit breaker on the payment dependency | engineering | 29 Nov | In progress |
| 3 | Health check asserts successful purchase path, not liveness | infrastructure | 22 Nov | Done |
| 4 | Alert on error-rate slope, not absolute threshold | infrastructure | 6 Dec | Open |
| 5 | Incident review within 48 hours, standing rule | project lead | — | Adopted |

## What went well

- The config flag allowed mitigation without a deploy.
- The on-call engineer ignored the dashboard and read logs — the only reason detection took
  4 minutes rather than 30.
- No data corruption, because checkout writes were already idempotent.

## What we are not doing

- Post-hoc root-cause theatre about "provider reliability". The provider degraded; our retry
  policy is what we control.
- A 100% uptime objective. It would not have changed any decision in this timeline.

## Related

- [[Decision Record: Orbit Checkout Flow]] — the redesign in the same flow, delayed by this.
- [[Deployment Runbook Draft]] — the verification window added after this review.
- [[Project Atlas Risk Register]] — R10 exists because of this incident.
""",
    },
    {
        "id": "JV-MTG-04",
        "folder": "Meeting-Notes",
        "slug": "stakeholder-sync-atlas-kickoff",
        "title": "Stakeholder Sync: Atlas Kickoff",
        "tags": ["meeting", "stakeholders", "atlas", "budget"],
        "created": "2025-10-07",
        "summary": "Kickoff sync with three stakeholders: scope agreed, launch criteria agreed, and a budget figure of 48,000 credits stated verbally that does not match the written specification's 42,000.",
        "body": """
## Attendance

Project lead, engineering lead, three stakeholders (operations, finance, product).

## Agenda

1. Scope of the first release
2. Budget and approval path
3. Launch criteria
4. Reporting cadence

## 1. Scope — agreed

Ingestion, edge extraction with provenance, search, and a graph view. Explicitly out of scope:
multi-user access, sync, mobile. Stakeholders asked twice about cloud sync and accepted the
answer once it was framed as "a separate product, not a later phase".

## 2. Budget — **not** agreed

Finance stated a figure of **48,000 credits** for the project, described as "approved in
principle".

The written specification carries **42,000 credits**, approved at project start — see
[[Project Atlas Specification]].

Nobody in the meeting could point to a document with either number in it. The project lead
committed to reconciling before the next sync. The 6,000 credit difference is material: it is
the entire worker-pool contingency.

**This is recorded as an open conflict**, not as a resolved figure. It is tracked in
[[Contradiction Log: Budgets and Depth Estimates]] and appears as risk R3 in
[[Project Atlas Risk Register]].

## 3. Launch criteria — agreed

- All acceptance criteria in the specification met
- Two consecutive weeks without a P1
- Rollback under 10 minutes, rehearsed
- Indexing correct on a synthetic 5,000-note corpus

Fuller gate list in [[Launch Readiness Checklist]].

## 4. Reporting — agreed

Bi-weekly written update, numbers first, three paragraphs maximum. No slide decks. If a number
moved, say why; if nothing moved, say that.

## Actions

| # | Action | Owner | Due |
| --- | --- | --- | --- |
| 1 | Produce the document trail for both budget figures | project lead | 14 Oct |
| 2 | Confirm launch gate list with operations | engineering lead | 14 Oct |
| 3 | Publish the reporting template | project lead | 9 Oct |

## Side note

Operations asked whether the galaxy view would show "how confident" a connection is. It will:
edge confidence is part of the provenance model, though the first release renders origin rather
than confidence — see [[Design Review: Galaxy Panel]].
""",
    },
    {
        "id": "JV-MTG-05",
        "folder": "Meeting-Notes",
        "slug": "one-to-one-notes-for-19-november",
        "title": "One-to-One Notes for 19 November",
        "tags": ["meeting", "one-to-one", "development", "feedback"],
        "created": "2025-11-19",
        "summary": "Forty-minute one-to-one: workload in cycle 3, the case for a dedicated learning half-day, and two concrete pieces of feedback with examples.",
        "body": """
## Context

Regular fortnightly one-to-one, 40 minutes, agenda set by the report, not the manager.

## Workload in cycle 3

Worker pool is behind and the teardown race is unresolved. The honest read from the report:
the task was scoped as three days and is now in its second cycle, and the time-box is the thing
that keeps it from becoming open-ended.

Agreed: the box holds. If the race is not isolated by Friday, ship with 3 workers and move the
scaling work to its own project. That matches the cut list in
[[Project Atlas Delivery Timeline]] and R2 in [[Project Atlas Risk Register]].

## Learning and development

Request: a standing half-day per fortnight for technical learning, protected on the calendar.

This came out of the six-week Rust log — [[Learning Log: Six Weeks of Rust]] — where progress
happened almost entirely in long uninterrupted blocks, and stalled in weeks where meetings
fragmented the day.

Agreed in principle. Trial for two cycles, then review whether velocity changed. Honest caveat
stated in the meeting: if velocity drops and nothing ships, the trial ends.

## Feedback given

### 1. Written updates are excellent

Specifically: the standup written update on 12 November ([[Standup Notes for 12 November]]) --
short, numeric, and it named the blocker instead of softening it. Wanted: the same style in
project updates, which currently lead with narrative.

### 2. Time-boxes are being honoured, but not announced

The time-box on the teardown race was set in the standup and then not mentioned again for two
days. When a time-box expires, say so out loud — an expired box that nobody notices is not a
box. Concrete ask: state the decision at expiry, even if the decision is "extend once".

## Feedback received

- More context on *why* the provenance format was frozen would have helped; the decision was
  communicated as a constraint, not as a reason. Fair — the reason (cycle 5 depends on the
  format) is in the delivery timeline but was never said in the standup.
- Requests for infrastructure work go through a queue with no visible priority. Valid; being
  fixed by publishing the queue weekly via [[Sprint Backlog for Cycle 14]].

## Actions

- [ ] Manager: confirm the learning half-day with the programme lead — 21 Nov
- [ ] Report: announce time-box expiry in the standup, starting immediately
- [ ] Manager: publish infrastructure queue priorities weekly

## Next one-to-one

3 December. Focus: whether the learning trial starts, and cycle 4 planning.
""",
    },
]


if __name__ == "__main__":
    written, problems = emit(NOTES, ROOT)
    print(f"batch 4: wrote {written} note(s)")
    for problem in problems:
        print("  !", problem)
