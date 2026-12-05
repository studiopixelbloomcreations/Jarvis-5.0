# J.A.R.V.I.S. 5.0 — final verification report

Date: 2026-12-05 · Build host: Linux, Node 20.20.2, npm 10.8.2, 2 cores / ~2 GB
Project root: `/home/user/jarvis` · Runtime: browser-only (React + TypeScript) with a local Node service — **no Electron, no Tauri** (owner override, ADR-001).

---

## 1. Run it

```bash
cd /home/user/jarvis
npm ci            # dependencies (already installed here)
npm run build     # tsc server + vite web → dist/
npm start         # or: node dist/server/src/server/index.js
```

Open **http://localhost:4173** and paste the owner token:

```
kmssRkLLhfRau_cIbf-oYfNSrVQLD_2BVkZpW5jlWSY
```

The token is also in `data/token.txt` and printed at every startup. It is stored in `sessionStorage` only; the server compares it with `timingSafeEqual`. If you run it elsewhere, `JARVIS_PORT`, `JARVIS_DATA_DIR`, `JARVIS_ALLOWED_ROOTS` and `JARVIS_AUTH_TOKEN` override the defaults.

The service is **already running in this workspace** on port 4173 (bound `0.0.0.0`, so the live preview URL for this sandbox works too). State at handover: 5 indexed starter notes, 0 incidents, one completed example task.

Verification commands:

```bash
npx tsc -p tsconfig.json --noEmit        # renderer types
npx tsc -p tsconfig.server.json --noEmit  # server types
npx vitest run                            # 12 files / 86 tests
```

---

## 2. Test report (executed just now)

| Run | Result |
|---|---|
| Renderer typecheck | clean (exit 0) |
| Server typecheck | clean (exit 0) |
| `npx vite build` | success — `dist/web/assets/index-9hjlV5Ne.js` 689.82 kB (186.08 kB gzip), CSS 14.01 kB |
| `npx vitest run` | **12 files / 86 tests passed, 0 failed, 4.6 s** (verbatim output: `docs/test-report.txt`) |
| Live end-to-end harness | 5/5 task journeys `COMPLETE` with **G1–G4 all PASS**; the research journey stops honestly at `BLOCKED` / `CREDENTIAL_MISSING` |

Journeys proven over HTTP against the running build: `good morning` (real CPU/memory telemetry), `remember that …` (memory row + galaxy note + read-back), `find the note about model routing` (grounded, cited), `calculate 12 * (3 + 4)` → `84` (independent recompute in G2), verification-gate question, research request (blocked, no search provider).

Test inventory: API/auth 8 · knowledge 11 · security 10 · orchestrator 9 · verification 7 · MCP 6 · incidents 6 · models 8 · lifecycle 8 · backup/update 4 · build hygiene 4 · HUD render (jsdom) 5.

---

## 3. Mock / placeholder audit

| Question | Answer |
|---|---|
| Are there mocks in the product code? | **No.** No `TODO`, `FIXME`, stub module, fake sleep-based success, or hard-coded canned answer. `src/` contains no mock/fixture imports. |
| Are there test doubles? | Yes, and only in tests: a stdio MCP server fixture (`tests/fixtures/echo-mcp-server.mjs`) and a local HTTP stub for provider health/rate-limit semantics (`tests/models.test.ts`). The product calls the real protocols. |
| Placeholder model ids? | Yes, deliberately: `SET_VALIDATED_NIM_MODEL_ID`, `SET_VALIDATED_GEMINI_LIVE_MODEL_ID`. Anything starting with `SET_` is rejected at call time, so a placeholder can never masquerade as a working model. |
| Demo content? | `data/workspace/*` starter notes are clearly marked as illustrative sample data, not user data. |
| Fake completion? | **No.** A task reaches `COMPLETE` only if all four gates pass; missing providers produce `BLOCKED`/`PARTIAL` with the exact remediation. |

---

## 4. Specification traceability

94 numbered requirements mapped in `docs/AUDIT.md` (plus the 10 demo journeys):

**PASS 63 · IMPLEMENTED (code, no direct test) 7 · PARTIAL 6 · BLOCKED 5 · NOT_APPLICABLE 2 · NOT_RUN 1**
Journeys: PASS 5 · PARTIAL 1 · BLOCKED 3 · NOT_IMPLEMENTED 1.

Nothing was upgraded without evidence. The blocked/partial items are the real boundaries of this host, listed in §7.

### Deliberate deviations (documented, not hidden)

1. **Browser-only instead of Electron** — mandated by the owner's override; `safeStorage`, tray, global shortcuts and floating orb are therefore `NOT_APPLICABLE`/`UNSUPPORTED`. Credentials use an AES-256-GCM vault with a local key file (see the limitation in `docs/SECURITY.md` §3).
2. **No autonomous application of self-generated source code** — repairs produce verified playbooks and compiler-gated staging snapshots; live source is never rewritten in-process.
3. **Provider-dependent features are not simulated** — Gemini Live, NIM inference, web research and account connectors stay `CONFIGURATION_REQUIRED` until real credentials exist.

---

## 5. Security audit

Implemented and tested: owner-token auth on every route (health excepted), cross-origin rejection for state-changing calls, path canonicalisation against allowed roots (traversal/symlink/NUL/UNC), shell allowlist with `shell: false` and no user-supplied arguments, five-tier permission manager with emergency stop, confirmation-before-high-impact with the exact effect preview, AES-256-GCM credential vault (ids only in the DB/API/UI), log redaction, secret rejection in memory and evidence, brute-force protection on login, prompt-injection treated as data (documents, web pages, MCP descriptions), MCP tools disabled until scoped grants, and audit records for every tool decision.

Renderer bundle: no credential, no provider URL, no Node API — scanned by `tests/build.test.ts`.

Residual risks stated plainly: the vault key sits next to the database unless `JARVIS_VAULT_KEY` is supplied from an OS secret store; the service has no TLS, so keep it on localhost or behind a reverse proxy.

---

## 6. Knowledge galaxy and MCP

**Galaxy** — index of real markdown from `JARVIS_ALLOWED_ROOTS`; ids are `sha1(realpath)` so a rename/reorder never reshuffles identity; FTS5 search with provenance; wikilink + title-mention edges; invariants (unique ids, unique paths, no dangling edges, FTS↔notes parity) checked by G4 and repaired automatically; inspector shows provenance and neighbours; fly-to-source, filters, hubs (`graph`), path tracing; low-power mode, reduced motion, label caps and a non-WebGL list fallback. Startup reconciles rows for files deleted while the app was offline.

**MCP** — real client for stdio and streamable-HTTP transports using only the Node standard library. Lifecycle proven against a live stdio server: register → `REVIEW_REQUIRED` (not connected) → connect + `initialize` + `tools/list` → per-tool grant → `tools/call` → health check → revoke (state degrades). Registry discovery failure yields no invented entries. Discovered ≠ connected ≠ healthy ≠ authorised is enforced as four separate states.

---

## 7. Honest limitations (with the exact action to clear each)

| # | Limitation | Status | To clear it |
|---|---|---|---|
| 1 | Gemini Live voice + Charon never exercised (no Google credential) | BLOCKED | Add key in Settings → Models, set the exact Live model id, health-check, then talk and interrupt (`docs/MODEL_SETUP.md` §1) |
| 2 | NIM workers never ran real inference (no `nvapi-` key) | CONFIGURATION REQUIRED | Store the key, set exact model ids per profile, health-check each (§2) |
| 3 | Web research needs a search provider | CONFIGURATION REQUIRED | Brave Search key + `search.credentialRef` (§3) |
| 4 | Windows app launching, clipboard, screenshot | HARDWARE LIMITED | Run the app on the Windows host; adapters are gated to `win32` and return `PLATFORM_UNSUPPORTED` elsewhere |
| 5 | Account connectors (calendar/mail/media) | CONFIGURATION REQUIRED | Supply OAuth clients; nothing pretends an account exists |
| 6 | Browser E2E replay (Playwright) on this host | BLOCKED | Sandbox lacks `libnspr4`/`libnss3` and has no root to install them; run `npx playwright test` on a normal desktop. React/DOM behaviour is covered by 5 jsdom tests instead |
| 7 | 3D scene rendering in a real GPU browser | NOT RUN | Open the preview in your browser — the HUD shows live `fps · drawMs` so you can judge it on your own hardware |
| 8 | Target-PC performance numbers (i3-3240) | NOT RUN | Measure on that machine; nothing here claims a performance figure |
| 9 | Clean Windows install | NOT RUN | Needs a Windows host |

---

## 8. What's in the box

```
src/server/core/      env logging vault db events paths capabilities permissions knowledge
                      memory incidents models agents planner verification orchestrator mcp
                      voice updates services
src/server/tools/     types fsTools systemTools desktopTools webTools miscTools index (gateway)
src/server/           app.ts (HTTP + SPA + WS)  index.ts (boot, signals)
src/renderer/         App + Galaxy Reactor LeftRail TopControls RightRail CommandDock
                      panels: Workshop Apps Memory Incidents Settings · lib/ api ws useVoice colors
src/shared/           contracts.ts (Zod schemas shared by both halves)
tests/                12 suites, 86 tests, MCP fixture
docs/                 ARCHITECTURE (ADRs) · AGENTS (48 roles) · SKILLS · SECURITY · MODEL_SETUP
                      INCIDENT_LEARNING · TEST_PLAN · test-report.txt · RELEASE_CHECKLIST
                      AUDIT (traceability) · BUILD_PROGRESS
data/                 jarvis.sqlite · token.txt · vault.key · workspace/ (starter corpus) · backups/
```

Release state for this build: **PARTIAL, and honestly so** — every requirement that can be satisfied without a paid provider or a Windows host is implemented and tested; the rest is labelled with the exact action needed to move it to PASS.
