# Test plan and results

Latest run: **`npx vitest run` → 12 files / 86 tests, all passing, 4.7 s** (`docs/test-report.txt` is the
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
| Gemini Live audio session, Charon voice, barge-in | BLOCKED | no Google credential; procedure in `docs/MODEL_SETUP.md` §1 |
| Real NIM inference | CONFIGURATION REQUIRED | no `nvapi-` key; health path is verified against the stub |
| Windows launch/clipboard/screenshot | HARDWARE LIMITED | Linux host; adapters return `PLATFORM_UNSUPPORTED` |
| WebGL scene rendering | NOT RUN | the sandbox has no browser system libraries (`libnspr4`/`libnss3`) and no root to install them; DOM/React logic is covered in jsdom |
| Browser E2E journey replay (Playwright) | BLOCKED | same reason; run `npx playwright test` on a machine with browser deps |
| Target-PC performance | NOT RUN | must be measured on the owner's hardware; the HUD shows live fps/frame-time |
| Clean Windows install | NOT RUN | Linux environment |

## Regression discipline

Every incident in `docs/INCIDENT_LEARNING.md` that reached `VERIFIED` references a test in this list.
`promoteToVerified()` refuses without a regression test id, so the link cannot be claimed falsely.
