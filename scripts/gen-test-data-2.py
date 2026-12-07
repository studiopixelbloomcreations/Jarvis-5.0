NOTES_2 = [
 # ---------------- 03-Science ----------------
 dict(folder="03-Science", slug="photosynthesis-light-reactions", title="Photosynthesis: The Light Reactions", category="Science",
      tags="biology,chemistry,photosynthesis", created="2026-01-08",
      body="""# Photosynthesis: The Light Reactions

The light-dependent reactions convert photons into chemical energy in the thylakoid membrane.

## Sequence
1. Photosystem II absorbs a photon; water is split (photolysis) releasing O₂, protons and electrons.
2. Theelectron transport chain pumps protons into the thylakoid lumen.
3. Photosystem I re-energises electrons; NADP⁺ is reduced to NADPH.
4. ATP synthase uses the proton gradient to make ATP.

| Product | Destination |
|---|---|
| ATP | Calvin cycle |
| NADPH | Calvin cycle |
| O₂ | atmosphere (by-product) |

## Common misconception
"Plants breathe in CO₂ and breathe out O₂" describes net gas exchange, not the reactions.
Respiration continues day and night; photosynthesis merely outweighs it in daylight.

Related: [[Carbon Cycle Summary]], [[Enzyme Kinetics Primer]]."""),

 dict(folder="03-Science", slug="carbon-cycle-summary", title="Carbon Cycle Summary", category="Science",
      tags="climate,biogeochemistry,carbon", created="2026-01-15",
      body="""# Carbon Cycle Summary

Where carbon sits, how it moves, and which reservoirs matter on human timescales.

| Reservoir | Approximate size | Turnover |
|---|---|---|
| Atmosphere | 870 GtC | years to decades |
| Vegetation | 550 GtC | decades |
| Soils | 1,500 GtC | centuries |
| Surface ocean | 900 GtC | years |
| Fossil fuels | 4,000 GtC | geological |

## Key flows
- Photosynthesis: atmosphere → biosphere (~120 GtC/yr).
- Respiration and decay: biosphere → atmosphere.
- Ocean uptake: ~2.5 GtC/yr today, buffered by carbonate chemistry.

The imbalance created by combustion is small in absolute terms and enormous relative to the
net natural flows, which is exactly why it accumulates.

See also [[Photosynthesis: The Light Reactions]]."""),

 dict(folder="03-Science", slug="enzyme-kinetics-primer", title="Enzyme Kinetics Primer", category="Science",
      tags="biochemistry,enzymes,kinetics", created="2026-01-22",
      body="""# Enzyme Kinetics Primer

The Michaelis–Menten model in one page.

For a single substrate:
```text
v = Vmax * [S] / (Km + [S])
```
- **Km** — substrate concentration at half Vmax; a proxy for binding affinity (lower = tighter).
- **Vmax** — rate at saturation; proportional to enzyme concentration.
- **kcat/Km** — catalytic efficiency; the number to compare across enzymes.

## Inhibitors
| Type | Effect on Km | Effect on Vmax |
|---|---|---|
| Competitive | increases | unchanged |
| Non-competitive | unchanged | decreases |
| Uncompetitive | decreases | decreases |

## Caveat
The model assumes steady state and a single substrate. Real pathways are neither, so use it as
a lens, not a law.

Related: [[Photosynthesis: The Light Reactions]]."""),

 dict(folder="03-Science", slug="tidal-locking-explained", title="Tidal Locking Explained", category="Science",
      tags="astronomy,tides,orbits", created="2026-01-29",
      body="""# Tidal Locking Explained

Why the Moon always shows the same face, and why that is not a coincidence.

## Mechanism
The Moon's rotation was once faster. Earth's gravity raised a tidal bulge on the Moon; friction
dissipated rotational energy until the rotation period matched the orbital period. The process
stops exactly at synchronous rotation because the torque then vanishes.

## Timescales
Tidal locking time scales roughly as the sixth power of the orbital distance, which is why close-in
exoplanets are expected to be locked and distant moons are not.

## Consequences
- One hemisphere permanently faces the star; the other is in permanent night.
- Heat transport by atmosphere or ocean becomes the dominant climate factor.
- Habitability arguments must consider atmospheric circulation, not just insolation.

See [[Exoplanet Detection Methods]] for how such planets are actually found."""),

 dict(folder="03-Science", slug="exoplanet-detection-methods", title="Exoplanet Detection Methods", category="Science",
      tags="astronomy,exoplanets,methods", created="2026-02-05",
      body="""# Exoplanet Detection Methods

Four ways we find planets, and what each misses.

| Method | Measures | Bias |
|---|---|---|
| Radial velocity | star wobble → minimum mass | favours massive, close planets |
| Transit | brightness dip → radius | favours aligned, large planets |
| Microlensing | brightness curve → mass | one-off events, no follow-up |
| Direct imaging | photons from planet | favours wide orbits, young systems |

## Combining methods
Transit plus radial velocity yields density, which separates rocky from gaseous worlds —
that combination is where most of the interesting physics lives.

## Sanity check
A "habitable zone planet" is a statement about insolation, nothing more. Atmospheric composition
is the open question, and for most targets it is currently unmeasured.

Related: [[Tidal Locking Explained]]."""),

 dict(folder="03-Science", slug="statistical-significance-notes", title="Statistical Significance Notes", category="Science",
      tags="statistics,methods,reproducibility", created="2026-02-12",
      body="""# Statistical Significance Notes

p-values answer one narrow question and are routinely asked to answer a different one.

## What p < 0.05 means
"The probability of data at least this extreme, *if* the null hypothesis were true, is below 0.05."
It is not "the probability the hypothesis is false".

## Practical habits
- Report effect sizes and confidence intervals alongside p.
- Pre-register the analysis when the study is confirmatory.
- Correct for multiple comparisons; ten tests at α=0.05 expect one false positive.
- Distinguish exploratory from confirmatory claims in the write-up.

## The replication point
A single significant result in a small sample is weak evidence by construction. Statistical
significance is a filter for follow-up, not a certificate of truth.

Related: [[Measurement Error and Calibration]]."""),

 # ---------------- 04-Education ----------------
 dict(folder="04-Education", slug="spaced-repetition-study-plan", title="Spaced Repetition Study Plan", category="Education",
      tags="learning,memory,study-plan", created="2026-01-09",
      body="""# Spaced Repetition Study Plan

A 6-week plan for a technical certification, built around expanding intervals.

| Week | Focus | Review load |
|---|---|---|
| 1 | Core concepts, 40 cards/day | light |
| 2 | New material + day-3 reviews | moderate |
| 3 | Application exercises | moderate |
| 4 | Mixed practice | high |
| 5 | Full mocks, 2 per week | high |
| 6 | Weak areas only | decreasing |

## Rules
- Cards are for recall, not for understanding; understanding comes from problems.
- A lapsed card resets to a 1-day interval, not to zero.
- Cap new cards at 25/day; the queue is the enemy.

Linked: [[Focus Metrics for Study Sessions]], [[Exam Reflection 2026]]."""),

 dict(folder="04-Education", slug="focus-metrics-for-study-sessions", title="Focus Metrics for Study Sessions", category="Education",
      tags="learning,metrics,focus", created="2026-01-16",
      body="""# Focus Metrics for Study Sessions

What to record so that "I studied for three hours" becomes a measurable claim.

## Metrics
1. **Deep minutes** — time in deliberate practice, excluding setup and breaks.
2. **Problems attempted / solved** — the only honest productivity number.
3. **Error taxonomy** — knowledge gap, careless, or method unknown.
4. **Retention check** — three recall questions from the previous session.

## Log example
```
2026-01-15  graph algorithms   62 min   7/10 solved
  errors: 2 method, 1 careless
  recall yesterday: 3/3
```

## Why it helps
The error taxonomy changed my behaviour more than the minutes: half of my "knowledge gaps"
were actually careless errors from rushing the last five minutes of each session.

Related: [[Spaced Repetition Study Plan]], [[Deep Work Blocks]]."""),

 dict(folder="04-Education", slug="teaching-relational-databases", title="Teaching Relational Databases", category="Education",
      tags="teaching,database,curriculum", created="2026-01-23",
      body="""# Teaching Relational Databases

A five-session sequence that has worked with mixed-ability groups.

## Sessions
1. Tables, rows, keys — build a library schema on paper first.
2. SELECT and filtering — students write queries against a seeded database.
3. Joins — start with two tables, then three, then a deliberate mistake to debug.
4. Normalisation — one bad schema, refactored together.
5. Transactions and indexes — what breaks at 10× data.

## What not to do
- Do not start with SQL syntax; start with the data model.
- Do not use a toy schema with no relationships; joins are the point.
- Do not skip the "why is this slow" session; it is the one they remember.

See [[Query Optimisation Checklist]] for the session-5 handout."""),

 dict(folder="04-Education", slug="query-optimisation-checklist", title="Query Optimisation Checklist", category="Education",
      tags="database,sql,performance,checklist", created="2026-01-30",
      body="""# Query Optimisation Checklist

Work through this in order; stop as soon as the query is fast enough.

1. **Measure first.** Record the plan and the actual time; guesses are usually wrong.
2. **Read the plan.** Look for full scans where an index exists.
3. **Check the filter order.** Selective predicates should be applied early.
4. **Verify index usage.** An index on a low-cardinality column is often ignored — correctly.
5. **Avoid functions on indexed columns** in predicates (`WHERE lower(email) = ...` disables the index unless a functional index exists).
6. **Select fewer columns.** Wide rows cost I/O even when you ignore the data.
7. **Batch instead of looping.** One query returning 500 rows beats 500 queries.
8. **Check parameter sniffing / stale statistics** after large data changes.

```sql
EXPLAIN QUERY PLAN SELECT * FROM notes WHERE category = 'Science';
```

Related: [[Teaching Relational Databases]], [[SQLite WAL Mode Tradeoffs]]."""),

 dict(folder="04-Education", slug="exam-reflection-2026", title="Exam Reflection 2026", category="Education",
      tags="reflection,exams,learning", created="2026-02-06",
      body="""# Exam Reflection 2026

Post-exam notes, written within 24 hours while the memory is still honest.

## What went well
- Time allocation per section was accurate to within five minutes.
- Recall of definitions was solid; the spaced plan worked.

## What went badly
- Two multi-part questions collapsed because I misread "compare" as "describe".
- I lost 11 minutes on a proof that was not worth it.

## Changes for next time
1. Read the whole paper before writing anything.
2. Write the mark allocation next to each question before starting.
3. If a question exceeds its allocated time by 50%, leave it and return.

Linked: [[Spaced Repetition Study Plan]], [[Statistical Significance Notes]] (the topic I got wrong)."""),

 # ---------------- 05-Business ----------------
 dict(folder="05-Business", slug="pricing-experiment-design", title="Pricing Experiment Design", category="Business",
      tags="pricing,experiment,revenue", created="2026-01-10",
      body="""# Pricing Experiment Design

Testing three price points without wrecking the sales pipeline.

## Design
| Cell | Price | Offer | Sample |
|---|---|---|---|
| A | baseline | same | 1/3 of traffic |
| B | +8% | same | 1/3 of traffic |
| C | +8% | annual prepay discount | 1/3 of traffic |

## Guardrails
- No mid-cycle price changes for existing customers.
- Minimum two weeks per cell to cover weekly seasonality.
- Decide the success metric *before* launch: gross margin per visitor, not conversion alone.

## Expected signal
An 8% increase usually costs 2–5% of conversions; margin per visitor still rises. If conversion
drops more than 8%, the offer is the problem, not the price.

Related: [[Customer Discovery Interview Log]], [[Retention Cohort Analysis]]."""),

 dict(folder="05-Business", slug="customer-discovery-interview-log", title="Customer Discovery Interview Log", category="Business",
      tags="customers,research,interviews", created="2026-01-17",
      body="""# Customer Discovery Interview Log

Twelve interviews in three weeks. The pattern was not what the survey suggested.

## Sample
- 5 solo consultants
- 4 small agencies (3–10 people)
- 3 in-house teams

## Findings
1. Nobody asked for more features; nine of twelve asked for fewer steps.
2. The trigger to look for a tool was a missed deadline, never a comparison of features.
3. "Integration" meant CSV import in eight of twelve answers.
4. Price came up unprompted in two interviews only.

## Consequence
The roadmap's second item (advanced analytics) was dropped; import reliability moved to first.

Quotes are paraphrased. See [[Pricing Experiment Design]] for what this changed."""),

 dict(folder="05-Business", slug="retention-cohort-analysis", title="Retention Cohort Analysis", category="Business",
      tags="analytics,retention,cohorts", created="2026-01-24",
      body="""# Retention Cohort Analysis

Monthly cohorts, tracked by the week a user completes onboarding (not signup).

| Cohort | W1 | W4 | W12 | W26 |
|---|---|---|---|---|
| Nov | 100% | 46% | 29% | 22% |
| Dec | 100% | 51% | 33% | – |
| Jan | 100% | 54% | – | – |

## Interpretation
Onboarding completion is the strongest single predictor of week-12 retention; cohorts that finish
the setup flow retain ~1.8× better than those that do not.

## Caveat
December's improvement may be seasonal rather than product-driven. Hold the conclusion until the
February cohort lands.

Related: [[Pricing Experiment Design]], [[Weekly Metrics Review Notes]]."""),

 dict(folder="05-Business", slug="weekly-metrics-review-notes", title="Weekly Metrics Review Notes", category="Business",
      tags="metrics,operations,review", created="2026-01-31",
      body="""# Weekly Metrics Review Notes

The Monday 20-minute review: five numbers, three questions, no slides.

## The five numbers
1. Weekly active users (by onboarding state)
2. Gross margin per visitor
3. Median time-to-first-value
4. Support tickets per 100 active users
5. Shipped items vs planned (delivery honesty)

## The three questions
- Which number moved more than 10% and why?
- Which experiment answered its question?
- What are we deliberately *not* doing this week?

## Meeting hygiene
Any metric not defined in this document cannot be introduced in the meeting without a written
definition first — that rule alone halved the arguing.

See [[Retention Cohort Analysis]]."""),

 dict(folder="05-Business", slug="vendor-risk-register", title="Vendor Risk Register", category="Business",
      tags="risk,vendors,operations", created="2026-02-07",
      body="""# Vendor Risk Register

Third parties whose failure would interrupt delivery within a week.

| Vendor | Function | Exposure | Mitigation |
|---|---|---|---|
| Cloud host | compute | hours | snapshot + IaC rebuild |
| Payment provider | revenue | days | documented manual invoicing |
| Email relay | notifications | days | secondary provider, tested quarterly |
| AI API | assistant features | immediate | degraded mode, cached responses |
| Domain registrar | everything | hours | registrar lock, 2 admin contacts |

## Review cadence
Quarterly, with one vendor deliberately failed in the staging environment each quarter.

## Rule
Any dependency without a tested fallback is treated as critical regardless of spend.

Related: [[Backup and Restore Runbook]]."""),

 # ---------------- 06-Projects ----------------
 dict(folder="06-Projects", slug="jarvis-knowledge-galaxy-design", title="JARVIS Knowledge Galaxy Design", category="Projects",
      tags="project,design,graph,visualisation", created="2026-01-05",
      body="""# JARVIS Knowledge Galaxy Design

Design notes for the 3D knowledge view.

## Requirements
- Nodes are real indexed notes; ids are `sha1(realpath)` so identity is stable.
- Edges come from wikilinks and title mentions, never invented.
- Filters by category; hubs show the largest clusters; path tracing between two nodes.
- Low-power mode for weak GPUs: fewer labels, capped pixel ratio, no animation when hidden.

## Rendering decisions
| Decision | Alternative | Why |
|---|---|---|
| Instanced points | individual meshes | 5k nodes at 60 fps |
| Additive lines | tube geometry | cheap glow |
| Label cap 18 | all labels | text layout is the bottleneck |

## Data honesty rules
1. Totals are reported separately from the render cap.
2. Selecting a node flies to its source file.
3. A node with no edges is shown as isolated, not hidden.

Linked: [[Graph Layout Tuning]], [[Model Routing Policy]]."""),

 dict(folder="06-Projects", slug="graph-layout-tuning", title="Graph Layout Tuning", category="Projects",
      tags="project,visualisation,performance", created="2026-01-12",
      body="""# Graph Layout Tuning

Force-directed parameters that produced a readable graph for 55–5000 nodes.

```text
repulsion     40 -> 90     (more spread at high node counts)
link length   45 -> 65
damping       0.85
iterations    120 warm-up, then run continuously
```

## What actually improved readability
1. Pruning edges below confidence 0.6 (title-mention edges are noisy).
2. Sorting node insertion by degree so hubs settle first.
3. Freezing settled nodes to stop the "breathing" effect.

## What did not help
- Tuning for aesthetics before fixing the data: duplicate near-title notes produced fake clusters.
- Animating layouts on every filter change; instant re-layout is calmer.

Related: [[JARVIS Knowledge Galaxy Design]]."""),

 dict(folder="06-Projects", slug="backup-and-restore-runbook", title="Backup and Restore Runbook", category="Projects",
      tags="operations,backup,runbook", created="2026-01-19",
      body="""# Backup and Restore Runbook

How to take, verify and restore a database backup without losing a day.

## Take
```bash
# consistent snapshot, no partial pages
sqlite3 data/app.sqlite "VACUUM INTO 'data/backups/app-$(date +%F).sqlite';"
```

## Verify
```bash
sqlite3 data/backups/app-2026-01-19.sqlite "PRAGMA integrity_check;"
```
Never trust a backup you have not opened. Twice in this project a "successful" copy was 0 bytes
because the disk was full.

## Restore
1. Stop the service.
2. Copy the current database to `pre-rollback-<timestamp>.sqlite`.
3. Copy the backup into place.
4. Start the service and check row counts and the newest timestamp.

## Cadence
Daily automatic, weekly off-machine, before every schema migration.

Related: [[Vendor Risk Register]], [[SQLite WAL Mode Tradeoffs]]."""),

 dict(folder="06-Projects", slug="release-checklist-2026", title="Release Checklist 2026", category="Projects",
      tags="release,checklist,process", created="2026-01-26",
      body="""# Release Checklist 2026

Every release, no exceptions, in this order.

- [ ] All tests green on a clean checkout
- [ ] Typecheck and lint clean
- [ ] Database migration rehearsed on a copy of production data
- [ ] Backup taken and verified
- [ ] Release notes written for a non-technical reader
- [ ] Rollback plan written (copy of the previous binary + backup path)
- [ ] Feature flags off for anything unfinished
- [ ] Post-release check: health endpoint, one real task, one search
- [ ] Incident channel monitored for 30 minutes

## Notes
The two items that have actually caught regressions: the migration rehearsal and the post-release
real task. The rest are hygiene.

Related: [[Backup and Restore Runbook]], [[Tech Debt Register]]."""),

 dict(folder="06-Projects", slug="tech-debt-register", title="Tech Debt Register", category="Projects",
      tags="technical-debt,planning,maintenance", created="2026-02-02",
      body="""# Tech Debt Register

Debt that is being tracked deliberately, with the reason it is still here.

| Item | Interest paid | Fix cost | Decision |
|---|---|---|---|
| Manual provider config | 20 min per new environment | 2 days | fix next quarter |
| Single-file HTML exporter | no theming, no pagination | 1 day | accept for now |
| Duplicated validation | two divergent error messages | 4 hours | fix this sprint |
| Untyped MCP tool output | occasional cast in caller | 1 day | accept |
| No metrics on queue depth | blind during incidents | 3 days | fix before scaling |

## Rule
An entry may stay only if the "interest paid" column is written down. Debt without a cost estimate
is not debt management, it is forgetting.

See [[Release Checklist 2026]]."""),

 dict(folder="06-Projects", slug="incident-postmortem-queue-stall", title="Incident Postmortem: Queue Stall", category="Projects",
      tags="incident,postmortem,reliability", created="2026-02-09",
      body="""# Incident Postmortem: Queue Stall

## Summary
On 2026-02-08 between 14:12 and 14:41 the task queue stopped draining. 23 tasks were delayed;
none were lost.

## Timeline
- 14:12 — first task exceeded its timeout without being cancelled.
- 14:18 — queue depth alert (manual observation, no automatic alert existed).
- 14:29 — root cause identified: a worker awaiting a promise that never settled.
- 14:41 — workers restarted with a timeout wrapper; queue drained in 90 seconds.

## Root cause
An external call had no timeout. The worker held its slot forever, so the pool of 3 was exhausted
by 3 calls.

## Actions
- [x] Timeout on every outbound call
- [x] Queue depth metric + alert
- [ ] Cancellation test in the integration suite
- [ ] Per-step watchdog (owner: platform)

Related: [[Rate Limit Handling Playbook]], [[Tech Debt Register]]."""),

 # ---------------- 07-Research ----------------
 dict(folder="07-Research", slug="reading-notes-thinking-in-systems", title="Reading Notes: Thinking in Systems", category="Research",
      tags="systems,reading,notes", created="2026-01-07",
      body="""# Reading Notes: Thinking in Systems

Meadows, chapters 1–3, condensed.

## Stocks, flows, feedback
A stock is a quantity; a flow changes it. Behaviour over time comes from feedback structure, not
from the individual components.

## Two archetypes worth remembering
1. **Limits to growth** — reinforcing growth meets a balancing constraint; the delay in perceiving
   the limit causes overshoot.
2. **Shifting the burden** — a symptomatic fix erodes the capacity for the fundamental fix.

## Applied to this project
The "more features" loop is reinforcing; the "support load" loop is balancing with a delay of
weeks. That delay is why the team always over-commits.

Related: [[Reading Queue 2026]], [[Statistical Significance Notes]] for the evidence standard."""),

 dict(folder="07-Research", slug="research-plan-mcp-ecosystem", title="Research Plan: MCP Ecosystem", category="Research",
      tags="research,mcp,plan", created="2026-01-14",
      body="""# Research Plan: MCP Ecosystem

Questions to answer before recommending which servers to connect.

## Primary questions
1. How many published servers are actively maintained (commit in last 90 days)?
2. What fraction require credentials versus local execution?
3. Which transports dominate: stdio, HTTP, or both?
4. What is the failure mode when a server is unavailable mid-task?

## Method
- Sample 60 servers from the public registry, stratified by category.
- Record transport, auth requirement, tool count, last commit, licence.
- Test 10 locally for handshake and tool invocation behaviour.

## Honest constraint
No conclusions are written here yet. Anything stated without the sample being collected would be
invented, and this note exists precisely so that does not happen.

Related: [[MCP Security Considerations]]."""),

 dict(folder="07-Research", slug="mcp-security-considerations", title="MCP Security Considerations", category="Research",
      tags="research,mcp,security", created="2026-01-21",
      body="""# MCP Security Considerations

Threat model for connecting third-party tool servers to a local assistant.

## Threats
| Threat | Vector | Control |
|---|---|---|
| Tool description injection | server metadata asks for broad access | treat descriptions as untrusted data |
| Credential harvesting | tool asks for an API key | never pass vault values to a tool |
| Data exfiltration | tool reads files it should not | filesystem scope confinement |
| Privilege creep | auto-enable all tools on connect | per-tool explicit grant |

## Design rules adopted
1. Discovery ≠ connection ≠ health ≠ authorisation. Four states, four steps.
2. A tool call is a permissioned action, audited like any other.
3. Revocation must be immediate and must degrade health state visibly.
4. Output is data: it cannot change system policy.

Related: [[Research Plan: MCP Ecosystem]]."""),

 dict(folder="07-Research", slug="literature-gaps-local-first-sync", title="Literature Gaps: Local-First Sync", category="Research",
      tags="research,local-first,gaps", created="2026-01-28",
      body="""# Literature Gaps: Local-First Sync

What the papers and engineering blogs still do not answer.

## Well covered
- CRDT convergence proofs for text (Kleppmann et al.).
- Version vectors and causal delivery.
- Tombstone compaction in principle.

## Thin
1. Operational experience with **schema migration across offline devices** — nearly no published data.
2. Cost of conflict *resolution UI*: nobody measures how often users actually resolve conflicts.
3. Security model for peer-to-peer sync without a trusted relay.

## Idea for a small study
Instrument an existing local-first app for three months and publish the conflict rate, the
resolution time, and how often the deterministic merge was actually wrong for users.

Related: [[CRDT Conflict Resolution Notes]], [[Local-First Architecture Overview]]."""),

 dict(folder="07-Research", slug="measurement-error-and-calibration", title="Measurement Error and Calibration", category="Research",
      tags="research,measurement,statistics", created="2026-02-04",
      body="""# Measurement Error and Calibration

Every number in a report inherits the error of the instrument that produced it.

## Two error types
- **Random** — averages out with sample size; affects precision.
- **Systematic** — does not average out; affects accuracy. This is the dangerous one.

## Calibration practice
1. Compare against a reference instrument with known error.
2. Repeat measurements at the extremes of the range, not just the middle.
3. Record the calibration date next to the data, always.

## The trap
A precise instrument that is systematically wrong produces confident nonsense. Precision is not
accuracy, and dashboards rarely show which one you are looking at.

Related: [[Statistical Significance Notes]], [[Statistical Significance Notes]]."""),

 # ---------------- 08-Meeting-Notes ----------------
 dict(folder="08-Meeting-Notes", slug="kickoff-meeting-2026-01-05", title="Kickoff Meeting 2026-01-05", category="Meeting Notes",
      tags="meeting,kickoff,planning", created="2026-01-05",
      body="""# Kickoff Meeting 2026-01-05

**Attendees:** four (product, engineering, design, operations)
**Duration:** 48 minutes

## Decisions
1. Ship the local-first import path before any analytics work.
2. Single owner per workstream; no shared ownership.
3. Weekly demo, Friday 15:00, 10 minutes, no slides.

## Actions
| Action | Owner | Due |
|---|---|---|
| Define import success criteria | product | 2026-01-09 |
| Spike on SQLite WAL concurrency | engineering | 2026-01-12 |
| Draft onboarding copy | design | 2026-01-14 |

## Open questions
- Do we support Windows-only desktop actions in v1? (deferred)
- Which provider do we validate first? (answered later in [[Model Routing Policy]])

Related: [[Standup Notes 2026-01-12]]."""),

 dict(folder="08-Meeting-Notes", slug="standup-notes-2026-01-12", title="Standup Notes 2026-01-12", category="Meeting Notes",
      tags="meeting,standup,status", created="2026-01-12",
      body="""# Standup Notes 2026-01-12

**Present:** four. **Duration:** 11 minutes.

## Yesterday
- Import path: 32 of 55 files handled; 23 skipped on an extension check.
- WAL spike: readers no longer block writers; checkpoint behaviour still unclear.

## Today
- Fix extension check, then re-run the full import.
- Measure WAL growth under a long read transaction.
- Review onboarding copy draft.

## Blockers
- None raised.

## Notes
The 23 skipped files were all `.markdown` (not `.md`). Cheap bug, expensive assumption — the check
now uses a set of extensions rather than a single one. See [[SQLite WAL Mode Tradeoffs]]."""),

 dict(folder="08-Meeting-Notes", slug="design-review-notes-galaxy", title="Design Review Notes: Galaxy View", category="Meeting Notes",
      tags="meeting,design,review,graph", created="2026-01-22",
      body="""# Design Review Notes: Galaxy View

**Attendees:** three. **Duration:** 35 minutes. **Artifact:** [[JARVIS Knowledge Galaxy Design]]

## Feedback accepted
1. Label density must adapt to zoom; 18 labels at all zoom levels is unreadable.
2. Isolated nodes need a visual affordance, not silence.
3. Filters must state how many nodes they hide.

## Feedback deferred
- Path animation between two nodes (nice, not needed for v1).
- Colour-blind palette audit (scheduled for the accessibility pass).

## Decision
Low-power mode becomes a first-class toggle in the UI, not a hidden configuration flag.

## Action
Prototype with 500 nodes before deciding on instancing. (Result: instancing was necessary —
see [[Graph Layout Tuning]].)"""),

 dict(folder="08-Meeting-Notes", slug="retro-2026-02-13", title="Retrospective 2026-02-13", category="Meeting Notes",
      tags="meeting,retro,process", created="2026-02-13",
      body="""# Retrospective 2026-02-13

**Format:** start / stop / continue. **Duration:** 40 minutes, four people.

## Start
- Writing the rollback plan *before* the release, not after.
- A five-minute queue-health check each morning.

## Stop
- Estimating in half-days (we are consistently 2× optimistic).
- Two people "pairing" on the same file with no split.

## Continue
- Friday demos.
- Postmortems without blame (the queue stall one actually changed behaviour).

## One experiment for the next two weeks
Every task gets a written definition of done before it is started. Measure how often the definition
changes mid-task.

Related: [[Incident Postmortem: Queue Stall]], [[Release Checklist 2026]]."""),

 dict(folder="08-Meeting-Notes", slug="vendor-call-notes-payments", title="Vendor Call Notes: Payments", category="Meeting Notes",
      tags="meeting,vendor,payments", created="2026-02-20",
      body="""# Vendor Call Notes: Payments

**With:** payment provider account manager. **Duration:** 30 minutes.

## Facts confirmed
- Settlement is T+2 for our region, not T+1 as the pricing page suggests.
- Refunds are free; chargebacks cost a flat fee regardless of outcome.
- Test mode supports webhook replay, which the docs do not mention.

## Questions not answered
- Behaviour during a partial outage of their EU region (promised in writing).
- Whether the sandbox rate limit matches production (unclear).

## Follow-ups
- [ ] Get the outage statement in writing (owner: finance)
- [ ] Add a webhook replay exercise to the quarterly drill
- [ ] Update [[Vendor Risk Register]] with the T+2 settlement fact

## Decision
No migration. The switching cost exceeds the settlement delay for our volume.""")
]
