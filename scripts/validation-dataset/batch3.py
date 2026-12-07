#!/usr/bin/env python3
"""Dataset batch 3 — Business (5) + Projects (5)."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from emit import emit  # noqa: E402

ROOT = sys.argv[1] if len(sys.argv) > 1 else "data/workspace/JARVIS-Validation-Dataset"

NOTES = [
    {
        "id": "JV-BUS-01",
        "folder": "Business",
        "slug": "market-entry-analysis-meridian-region",
        "title": "Market Entry Analysis: Meridian Region",
        "tags": ["strategy", "market", "analysis", "meridian", "pricing"],
        "created": "2025-10-10",
        "summary": "Entry options for the Meridian region compared on cost, control and speed: partner-led distribution wins on time-to-revenue, direct entry wins on margin after month 14.",
        "body": """
## Question

Should the Orbit product enter the Meridian region through a distribution partner, a
reseller network, or a direct subsidiary?

## Market snapshot (fictional figures, planning-stage estimates)

| Indicator | Value | Confidence |
| --- | --- | --- |
| Addressable accounts | 4,200 | Medium |
| Median contract value | 2,400 credits/yr | Low — derived from two comparable regions |
| Incumbent share | 61% (Northwind Analytics) | Medium |
| Growth rate | 8–11% per year | Low |
| Regulatory friction | Moderate: data residency declaration required | High |

## Options

### Option A — Distribution partner

- Upfront cost: 45,000 credits (partner enablement, certification)
- Time to first revenue: 3 months
- Gross margin: 52% after partner discount
- Control: low — partner owns the customer relationship

### Option B — Reseller network (three firms)

- Upfront cost: 78,000 credits (recruitment, training, marketing fund)
- Time to first revenue: 5 months
- Gross margin: 61%
- Control: medium — we keep the contract, resellers keep the relationship

### Option C — Direct subsidiary

- Upfront cost: 210,000 credits (entity, local hires, compliance)
- Time to first revenue: 10 months
- Gross margin: 84%
- Control: high

## Comparison

| | A | B | C |
| --- | --- | --- | --- |
| Break-even month | 11 | 14 | 26 |
| Revenue by month 18 | 340k | 460k | 520k |
| Margin by month 18 | 177k | 281k | 437k |
| Reversibility | High | Medium | Very low |

## Recommendation

**Option A now, with a contractual path to Option C at month 18** if two conditions hold:
partner-attributed revenue above 180k by month 12, and net revenue retention above 105%.

The reasoning is about information, not just money. A partner relationship in a market we do
not understand buys us twelve months of learning for 45k. A subsidiary buys control of
assumptions we have not yet validated.

## Risks

| Risk | Mitigation |
| --- | --- |
| Partner under-invests | Revenue milestones with termination rights at month 12 |
| Price anchoring too low | Hold list price; discount via bundle, not headline — see [[Pricing Decision for Orbit Tier]] |
| Data residency non-compliance | Legal review before contract signature |
| Incumbent price response | Model in the downside case; assume 15% price cut at month 9 |

## Open questions

- Is the 61% incumbent share actually a barrier, or is it concentrated in a segment we are not
  targeting? Customer interviews suggested the latter — [[Customer Interview Synthesis]].
- What does the region's top-quartile growth look like by vertical? Not yet broken out.

## Related

- [[Pricing Decision for Orbit Tier]] — the price the business case depends on.
- [[Quarterly OKRs for Q4]] — the objective this analysis is meant to serve.
- [[Customer Interview Synthesis]] — the qualitative evidence behind the segment claim.
""",
    },
    {
        "id": "JV-BUS-02",
        "folder": "Business",
        "slug": "pricing-decision-for-orbit-tier",
        "title": "Pricing Decision for Orbit Tier",
        "tags": ["pricing", "decision", "business", "orbit"],
        "created": "2025-10-17",
        "summary": "Decision record for the Orbit tier price: 129 credits per seat per month, with annual prepay at 10 months, chosen over usage-based and land-and-expand models.",
        "body": """
## Context

The Orbit tier sits between the free workspace and the enterprise plan. Three pricing models
were on the table, and the team had been arguing about them for four weeks without a decision
rule.

## Options considered

| Model | Price | Advantages | Problems |
| --- | --- | --- | --- |
| Flat per seat | 129 credits/seat/month | Predictable; easy to compare | Penalises occasional users |
| Usage-based | 0.04 credits per action | Aligns cost to value | Unforecastable invoices; support load |
| Land and expand | Free for 5 seats, then 149 | Low friction | Revenue delay; gaming by re-registering |

## Decision

**Flat 129 credits per seat per month**, with annual prepay billed at 10 months.

## Rationale

1. **Forecastability is worth more than optimal extraction.** Usage-based pricing would have
   been closer to value but produces invoices customers cannot predict, and support tickets
   about invoices are the most expensive kind.
2. **Annual prepay at 10 months** converts a 17% discount into a cash advantage and reduces
   churn at renewal, based on two comparable products where prepay reduced renewal churn by
   roughly a third.
3. **149 was too close to enterprise.** The gap to the next tier needs to be large enough that
   customers do not attempt to negotiate up into it.

## Rejected, and why

- **Usage-based** — rejected on forecastability, not on economics. Revisit if the action volume
  becomes predictable enough to publish a calculator.
- **Land and expand** — rejected because the free tier already provides the land motion; adding
  a second free path cannibalises the first.

## Consequences

- Sales compensation must change: seat-count commission is now misaligned with annual prepay,
  which pays sooner.
- Discount authority: 5% without approval, 15% with sales lead approval, anything beyond that
  requires a written case.
- The Meridian business case assumes 129 — see [[Market Entry Analysis: Meridian Region]]. If
  that price changes by more than 10%, the case must be re-run.

## Review trigger

Revisit in two quarters, or immediately if either:

- Win rate at 129 drops below 22% for two consecutive months.
- More than 30% of deals ask for usage-based terms.

## Related

- [[Market Entry Analysis: Meridian Region]] — depends on this price.
- [[Customer Interview Synthesis]] — willingness-to-pay signals behind the number.
- [[Decision Record: Orbit Checkout Flow]] — the other Orbit decision record with an explicit
  rejection list.
""",
    },
    {
        "id": "JV-BUS-03",
        "folder": "Business",
        "slug": "supplier-risk-register",
        "title": "Supplier Risk Register",
        "tags": ["risk", "suppliers", "operations", "register"],
        "created": "2025-10-25",
        "summary": "Six suppliers scored on concentration, substitutability and lead time, with the two single-source dependencies that need action this quarter.",
        "body": """
## Scoring

Each supplier is scored 1–5 on three axes; a **5 is the worst** in every column.

- **Concentration** — share of category spend with this supplier.
- **Substitutability** — time and cost to switch.
- **Volatility** — lead-time and price history over 8 quarters.

| Supplier | Category | Conc. | Subst. | Vol. | Total | Action |
| --- | --- | --- | --- | --- | --- | --- |
| Halcyon Logistics | Fulfilment | 5 | 4 | 3 | **12** | Qualify second provider |
| Vantage Print | Packaging | 4 | 2 | 2 | 8 | Monitor |
| Corvid Cloud | Hosting | 4 | 5 | 2 | **11** | Multi-region contract |
| Northgate Components | Assembly part #14 | 5 | 5 | 4 | **14** | Find alternate spec |
| Brightline Support | Overflow support | 3 | 2 | 3 | 8 | Monitor |
| Ashcroft Freight | Inbound haulage | 2 | 2 | 4 | 8 | Monitor |

## The two that need action

### Northgate Components (14) — single source, no alternate qualified

Part #14 is only made to our drawing by one supplier. A tooling failure stops the assembly
line. Mitigations, in order of cost:

1. Qualify a second tool shop against the same drawing — 6–8 weeks, ~9,000 credits.
2. Hold 10 weeks of buffer stock — ~14,000 credits tied up in inventory.
3. Redesign part #14 to a catalogue equivalent — 4 months of engineering, uncertain.

Recommendation: do 1 and 2 together. The buffer covers the qualification period; the second
source removes the structural risk.

### Halcyon Logistics (12) — 100% of fulfilment volume

Switching costs are real but not existential: two regional carriers could take 30% of volume
within a quarter. Recommendation: move 20% of volume to a second carrier as a standing
arrangement, not as a DR plan. A DR plan that is only tested during a disaster is not a plan.

## Items accepted rather than mitigated

- **Corvid Cloud concentration.** Multi-region is already in the contract; further mitigation
  costs more than the exposure.
- **Ashcroft Freight volatility.** Inbound haulage can be spot-bought in a pinch, so volatility
  is a cost problem, not a continuity problem.

## Review cadence

Quarterly, aligned with [[Quarterly OKRs for Q4]]. Any new single-source dependency triggers an
out-of-cycle review.

## Related

- [[Quarterly OKRs for Q4]] — one OKR is explicitly about supply continuity.
- [[Launch Readiness Checklist]] — the second-source work must land before launch depends on
  it.
""",
    },
    {
        "id": "JV-BUS-04",
        "folder": "Business",
        "slug": "customer-interview-synthesis",
        "title": "Customer Interview Synthesis",
        "tags": ["research", "customers", "synthesis", "product"],
        "created": "2025-11-01",
        "summary": "Eleven interviews distilled into four recurring problems and two surprises, including the finding that price is not the top objection — onboarding friction is.",
        "body": """
## Method

Eleven semi-structured interviews, 30 minutes each, across three segments: small operations
teams (5), mid-market logistics (4), and one enterprise pilot (2 sessions). Recorded with
consent, coded by theme, and the two most-quoted themes were re-checked against the raw
transcripts to avoid coding drift.

## Four recurring problems

| # | Problem | Mentions | Strength of signal |
| --- | --- | --- | --- |
| 1 | Onboarding takes too long before first value | 9 / 11 | Strong |
| 2 | Reporting needs an export to a spreadsheet to be useful | 7 / 11 | Strong |
| 3 | No way to see who changed what | 5 / 11 | Moderate |
| 4 | Pricing is not understandable | 3 / 11 | Weak |

## The surprise

We expected price to dominate. It did not. Only three interviewees raised it unprompted, and
two of those raised it as *"I can't tell what I'll be charged"* rather than *"it's too
expensive"* — which is a clarity problem, not a price-level problem. That distinction changed
the packaging work but not the price itself; see [[Pricing Decision for Orbit Tier]].

## The second surprise

Nobody asked for real-time collaboration. Three people actively disliked the idea: *"I don't
want someone editing while I'm thinking."* The roadmap had it scheduled for two quarters out;
it has been moved behind the export work.

## Representative quotes

> "I can see the dashboard. I just can't do anything with it unless I download it."

> "Every tool tells me what happened. None of them tell me who decided it."

> "The first week is the whole decision. If I haven't got value by Friday, I'm not coming back."

## What we are doing about it

1. **Onboarding:** re-cut the first-run flow so a useful view exists before any data
   configuration — owner: product, target next cycle.
2. **Export:** native CSV and scheduled email digest, instead of manual download.
3. **Audit visibility:** surface the audit trail in the activity panel.

## What we are explicitly not doing

- Real-time collaboration (see surprise above).
- A mobile app. Mentioned twice, both times as a nice-to-have.

## Caveats

Eleven interviews is enough to find recurring themes, not enough to size them. The segment
distribution was chosen for coverage, not representativeness. Treat percentages as directions.

## Related

- [[Pricing Decision for Orbit Tier]] — where the clarity finding was applied.
- [[Market Entry Analysis: Meridian Region]] — the segment claim this synthesis supports.
- [[Decision Record: Orbit Checkout Flow]] — the checkout decision informed by onboarding
  friction.
""",
    },
    {
        "id": "JV-BUS-05",
        "folder": "Business",
        "slug": "quarterly-okrs-for-q4",
        "title": "Quarterly OKRs for Q4",
        "tags": ["okr", "planning", "quarterly", "goals"],
        "created": "2025-11-07",
        "summary": "Four objectives with measurable key results for Q4, a declared no-go list, and the honest note that two key results were written so they could actually fail.",
        "body": """
## O1 — Make the first week decisive

| Key result | Baseline | Target |
| --- | --- | --- |
| Time to first useful view | 3 days (median) | under 30 minutes |
| Week-one activation rate | 41% | 60% |
| Onboarding support tickets per new account | 1.8 | under 0.8 |

Driven directly by the strongest finding in [[Customer Interview Synthesis]].

## O2 — Prove the Meridian case

| Key result | Baseline | Target |
| --- | --- | --- |
| Partner term sheet signed | none | one signed |
| Qualified pipeline in region | 0 | 120k credits |
| Assumption log updated with month-1 evidence | — | 3 of 5 assumptions revisited |

Scoped by [[Market Entry Analysis: Meridian Region]]. Note that the third key result is about
information, not revenue — deliberately.

## O3 — Remove the single-source exposure

| Key result | Baseline | Target |
| --- | --- | --- |
| Suppliers with a qualified alternate | 4 of 6 | 6 of 6 |
| Buffer stock coverage for part #14 | 2 weeks | 10 weeks |
| Second carrier share of fulfilment | 0% | 20% |

From [[Supplier Risk Register]].

## O4 — Ship Atlas to general availability

| Key result | Baseline | Target |
| --- | --- | --- |
| Deploy frequency | weekly | daily |
| Rollback time | 35 min | under 10 min |
| Atlas launch blockers open | 11 | 0 |

Depends on [[Project Atlas Delivery Timeline]] and the gates in
[[Launch Readiness Checklist]].

## Declared no-go this quarter

Written down so it is not silently attempted:

- Real-time collaboration
- Mobile application
- Usage-based pricing
- A second region beyond Meridian

## Budget alignment

The Atlas budget referenced in [[Contradiction Log: Budgets and Depth Estimates]] is under
dispute — this OKR set assumes 42,000 credits, the figure in
[[Project Atlas Specification]]. If the 48,000 figure from
[[Stakeholder Sync: Atlas Kickoff]] is correct, O4's third key result is at risk and the
decision must be escalated rather than absorbed.

## Review

Bi-weekly check-in on numbers only, no narrative status. If a key result has not moved in two
consecutive check-ins, it is either the wrong key result or nobody owns it.
""",
    },
    {
        "id": "JV-PRJ-01",
        "folder": "Projects",
        "slug": "project-atlas-specification",
        "title": "Project Atlas Specification",
        "tags": ["project", "atlas", "specification", "architecture"],
        "created": "2025-10-08",
        "summary": "Specification for Project Atlas: a note-graph service with a single writer, local-first storage, and a budget ceiling of 42,000 credits over two quarters.",
        "body": """
## Purpose

Atlas turns a folder of notes into a queryable graph with provenance on every edge, running
locally with no server component. It replaces three ad-hoc scripts and one spreadsheet.

## Scope

**In scope**

1. Recursive ingestion of markdown and plain text.
2. Wikilink and title-reference edge extraction.
3. Full-text search with ranking.
4. A graph view that renders only persisted nodes.
5. Incremental re-index of a single folder.

**Out of scope**

- Multi-user access
- Cloud sync
- Real-time collaboration
- Mobile clients
- Editing notes outside the workspace root

## Constraints

| Constraint | Value | Source |
| --- | --- | --- |
| Budget ceiling | **42,000 credits** | approved at project start |
| Duration | 2 quarters | plan |
| Storage | single SQLite file, under 1 GB | design |
| Index ceiling | 50,000 notes | design |
| Platform | Windows first, Linux second | owner's environment |

The budget figure above is the one this specification treats as authoritative. It conflicts
with a later verbal approval of 48,000 credits; the discrepancy is tracked in
[[Contradiction Log: Budgets and Depth Estimates]] and has not been resolved.

## Architecture

```
       filesystem
           |
      [ watcher ]  --(change events)-->  [ indexer ]  --> SQLite (notes, links, FTS)
           |                                  |
      (poll fallback)                    [ graph builder ]
                                              |
                                          [ HTTP API ] --> renderer
```

Key decisions:

- **One writer.** All mutations go through a single queue. This removes an entire class of bugs
  and is why the storage strategy differs from a server database — see
  [[Decision Record: Database for Atlas]].
- **Provenance on edges.** Every edge records how it was derived: `wikilink`, `title-reference`,
  `shared-tag`, or `manual`. Edges without provenance are not rendered.
- **No fabricated progress.** The UI shows indexing progress from actual counters. There is no
  animated placeholder.

## Acceptance criteria

- [ ] 50,000 notes index in under 4 minutes on the reference machine
- [ ] Single-folder re-index under 200 ms for a 200-note folder
- [ ] Search returns ranked results in under 10 ms at 60k notes
- [ ] Every rendered edge has a provenance value
- [ ] Zero writes outside the configured workspace root
- [ ] Crash during indexing leaves the database consistent

## Risks

See [[Project Atlas Risk Register]]. The top two are index-path confinement and the unbudgeted
worker-pool scaling work.

## Timeline

[[Project Atlas Delivery Timeline]] — six cycles, with GA at the end of cycle 6.

## Related

- [[Project Atlas Risk Register]]
- [[Decision Record: Database for Atlas]]
- [[Design Review: Galaxy Panel]] — the review that changed the graph rendering approach.
""",
    },
    {
        "id": "JV-PRJ-02",
        "folder": "Projects",
        "slug": "project-atlas-risk-register",
        "title": "Project Atlas Risk Register",
        "tags": ["project", "atlas", "risk", "register"],
        "created": "2025-10-09",
        "summary": "Ten scored risks for Project Atlas with owners and mitigations, including the unbudgeted worker scaling work and the unresolved 6,000 credit budget variance.",
        "body": """
## Scoring

Likelihood 1–5 × Impact 1–5. Anything at 12 or above is reviewed weekly.

| # | Risk | L | I | Score | Owner | Mitigation |
| --- | --- | --- | --- | --- | --- | --- |
| R1 | Indexer follows a path outside the workspace root | 2 | 5 | **10** | infrastructure | Resolve every path against allowed roots before any read |
| R2 | Worker-pool scaling needs more work than budgeted | 4 | 4 | **16** | engineering | Time-box to one cycle; degrade to sequential workers if exceeded |
| R3 | Budget variance of 6,000 credits unresolved | 4 | 3 | **12** | project lead | Escalate; freeze discretionary spend until resolved |
| R4 | Index ceiling of 50k notes hit by a single folder | 2 | 3 | 6 | engineering | Cap per-root file count; report skipped files |
| R5 | SQLite write contention during long indexing runs | 3 | 2 | 6 | engineering | Single writer queue; busy timeout |
| R6 | Graph rendering degrades above 2k nodes | 3 | 3 | 9 | frontend | Clustering; cap rendered nodes |
| R7 | Windows path handling breaks case-insensitive matching | 3 | 4 | **12** | infrastructure | Normalise case for all path keys |
| R8 | Loss of provenance on re-index | 2 | 4 | 8 | engineering | Rebuild edges deterministically from source text |
| R9 | Owner unavailable for two weeks mid-project | 2 | 4 | 8 | project lead | Written handover in the runbook |
| R10 | Renderer ships a progress animation that lies | 1 | 5 | 5 | frontend | Progress must come from a counter, never a timer |

## The two that keep me awake

### R2 — unbudgeted scaling work (16)

The worker pool was scoped at three days. It is now on its second cycle. The time-box decision
matters more than the estimate: if the pool is not stable by the end of cycle 3, Atlas ships
with sequential workers and the concurrency work becomes a separate project. Shipping slower is
acceptable; shipping nothing is not.

### R3 — the unresolved 6,000 credit variance (12)

Two figures exist for the Atlas budget: 42,000 in [[Project Atlas Specification]] and 48,000 in
[[Stakeholder Sync: Atlas Kickoff]]. Until that is resolved, every spend decision is made
against an unknown ceiling. Mitigation is process, not engineering: freeze discretionary spend
and escalate in writing.

## Closed risks

- **R11 (closed): cross-platform file watching** — resolved by polling fallback, at the cost of
  a 5-second detection latency.
- **R12 (closed): FTS tokeniser not matching CJK input** — out of scope for the first release,
  documented as a limitation.

## Related

- [[Project Atlas Specification]] — scope boundary for everything above.
- [[Project Atlas Delivery Timeline]] — R2's time-box is a timeline dependency.
- [[Incident Review: Checkout Outage]] — why R10 exists at all: the last outage was worsened by
  a dashboard reporting success it had not verified.
""",
    },
    {
        "id": "JV-PRJ-03",
        "folder": "Projects",
        "slug": "project-atlas-delivery-timeline",
        "title": "Project Atlas Delivery Timeline",
        "tags": ["project", "atlas", "timeline", "planning"],
        "created": "2025-10-11",
        "summary": "Six-cycle delivery plan with the critical path marked, two hard dependencies, and the explicit statement of what gets cut if cycle 3 overruns.",
        "body": """
## Cycles

| Cycle | Goal | Exit criterion | Critical path |
| --- | --- | --- | --- |
| 1 | Ingestion and storage | 5k notes indexed, no path escapes | Yes |
| 2 | Edge extraction with provenance | Every edge carries an origin value | Yes |
| 3 | Worker pool | Concurrency stable at 4 workers for 1 hour | Yes |
| 4 | Search and ranking | Ranked results under 10 ms | No |
| 5 | Graph rendering | 2k nodes interactive at 30 fps | No |
| 6 | Hardening and GA | All acceptance criteria in the spec met | Yes |

## Dates

- Cycle 1: 6 Oct – 24 Oct
- Cycle 2: 27 Oct – 14 Nov
- Cycle 3: 17 Nov – 5 Dec
- Cycle 4: 8 Dec – 19 Dec
- Cycle 5: 5 Jan – 23 Jan
- Cycle 6: 26 Jan – 13 Feb

Two weeks of slack are deliberately absent. One week is inserted between cycles 5 and 6 as a
buffer, and it is the only buffer in the plan.

## Hard dependencies

1. **Worker pool (cycle 3) gates nothing else directly, but its overrun consumes the buffer.**
   Decision point: end of cycle 3.
2. **Graph rendering (cycle 5) requires the edge provenance format to be frozen at the end of
   cycle 2.** A format change after that costs a full re-index of everything.

## If cycle 3 overruns

In order, cut these:

1. Cycle 5's clustering work — render a capped node set instead.
2. Cycle 4's ranking refinements — ship relevance as a simple TF-IDF score.
3. Cycle 6's cross-platform polish — Windows only, Linux deferred.

Do not cut: path confinement (a security property), provenance (the reason the product exists),
or the acceptance criteria on indexing correctness.

## Tracking

The sprint-level view is [[Sprint Backlog for Cycle 14]] for the adjacent team, and
[[Weekly Dependency Map]] for cross-team dependencies. Launch gates live in
[[Launch Readiness Checklist]].

## Confidence

Medium on cycles 1–2 (done or nearly done at time of writing), low on cycle 3, medium on 4–5.
The low confidence on cycle 3 is the honest reason this plan has an overrun section.
""",
    },
    {
        "id": "JV-PRJ-04",
        "folder": "Projects",
        "slug": "decision-record-database-for-atlas",
        "title": "Decision Record: Database for Atlas",
        "tags": ["decision", "database", "architecture", "atlas"],
        "created": "2025-10-13",
        "summary": "ADR choosing SQLite over Postgres and over an embedded graph database for Atlas, with the specific conditions that would reverse the decision.",
        "body": """
## Status

Accepted, 13 October. Supersedes the placeholder choice of "whatever the audit service uses".

## Context

Atlas needs to store notes, links and a search index for up to 50,000 notes on a single
machine, with one writer and no server. Three candidates were evaluated.

## Options

### SQLite

- Single file, zero administration, ships with the runtime.
- FTS5 gives ranked full-text search in the same file.
- Single writer by design, which matches the architecture.
- Graph traversal is a recursive CTE, not a native capability.

### Postgres

- Excellent indexing and query planning; recursive CTEs are more mature.
- Requires a server process, a service account and a backup strategy.
- The audit service already uses it, so operational familiarity exists — see
  [[Postgres Index Strategy for Audit Tables]].

### Embedded graph database

- Native traversal, expressive relationship queries.
- Immature tooling, uncertain long-term maintenance, and a second storage format to back up.

## Decision

**SQLite**, with FTS5 for search and recursive CTEs for traversal.

## Reasoning

1. The workload is single-writer and small. Postgres's advantages are about concurrency and
   scale that Atlas does not have.
2. Shipping a server process to a desktop app is a support burden with no user-visible benefit.
3. The graph database's advantage is traversal speed at a depth where Atlas queries at depth 1–2.
   At that depth a recursive CTE over an indexed `note_links` table is fast enough — measured
   0.6 ms for a hub neighbourhood.
4. One file, one backup, one restore path.

## Consequences

- Traversal performance is a design constraint, not a given: queries must be written against the
  index strategy in [[SQLite Index Strategy for Local Notes]].
- Cross-machine sync is out of scope by construction.
- If the note count ceiling rises above roughly 300k, the FTS and traversal assumptions need
  re-measurement before they can be trusted.

## Reversal conditions

Revisit this decision if any of the following becomes true:

- Notes exceed 300,000 in a single workspace.
- Multi-user access becomes a requirement.
- Traversal at depth 4 or more becomes a primary use case.
- Sustained write contention above 5% of operations.

## Related

- [[Project Atlas Specification]] — the constraints this decision serves.
- [[SQLite Index Strategy for Local Notes]] — how the chosen store is indexed.
- [[Comparative Analysis: Note Graph Databases]] — the wider comparison, including options not
  considered here.
""",
    },
    {
        "id": "JV-PRJ-05",
        "folder": "Projects",
        "slug": "decision-record-orbit-checkout-flow",
        "title": "Decision Record: Orbit Checkout Flow",
        "tags": ["decision", "checkout", "product", "orbit"],
        "created": "2025-10-31",
        "summary": "ADR replacing a five-step checkout with two steps plus deferred configuration, after the funnel showed 38% abandonment at the seat-selection step.",
        "body": """
## Status

Accepted, 31 October. Replaces the five-step flow shipped in September.

## Context

Funnel data after six weeks:

| Step | Entrants | Completed | Drop-off |
| --- | --- | --- | --- |
| Account | 1,000 | 940 | 6% |
| Seat selection | 940 | 583 | **38%** |
| Billing details | 583 | 552 | 5% |
| Plan confirmation | 552 | 541 | 2% |
| Payment | 541 | 498 | 8% |

Total conversion: 49.8%. Seat selection alone accounts for more than half the loss.

## Why seat selection failed

- It asked for a number before the customer knew what a seat bought.
- It forced a decision that is reversible anyway — seats can be changed at any time.
- Interviews confirmed the confusion, not the price: *"I didn't know if a seat was a person or a
  workspace"* — consistent with the clarity finding in [[Customer Interview Synthesis]].

## Options

1. **Keep five steps, add tooltips.** Low effort, addresses symptoms.
2. **Two steps now, configure later.** Account → billing. Seats default to 1, editable after
   first login.
3. **Single page, everything visible.** High effort; risks overwhelming first-time buyers.
4. **Remove seat selection entirely.** Seats become an admin concern only.

## Decision

**Option 2**, with one element of Option 4: the default seat count is 1 and the checkout page
never presents seat selection as a required step.

## Rejected

- **Option 1** — tooltips at a step with 38% loss treats a design problem as a documentation
  problem.
- **Option 3** — tested as a prototype with five users; four could not identify the primary
  action.
- **Option 4** — removes information that larger buyers genuinely need before committing.

## Consequences

- Revenue per new account may dip initially as default-1 accounts upgrade later.
- Billing needs to support post-purchase seat changes without a support ticket — dependency on
  the billing team, tracked in [[Weekly Dependency Map]].
- Funnel instrumentation must be updated in the same release, or the change is unmeasurable.

## Success criteria

- Account → payment conversion above 65% within four weeks.
- Seat-change requests per 100 accounts below 8.
- No increase in billing support tickets.

## Related

- [[Customer Interview Synthesis]] — evidence behind the diagnosis.
- [[Incident Review: Checkout Outage]] — the outage in the same flow two weeks earlier; not
  caused by this change, but it delayed the rollout.
- [[Pricing Decision for Orbit Tier]] — why the displayed price is a per-seat figure at all.
""",
    },
]


if __name__ == "__main__":
    written, problems = emit(NOTES, ROOT)
    print(f"batch 3: wrote {written} note(s)")
    for problem in problems:
        print("  !", problem)
