# Feature inventory — God Mode upgrade

Baseline: commit `dead5f4` plus the pending execution fixes committed as `9f06c3c`
(25 test files / 193 tests passing), then merged with the remote Phase 4 line. Every item below is
implemented, integrated and has test evidence. "Permissions" states what the feature can actually
reach.

| ID | Feature | What is real | Implementation | Permissions | Tests | Status |
|---|---|---|---|---|---|---|
| GM-01 | Recovery point | Git bundle of all refs, working-tree archive (incl. uncommitted WIP), app-data archive, SHA-256 manifest, verified rollback | `JARVIS_PRE_GOD_MODE_BACKUP/`, `GOD_MODE_BACKUP_AND_ROLLBACK.md` | none (offline) | `git bundle verify`; archive listing; no secrets tracked | VERIFIED |
| GM-02 | Command palette | `Ctrl/Cmd+K` palette over persisted notes/tasks/agents/skills/artifacts and real panel actions | `src/renderer/components/CommandPalette.tsx`, `App.tsx` | owner session only | `tests/ui/intelligence.test.tsx` (3) | VERIFIED |
| GM-03 | Global search API | FTS notes + LIKE tasks/agents/skills/artifacts, sanitised input, bounded groups | `InsightService.search`, `GET /api/search` | read-only DB | `tests/insight.test.ts` | VERIFIED |
| GM-04 | Graph analytics | Components, density, deterministic communities, hubs, bridges, orphans, relation counts | `analyseGraph`, `GET /api/graph/analytics` | read-only DB | `tests/insight.test.ts` (6 pure) | VERIFIED |
| GM-05 | Knowledge hygiene | Duplicate content hashes, orphans, broken links, stale and empty notes | `InsightService.knowledgeHealth`, `GET /api/knowledge/health` | read-only DB | `tests/insight.test.ts` | VERIFIED |
| GM-06 | Agent performance | Per-agent steps/done/failed/success rate/avg duration/tool calls from the step ledger | `InsightService.agentPerformance`, `GET /api/swarm/performance` | read-only DB | API + `EvolutionPanel` UI test | VERIFIED |
| GM-07 | Learned playbooks | Failure signatures grouped from the durable failure memory; `verified` only with recorded verification | `InsightService.playbooks`, `GET /api/playbooks` | read-only DB | API + UI test | VERIFIED |
| GM-08 | Systems telemetry | Process memory/uptime, DB size, task durations, gate pass rates, model run p50/p95, queue, failure/incident counts | `InsightService.observability`, `GET /api/observability`, `SystemsPanel.tsx` | reads process metrics; no secrets | API + UI test (5 s polling, cleanup) | VERIFIED |
| GM-09 | Task flight recorder | Ordered timeline of task, steps, evidence, gates, artifacts and result with real durations | `buildTimeline`, `GET /api/tasks/:id/timeline`, Workshop section | read-only DB | pure + API + UI test | VERIFIED |
| GM-10 | Insights sheet | Structure + hygiene UI; selecting a community highlights its real nodes in the galaxy | `InsightsPanel.tsx`, `App.selectCommunity` | owner session | UI test (2) | VERIFIED |
| GM-11 | Evolution analytics tabs | `performance` and `playbooks` tabs; verified/unverified labelled explicitly | `EvolutionPanel.tsx` | owner session | UI test | VERIFIED |
| GM-12 | Surface integration | Dock buttons (Insights, Systems), rail entry, palette actions for LEARN/Fit/low-power | `CommandDock.tsx`, `LeftRail.tsx`, `App.tsx` | owner session | typecheck + UI suite | VERIFIED |
| GM-13 | WebSocket handler fix | Socket dispatches through the current handler, so a knowledge event no longer resets an active search filter | `src/renderer/lib/ws.ts`, `App.tsx` | n/a | `tests/socket.test.ts` | VERIFIED |
| GM-14 | BOM indexing fix | A UTF-8 BOM no longer hides `# Heading`/front matter or breaks wikilinks | `src/server/core/knowledge.ts` | n/a | `tests/knowledge-bom.test.ts` (fails without fix) | VERIFIED |
| GM-15 | Graph degree performance | Single `UNION ALL` aggregation instead of a correlated OR-subquery per note | `db.graphNodeRows()` | n/a | knowledge + insight suites | VERIFIED |
| GM-16 | Styling | Palette, metric cards, insight rows, gate bars and flight-recorder timeline in the existing token system | `src/renderer/styles/app.css` | n/a | rendered UI tests | VERIFIED |
| GM-17 | Release documentation | Layer spec, feature inventory, final report, updated architecture and README status | `docs/INTELLIGENCE_LAYER.md`, this file, `docs/GOD_MODE_REPORT.md` | n/a | reviewed against code | VERIFIED |

## Not added (and why)

| Idea | Decision |
|---|---|
| Conversation history panel | Conversations are created per task (`conv_<taskId>`) with the same request/summary the Workshop already shows. A separate browser would duplicate the ledger rather than add information. |
| Live model/latency sparkline | `ai_runs` covers the knowledge pipeline only; a sparkline of orchestrator latency would need new instrumentation, not a new chart. Explicitly left out rather than faked. |
| Embedding-based contradiction graph | The existing contradiction scanner stores rows only when a real scan runs; adding an embedding model is an external credential and a heavy dependency. Not needed for this layer. |
| Auto-link suggestions | Would create unverified edges in the graph. The hygiene view reports orphans and duplicates instead, leaving the decision to the owner. |
