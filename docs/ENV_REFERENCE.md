# Environment reference — all 48 variables

Two facts before the table:

1. **No credential values ship with this repository, and none can be issued by it.** The five `SECRET`
   rows below must come from *your* accounts. A made-up key produces `401` errors, which is exactly
   the failure this project refuses to hide.
2. **Two secrets are generated locally and never need to be typed:** the owner token
   (`data/token.txt`, mode 0600, also printed once at startup) and the vault key (`data/vault.key`).
   Leave those variables empty unless you specifically want to choose your own.

## The five secrets you must obtain yourself

| Variable | Obtained from | Typical shape | Constraint |
|---|---|---|---|
| `JARVIS_GEMINI_API_KEY` | Google AI Studio → *Get API key* (aistudio.google.com/apikey) | starts `AIza…`, ~39 chars | must have Gemini API access enabled |
| `JARVIS_GEMINI_LIVE_MODEL` | not a secret: the exact Live model id listed for your key (see command below) | e.g. a `…-live-…` id from your own account | must be copied verbatim; a voice name is not a model id |
| `JARVIS_NIM_API_KEY` | build.nvidia.com → *Get API Key* | starts `nvapi-` | account must have access to the model you pick |
| `JARVIS_NIM_MODEL_*` | not secrets: exact ids from your NIM catalogue | e.g. `vendor/model-name` | one id per profile: `FAST`, `REASONING`, `CODING`, `TOOLUSE`, `VISION` |
| `JARVIS_BRAVE_API_KEY` | api.search.brave.com → *Subscribe* (free tier exists) | 32-char alphanumeric | needed only for `JARVIS_SEARCH_PROVIDER=brave` |

List the ids your key actually has, rather than trusting a catalogue page:

```bash
# Gemini — list models available to your key
curl "https://generativelanguage.googleapis.com/v1beta/models?key=$JARVIS_GEMINI_API_KEY"

# NVIDIA NIM — list models available to your key
curl -H "Authorization: Bearer $JARVIS_NIM_API_KEY" https://integrate.api.nvidia.com/v1/models
```

## Copy-paste block (Windows PowerShell, `C:\Users\thenu\Jarvis 5.0.1`)

Open `.env`, then edit **only the lines below**. Everything else already has a safe default.

```ini
# --- secrets you paste (never commit this file) ------------------------------
JARVIS_AUTH_TOKEN=            # 16+ chars; empty = app generates data/token.txt
JARVIS_VAULT_KEY=             # 32+ chars; empty = app generates data/vault.key
JARVIS_GEMINI_API_KEY=        # AIza...
JARVIS_GEMINI_LIVE_MODEL=     # exact Live model id from the list command above
JARVIS_NIM_API_KEY=           # nvapi-...
JARVIS_NIM_MODEL_FAST=
JARVIS_NIM_MODEL_REASONING=
JARVIS_NIM_MODEL_CODING=
JARVIS_NIM_MODEL_TOOLUSE=
JARVIS_NIM_MODEL_VISION=
JARVIS_SEARCH_PROVIDER=brave
JARVIS_BRAVE_API_KEY=

# --- the two paths you are most likely to change ----------------------------
JARVIS_ALLOWED_ROOTS=./data/workspace,./test-data
JARVIS_PORT=4173
```

Empty is a valid state for every one of these. An empty credential does not stop the app: the
feature reports `CONFIGURATION_REQUIRED`, and the rest of the system keeps working.

## How to confirm it is correct

```powershell
npm run config:check     # expect: RESULT: CONFIGURED
npm run doctor           # expect: no blocking problems (port free)
npm run build; npm start # then open http://localhost:4173 and paste the owner token
```

`config:check` prints each secret as `•••••• (N chars)` — it never shows a value. If something is
wrong you get an explicit line instead of a silent fallback:

```
INVALID   JARVIS_AUTH_TOKEN   •••••• (8 chars)        → token must be at least 16 characters
INVALID   JARVIS_PORT         abc                     → not a port number
MISSING   <variable>                                  → required and absent
```

Prefer not to keep provider keys in a file at all? Paste them once in **Settings → Models &
Credentials**; they are sealed into the vault (AES-256-GCM) and the environment values become
unnecessary. The vault passphrase rule is the same: rotating `JARVIS_VAULT_KEY` makes existing vault
entries unreadable.

## Every variable

| Variable | Group | Type | Secret | Default | Purpose |
|---|---|---|---|---|---|
| `NODE_ENV` | runtime | enum | | `production` | Runtime mode; `development` enables verbose logging |
| `JARVIS_ENV_FILE` | runtime | path | | `.env` | Config file to load; `off` disables file loading |
| `JARVIS_HOST` | runtime | string | | `0.0.0.0` | Interface the HTTP/WebSocket server binds to |
| `JARVIS_PORT` | runtime | port | | `4173` | One port for SPA + REST + WebSocket |
| `JARVIS_WEB_DIST` | runtime | path | | `./dist/web` | Built browser bundle |
| `JARVIS_AUTH_TOKEN` | security | string | **yes** | — | Owner token; empty = generated `data/token.txt` |
| `JARVIS_VAULT_KEY` | security | string | **yes** | — | Vault passphrase (SHA-256 → AES-256-GCM); empty = `data/vault.key` |
| `JARVIS_ALLOWED_ROOTS` | security | list | | `./data/workspace` | Filesystem roots every file tool is confined to |
| `JARVIS_CORS_ORIGINS` | security | list | | — | Extra allowed origins (same-host always allowed) |
| `JARVIS_MAX_BODY_KB` | security | int | | `1024` | Maximum API request body |
| `JARVIS_LOGIN_MAX_ATTEMPTS` | security | int | | `8` | Failed pairing attempts before throttling |
| `JARVIS_DATA_DIR` | database | path | | `./data` | Database, vault, token, backups, workspaces |
| `JARVIS_DB_PATH` | database | path | | — | SQLite file; empty = `<data dir>/jarvis.sqlite` |
| `JARVIS_INDEX_MAX_FILES` | knowledge | int | | `5000` | Files indexed per folder scan |
| `JARVIS_INDEX_MAX_FILE_BYTES` | knowledge | int | | `2000000` | Largest file the indexer reads |
| `JARVIS_MAX_WORKERS` | orchestration | int | | `3` | Parallel step workers |
| `JARVIS_GATE_REPAIR_CYCLES` | orchestration | int | | `2` | Bounded verification repair cycles |
| `JARVIS_CONFIRM_TIMEOUT_MS` | orchestration | int | | `300000` | How long a task waits for a permission answer |
| `JARVIS_VOICE_NAME` | voice | string | | `Charon` | Prebuilt voice name — a voice, never a model id |
| `JARVIS_GEMINI_LIVE_MODEL` | voice | string | | — | Exact Gemini Live model id |
| `JARVIS_GEMINI_BASE_URL` | voice | url | | `https://generativelanguage.googleapis.com` | Gemini base URL |
| `JARVIS_GEMINI_API_KEY` | voice | string | **yes** | — | Development bootstrap for the Gemini credential |
| `JARVIS_VOICE_RECONNECT_ATTEMPTS` | voice | int | | `5` | Reconnects before the Live session is DEGRADED |
| `JARVIS_NIM_BASE_URL` | nvidia | url | | `https://integrate.api.nvidia.com/v1` | NIM endpoint base |
| `JARVIS_NIM_API_KEY` | nvidia | string | **yes** | — | Development bootstrap for the NIM credential |
| `JARVIS_NIM_MAX_CONCURRENCY` | nvidia | int | | `2` | Per-profile concurrency ceiling |
| `JARVIS_NIM_TIMEOUT_MS` | nvidia | int | | `60000` | Per-request timeout |
| `JARVIS_NIM_MODEL_FAST` | nvidia | string | | — | Model id for `nim.fast` |
| `JARVIS_NIM_MODEL_REASONING` | nvidia | string | | — | Model id for `nim.reasoning` |
| `JARVIS_NIM_MODEL_CODING` | nvidia | string | | — | Model id for `nim.coding` |
| `JARVIS_NIM_MODEL_TOOLUSE` | nvidia | string | | — | Model id for `nim.tooluse` |
| `JARVIS_NIM_MODEL_VISION` | nvidia | string | | — | Model id for `nim.vision` |
| `JARVIS_SEARCH_PROVIDER` | search | enum | | `none` | `none` or `brave` |
| `JARVIS_BRAVE_API_KEY` | search | string | **yes** | — | Development bootstrap for web search |
| `JARVIS_FETCH_TIMEOUT_MS` | web | int | | `15000` | Outbound fetch / health check timeout |
| `JARVIS_FETCH_MAX_BYTES` | web | int | | `2000000` | Largest response body read |
| `JARVIS_MCP_TIMEOUT_MS` | mcp | int | | `30000` | One MCP tool call |
| `JARVIS_MCP_CHILD_PATH` | mcp | string | | — | PATH for stdio MCP children |
| `JARVIS_MCP_REGISTRY_URL` | mcp | url | | `https://registry.modelcontextprotocol.io/v0/servers` | Discovery registry |
| `JARVIS_APPS_ALLOWLIST` | desktop | list | | `notepad,calculator,paint,explorer,task-manager,control-panel,cmd` | Apps `desktop.launch_app` may start (Windows) |
| `JARVIS_SCREENSHOT_DIR` | desktop | path | | — | Empty = `<data dir>/screenshots` |
| `JARVIS_BACKUP_DIR` | backup | path | | — | Empty = `<data dir>/backups` |
| `JARVIS_BACKUP_RETENTION` | backup | int | | `20` | Automatic backups kept |
| `JARVIS_PUBLIC_APP_NAME` | frontend | string | | `J.A.R.V.I.S. 5.0` | Public HUD name |
| `JARVIS_PUBLIC_LOW_POWER` | frontend | bool | | `false` | Start the galaxy in low-power mode |
| `JARVIS_PUBLIC_MAX_GALAXY_NODES` | frontend | int | | `1500` | Render cap (totals always reported separately) |
| `JARVIS_LOG_LEVEL` | logging | enum | | `info` | Minimum log level; secrets redacted at all levels |
| `JARVIS_LOG_FILE` | logging | path | | — | Optional JSONL log file; empty = stdout only |

Only `JARVIS_PUBLIC_*` values ever reach the browser, through `GET /api/config`.
