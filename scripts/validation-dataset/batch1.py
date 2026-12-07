#!/usr/bin/env python3
"""Dataset batch 1 — Personal (5) + Technology (5)."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from emit import emit  # noqa: E402

ROOT = sys.argv[1] if len(sys.argv) > 1 else "../../data/workspace/JARVIS-Validation-Dataset"

NOTES = [
    {
        "id": "JV-PER-01",
        "folder": "Personal",
        "slug": "personal-knowledge-system-design",
        "title": "Personal Knowledge System Design",
        "tags": ["pkm", "workflow", "methodology", "retrieval"],
        "created": "2025-10-14",
        "summary": "How my notes move from capture to review to reuse, and the four rules that keep the system from collapsing into an archive nobody reads.",
        "body": """
## Why this exists

Three years of notes accumulated in four different apps, and I could still only find
things I had written in the last fortnight. The problem was never capture — capture is
cheap and enjoyable. The problem was that nothing in the system ever forced a note to
earn its place.

This note is the design I settled on in October. It is deliberately small.

## The four rules

1. **Capture is unedited.** Anything I type in the moment lands in `captures/` with no
   structure. Grading a thought while having it is how thoughts get lost.
2. **A note is promoted weekly or it is deleted.** Promotion means it gets a title, a
   category and at least one link to an existing note.
3. **Every link must be justified.** If two notes are connected, the body has to say
   *why* in a sentence, otherwise the connection is decoration.
4. **Review beats search.** I re-read five promoted notes every Sunday rather than
   trusting a search box to resurface them at the right moment.

## The weekly loop

| Day | Action | Time |
| --- | --- | --- |
| Daily | Capture only, no editing | ~2 min |
| Friday | Promote or discard captures | 25 min |
| Sunday | Re-read five notes, add one link | 20 min |
| Month end | Archive dead branches | 15 min |

The Friday pass is the important one. Captures that survive it get a real title; the rest
are deleted without ceremony. Deletion is not loss — it is the system telling me the
thought did not survive contact with a week of other thoughts.

## What the structure looks like

- `captures/` — raw, flat, disposable
- `notes/` — promoted notes with front matter
- `projects/` — notes with an owner, a deadline and a decision
- `journal/` — dated entries, never linked, never graded

Categories are folders, not tags. I tried tag-only organisation twice and both times ended
up with 60 tags, 40 of which were used once.

## Failure modes I have already hit

- **Collector's fallacy.** Importing 900 articles felt productive for one evening. None of
  them were ever cited. The import is gone.
- **Structure creep.** Six levels of nesting meant nothing got filed. Three levels maximum.
- **Over-linking.** Notes linked to everything are indistinguishable from notes linked to
  nothing.

## Questions I still have

> **Does promotion-by-deadline actually beat promotion-by-mood?**

Not proven for me yet. The Friday deadline creates a lot of thin notes that I then delete
on Sunday, which is wasted work. A two-week window might be better.

> **Should captures expire automatically?**

Leaning yes, at 14 days. Related: the queue in [[Weekly Planning Ritual]] already assumes
nothing survives a fortnight unexamined.

## Related notes

- [[Weekly Planning Ritual]] — the weekly loop above lives inside the ritual.
- [[Spaced Repetition Schedule for Statistics]] — same principle, different subject: review
  on a schedule rather than on demand.
- [[Glossary: Agent Orchestration Terms]] — vocabulary I needed when writing the capture
  tooling.
""",
    },
    {
        "id": "JV-PER-02",
        "folder": "Personal",
        "slug": "weekly-planning-ritual",
        "title": "Weekly Planning Ritual",
        "tags": ["planning", "habits", "review", "time"],
        "created": "2025-10-20",
        "summary": "A 40-minute Sunday routine: empty the inbox, pick three outcomes, reserve deep-work blocks, and pre-decide what will be dropped.",
        "body": """
## The routine

Sunday, 18:00, kitchen table, paper first. Software comes after the paper is filled in,
never before, because every task app I have used makes it too easy to add items and too
hard to remove them.

### 1. Empty the inbox (10 min)

Everything captured during the week gets one of four fates:

- [ ] Promote to a note (see [[Personal Knowledge System Design]])
- [ ] Turn into a task with a date
- [ ] Move to the "someday" list
- [ ] Delete

If an item survives three Sundays without a fate, it is deleted by default. No exceptions
have been worth making yet.

### 2. Pick three outcomes (10 min)

Three, not five, not ten. Each outcome is phrased as a finished state:

| Bad phrasing | Better phrasing |
| --- | --- |
| "Work on the audit index" | "Audit table queries run under 50 ms at 10M rows" |
| "Sort out the budget" | "Q4 budget signed off with two reserve lines" |
| "Study statistics" | "Three chapters of the module reviewed with flashcards" |

The difference matters because a finished state can be *checked*, and therefore can fail.
A vague intention can only be abandoned quietly.

### 3. Reserve blocks (10 min)

Work backwards from fixed commitments. Two 90-minute deep blocks in the week is realistic;
four is fiction. The blocks are for the outcomes above and nothing else — meetings,
admin and queue-clearing live in the leftover space.

### 4. Pre-decide the casualties (10 min)

The step nobody does. Every week has more work than hours, so I write down, in advance,
which three things will be dropped if the week goes badly:

1. The reading list
2. The side project's refactor branch
3. Inbox zero after Wednesday

Deciding this on Sunday costs a minute. Deciding it on Thursday evening costs a weekend of
guilt and a broken plan.

## What it replaced

A 12-item daily to-do list that I was rewriting every morning and finishing never. The
weekly outcome list is shorter and, more importantly, it does not need re-deciding daily.

## Interactions

- The "promote or delete" pass here feeds the Friday promotion loop in
  [[Personal Knowledge System Design]].
- Work outcomes flow into [[Sprint Backlog for Cycle 14]] so that personal and team
  planning do not quietly contradict each other.
- Dependencies across the week are drawn as a graph in [[Weekly Dependency Map]].

## Honest status

Running for eleven weeks. Weeks 3, 7 and 9 were skipped entirely and it took two weeks to
recover each time — the ritual works, but missing one week is expensive.
""",
    },
    {
        "id": "JV-PER-03",
        "folder": "Personal",
        "slug": "learning-log-six-weeks-of-rust",
        "title": "Learning Log: Six Weeks of Rust",
        "tags": ["learning", "rust", "programming", "log"],
        "created": "2025-10-28",
        "summary": "Week-by-week record of learning Rust as a systems language: what clicked, what stayed confusing, and the two exercises that did the most work.",
        "body": """
## Why Rust

The note-capture daemon I want to build has to watch directories, hash files and hold a
connection open for days without leaking. Python was fine until it wasn't: the watcher
drifted in memory after roughly 40 hours and I did not have the tools to find out why.

## Week by week

### Week 1 — syntax, and the shock of `let`

Comfortable within a day. The surprise was how much of the language is expression-based:
`if` returns a value, blocks return values, there is no ternary. Wrote 14 tiny programs
that did nothing but compile.

### Week 2 — ownership

The mental model that finally worked: **a variable is a name for a value, and only one name
may own it at a time.** Everything else follows. Fights happened mostly when I tried to
write Rust as if it were Python with types.

### Week 3 — borrowing

This is where the compiler stopped feeling like an adversary. `&T` is "I need to look",
`&mut T` is "I need to change", and the rule that you cannot have both at once turned out
to be the rule I had been breaking in other languages for years.

### Week 4 — lifetimes, and the first real setback

Spent six days trying to hand-write lifetime annotations on a struct that held a reference
to a parsed config. Solution after a break: own the config instead. The lesson is not
"lifetimes are hard" but "most lifetime annotations are a symptom of a design that wants an
owner".

### Week 5 — error handling

`Result` plus `?` is genuinely pleasant. The interesting part was learning when *not* to
propagate: some errors are conditions, not failures, and modelling them as `Result` makes
the caller's life worse.

### Week 6 — async

Reading about futures was far harder than using them. `tokio::spawn` and channels covered
95% of what I needed. Backpressure was the concept that unlocked the rest.

## The two exercises worth repeating

1. **Rebuild a hash-map from scratch** with open addressing. Painful, and the only exercise
   that made me understand why `&mut` exclusivity exists.
2. **Port a 200-line Python CLI to Rust without changing its output.** Byte-for-byte output
   equality made the port testable, which made the learning measurable.

## What is still confusing

- When to reach for `Rc<RefCell<T>>` versus redesigning the data flow.
- Why some trait-bound errors point at the call site and others at the definition.
- `Pin`, still, honestly.

## Where this goes

The ownership notes that survived the six weeks are in
[[Rust Ownership and Borrowing Notes]] — that note is the reference, this one is the diary.
The daemon idea itself is captured in [[Brainstorm: Offline-First Note Capture]].

Review cadence follows the same schedule as
[[Spaced Repetition Schedule for Statistics]]: week 1, week 3, week 7, week 15.

Mentioned in [[One-to-One Notes for 19 November]] as a development goal for next quarter.
""",
    },
    {
        "id": "JV-PER-04",
        "folder": "Personal",
        "slug": "household-budget-review-q4",
        "title": "Household Budget Review Q4",
        "tags": ["finance", "budget", "quarterly", "decision"],
        "created": "2025-11-02",
        "summary": "Quarterly review of household spending: fixed costs, two reserve lines, and the decision to pre-fund the coastline trip rather than borrow from the emergency buffer.",
        "body": """
## Snapshot

Reviewed on 2 November, covering September and October actuals against the Q3 plan.

| Category | Plan (per month) | Actual (avg) | Variance |
| --- | --- | --- | --- |
| Housing | 1,450 | 1,450 | 0 |
| Utilities | 210 | 268 | +58 |
| Groceries | 520 | 596 | +76 |
| Transport | 180 | 141 | −39 |
| Subscriptions | 90 | 118 | +28 |
| Contingency | 150 | 40 | −110 |
| **Total** | **2,600** | **2,613** | **+13** |

Utilities and groceries ate the transport saving. Subscriptions crept up by three services
I cannot name a use for.

## What the numbers actually say

Three months of "roughly on budget" hides a slow reallocation: discretionary categories
drift upward while fixed categories look stable, and the contingency line quietly becomes
the flex line. That is the finding, not the total.

## Decisions taken

### D1 — Cancel two subscriptions

- Keep the two that are used weekly.
- Cancel the pair that were opened for one project each.
- **Saving: 31 per month.**

### D2 — Pre-fund the trip instead of borrowing

The coastline trip in [[Travel Plan: Coastline Trip]] needs roughly 900. Two options were
on the table:

1. **Withdraw from the emergency buffer**, repay over three months.
2. **Save 300 per month for three months**, travel in late January instead of December.

Chose option 2. The buffer exists for events that are not predictable, and a trip that is
already planned does not qualify. The cost is a delayed trip; the benefit is that the buffer
stays intact through winter.

### D3 — Cap subscriptions at 5

A hard number, revisited quarterly. Above five, something must be cancelled before something
new is added.

## Reserve lines

- **Home repair reserve:** 1,800 target, currently 1,240.
- **Emergency buffer:** 6,000 target, untouched this quarter.

The repair reserve is the weaker line. Boiler service is due in March and the roof survey
quoted 420, so the next two months need to put 240 into it.

## Open questions

- Is the utilities variance seasonal or structural? Two more months of data needed.
- Groceries: 76 over plan for two months running is a habit, not a spike.

## Related

- [[Month-End Administrative Tasks]] — the monthly pass that feeds this review.
- [[Travel Plan: Coastline Trip]] — the trip this budget pre-funds.
- [[Pricing Decision for Orbit Tier]] — unrelated subject, but the same pattern: a decision
  note that lists options and states the trade-off explicitly.
""",
    },
    {
        "id": "JV-PER-05",
        "folder": "Personal",
        "slug": "travel-plan-coastline-trip",
        "title": "Travel Plan: Coastline Trip",
        "tags": ["travel", "planning", "checklist", "budget"],
        "created": "2025-11-09",
        "summary": "Three-night coastline trip moved to late January so it can be pre-funded: route, packing checklist, tide timings and the one booking that must happen first.",
        "body": """
## Decision context

Originally planned for December. Moved to 23–26 January because the budget review decided
to pre-fund the trip rather than draw on the emergency buffer — see
[[Household Budget Review Q4]]. Three nights, two people, one car.

## Budget envelope

| Line | Amount | Notes |
| --- | --- | --- |
| Accommodation | 420 | 3 nights, off-season rate |
| Fuel | 130 | ~640 km round trip |
| Food | 220 | Two dinners out, otherwise self-catered |
| Activities | 90 | Boat crossing, museum entry |
| Buffer | 40 | |
| **Total** | **900** | Funded over three months |

## Route

1. **Day 1** — leave 07:30, coastal road south, arrive by 11:00. Afternoon: cliff path
   (2 hours, easy). Evening: harbour.
2. **Day 2** — morning boat crossing to the north stack, weather permitting. Afternoon
   free; low tide at 15:40 opens the sand causeway.
3. **Day 3** — inland loop to the fishing villages. Return by 18:00.
4. **Day 4** — slow morning, drive back before the evening traffic.

## Booking order (do not reorder)

1. **Accommodation** — January stock is thin; this gates everything else.
2. **Boat crossing** — only runs with a minimum of six passengers; confirm 48 hours ahead.
3. **Car service** — the 640 km round trip is beyond the current service interval.

## Packing checklist

- [ ] Waterproof jacket (coastal weather is not negotiable in January)
- [ ] Walking boots, already broken in
- [ ] Binoculars
- [ ] Thermos
- [ ] Tide timetable printout — mobile signal is patchy on the cliff path
- [ ] First-aid kit
- [ ] Charger + power bank
- [ ] Paper map of the north section

## Risks

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| Boat crossing cancelled | Medium | Keep day 2 flexible; museum is a wet-weather swap |
| Accommodation unavailable | Medium | Book by 5 December or widen to two backup towns |
| Storm closes the cliff path | Low | Inland loop can substitute on any day |
| Car needs work | Low | Service before 10 January |

## Notes on the research

Tide timings were checked against two independent tables; the second table disagreed by
about 20 minutes for the causeway. Treated the earlier time as authoritative — arriving
early to a sand causeway is an inconvenience, arriving late is a different category of
problem. Same lesson as the sediment-depth discrepancy recorded in
[[Contradiction Log: Budgets and Depth Estimates]]: when sources disagree, note the
disagreement instead of averaging it away.

## Related

- [[Household Budget Review Q4]] — the funding decision.
- [[Month-End Administrative Tasks]] — travel insurance renewal sits in this list.
""",
    },
    {
        "id": "JV-TEC-01",
        "folder": "Technology",
        "slug": "postgres-index-strategy-for-audit-tables",
        "title": "Postgres Index Strategy for Audit Tables",
        "tags": ["postgres", "database", "indexing", "performance", "audit"],
        "created": "2025-10-16",
        "summary": "Index design for an append-only audit table at 40M rows: which three indexes earned their write cost, and why a fourth was dropped after measurement.",
        "body": """
## The workload

An append-only audit table with roughly 40 million rows, growing by 180k a day. Every row
carries `actor`, `action`, `target`, `decision`, `detail` and `created_at`.

Read patterns, in order of frequency:

1. Last 100 events for one actor (support requests).
2. Events for one target id over a date range (investigations).
3. Count of a given action per day (dashboard).
4. Free-text search in `detail` (rare, 2–3 times a week).

Write pattern: pure append, never updated. That single fact changes the calculus — an index
on an append-only table only pays for its insert cost, never for update churn.

## Indexes that survived

```sql
-- 1. Actor timeline. Composite, descending on time so the common query is a
--    backwards index scan with no sort step.
CREATE INDEX CONCURRENTLY idx_audit_actor_time
  ON audit (actor, created_at DESC);

-- 2. Target investigation, covering the columns the UI actually renders.
CREATE INDEX CONCURRENTLY idx_audit_target_time
  ON audit (target, created_at DESC)
  INCLUDE (action, decision);

-- 3. Dashboard aggregate. BRIN, not B-tree: the table is append-only and
--    physically time-ordered, so a block-range index is tiny and cheap to maintain.
CREATE INDEX CONCURRENTLY idx_audit_created_brin
  ON audit USING brin (created_at) WITH (pages_per_range = 32);
```

Measured effect at 40M rows, warm cache:

| Query | Before | After |
| --- | --- | --- |
| Actor timeline | 2,840 ms | 4 ms |
| Target range | 3,120 ms | 11 ms |
| Per-day action count | 6,700 ms | 210 ms |

## The index that was dropped

A GIN index on `to_tsvector(detail)` looked obviously correct for pattern 4. It cost 22% on
insert throughput and 3.4 GB, for a query used a handful of times a week. Replaced with a
nightly materialised digest: the rare search runs against a 400k-row summary table instead.

**General rule extracted:** an index must be justified by a query that is both frequent *or*
expensive enough to block someone. Two out of three is not enough.

## Operational notes

- `CONCURRENTLY` everywhere — the table is live during deploys.
- Index bloat is real even without updates: monitor `pg_stat_user_indexes.idx_scan`. An
  index with zero scans over 30 days is a candidate for removal.
- Partitioning by month was evaluated and deferred. At 40M rows it buys little; at 400M the
  BRIN index stops being a good fit and monthly range partitions become the right answer.

## How this differs from the local store

This design assumes a server, concurrent writers and an append-only table. The local note
store has none of those properties, which is why its strategy is different — see
[[SQLite Index Strategy for Local Notes]]. The two get confused in conversation constantly,
so the constraint list matters more than the index list.

## Evidence

Latency figures came from the measurement run recorded in [[Query Latency Findings]];
method and load generator are described there.

The decision to use Postgres for the audit trail itself is recorded in
[[Decision Record: Database for Atlas]].
""",
    },
    {
        "id": "JV-TEC-02",
        "folder": "Technology",
        "slug": "sqlite-index-strategy-for-local-notes",
        "title": "SQLite Index Strategy for Local Notes",
        "tags": ["sqlite", "database", "indexing", "local-first", "performance"],
        "created": "2025-10-18",
        "summary": "Why the local note store uses four small indexes, FTS5 for text and no BRIN: a design driven by single-writer access, full-database-in-page-cache sizing and WAL mode.",
        "body": """
## Constraints that drive everything

1. **One writer, ever.** A single desktop process. No concurrent write contention.
2. **Small.** 60k notes is about 180 MB — the whole database fits in the OS page cache.
3. **Reads are ad hoc.** Graph neighbourhood lookups, tag filters, full-text search.
4. **Durability matters more than throughput.** Losing a note is unacceptable; 200 inserts
   per second is plenty.

## Schema with indexes

```sql
CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  tags TEXT NOT NULL,          -- normalised, space separated
  created_at TEXT NOT NULL,
  content TEXT NOT NULL
);

CREATE INDEX idx_notes_category ON notes (category);
CREATE INDEX idx_notes_created  ON notes (created_at DESC);

CREATE TABLE note_links (from_id TEXT, to_id TEXT, relation TEXT, PRIMARY KEY (from_id, to_id, relation));
CREATE INDEX idx_links_to ON note_links (to_id);

CREATE VIRTUAL TABLE notes_fts USING fts5(title, content, content='notes', content_rowid='rowid');
```

Four indexes total, and `PRAGMA journal_mode=WAL` with `synchronous=NORMAL`.

## Why no covering indexes

In Postgres, `INCLUDE (action, decision)` avoided heap fetches worth milliseconds. Here the
heap fetch is a page-cache hit. Adding covering columns would double index size to save
microseconds — a bad trade, and the opposite of the conclusion in
[[Postgres Index Strategy for Audit Tables]].

## Why FTS5 instead of LIKE

`LIKE '%term%'` scans. On 60k notes that is 40–90 ms, which is survivable, but FTS5 gives
2–6 ms and ranks by relevance. The cost is one more table to keep in sync, handled by
triggers:

```sql
CREATE TRIGGER notes_ai AFTER INSERT ON notes BEGIN
  INSERT INTO notes_fts(rowid, title, content) VALUES (new.rowid, new.title, new.content);
END;
```

## Tag filtering

Tags are stored as a space-separated string, not a join table. This is a deliberate
denormalisation: the note count per tag is small, and the join table made every write a
three-statement transaction. The filter is `tags LIKE '% tag %'` with padding, which is
exact enough because tags never contain spaces.

## Measured behaviour

| Operation | Time |
| --- | --- |
| Insert 1 note + links + FTS | 1.8 ms |
| Neighbourhood of a hub note | 0.6 ms |
| Full-text search, one term | 3.1 ms |
| Full-text search, three terms | 5.4 ms |
| Full re-index of 60k notes | 41 s |

## Known weak spots

- A tag used by 20k notes degrades the string scan; tolerated because it does not happen in
  practice, would be fixed with a real join table if it did.
- No BRIN equivalent, and none needed: the table is not physically time-ordered after edits.
- Vacuuming is manual (`VACUUM` monthly) and the file grows about 8% between runs.

## Comparison

A summary of the trade-offs between the two stores, and where a graph database fits, is in
[[Comparative Analysis: Note Graph Databases]].
""",
    },
    {
        "id": "JV-TEC-03",
        "folder": "Technology",
        "slug": "container-build-cache-design",
        "title": "Container Build Cache Design",
        "tags": ["docker", "ci", "build", "caching", "performance"],
        "created": "2025-10-22",
        "summary": "Layer ordering, lockfile pinning and registry-backed cache to cut a 14-minute image build to under three minutes without a private registry appliance.",
        "body": """
## Starting point

A single-stage Node image, 14 minutes cold and 9 minutes warm. Most of the warm time was a
`npm ci` re-running because one source file had changed.

## The rule

> A layer must be invalidated only by inputs that actually change its output.

Applied literally, that means ordering copies from least to most volatile:

```dockerfile
FROM node:20-slim AS deps
WORKDIR /app
# 1. Lockfile first: changes rarely, invalidates everything below it.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:20-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
# 2. Source last: changes constantly, invalidates only the compile step.
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:20-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
CMD ["node", "dist/index.js"]
```

## Measured effect

| Change made | Before | After |
| --- | --- | --- |
| One source file | 9m10s | 48s |
| Lockfile change | 14m00s | 6m20s |
| Base image bump | 14m00s | 7m05s |
| Nothing (full cache) | 2m30s | 9s |

## Registry-backed cache

`--cache-to type=registry,ref=...` with `mode=max` shares the intermediate build stages
between CI runners. Without `mode=max` only the final stage is exported, which is the
single most common reason a shared cache appears to do nothing.

## Things that broke

- **`--ignore-scripts` broke one dependency** that compiled a native binding during install.
  Moved that dependency into the build stage with an explicit rebuild step.
- **Cache poisoning risk:** the cache registry is namespaced per branch, and `main` is
  never read from feature branches, only written to.
- **Base image drift:** `node:20-slim` is a moving tag. Digest-pinned in the final image,
  tag-tracked in CI so security patches still arrive.

## Costs

The registry cache adds ~90 seconds on a cold runner fetching the manifest, and storage
growth of roughly 2 GB per month at current churn. Acceptable against 8 minutes saved per
build.

## Related

- [[Deployment Runbook Draft]] — the rollback step assumes images are immutable and
  digest-addressed, which this design guarantees.
- [[Launch Readiness Checklist]] — build time is one of the readiness gates.

## Open questions

- Would a persistent volume cache beat the registry cache on the self-hosted runner? Not
  measured; the runner has no durable disk today.
""",
    },
    {
        "id": "JV-TEC-04",
        "folder": "Technology",
        "slug": "websocket-reconnection-strategy",
        "title": "WebSocket Reconnection Strategy",
        "tags": ["websocket", "reliability", "networking", "protocol"],
        "created": "2025-10-30",
        "summary": "Full-jitter exponential backoff, a resume token on the server, and why replaying every missed message is the wrong default for a live session.",
        "body": """
## Problem

A live session drops whenever the laptop's Wi-Fi roams or the tab is backgrounded for longer
than the platform's idle timeout. Reconnecting naively causes either a thundering herd (all
clients at once) or a session that silently stops updating.

## Reconnect policy

```ts
function delay(attempt: number): number {
  const cap = 30_000;
  const base = Math.min(cap, 500 * 2 ** attempt);
  return Math.random() * base; // full jitter
}
```

Full jitter, not "exponential plus a small random nudge". The point of jitter is to spread
the whole distribution, not to perturb its mean.

| Attempt | Ceiling | Typical wait |
| --- | --- | --- |
| 1 | 1 s | 0.5 s |
| 3 | 4 s | 2 s |
| 6 | 30 s | 15 s |
| 10+ | 30 s | 15 s |

Give up after 10 attempts and surface a manual retry. Infinite background retries hide
outages from the user, which is worse than showing them a reconnect button.

## Resume, not replay

The server keeps the last 200 events per session with a monotonic sequence number. On
reconnect the client sends `resumeFrom: <lastSeq>`.

- **If the gap is small** (≤200 events), the server replays the delta.
- **If the gap is large**, the server sends a snapshot and a fresh sequence base.

Replaying thousands of events to rebuild a UI that only shows the last 20 is theatre. The
snapshot path is used far more often than expected — most disconnects are longer than 200
events.

## Detecting a half-dead connection

TCP will happily hold a socket open through a captive portal. Two controls:

1. **Client heartbeat** every 15 s; if no pong within 5 s, force a reconnect.
2. **Server-side idle timeout** at 45 s, closing with code `4000` so the client knows the
   difference between "network died" and "you were idle".

Without the second control, reconnects and half-open sockets are indistinguishable in logs.

## What we deliberately did not do

- **No client-side queue of unsent messages.** A live session has no meaningful "send later"
  semantics; queued hallucinations are worse than a visible failure.
- **No reconnect on `visibilitychange` alone.** Backgrounded tabs get throttled, not
  disconnected; treating throttling as failure caused a reconnect storm in testing.

## Evidence

The storm in testing is described in [[Incident Review: Checkout Outage]] — different
system, same failure shape: retries without jitter turned a partial failure into a total one.

## Related

- [[Deployment Runbook Draft]] — connection draining on deploy uses the same close codes.
- [[Brainstorm: Offline-First Note Capture]] — where the replay-versus-snapshot trade-off
  looks completely different, because there the client *does* need every message.
""",
    },
    {
        "id": "JV-TEC-05",
        "folder": "Technology",
        "slug": "deployment-runbook-draft",
        "title": "Deployment Runbook Draft",
        "tags": ["deployment", "operations", "runbook", "rollback"],
        "created": "2025-11-04",
        "summary": "Step-by-step deploy and rollback procedure for the Atlas service, including pre-flight checks, connection draining, the 10-minute verification window and the exact rollback trigger.",
        "body": """
## Scope

Deploying the Atlas API and its worker pool to the shared environment. Written for someone
who has not deployed this service before and is possibly doing it at 02:00.

## Pre-flight (15 minutes before)

- [ ] CI green on the exact commit being deployed
- [ ] Migrations reviewed — additive only, no destructive statements
- [ ] Image digest recorded in the change ticket
- [ ] On-call notified in the operations channel
- [ ] Rollback image digest identified *before* starting
- [ ] Error budget checked: less than 50% consumed in the last 24 hours

If any box is unchecked, the deploy does not start. There is no "roll forward to fix it"
exception on a Friday.

## Deploy

```bash
# 1. Record current state
kubectl -n atlas get deploy/api -o jsonpath='{.spec.template.spec.containers[0].image}'

# 2. Apply the migration (additive, idempotent)
kubectl -n atlas run migrate-$(date +%s) --rm -it --image=$NEW_IMAGE -- npm run migrate

# 3. Rolling update, one pod at a time, with readiness gates
kubectl -n atlas set image deploy/api api=$NEW_IMAGE
kubectl -n atlas rollout status deploy/api --timeout=10m
```

## Draining

Before terminating an API pod, stop accepting new WebSocket sessions and let existing ones
close with code `4000`. Kubernetes' default `terminationGracePeriodSeconds: 30` is too short:
live sessions routinely last longer. Raised to 120, and the app closes sockets gracefully in
the pre-stop hook — see [[WebSocket Reconnection Strategy]] for why the close code matters.

## Verification window (10 minutes)

| Check | Pass condition |
| --- | --- |
| Error rate | under 1% for 5 consecutive minutes |
| p95 latency | under 400 ms |
| Queue depth | not monotonically increasing |
| Session success rate | above 99% |
| Audit writes | flowing, not zero |

## Rollback trigger

Any single one of these, immediately, no discussion:

1. Error rate above 5% for two minutes.
2. Any data-loss signal in the logs.
3. Migration lock lasting more than 5 minutes.
4. Two failed pods in a row.

```bash
kubectl -n atlas rollout undo deploy/api
kubectl -n atlas rollout status deploy/api --timeout=5m
```

Migrations are **not** rolled back automatically. Every migration in this service must be
backwards compatible for at least one release, which is what makes the code rollback safe.

## Post-deploy

- [ ] Deploy note added to the change ticket with the verification numbers
- [ ] Old image digest kept for seven days
- [ ] If anything unexpected happened, an incident note within 24 hours

## References

- [[Container Build Cache Design]] — why the image is digest-addressed.
- [[Launch Readiness Checklist]] — the wider set of gates this runbook satisfies one of.
- [[Incident Review: Checkout Outage]] — the deploy that skipped the verification window.
""",
    },
]


if __name__ == "__main__":
    written, problems = emit(NOTES, ROOT)
    print(f"batch 1: wrote {written} note(s)")
    for problem in problems:
        print("  !", problem)
