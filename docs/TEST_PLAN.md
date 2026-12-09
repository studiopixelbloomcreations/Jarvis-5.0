# Test plan and results

Latest run: **`npx vitest run` â†’ 12 files / 86 tests, all passing, 4.7 s** (`docs/test-report.txt` is the
verbatim reporter output). Rerun any time; the suite needs no network and no credentials.

## Suites

| File | Tests | What it proves |
|---|---|---|
| `tests/api.test.ts` | 8 | auth (missing/wrong/valid token), cross-origin rejection, schema validation, no credential leakage, restart persistence via a second service instance |
| `tests/knowledge.test.ts` | 11 | markdown indexing, stable content ids, same name in two folders, incremental re-index, wikilink edges, FTS search with provenance, honest "no match", FTS/graph invariants, capture-and-read-back, deletion reconciliation, cheap totals not bounded by a render limit, idempotent capture, index reconciliation for files deleted while the app was offline |
| `tests/security.test.ts` | 10 | traversal, absolute escape, symlink escape, unallowlisted shell (before and after confirmation), schema rejection, confirmation for high-impact delete, emergency stop, log redaction, credential-shaped memory, vault-at-rest, document prompt injection |
| `tests/orchestrator.test.ts` | 8 | full task runs: memory capture through all four gates, grounded answer citing only retrieved notes, honest no-match, deterministic arithmetic re-verification, real telemetry, research blocked without a search provider, permission-wait then cancel, queued-task cancellation |
| `tests/verification.test.ts` | 7 | each gate's failure mode and the success path, including secret-carrying evidence, repair-then-pass, and automatic repair of a dangling graph edge during a live task |
| `tests/mcp.test.ts` | 6 | registry candidate is `REVIEW_REQUIRED` not connected; stdio connect + initialize + tool listing; invoke refused before grant; scoped grant allows invoke; health `DEGRADED` after revoke; discovery failure invents nothing |
| `tests/incidents.test.ts` | 6 | sanitised incident, dedup, hypothesis-only fix, verification refused without a regression test, reopen on recurrence, verified playbooks only |
| `tests/backup.test.ts` | 4 | backup + integrity check, restore with pre-rollback copy, missing-backup refusal, staged update gate |
| `tests/models.test.ts` | 8 | placeholder ids rejected, `HEALTHY` only when the exact id is listed, `DEGRADED` when the catalogue lacks it, `UNAVAILABLE` on a rejected key, Gemini Live id validated separately from the Charon voice name, missing credential refusal, `RATE_LIMITED` plus breaker short-circuit, actual model id returned to the caller |
| `tests/lifecycle.test.ts` | 8 | interrupted-task recovery, duplicate memory, contradiction memory, soft delete + audit, export safety, file-deletion graph reconciliation, stable ids across re-index |
| `tests/build.test.ts` | 4 | manifest scripts, no Electron/Tauri dependency, no real credentials in committed config, built bundle references only same-origin endpoints |
| `tests/ui/render.test.tsx` | 5 | jsdom component tests: left rail with real counts, node inspector with provenance and neighbours, reactor shows `offline`/`not configured` (never fake listening), Workshop renders criteria + gates + evidence, dock submits and clears |

## Provider tests

`tests/models.test.ts` runs the provider client against a **local stub HTTP server**, so client logic
(health semantics, redaction, breaker, model-id echo) is verified without a paid key. The stub is a test
double for the remote provider; nothing inside the product is mocked.

## Not covered here (stated, not hidden)

| Item | State | Why |
|---|---|---|
| Gemini Live audio session, Charon voice, barge-in | BLOCKED | no Google credential; procedure in `docs/MODEL_SETUP.md` Â§1 |
| Real NIM inference | CONFIGURATION REQUIRED | no `nvapi-` key; health path is verified against the stub |
| Windows launch/clipboard/screenshot | HARDWARE LIMITED | Linux host; adapters return `PLATFORM_UNSUPPORTED` |
| WebGL scene rendering | **VERIFIED (software WebGL)** | `npm run verify:browser` drives Chromium through Playwright: real canvas, real frame stats, real pointer clicks. Frame rate (11â€“19 fps) reflects software rasterisation, not GPU performance; see `docs/VALIDATION_2026-12.md` |
| Browser E2E journey replay (Playwright) | **VERIFIED** | `scripts/e2e-browser.mjs`: pairing â†’ galaxy â†’ filter â†’ node selection â†’ command dock, 17/17 checks |
| Target-PC performance | NOT RUN | must be measured on the owner's hardware; the HUD shows live fps/frame-time |
| Clean Windows install | NOT RUN | Linux environment |

## Regression discipline

Every incident in `docs/INCIDENT_LEARNING.md` that reached `VERIFIED` references a test in this list.
`promoteToVerified()` refuses without a regression test id, so the link cannot be claimed falsely.

## Verification scripts added December 2026

| Script | Scope | Last result |
|---|---|---|
| `npm run verify:knowledge` | import idempotency, search matrix, listings; `--mutate` adds edit/move/delete/restore | 30/30 (read-only), 47/47 (with `--mutate`) |
| `npm run verify:retrieval` | four grounded-answer tasks: routing, evidence, four gates, honest method line | 28/28 |
| `npm run verify:mcp` | registry discovery â†’ register â†’ connect â†’ grant â†’ invoke â†’ revoke â†’ disconnect â†’ remove | 19/19 |
| `npm run verify:browser` | built SPA in Chromium: rendering, filtering, selection, command dock | 17/17 |
| `npm run test-data` | regenerates the 55-note corpus deterministically | 55 notes, 0 unresolved links |

Playwright is not a runtime dependency of the app. Install it only when running the browser suite:

```bash
npm i -D playwright && npx playwright install chromium
```

On a machine that already has Chromium under `~/.cache/ms-playwright`, `PLAYWRIGHT_PATH` can point at
an existing installation instead. Without a launchable browser the script exits with code 2 and says
so â€” it never reports a pass it did not observe.


## Central brain and dynamic agents (December 2026)

| Area | Method | Result |
|---|---|---|
| Brain planning, specialist selection, coordination, review | `tests/brain.test.ts` (stub provider, production code paths) | VERIFIED â€” 13 tests |
| Dynamic role creation for a novel task | `tests/brain.test.ts` â†’ `sp:dyn_*` step + `roleOrigin: "dynamic"` evidence | VERIFIED |
| Concurrency ceiling and no duplicate agent runs | `tests/brain.test.ts` (observed max in-flight â‰¤ ceiling, one call per role) | VERIFIED |
| Provider outage, rate limit, unconfigured brain | `tests/brain.test.ts` + `scripts/verify-brain.mjs` | VERIFIED (BLOCKED/PARTIAL, never fabricated) |
| Model substitution detection | `tests/brain.test.ts` (`INTERNAL_DEFECT` + actual id recorded) | VERIFIED |
| Review rejection blocks completion | `tests/brain.test.ts` (`PARTIAL`, `GATE_FAILED`) | VERIFIED |
| SSE streaming and tool calls | `tests/brain.test.ts` + `scripts/verify-brain.mjs` (real probe when a key exists) | VERIFIED (client logic); live provider CONFIGURATION_REQUIRED |
| Full pipeline through HTTP | `scripts/e2e-orchestration.mjs` | VERIFIED â€” 23/23 |
| Live model id verification and delegation contract | `tests/brain.test.ts`; `scripts/verify-brain.mjs` | VERIFIED (catalogue check); real audio CONFIGURATION_REQUIRED |
| Real NVIDIA inference / real Live audio | requires `JARVIS_NIM_API_KEY` / `JARVIS_GEMINI_API_KEY` | NOT RUN â€” no keys on this machine, reported honestly |

## Intelligence layer (December 2026)

| Suite | Coverage | Result |
|---|---|---|
| `tests/insight.test.ts` | pure graph analytics, percentile and timeline ordering; API search, analytics, hygiene, performance, playbooks, timeline, observability | VERIFIED â€” 14 tests |
| `tests/socket.test.ts` | replaceable WebSocket frame handler (stale-closure regression) | VERIFIED â€” 2 tests |
| `tests/ui/intelligence.test.tsx` | palette, insights sheet, systems sheet, workshop flight recorder, evolution tabs | VERIFIED â€” 7 tests |
| `tests/knowledge-bom.test.ts` | UTF-8 BOM indexing, front matter and wikilink resolution | VERIFIED â€” 1 test (proven to fail without the fix) |

Full suite after the upgrade and the Phase 4 merge: 32 files / 240 tests passing (`npm test`), strict typecheck clean,
production build clean. Measured endpoint latency and bundle sizes are in `docs/INTELLIGENCE_LAYER.md`.

