# J.A.R.V.I.S. 5.0

A voice-first personal assistant with a **browser UI**, a **local Node.js backend**, **SQLite + FTS5** persistence, a **Three.js knowledge galaxy**, a durable task ledger, a central permission manager, four independent verification gates, incident learning, and a real **MCP** client.

This build follows the supplied build pack (`docs/spec/`) except where the owner's later executive override is authoritative: **the runtime is browser-only — no Electron, no Tauri** (see ADR-001 in `docs/ARCHITECTURE.md`).

## Honest status

| Area | State |
|---|---|
| App boots, migrates, persists, restarts | VERIFIED (API + integration tests) |
| Knowledge indexing / FTS / graph invariants | VERIFIED (automated suites, see docs/TEST_PLAN.md) |
| Task orchestration, permission gate, four gates, cancellation, confirmation | VERIFIED |
| MCP client (stdio) connect → enumerate → enable → invoke → revoke | VERIFIED against a real stdio MCP server fixture |
| Backup / integrity / rollback / staged-update gate | VERIFIED |
| Central brain (NVIDIA `nvidia/nemotron-3-ultra-550b-a55b`), dynamic specialists, coordination and review | VERIFIED against the production code paths with a stub provider (`tests/brain.test.ts`, `scripts/e2e-orchestration.mjs` 23/23). Real inference awaits a NIM key — `node scripts/verify-brain.mjs` runs it the moment one exists. |
| Gemini Live voice (`gemini-4-live`) + Charon | **IMPLEMENTED, NOT VERIFIED** — the model id and delegation contract are tested, but no Google credential exists here, so no real audio session has run |
| Windows-only desktop actions (launch app, clipboard, screenshot) | IMPLEMENTED, gated to `win32`; **HARDWARE LIMITED** on Linux |
| Account connectors (Spotify/YouTube/calendar/mail) | **CONFIGURATION REQUIRED** — no OAuth clients supplied |
| Browser E2E (Playwright) | VERIFIED — 17/17 against the built UI (software GL, assertion-grade) |
| Intelligence & observability layer (search, graph communities, hygiene, playbooks, telemetry, flight recorder) | VERIFIED — 7 read-only routes, 24 new tests, live smoke run on a throwaway data directory, and the Phase-4 independent harness at 14/14 (see `docs/INTELLIGENCE_LAYER.md`, `docs/verification/independent-run-merged.json`) |

Nothing in this repository claims a capability that the tests do not support.

## Requirements

- Node.js **20 or 22 LTS** (`engines: >=20 <27`; verified on 20.20.2 and with `better-sqlite3` 12.11.1)
- npm 10+
- ~300 MB disk for `node_modules` (native `better-sqlite3` uses a prebuilt binary)
- No GPU requirement. The galaxy degrades to a low-power mode and a list fallback.

## Install, build, run

Windows users: see `docs/WINDOWS_SETUP.md` (PowerShell commands) and `npm run doctor` for a preflight check.

```bash
npm ci            # or npm install
npm run build     # backend (tsc) + frontend (vite) → dist/
npm start         # serves the API and the built UI on http://localhost:4173
```

Development (server watch + Vite dev server):

```bash
npm run dev               # backend on :4173 with tsx watch
npm run build:web -- --watch   # optional: frontend dev build
```

The backend prints a one-time **owner token** at startup. Open the app and paste it to pair the browser (it is kept in `sessionStorage` only). The token is also written to `data/token.txt` (mode 0600).

### Configuration

| Variable | Purpose |
|---|---|
| `JARVIS_PORT` | HTTP port (default `4173`) |
| `JARVIS_DATA_DIR` | Data directory (default `./data`) |
| `JARVIS_ALLOWED_ROOTS` | Comma-separated filesystem roots the tool layer may touch (default `./data/workspace`) |
| `JARVIS_AUTH_TOKEN` | Fixed owner token instead of the generated one (16+ chars; shorter values are ignored with a warning) |
| `JARVIS_VAULT_KEY` | Vault master passphrase (32+ chars; hashed with SHA-256 to the AES-256-GCM key) |
| `GOOGLE_GEMINI_API_KEY` | Development bootstrap for the Gemini credential (prefer the in-app vault) |
| `NVIDIA_NIM_API_KEY` | Development bootstrap for the NIM credential |

Variables can be set in the shell or written to a `.env` file next to `package.json` — it is read at
startup, and a real environment variable always wins over the file. `.env` is git-ignored;
`.env.example` is a committed **template with no values**, so never put secrets in it.
Real provider credentials belong in the encrypted vault (`Settings → Models & Credentials`), never in
files, logs or the renderer.

```powershell
Copy-Item .env.example .env     # then edit .env
npm run config:check            # CONFIGURED / MISSING / INVALID / OPTIONAL / SEALED per variable
npm run doctor                  # broader preflight; shows which keys the file supplied (names only)
```

Full reference — every variable, its group, its validation rule and what may reach the browser:
[docs/CONFIGURATION.md](docs/CONFIGURATION.md), and the complete per-variable reference with where
each credential comes from: [docs/ENV_REFERENCE.md](docs/ENV_REFERENCE.md). Only `src/server/core/config.ts` reads
`process.env`; `npm run config:check` fails the build if a second reader appears.

## First five minutes

1. Start the app, pair with the token.
2. Press **LEARN** to index `data/workspace` (starter notes included) — real counts appear in the galaxy.
3. In the dock type `good morning` → real telemetry, four gates, Workshop card.
4. Type `remember that the release train leaves on Thursday` → memory + galaxy note.
5. Type `find the note about model routing` → grounded answer citing the actual note.
6. Open **Settings → Models** to add a Google/NIM credential and health-check the profiles.
7. Press **Ctrl/Cmd+K** for the command palette: search every note, task, agent, skill and artifact
   from one field, or jump to Insights, Systems, the Workshop and other panels.

The **Insights** sheet explains the graph (communities, hubs, bridges, orphans, duplicates, broken
links, stale notes) and lets you light up a whole community in the galaxy. **Systems** shows
measured runtime and ledger telemetry — memory, database size, task p50/p95, gate pass rates, model
latency and queue depth — sampled every five seconds. Nothing in either sheet is estimated; the
numbers come from `/api/graph/analytics`, `/api/knowledge/health` and `/api/observability`
(see `docs/INTELLIGENCE_LAYER.md`).

## Scripts

| Command | What it does |
|---|---|
| `npm run typecheck` | strict TypeScript over server + renderer |
| `npm test` | full suite (node + jsdom projects) |
| `npm run build` | production build of both halves |
| `npm run backup` | database snapshot with integrity check |
| `npm run mcp:probe` | connect to a registered MCP server and print its tools |
| `npm run config:check` | validate the whole configuration; exit 0 only when CONFIGURED |
| `npm run config:template` | regenerate the committed, secrets-free `.env.example` |
| `npm run test-data` | regenerate the 55-note validation corpus in `test-data/jarvis-validation` |
| `npm run verify:knowledge` | import + search + CRUD verification against a running backend |
| `npm run verify:retrieval` | grounded-answer verification (sources cited, four gates) |
| `npm run verify:mcp` | registry → register → connect → grant → invoke → revoke → remove |
| `npm run verify:browser` | Chromium end-to-end test of the built UI (needs Playwright) |
| `scripts\install-jarvis-command.ps1` | one-time install of the version-explicit `jarvis5` / `jarvis-5.0` commands on PATH (Windows); takes over the generic `jarvis` name by shadowing, never deleting |
| `jarvis5` / `jarvis-5.0` / `jarvis 5.0` | start in the background, print your token, open the browser |
| `jarvis5 status|logs|stop|restart|token|open|build` | manage the running instance |
| `bash scripts/jarvis.sh …` | the same launcher for macOS / Linux |
| `npm run verify:brain` | real provider probe + a real orchestrated task (needs `JARVIS_NIM_API_KEY`) |
| `npm run verify:orchestration` | full pipeline through the HTTP API against a labelled local provider stub |

Documentation: [docs/ORCHESTRATION.md](docs/ORCHESTRATION.md) (brain, roles, limits, failure
semantics), [docs/CONFIGURATION.md](docs/CONFIGURATION.md) (the two model ids you configure),
[docs/INTELLIGENCE_LAYER.md](docs/INTELLIGENCE_LAYER.md) (search, graph analytics, hygiene,
playbooks, telemetry, flight recorder), [docs/FEATURE_INVENTORY.md](docs/FEATURE_INVENTORY.md)
(what this build added and how each item is tested),
[docs/VERIFICATION_ORCHESTRATION_2026-12.md](docs/VERIFICATION_ORCHESTRATION_2026-12.md) (evidence).

## Layout

```
src/server/       Express API, WebSocket hub, orchestrator, tools, providers, MCP, voice
src/renderer/     React HUD: galaxy, rails, dock, workshop, apps, settings, memory, incidents
src/shared/       Zod contracts shared by both halves
tests/            API, knowledge, security, orchestrator, verification, MCP, incidents, backup, build, UI
docs/             architecture, agents, skills, security, model setup, test plan, release checklist, audit
data/             runtime state (SQLite, vault, workspace roots) — never committed
```

## Repository sync

This workspace mirrors to <https://github.com/studiopixelbloomcreations/Jarvis-5.0> (branch `master`).
`scripts/sync.sh` commits and pushes any change, and a `post-commit` hook runs it automatically, so the
repository always matches the working tree. Authentication (PAT or SSH deploy key) and the exact
commands are in `docs/GITHUB_SYNC.md`. Runtime state (`data/`, `dist/`, `node_modules/`) is never
committed.

## Known limitations

- No account integration is faked: connectors show `CONFIGURATION_REQUIRED` until real OAuth credentials exist.
- Web search needs a Brave Search key; until then the tool reports `CREDENTIAL_MISSING` **before** asking for consent.
- Windows-only capabilities are refused with `PLATFORM_UNSUPPORTED` on other platforms.
- The galaxy renders up to 5,000 nodes with bounded labels; extremely large vaults fall back to filtered views.
- Auto-promotion of new source code is deliberately not implemented; staged updates back up the database, run a compiler gate, and support rollback (see `docs/INCIDENT_LEARNING.md`).
