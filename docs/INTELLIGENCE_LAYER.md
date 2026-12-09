# Intelligence & Observability layer

Read-only projections over JARVIS's own persisted records. Every number is computed at request
time from SQLite rows or from the running Node process. Nothing in this layer simulates activity,
estimates a metric, or invents a knowledge relationship.

- Server module: `src/server/core/insight.ts` (`InsightService`, plus pure `analyseGraph` /
  `buildTimeline` / `percentile` exported for tests)
- Shared types: `src/shared/insights.ts`
- Routes: `src/server/app.ts` (inside the authenticated `api` router)
- UI: `src/renderer/components/CommandPalette.tsx`, `src/renderer/panels/InsightsPanel.tsx`,
  `src/renderer/panels/SystemsPanel.tsx`, Workshop timeline, Evolution tabs

## Endpoints

All routes require the owner bearer token and are served from the same origin. None of them accept
a filesystem path, spawn a process, call a model or mutate state.

| Route | Returns | Bounded by |
|---|---|---|
| `GET /api/search?q=&limit=` | Grouped hits across notes (FTS), tasks, agents, skills, artifacts | `q` must be ≥ 2 chars; `limit` 1–20 per group |
| `GET /api/graph/analytics` | Components, density, communities, hubs, bridges, orphans, link kinds | communities carry ≤ 500 member ids each (`truncated` says so); orphans ≤ 200 |
| `GET /api/knowledge/health?staleDays=` | Duplicate groups, orphans, broken links, stale, empty, categories | 30-day default (1–3650); lists ≤ 100/200 |
| `GET /api/swarm/performance` | Per-agent steps, done, failed, success rate, average duration, tool calls | one row per agent id in the step ledger |
| `GET /api/playbooks` | Failure signatures with root cause / repair / verification | 50 signatures |
| `GET /api/observability` | Process memory/uptime, DB size, task durations, gate pass rates, model latency p50/p95, queue, failure/incident counts | latest gate row per task |
| `GET /api/tasks/:id/timeline` | One ordered flight recorder for a task (task, steps, evidence, gates, artifacts, result) | 404 when the task does not exist |

## How the graph analytics work

`analyseGraph(nodes, edges)` is deterministic — no randomness, no model, no layout input.

1. **Adjacency + degree** — self-loops skipped, duplicate pairs counted once.
2. **Components** — iterative DFS over the undirected graph.
3. **Communities** — label propagation, ≤ 12 passes, node ids visited in sorted order with
   smallest-label tie-breaking, so the same graph always yields the same communities. Each
   community is labelled with its most common note category and given a stable golden-angle hue.
4. **Hubs** — the 12 highest-degree notes.
5. **Bridges** — notes whose neighbourhood spans more than one community (≥ 2 links).
6. **Orphans** — degree 0.

The Insights sheet's "community" button selects the real member ids in the galaxy; ids outside the
current search filter are ignored rather than silently dropped.

## Honesty rules encoded in the layer

- **Playbooks are not fixes until verified.** A signature is `verified` only when a failure row
  carries `resolved = 1`, a `repair_result` containing `VERIF`, or a verification string. The
  panel labels everything else `UNVERIFIED — no proven repair`.
- **Search does not guess.** A one-character query returns an empty result instead of scanning and
  presenting weak matches.
- **Telemetry is sampled, not estimated.** `observability` reads `process.memoryUsage()`, database
  file sizes and aggregate SQL at request time; the Systems sheet polls every 5 s and stops on
  unmount.
- **Timelines are the ledger.** The flight recorder renders only rows that exist, ordered by their
  own timestamps; steps with no start/finish have no invented duration.
- **Model latency is real or absent.** `p50`/`p95` are `null` until a provider call has recorded a
  latency, never `0`.

## Security

- Every route is registered on the authenticated `api` router; an unauthenticated call is `401`
  (verified in `tests/insight.test.ts` and in the live smoke run).
- Search LIKE input is sanitised (`%`, `_`, `\` removed) and every query is a prepared statement.
- No route returns credential values, the owner token, model endpoints or file contents outside the
  workspace. `observability` exposes only the database path, pid, platform and numeric sizes.
- No new permission scope is introduced: these routes are read-only projections of data the owner
  could already see through other panels.

## Performance (measured on this Windows host)

Corpus: 455 notes, 2 206 links (400 generated notes + the 55-note bundled corpus), fresh database,
release build, 12 warm iterations per route.

| Route | avg | min | max |
|---|---:|---:|---:|
| `/api/graph` (pre-existing, after degree fix) | 132.3 ms | 106.1 ms | 184.7 ms |
| `/api/graph/analytics` | 24.9 ms | 21.0 ms | 47.2 ms |
| `/api/knowledge/health` | 18.3 ms | 15.9 ms | 25.1 ms |
| `/api/search?q=pipeline` | 5.3 ms | 4.7 ms | 7.9 ms |
| `/api/observability` | 3.0 ms | 2.7 ms | 4.3 ms |
| `/api/swarm/performance` | 2.0 ms | 1.8 ms | 2.9 ms |
| `/api/playbooks` | 2.2 ms | 1.7 ms | 2.7 ms |

Process after the run: RSS 169.1 MB, heap 32.0 / 96.4 MB, database 2.34 MB.
The graph projection was 152.3 ms before the degree aggregation (same corpus) — a ~13 % reduction
with identical degree semantics.

## Test map

| Area | Tests |
|---|---|
| Graph analytics, percentiles, timeline ordering | `tests/insight.test.ts` (pure) |
| Search, analytics, hygiene, performance, playbooks, timeline, observability over the API | `tests/insight.test.ts` (integration) |
| Replaceable WebSocket handler | `tests/socket.test.ts` |
| Palette, Insights sheet, Systems sheet, Workshop timeline, Evolution tabs | `tests/ui/intelligence.test.tsx` |
| BOM indexing + wikilink resolution | `tests/knowledge-bom.test.ts` |

## Known limitations

- `/api/graph` still serialises the whole filtered snapshot; at 455 nodes / 2 206 links it costs
  ~132 ms. The UI debounces queries (260 ms) and the galaxy caps rendered nodes, but a
  multi-thousand-note vault is slower — the honest next step is a paged projection, not a cache
  that can go stale.
- Community detection is label propagation, not modularity optimisation; it is deterministic and
  fast, and it can merge weakly separated clusters. The sheet shows the result rather than
  pretending to a ground truth.
- Playbooks group by failure signature; a signature derived from a different message wording is a
  different playbook by design.
- Model latency only covers `ai_runs` (the knowledge-intelligence pipeline). Orchestrator calls are
  visible in task timelines and the task ledger, not in the p50/p95 card.
