#!/usr/bin/env python3
"""Dataset batch 2 — Science (5) + Education (5)."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from emit import emit  # noqa: E402

ROOT = sys.argv[1] if len(sys.argv) > 1 else "data/workspace/JARVIS-Validation-Dataset"

NOTES = [
    {
        "id": "JV-SCI-01",
        "folder": "Science",
        "slug": "circadian-rhythm-and-light-exposure",
        "title": "Circadian Rhythm and Light Exposure",
        "tags": ["biology", "sleep", "circadian", "light", "physiology"],
        "created": "2025-10-12",
        "summary": "How a roughly 24-hour internal clock is entrained by light, why morning light matters more than evening darkness, and which claims about blue-light blockers survive scrutiny.",
        "body": """
## The mechanism in one paragraph

A cluster of about 20,000 neurons in the suprachiasmatic nucleus keeps a rhythm with a
free-running period slightly longer than 24 hours in most people — commonly 24.1 to 24.3.
Because it drifts, it must be corrected daily. The correction signal is light, delivered
through intrinsically photosensitive retinal ganglion cells that are especially sensitive to
short wavelengths and, crucially, do not depend on rods and cones.

## Why timing matters more than intensity

The same light produces opposite phase shifts depending on when it arrives:

| When light arrives | Effect on the clock |
| --- | --- |
| Shortly after the body-temperature minimum (~2 h before habitual wake) | Phase advance — earlier sleep the next night |
| Mid-day | Almost none; the clock is saturated |
| Late evening | Phase delay — later sleep, but weaker than the morning advance |

That asymmetry is the practical finding: **morning light is the strong lever, evening
darkness is the weak one.** Ten minutes outdoors at 08:00 is a far more reliable signal than
two hours of dim lighting at 22:00.

Representative intensities, for scale:

| Condition | Approximate illuminance |
| --- | --- |
| Overcast morning, outdoors | 5,000–10,000 lux |
| Bright office | 300–500 lux |
| Typical living room, evening | 50–150 lux |
| Phone screen at reading distance | 20–50 lux |

A phone screen is not bright in absolute terms. Its effect comes from proximity, duration,
and the fact that it displaces sleep rather than from raw intensity.

## What the evidence supports

- Morning outdoor light reliably advances the clock in controlled studies.
- Evening light delays the clock, with a dose–response relationship.
- Consistent wake time anchors the rhythm more strongly than consistent bedtime.

## What it does not support

> **Do blue-light-blocking glasses meaningfully improve sleep?**

Weak and inconsistent. Effects in trials are small, and several well-controlled studies find
none once total evening light exposure is accounted for. The plausible mechanism is real; the
intervention is weak compared with simply dimming the room.

> **Does melatonin "reset" the clock?**

Melatonin shifts timing, but at doses and timings quite unlike supplement marketing. It is a
timing signal, not a sedative, and the common 5–10 mg dose is far above what timing studies
use.

## Practical protocol

- [ ] Outdoor light within an hour of waking, 10–20 minutes, no sunglasses
- [ ] Bright light during working hours, ideally near a window
- [ ] Dim the room 2 hours before bed; overhead lights off, lamps only
- [ ] Fixed wake time, seven days a week
- [ ] If shift work is unavoidable, fixed light *and* fixed meals rather than fixed sleep

## Unresolved

The individual variation in free-running period is measurable but its practical consequence
for schedule design is not well quantified. My own tracking suggests I am on the longer end —
which would explain why late evenings cost me more than they cost others, but one person is
not a study.

## Related

- [[Hypothesis: Light Timing and Alertness]] — the testable version of the claims above.
- [[Sleep Hygiene Protocol]] — the operational version, for study weeks.
""",
    },
    {
        "id": "JV-SCI-02",
        "folder": "Science",
        "slug": "crispr-off-target-effects-summary",
        "title": "CRISPR Off-Target Effects: A Summary",
        "tags": ["genetics", "crispr", "biotechnology", "risk"],
        "created": "2025-10-19",
        "summary": "Where off-target edits come from, how they are detected, and why the headline error rates in popular coverage are usually measuring different things.",
        "body": """
## The short version

An off-target edit is a cut at a site the guide RNA was not designed to address. Three
distinct causes are routinely conflated:

1. **Sequence similarity** — the guide matches another locus closely enough to bind and cut.
2. **Mismatch tolerance** — the enzyme tolerates one or two mismatches, especially in the
   seed region's distal positions.
3. **Repair-pathway outcomes** — the cut is on-target, but the cell repairs it into a
   different edit than intended (large deletion, inversion, insertion).

Only the first two are "off-target" in the strict sense, and only the third is invisible to
most guide-design tools.

## Detection methods compared

| Method | What it finds | Blind spot |
| --- | --- | --- |
| In-silico prediction | Candidate sites by sequence similarity | Misses structural and chromatin effects |
| GUIDE-seq | Double-strand breaks marked by integration | Requires a measurable break; misses non-cutting binding |
| CIRCLE-seq | Unbiased break detection in vitro | In vitro, so chromatin context is lost |
| Whole-genome sequencing | Any variant, including large rearrangements | Expensive; needs deep coverage for low-frequency events |
| Long-read sequencing | Structural variants and large deletions | Cost; analysis is still awkward |

The honest summary: **prediction is cheap and incomplete; unbiased detection is expensive and
still incomplete in different ways.** Reporting a single number as "the off-target rate" is a
category error unless the method is named.

## Why published rates vary by three orders of magnitude

- Different cell types have different repair fidelities.
- Different enzymes (SpCas9 versus high-fidelity variants versus base editors) have different
  mismatch tolerance.
- Different definitions: a single-nucleotide substitution at a predicted site is not the same
  event as a 3 kb deletion.
- Different delivery: plasmid delivery keeps expressing the nuclease for days, widening the
  window for off-target activity compared with ribonucleoprotein delivery.

That last point is the one most often omitted, and it is the most actionable: shorter
nuclease exposure reduces off-target editing without changing the guide.

## Base editing and prime editing

Both reduce double-strand breaks, and therefore reduce the large-deletion class of error.
Neither eliminates sequence-similarity off-target *binding*, and base editors have their own
failure mode: bystander edits within the editing window.

## What would change my assessment

A well-controlled head-to-head comparison using the same cell type, same delivery method and
both unbiased detection and long-read structural variant calling, reported per edit class.
As far as I can tell that study is still not the norm.

## Related

- [[Literature Review: Gene Editing Safety]] — the source notes this summary condenses.
- [[Query Latency Findings]] — unrelated subject, same lesson: a single aggregate number
  hides the distribution that matters.
""",
    },
    {
        "id": "JV-SCI-03",
        "folder": "Science",
        "slug": "ocean-acidification-mechanisms",
        "title": "Ocean Acidification Mechanisms",
        "tags": ["oceanography", "chemistry", "climate", "carbon"],
        "created": "2025-10-24",
        "summary": "The carbonate chemistry chain from dissolved CO2 to lowered aragonite saturation, and why the biological consequences depend more on variability than on the mean.",
        "body": """
## The chemistry chain

Dissolved carbon dioxide reacts with water to form carbonic acid, which dissociates in two
steps:

```
CO2 + H2O  ⇌  H2CO3  ⇌  H+ + HCO3-  ⇌  2H+ + CO3(2-)
```

The third species, carbonate ion, is what calcifying organisms use. As CO2 rises:

1. Hydrogen ion concentration rises → pH falls.
2. Bicarbonate rises.
3. Carbonate falls, because the extra hydrogen ions combine with it.

The carbonate drop is the part that matters biologically, and it is not obvious from "the
ocean is getting less alkaline" shorthand.

## Saturation state

Saturation state is the ratio of actual carbonate availability to what is needed for a given
mineral to be stable:

| Mineral | Formed by | Relative solubility |
| --- | --- | --- |
| Calcite | Coccolithophores, foraminifera | Less soluble |
| Aragonite | Corals, pteropods, most mollusc larvae | More soluble |

Aragonite saturation is therefore the more sensitive indicator, and the one that crosses the
threshold first. Under a doubling of atmospheric CO2, large parts of the polar surface ocean
become undersaturated with respect to aragonite.

## Why variability beats the mean

Organisms experience their local environment, not the global average. Coastal upwelling
already brings low-pH water to the surface on a daily-to-weekly cycle, so the *range* of pH an
organism experiences can exceed the entire projected century-scale mean shift.

Two consequences follow:

- An organism adapted to a wide range may be far more tolerant than the mean suggests.
- Conversely, adding a downward shift to an already wide range pushes the extremes into
  territory the organism has never met.

This is why mesocosm studies and field transects disagree with each other so often, and why
both can be correct.

## Biological responses observed

- Reduced calcification rates in corals and pteropods, strongest in the aragonite-forming
  groups.
- Increased photosynthesis in some seagrasses at moderate CO2 — a rare positive response.
- Shifts in competitive advantage between calcifiers and non-calcifiers, which can restructure
  a community without any species disappearing.

## What remains uncertain

- The interaction between acidification and warming: do they add, or does one dominate?
- Whether genetic adaptation can keep pace. Generation times differ by orders of magnitude
  between a pteropod and a coral.
- The role of local alkalinity inputs, which can buffer a region substantially.

## Related

- [[Reference Sheet: Ocean Chemistry Terms]] — definitions for the vocabulary used above.
- [[Field Notes: Kestrel Rift Survey]] — coastal carbonate sediment observations from a
  different context, where the same chemistry showed up unexpectedly.
""",
    },
    {
        "id": "JV-SCI-04",
        "folder": "Science",
        "slug": "neutrino-detection-at-ice-volume-scales",
        "title": "Neutrino Detection at Ice Volume Scales",
        "tags": ["physics", "neutrino", "astronomy", "detectors"],
        "created": "2025-11-01",
        "summary": "Why detecting neutrinos requires cubic kilometres of instrumented ice, how Cherenkov light becomes a direction, and what the detection rate actually looks like per year.",
        "body": """
## The problem in numbers

Neutrinos interact only weakly, which is exactly what makes them useful messengers and
exactly what makes them hard to catch.

| Quantity | Order of magnitude |
| --- | --- |
| Neutrino cross-section at ~100 TeV | ~10⁻³³ cm² |
| Mean free path through ice | Comparable to the Earth's diameter |
| Expected detectable events per year (high energy, km³ detector) | Tens |

Tens of events per year. That governs every design decision: the detector must be enormous,
the background rejection ruthless, and the analysis statistical rather than event-by-event.

## Why ice

Optically clear ice at depth is a Cherenkov medium with long attenuation length, already in
place, and free. Strings of photomultipliers are lowered into holes melted with hot water,
then the water refreezes.

Geometry matters: a cubic kilometre instrumented with 5,000 sensors gives a spacing that is
coarse enough to be affordable and dense enough to reconstruct a track.

## From light to direction

A muon produced in a charged-current interaction travels roughly in the neutrino's direction
and emits Cherenkov light in a cone. Sensors that fire early define the cone's leading edge.

```text
        sensors hit early
              |
     cone -->  \\  muon track
                \\  ->
                 \\ sensors hit late
```

Reconstruction is a maximum-likelihood fit over hit times and amplitudes. Angular resolution
of about one degree is achievable for high-energy tracks; the limiting factor is the
scattering length of the ice rather than the electronics.

## Backgrounds and how they are beaten

| Background | Rejection strategy |
| --- | --- |
| Downward atmospheric muons | Only look at upgoing events (Earth as a filter) |
| Atmospheric neutrinos | Energy spectrum: astrophysical events are harder |
| Random single-photon noise | Coincidence requirements across nearby sensors |

The upgoing requirement costs half the sky and is the reason a northern-hemisphere detector
observes the southern sky.

## Calibration

Timing offsets between sensors of a few nanoseconds are the entire game. Calibration uses
LED flashers, atmospheric muon bundles crossing the array, and the known light yield of
throughgoing muons. See [[Research Method: Detector Calibration]] for the procedure in detail.

## Honest uncertainties

- Energy reconstruction depends on ice model assumptions; systematic uncertainty dominates
  the statistical one at the highest energies.
- The angular resolution for cascade-type events is much worse than for tracks — a factor of
  ten to twenty — and reported source associations sometimes treat them as equivalent.

## Related

- [[Research Method: Detector Calibration]] — how nanosecond timing is established.
- [[Plate Tectonics of the Kestrel Rift]] — shares a lesson about interpreting indirect
  measurements, which is most of what both fields do.
""",
    },
    {
        "id": "JV-SCI-05",
        "folder": "Science",
        "slug": "plate-tectonics-of-the-kestrel-rift",
        "title": "Plate Tectonics of the Kestrel Rift",
        "tags": ["geology", "tectonics", "rift", "sediment", "kestrel"],
        "created": "2025-11-06",
        "summary": "Fictional but internally consistent basin model for the Kestrel Rift: extension direction, sediment fill, and the depth discrepancy at site K-7 that still needs resolving.",
        "body": """
## Setting

The Kestrel Rift is a narrow continental rift running roughly north-northeast, about 480 km
long and 60–90 km wide, bounded by two asymmetric fault sets. This note documents the working
model; the field evidence is in [[Field Notes: Kestrel Rift Survey]].

## Structure

| Unit | Description | Thickness (model) |
| --- | --- | --- |
| Syn-rift fill | Coarse clastics at margins, lacustrine muds in the axis | 1.1–1.6 km |
| Pre-rift sequence | Shallow marine carbonates and evaporites | 0.9 km |
| Basement | Crystalline, faulted blocks | — |

Extension direction inferred from fault strike and slickenside orientation is approximately
east-southeast to west-northwest, with a minor strike-slip component on the eastern bounding
fault.

## The depth question

The model predicts a sedimentary fill of roughly **2.4 km at site K-7**, based on:

1. Two-way travel time from the reflection survey.
2. A velocity model derived from the regional sonic log.
3. Gravity modelling consistent with the same figure within 15%.

The field team's refraction line at the same site suggests **3.1 km**. That is a 29%
difference — far outside the stated uncertainty of either method. The candidate explanations:

- **Velocity pull-up/down** from the basement ridge immediately east of K-7.
- **A shallow high-velocity layer** (evaporite) inflating the refraction estimate.
- **A fault-bounded sub-basin** at depth that the reflection survey cannot image through the
  evaporite.

The refraction team's strongest argument is that their estimate is insensitive to the
velocity model above the refractor. The reflection team's strongest argument is that their
figure agrees with gravity. Neither argument is decisive.

## Why it matters

If the fill is 3.1 km, the rift's extension estimate increases by about 20%, which changes the
whole basin's thermal history — and therefore its hydrocarbon prospectivity assessment. This
is not a bookkeeping discrepancy.

## Resolution plan

1. Reprocess the reflection line with a tomographic velocity update that includes the
   evaporite layer explicitly.
2. Acquire a short walkaway VSP at K-7 to get a direct velocity measurement.
3. Rerun gravity modelling with both geometries and compare residuals.

Estimated: 6 weeks of processing, 2 weeks of field work.

## Related

- [[Field Notes: Kestrel Rift Survey]] — the measurement that disagrees with this model.
- [[Contradiction Log: Budgets and Depth Estimates]] — the running record of which
  discrepancy is still open and who owns it.
- [[Research Method: Detector Calibration]] — a different discipline, the same requirement:
  calibrate before you interpret.
""",
    },
    {
        "id": "JV-EDU-01",
        "folder": "Education",
        "slug": "spaced-repetition-schedule-for-statistics",
        "title": "Spaced Repetition Schedule for Statistics",
        "tags": ["learning", "statistics", "revision", "method"],
        "created": "2025-10-15",
        "summary": "A worked review schedule for a statistics module: what gets reviewed at 1, 3, 7, 15 and 30 days, and why problem sets must be re-attempted rather than re-read.",
        "body": """
## Principle

Review is scheduled by forgetting risk, not by topic order. The intervals below apply to any
item that survived a first review; an item that failed goes back to the start of the ladder.

| Stage | Interval | What the review looks like |
| --- | --- | --- |
| 0 | Same day | Rewrite the definition from memory, no notes |
| 1 | +1 day | One worked problem, unassisted |
| 2 | +3 days | Mixed set of 4 problems, including one from another topic (interleaving) |
| 3 | +7 days | Teach it aloud for two minutes, then check the gaps |
| 4 | +15 days | Applied problem in an unfamiliar context |
| 5 | +30 days | Full-topic exam question under time pressure |

Reading a solution is not a review. The evidence for that is strong and my own tracking agrees:
topics I "reviewed" by reading had a 40% failure rate at stage 4; topics I re-attempted had
about 15%.

## What gets scheduled

1. **Definitions and conditions of validity** — the most-forgotten items, and the ones most
   likely to be examined.
2. **Distribution families and when to use each** — a decision problem, not a memory problem.
3. **Inference procedures** — confidence intervals, hypothesis tests.
4. **Diagnostics** — residual plots, outlier handling.
5. **Interpretation** — the sentence that goes under the result.

## The one rule I keep breaking

> **Do not schedule more than 25 items per week.**

A weekly queue of 60 items is a queue I abandon by Wednesday. Twenty-five items at 5 minutes
each is two hours a week, which is achievable alongside the course itself.

## Where the schedule lives

- The week-by-week plan is [[Study Plan: Statistics Module]].
- The questions used at stages 3–5 come from [[Exam Question Bank: Statistics]].
- The same ladder applies to programming: [[Rust Ownership and Borrowing Notes]] is reviewed
  at 1, 3, 7 and 15 days, with a practical exercise at stage 5.

## Measured so far

Eight weeks of tracking, 61 items:

| Outcome | Count |
| --- | --- |
| Passed first attempt at stage 4 | 47 |
| Needed one repeat | 11 |
| Needed full reset | 3 |

The three resets were all items with a conditional definition — which suggests the failure
mode is language, not mathematics.
""",
    },
    {
        "id": "JV-EDU-02",
        "folder": "Education",
        "slug": "course-outline-applied-data-literacy",
        "title": "Course Outline: Applied Data Literacy",
        "tags": ["teaching", "curriculum", "data", "course"],
        "created": "2025-10-21",
        "summary": "Ten-week course outline for non-specialists: weekly topics, assessment weights, the two weeks that must not be cut, and the prerequisites the students actually need.",
        "body": """
## Audience

Adult learners in operational roles — logistics, support, finance — who consume dashboards and
reports but do not build them. No programming assumed. Spreadsheet fluency assumed to at least
the level of conditional logic.

## Prerequisites, honestly stated

- Comfort with percentages and ratios
- Able to read a table with more than 20 rows
- Basic spreadsheet navigation

Not required: statistics, algebra beyond arithmetic rearrangement, any coding. Every cohort
that arrived expecting those prerequisites to be taught lost two weeks.

## Weekly structure

| Week | Topic | Deliverable |
| --- | --- | --- |
| 1 | What a dataset actually is: rows, columns, missingness | Data audit of a supplied file |
| 2 | Summary statistics that mislead | One-page critique |
| 3 | Visualisation: which chart answers which question | Three charts, justified |
| 4 | **Sampling and selection bias** | Bias hunt in a real report |
| 5 | Correlation, causation, and the third variable | Written argument |
| 6 | Uncertainty: intervals and what they do not promise | Interpretation exercise |
| 7 | Aggregation traps: Simpson's paradox and averages of averages | Corrected dashboard |
| 8 | Dashboards as arguments | Dashboard critique |
| 9 | **Data provenance and honesty in reporting** | Provenance trail for a dataset |
| 10 | Project presentations | Final project |

Weeks 4 and 9 are the ones that get cut when the term runs short. They are also the only
weeks that change behaviour permanently. Protect them; cut week 8's depth instead.

## Assessment

| Component | Weight | Notes |
| --- | --- | --- |
| Weekly exercises | 30% | Lowest two dropped |
| Bias hunt report (week 4) | 15% | Graded against a rubric |
| Provenance trail (week 9) | 15% | Must name the source of every column |
| Final project | 30% | Presentation plus a written appendix |
| Peer critique | 10% | Two critiques per student |

The rubric used for the project and the bias report is in
[[Teaching Rubric: Project Assessment]]. It is shared with students on day one — grading
criteria are not a mystery box.

## Design notes

- **Fewer topics, deeper treatment.** An earlier version covered 15 topics in 10 weeks and
  retention at six weeks was near zero.
- **One dataset per cohort, used all term.** Switching datasets weekly prevented students from
  noticing their own mistakes compounding.
- **Every week has a critique deliverable.** Critique transfers to work; calculation does not
  always.

## Open questions

- Should the course assume spreadsheet skills or teach them in week 0? Current answer:
  assume, and offer a 90-minute optional refresher.
- Is 30% for the final project too much in a cohort of 40? Marking load says yes.
""",
    },
    {
        "id": "JV-EDU-03",
        "folder": "Education",
        "slug": "exam-question-bank-statistics",
        "title": "Exam Question Bank: Statistics",
        "tags": ["statistics", "assessment", "questions", "study"],
        "created": "2025-10-27",
        "summary": "Fifteen questions with answers and the specific misconception each one is designed to expose, from interval interpretation to Simpson's paradox.",
        "body": """
## How to use this bank

Each question exists to expose a named misconception, not to fill time. Answer from memory
first; the misconception column matters more than the mark.

| # | Topic | Misconception targeted |
| --- | --- | --- |
| 1 | Confidence intervals | "95% chance the mean is in this interval" |
| 2 | p-values | "p is the probability the hypothesis is true" |
| 3 | Sampling | Treating a convenience sample as random |
| 4 | Correlation | Inferring causation from a strong coefficient |
| 5 | Averages of averages | Averaging percentages with unequal denominators |
| 6 | Simpson's paradox | Ignoring a confounder across groups |
| 7 | Standard deviation vs error | Confusing spread with precision |
| 8 | Missing data | Dropping rows while assuming they are random |
| 9 | Outliers | Deleting without investigating |
| 10 | Multiple comparisons | Running 20 tests and reporting the best |
| 11 | Regression to the mean | Credit or blame for natural variation |
| 12 | Base rates | Ignoring prevalence in a diagnostic test |
| 13 | Survival bias | Sampling only the survivors |
| 14 | Time series | Treating seasonality as a trend |
| 15 | Effect size | Reporting significance with no magnitude |

## Worked examples

### Q1 — Confidence interval interpretation

> A 95% confidence interval for mean delivery time is 4.2 to 5.1 days. Which statement is
> correct?

- (a) There is a 95% probability the true mean lies in this interval.
- (b) If this procedure were repeated many times, about 95% of the resulting intervals would
  contain the true mean.
- (c) 95% of deliveries take between 4.2 and 5.1 days.

**Answer: (b).** (a) is the most common error: the true mean is fixed, not random. (c) confuses
a confidence interval for the mean with a prediction interval for individual deliveries —
a genuinely different, much wider interval.

### Q5 — Averages of averages

> Team A: 3 of 12 cases resolved (25%). Team B: 40 of 200 resolved (20%). The manager says
> team B is slower. Is that a fair comparison?

**Answer:** Not from these numbers alone. The pooled rate is 43/212 ≈ 20.3%; team A's 25% is on
a denominator 16× smaller, so one case swings it 8 points. The comparison needs case mix as
well as volume — which is the same trap documented in the multi-group example in
[[Study Plan: Statistics Module]], week 7.

### Q12 — Base rates

> A test is 99% sensitive and 95% specific. Prevalence is 0.1%. What is the chance a positive
> result is a true positive?

**Answer:** About 1.9%. Of 1,000 people: 1 true case (0.99 detected) and 50 false positives. The
intuition failure here is arithmetic, not logic, which is why the answer must be computed
rather than argued.

## Scheduling

These questions are used at stages 3–5 of
[[Spaced Repetition Schedule for Statistics]], and the module plan that assigns them is
[[Study Plan: Statistics Module]].
""",
    },
    {
        "id": "JV-EDU-04",
        "folder": "Education",
        "slug": "teaching-rubric-project-assessment",
        "title": "Teaching Rubric: Project Assessment",
        "tags": ["teaching", "assessment", "rubric", "feedback"],
        "created": "2025-11-03",
        "summary": "Four-criterion rubric with explicit level descriptors, plus the three grading habits that made the previous version unreliable across markers.",
        "body": """
## Criteria and weights

| Criterion | Weight | What it rewards |
| --- | --- | --- |
| Problem framing | 25% | A question that can be answered and is worth answering |
| Method and evidence | 30% | Fit between method and question; evidence trail |
| Interpretation | 30% | Claims proportionate to evidence |
| Communication | 15% | Structure and clarity for a non-specialist reader |

## Level descriptors

### Problem framing

- **Excellent (4)** — The question is specific, bounded, and states what would count as an
  answer. Scope exclusions are explicit.
- **Good (3)** — Clear question, minor ambiguity in scope.
- **Adequate (2)** — The question is answerable only after the reader reformulates it.
- **Weak (1)** — A topic, not a question.

### Method and evidence

- **Excellent (4)** — Method is justified against alternatives; data provenance is complete;
  limitations are stated by the student, not extracted by the marker.
- **Good (3)** — Appropriate method, provenance mostly complete.
- **Adequate (2)** — Method works but is unexplained; provenance partial.
- **Weak (1)** — Method not described, or evidence is a single unreferenced source.

### Interpretation

- **Excellent (4)** — Claims are proportionate; uncertainty is expressed; alternative
  explanations are considered and dismissed with reasons.
- **Good (3)** — Sound claims, limited discussion of alternatives.
- **Adequate (2)** — Some overclaiming; uncertainty absent.
- **Weak (1)** — Conclusions unsupported by the evidence presented.

### Communication

- **Excellent (4)** — A non-specialist can follow the argument without a glossary.
- **Good (3)** — Clear with minor jargon.
- **Adequate (2)** — Understandable to a specialist only.
- **Weak (1)** — Structure absent.

## Grading habits that broke reliability

1. **Holistic marking first, rubric second.** Markers formed an impression and then bent the
   rubric. Fix: rubric filled in before the overall comment is written.
2. **Weighted averages computed after the fact by feel.** Fix: a spreadsheet that computes the
   total, so two markers with the same levels cannot produce different numbers.
3. **Undefined "excellent".** Fix: the descriptors above, with the phrase "by the student, not
   extracted by the marker" doing real work in criterion 2.

## Calibration

Two markers independently grade 8 scripts per cohort, then compare. Acceptable divergence is
one level on one criterion; anything beyond that is discussed before marking continues.

## Related

- [[Course Outline: Applied Data Literacy]] — where this rubric is used.
- [[Exam Question Bank: Statistics]] — the misconception approach applied to written answers,
  which is the same design principle: assess the error, not the recall.
""",
    },
    {
        "id": "JV-EDU-05",
        "folder": "Education",
        "slug": "rust-ownership-and-borrowing-notes",
        "title": "Rust Ownership and Borrowing Notes",
        "tags": ["rust", "programming", "reference", "memory"],
        "created": "2025-11-08",
        "summary": "Reference notes on ownership, borrowing, lifetimes and interior mutability, written as rules with the compiler error each rule prevents.",
        "body": """
## The three rules

1. Every value has exactly one owner.
2. There can be many immutable borrows (`&T`) **or** one mutable borrow (`&mut T`), never both.
3. When the owner goes out of scope, the value is dropped.

Every borrow-checker error I have hit is one of those three rules, stated differently.

## Ownership transfer

```rust
let a = String::from("note");
let b = a;            // move, not copy: `a` is no longer valid
// println!("{}", a); // error[E0382]: borrow of moved value
```

`Copy` types (integers, `bool`, tuples of those) copy instead. Everything owning heap memory
moves. This is the first real surprise for anyone arriving from a garbage-collected language.

## Borrowing rules in practice

```rust
fn longest<'a>(a: &'a str, b: &'a str) -> &'a str {
    if a.len() >= b.len() { a } else { b }
}
```

The lifetime annotation does not *create* a lifetime; it *declares* that the returned reference
lives no longer than the shorter input. Once that sentence made sense, lifetimes stopped
feeling like incantations.

| Error | Usual cause |
| --- | --- |
| E0382 borrow of moved value | Passing by value where a reference was intended |
| E0499 two mutable borrows | Holding a `&mut` across a call that needs another |
| E0502 mutable with immutable | Mutating while iterating |
| E0597 value does not live long enough | Returning a reference to a local |

## The refactor that fixed most lifetime problems

Holding a parsed config by reference forced lifetime parameters through four layers. Owning
the config (moving it in, or cloning it once at startup) removed all four annotations. The
lesson, recorded in [[Learning Log: Six Weeks of Rust]]: most lifetime annotations are a
symptom of a design that wants an owner.

## Interior mutability, when it is right

| Type | Use when |
| --- | --- |
| `Cell<T>` | `Copy` types, single-threaded |
| `RefCell<T>` | Non-`Copy`, single-threaded, runtime-checked |
| `Mutex<T>` | Multi-threaded |
| `RwLock<T>` | Multi-threaded, read-heavy |

`Rc<RefCell<T>>` is the escape hatch that turns compile-time checks into runtime panics. It is
occasionally correct — a graph with shared nodes is the canonical case — and usually a sign the
data flow should be restructured.

## Common patterns

```rust
// Iterate and mutate: collect the keys first, then mutate.
let keys: Vec<String> = map.keys().cloned().collect();
for key in keys {
    map.insert(key, 0);
}
```

## Review ladder

This note is reviewed at 1, 3, 7 and 15 days per the interval scheme in
[[Spaced Repetition Schedule for Statistics]]. Stage 5 for this note is: implement a small
cache with `RwLock` and explain why `RefCell` would be cheaper but wrong.
""",
    },
]


if __name__ == "__main__":
    written, problems = emit(NOTES, ROOT)
    print(f"batch 2: wrote {written} note(s)")
    for problem in problems:
        print("  !", problem)
