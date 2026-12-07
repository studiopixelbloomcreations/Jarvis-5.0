NOTES_3 = [
 # ---------------- 09-Tasks-and-Planning ----------------
 dict(folder="09-Tasks-and-Planning", slug="task-backlog-week-07", title="Task Backlog — Week 07", category="Tasks and Planning",
      tags="tasks,backlog,week-07", created="2026-02-09",
      body="""# Task Backlog — Week 07

Deadline: **2026-02-20**. Reviewed every morning; the list is capped at eight items.

- [ ] Import validation pass on all 55 test documents — **due 2026-02-11**
- [ ] Fix extension check for `.markdown` — **due 2026-02-11**
- [ ] Write the rollback plan for the release — **due 2026-02-12**
- [x] Backup verification drill — done 2026-02-09
- [ ] Re-quote home insurance — **due 2026-02-18**
- [ ] Review [[Retrospective 2026-02-13]] actions — **due 2026-02-16**
- [ ] Send the vendor settlement question — **due 2026-02-13**
- [ ] Book the dentist — no deadline, but before March

## Deferred on purpose
Analytics dashboard, gallery renaming, and the colour-blind palette audit.

Related: [[Quarterly Goals 2026]], [[Deadline Tracker Q1]]."""),

 dict(folder="09-Tasks-and-Planning", slug="travel-packing-checklist", title="Travel Packing Checklist", category="Tasks and Planning",
      tags="travel,checklist,personal", created="2026-02-16",
      body="""# Travel Packing Checklist

Reusable list; the "never again" section is the important one.

## Documents
- [ ] Passport (expiry checked)
- [ ] Visa printouts
- [ ] Insurance certificate PDF offline
- [ ] Two copies of the itinerary (one in the bag)

## Electronics
- [ ] Laptop + charger
- [ ] Universal adapter
- [ ] Power bank (checked: under 100 Wh)
- [ ] Headphones, wired backup

## Never again
- Three books for a four-day trip.
- "I'll buy it there" for prescription medication.
- Checking a bag for a two-day trip.

Trip: 2026-03-14 to 2026-03-18. Linked: [[Weekly Review Ritual]]."""),

 dict(folder="09-Tasks-and-Planning", slug="quarterly-goals-2026", title="Quarterly Goals 2026", category="Tasks and Planning",
      tags="goals,planning,quarterly", created="2026-01-02",
      body="""# Quarterly Goals 2026

Three goals per quarter, each with one measurable proxy. No more than three — the fourth always
gets abandoned and then poisons the review.

## Q1 (Jan–Mar)
1. Finish the import pipeline — proxy: 55/55 documents imported, zero duplicates.
2. Read four books — proxy: four notes in the research folder.
3. Sleep debt never below −5h — proxy: weekly ledger entries in [[Sleep Debt Ledger]].

## Q2 (Apr–Jun) — draft
1. Ship the desktop automation on Windows (blocked until a Windows machine is available).
2. Publish two research notes.
3. Rebuild the savings buffer to four months.

## Review rule
If a goal has no proxy number, it does not exist. See [[Weekly Review Ritual]]."""),

 dict(folder="09-Tasks-and-Planning", slug="home-maintenance-schedule", title="Home Maintenance Schedule", category="Tasks and Planning",
      tags="home,maintenance,schedule", created="2026-02-01",
      body="""# Home Maintenance Schedule

| Task | Frequency | Next due | Cost |
|---|---|---|---|
| Clean AC filters | monthly | 2026-03-01 | 0 |
| Test smoke alarms | monthly | 2026-03-05 | 0 |
| Clear gutters | quarterly | 2026-04-10 | ~40 |
| Service AC | yearly | 2026-05-20 | ~90 |
| Re-grout bathroom | 3 years | 2027-01-15 | ~150 |
| Inspect roof after monsoon | yearly | 2026-11-30 | 0 |

## Notes
Monsoon season here means gutter clearing happens *before* April, not after. I learned that after
one soaked ceiling in 2024.

Related: [[Quarterly Financial Snapshot]] for the accrual."""),

 dict(folder="09-Tasks-and-Planning", slug="deadline-tracker-q1", title="Deadline Tracker Q1", category="Tasks and Planning",
      tags="tasks,deadlines,tracking", created="2026-01-03",
      body="""# Deadline Tracker Q1

Sorted by date. Anything inside 14 days gets a daily line in the standup.

| Due | Item | Owner | Status |
|---|---|---|---|
| 2026-01-09 | Import success criteria | product | done |
| 2026-01-12 | WAL concurrency spike | engineering | done |
| 2026-02-11 | Import validation pass | engineering | in progress |
| 2026-02-18 | Insurance re-quote | self | not started |
| 2026-02-20 | Week 07 backlog close | self | in progress |
| 2026-03-14 | Travel | self | booked |
| 2026-03-31 | Q1 review | all | scheduled |

## Convention
"Done" requires a link to evidence, otherwise the item is "in progress". See [[Release Checklist 2026]]
for why that rule exists.

Related: [[Task Backlog — Week 07]]."""),

 # ---------------- 10-Mixed-Content ----------------
 dict(folder="10-Mixed-Content", slug="index-before-you-organise", title="Index Before You Organise", category="Mixed Content",
      tags="short,principle,filing", created="2026-02-11",
      body="""# Index Before You Organise

A two-line idea I keep coming back to: **search finds things when the folder structure fails, and
the folder structure always fails eventually.** Index content first; the taxonomy can be argued
about later, cheaply.

(Filed as a deliberately short note — a control case for the importer.)"""),

 dict(folder="10-Mixed-Content", slug="mixed-glossary-one-word-many-meanings", title="Glossary: One Word, Many Meanings", category="Mixed Content",
      tags="glossary,ambiguous,reference", created="2026-02-12",
      body="""# Glossary: One Word, Many Meanings

The same keyword with genuinely different meanings — useful for testing whether search confuses them.

## Backup
1. *Databases* — a consistent copy taken with `VACUUM INTO`, verified with `integrity_check`
   (see [[Backup and Restore Runbook]]).
2. *Personal* — a fallback plan for people, not data: "who covers the on-call if I am ill".
3. *Music* — an instrumental track behind a vocalist.
4. *Conversation* — "backup" meaning support, as in a demonstration or a claim.

## Index
1. *Databases* — a B-tree that speeds up lookups (see [[Query Optimisation Checklist]]).
2. *Knowledge management* — the act of making documents searchable (see [[Index Before You Organise]]).
3. *Finance* — a market benchmark, e.g. a stock index.
4. *Books* — the alphabetical list at the back.

## Model
1. *AI* — a trained parameter set (see [[Model Routing Policy]]).
2. *Science* — a falsifiable description of a system.
3. *Business* — a revenue structure.
4. *Design* — a small-scale representation of a physical thing.

Rule for retrieval testing: a query for "backup" should surface both the database runbook and the
on-call fallback note, and the ranking should be explainable."""),

 dict(folder="10-Mixed-Content", slug="link-roundup-february", title="Link Roundup — February", category="Mixed Content",
      tags="links,reading,roundup", created="2026-02-19",
      body="""# Link Roundup — February

External links worth keeping, with one line on why each survived the cut.

1. **SQLite documentation — WAL mode** — the only honest description of the `-shm` file, and it explains
   why network shares break. See [[SQLite WAL Mode Tradeoffs]].
2. **Kleppmann, local-first software essay** — the framing that started this whole line of notes:
   [[Local-First Architecture Overview]].
3. **MDN — `AbortController`** — the correct way to put a timeout on an outbound call after the
   queue stall ([[Incident Postmortem: Queue Stall]]).
4. **Meadows lecture transcript** — free, better than most paid courses on feedback loops:
   [[Reading Notes: Thinking in Systems]].
5. **Postgres wiki — don't do this** — a reminder that every database has the same class of mistake.

## Removed from the list
Three "10x productivity" posts, one benchmark that compared different workloads, and a link whose
content no longer matched its title.""") ,

 dict(folder="10-Mixed-Content", slug="diagram-text-file-import-pipeline", title="Diagram: Text File Import Pipeline", category="Mixed Content",
      tags="diagram,import,pipeline", created="2026-02-21",
      body="""# Diagram: Text File Import Pipeline

```
  folder scan                 parse                persist                index
  ───────────                 ─────                ───────                ─────
  allowed roots ──▶ *.md ──▶ front matter ──▶ notes row ──▶ FTS row
        │            │            │                │             │
        │            │            └─ tags/title ───┘             │
        │            └─ size/extension guard                     │
        └─ symlink check                             links table ┘
```

## Failure points, in order of frequency
1. Extension mismatch (`.markdown` skipped) — fixed 2026-01-12.
2. Duplicate content under a different path — deduplicated by content hash.
3. Broken wikilinks to notes that were never created — kept, but marked unresolved.
4. Front matter with a date in the wrong format — parsed leniently, recorded as-is.

## Invariants
- One row per file path; re-import updates rather than duplicating.
- Deleting the file removes the index row and its links.
- Counts are reported as discovered / imported / skipped / failed, never a single number.

Related: [[Index Before You Organise]], [[Backup and Restore Runbook]]."""),

 dict(folder="10-Mixed-Content", slug="unsorted-fragments-early-february", title="Unsorted Fragments — Early February", category="Mixed Content",
      tags="fragments,misc,ideas", created="2026-02-22",
      body="""# Unsorted Fragments — Early February

Half-formed things that do not deserve their own note yet.

- A note that only has an outline is worse than no note: it reads as done and is not.
- "Search is a UI feature" is wrong; search is a data-model feature that the UI merely exposes.
- Every dashboard should show the age of its oldest data point.
- The grid layout in the galaxy view is a lie at high zoom: it implies structure where there is none.
- Checklists beat goals because a goal can be renegotiated silently and a checkbox cannot.
- If a metric has no owner, it will drift and nobody will notice (see [[Weekly Metrics Review Notes]]).

## To promote later
- "Age of oldest datum" → candidate for a real dashboard rule.
- Outline-only notes → maybe a lint for the importer.

## Not doing
- A tag taxonomy. Tags are a retrieval hint, not a classification system; the moment it becomes one,
  [[Index Before You Organise]] stops being true."""),
]
