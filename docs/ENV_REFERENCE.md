# Environment reference — all 56 variables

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
JARVIS_NIM_API_KEY=           # nvapi-...  (the ONE NVIDIA credential)
JARVIS_GEMINI_API_KEY=        # AIza...    (the Gemini Live credential)

# --- the intelligence layer: two model ids, nothing else --------------------
JARVIS_NIM_MAIN_MODEL=nvidia/nemotron-3-ultra-550b-a55b
JARVIS_GEMINI_LIVE_MODEL=gemini-4-live
JARVIS_VOICE_NAME=Charon

# --- optional behaviour knobs (defaults shown; delete the lines to use them) -
JARVIS_AGENT_MAX_SPECIALISTS=4
JARVIS_AGENT_CONCURRENCY=3
JARVIS_AGENT_TIMEOUT_MS=120000
JARVIS_AGENT_MAX_RETRIES=1
JARVIS_ORCHESTRATOR_REVIEW=true
JARVIS_NIM_REASONING_EFFORT=high
JARVIS_VOICE_THINKING_LEVEL=MINIMAL

# --- optional per-profile model overrides (leave EMPTY to use the brain) -----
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
| `NODE_ENV` | runtime | enum |  | `production` | Runtime mode; development enables verbose logging. |
| `JARVIS_ENV_FILE` | runtime | path |  | `.env` | Configuration file to load. Set to "off" to disable file loading. |
| `JARVIS_HOST` | runtime | string |  | `0.0.0.0` | Interface the HTTP/WebSocket server binds to. |
| `JARVIS_PORT` | runtime | port |  | `4173` | Single port serving the SPA, REST API and WebSocket. |
| `JARVIS_WEB_DIST` | runtime | path |  | `./dist/web` | Built browser bundle served by the backend. |
| `JARVIS_AUTH_TOKEN` | security | string | **yes** | — | Owner token required by the API and WebSocket. Empty = generated into data/token.txt. |
| `JARVIS_VAULT_KEY` | security | string | **yes** | — | Vault master passphrase (SHA-256 → AES-256-GCM). Empty = generated data/vault.key. |
| `JARVIS_ALLOWED_ROOTS` | security | list |  | `./data/workspace` | Comma-separated filesystem roots every file tool is confined to. |
| `JARVIS_CORS_ORIGINS` | security | list |  | — | Extra allowed origins. Same-host origins are always allowed. |
| `JARVIS_MAX_BODY_KB` | security | int |  | `1024` | Maximum JSON/API request body size in kilobytes. |
| `JARVIS_LOGIN_MAX_ATTEMPTS` | security | int |  | `8` | Failed pairing attempts per window before the IP is throttled. |
| `JARVIS_DATA_DIR` | database | path |  | `./data` | Directory holding the database, vault, token, backups and workspaces. |
| `JARVIS_DB_PATH` | database | path |  | — | SQLite file path. Empty = <data dir>/jarvis.sqlite. |
| `JARVIS_INDEX_MAX_FILES` | knowledge | int |  | `5000` | Upper bound of files indexed per folder scan. |
| `JARVIS_INDEX_MAX_FILE_BYTES` | knowledge | int |  | `2000000` | Largest file the indexer will read (larger files are reported as skipped). |
| `JARVIS_MAX_WORKERS` | orchestration | int |  | `3` | Parallel step workers. Keep low on shared/weak hardware. |
| `JARVIS_GATE_REPAIR_CYCLES` | orchestration | int |  | `2` | Bounded verification repair cycles before a task is reported as failed. |
| `JARVIS_CONFIRM_TIMEOUT_MS` | orchestration | int |  | `300000` | How long a task waits for the owner to answer a permission prompt. |
| `JARVIS_AGENT_MAX_SPECIALISTS` | orchestration | int |  | `4` | Ceiling on the number of dynamic specialist agents the central brain may run for one task. |
| `JARVIS_AGENT_CONCURRENCY` | orchestration | int |  | `3` | How many specialist agents may run in parallel inside one orchestrated task. |
| `JARVIS_AGENT_TIMEOUT_MS` | orchestration | int |  | `120000` | Wall-clock ceiling for one orchestrator-owned agent run before it is failed and its dependants are skipped. |
| `JARVIS_AGENT_MAX_RETRIES` | orchestration | int |  | `1` | Retries for a transient provider failure (unreachable or rate limited) before the agent is reported failed. |
| `JARVIS_ORCHESTRATOR_REVIEW` | orchestration | bool |  | `true` | Require the central brain to review agent output before a task may be reported complete. |
| `JARVIS_VOICE_NAME` | voice | string |  | `Charon` | Prebuilt voice name. This is a voice, never a model id. |
| `JARVIS_GEMINI_LIVE_MODEL` | voice | string |  | `gemini-4-live` | Exact Gemini Live model id. gemini-4-live is the current Stable Live model (it replaces gemini-3.8-live); the id is verified against the API key's model list at session start. |
| `JARVIS_VOICE_THINKING_LEVEL` | voice | enum |  | `MINIMAL` | Live thinking level. MINIMAL/omitted is the fast conversational path; LOW-MEDIUM-HIGH add background reasoning but require non-blocking function calls. |
| `JARVIS_GEMINI_BASE_URL` | voice | url |  | `https://generativelanguage.googleapis.com` | Gemini API base URL (metadata health check and Live session). |
| `JARVIS_GEMINI_API_KEY` | voice | string | **yes** | — | Development bootstrap only. Production: store the key in the vault (id google-gemini-primary). |
| `JARVIS_VOICE_RECONNECT_ATTEMPTS` | voice | int |  | `5` | Reconnect attempts before the Live session is marked DEGRADED. |
| `JARVIS_NIM_BASE_URL` | nvidia | url |  | `https://integrate.api.nvidia.com/v1` | NVIDIA NIM endpoint base URL. |
| `JARVIS_NIM_API_KEY` | nvidia | string | **yes** | — | Development bootstrap only. Production: store the key in the vault (id nvidia-nim-primary). |
| `JARVIS_NIM_MAX_CONCURRENCY` | nvidia | int |  | `2` | Per-profile concurrency ceiling for NIM calls. |
| `JARVIS_NIM_TIMEOUT_MS` | nvidia | int |  | `60000` | Per-request timeout for NIM calls. |
| `JARVIS_NIM_MAIN_MODEL` | nvidia | string |  | `nvidia/nemotron-3-ultra-550b-a55b` | The single central brain model. Every agent role runs on this model through the one NVIDIA credential; there is no per-agent model setting. |
| `JARVIS_NIM_REASONING_EFFORT` | nvidia | enum |  | `high` | Provider reasoning effort for the main brain (planning and review use it as-is; specialist writing steps one level down). |
| `JARVIS_NIM_MODEL_FAST` | nvidia | string |  | — | Optional override for the nim.fast profile only. Empty means it uses JARVIS_NIM_MAIN_MODEL. |
| `JARVIS_NIM_MODEL_REASONING` | nvidia | string |  | — | Optional override for the nim.reasoning profile, which is the central brain. Empty means JARVIS_NIM_MAIN_MODEL. |
| `JARVIS_NIM_MODEL_CODING` | nvidia | string |  | — | Optional override for the nim.coding profile only. Empty means JARVIS_NIM_MAIN_MODEL. |
| `JARVIS_NIM_MODEL_TOOLUSE` | nvidia | string |  | — | Optional override for the nim.tooluse profile only. Empty means JARVIS_NIM_MAIN_MODEL. |
| `JARVIS_NIM_MODEL_VISION` | nvidia | string |  | — | Optional override for the nim.vision profile only. Empty means JARVIS_NIM_MAIN_MODEL. |
| `JARVIS_SEARCH_PROVIDER` | search | enum |  | `none` | Web search provider used by research steps. |
| `JARVIS_BRAVE_API_KEY` | search | string | **yes** | — | Development bootstrap only. Production: store it in the vault (id brave-search). |
| `JARVIS_FETCH_TIMEOUT_MS` | web | int |  | `15000` | Timeout for outbound page fetches and provider health checks. |
| `JARVIS_FETCH_MAX_BYTES` | web | int |  | `2000000` | Largest response body the fetcher will read. |
| `JARVIS_MCP_TIMEOUT_MS` | mcp | int |  | `30000` | Timeout for one MCP tool call. |
| `JARVIS_MCP_CHILD_PATH` | mcp | string |  | — | PATH handed to stdio MCP child processes. Empty = inherit the platform default. |
| `JARVIS_MCP_REGISTRY_URL` | mcp | url |  | `https://registry.modelcontextprotocol.io/v0/servers` | Registry used by discovery. Failure is reported, never invented. |
| `JARVIS_APPS_ALLOWLIST` | desktop | list |  | `notepad,calculator,paint,explorer,task-manager,control-panel,cmd` | Applications desktop.launch_app may start (Windows only). |
| `JARVIS_SCREENSHOT_DIR` | desktop | path |  | — | Where screenshots are stored. Empty = <data dir>/screenshots. |
| `JARVIS_BACKUP_DIR` | backup | path |  | — | Backup directory. Empty = <data dir>/backups. |
| `JARVIS_BACKUP_RETENTION` | backup | int |  | `20` | Number of automatic backups kept (oldest removed first). |
| `JARVIS_PUBLIC_APP_NAME` | frontend | string |  | `J.A.R.V.I.S. 5.0` | Product name shown in the HUD (public setting). |
| `JARVIS_PUBLIC_LOW_POWER` | frontend | bool |  | `false` | Start the galaxy in low-power mode (public setting). |
| `JARVIS_PUBLIC_MAX_GALAXY_NODES` | frontend | int |  | `1500` | Galaxy render cap; totals are always reported separately (public setting). |
| `JARVIS_LOG_LEVEL` | logging | enum |  | `info` | Minimum log level. Secrets are redacted at every level. |
| `JARVIS_LOG_FILE` | logging | path |  | — | Optional JSONL log file. Empty = stdout only. |

Only `JARVIS_PUBLIC_*` values ever reach the browser, through `GET /api/config`.

## The two values that configure the entire intelligence layer

You configure the provider and the model **once**. There is no per-agent model
screen, no per-task model choice and no agent → model table to maintain.

| What you are configuring | Variable | Default in this build |
|---|---|---|
| The single central brain (NVIDIA) | `JARVIS_NIM_MAIN_MODEL` | `nvidia/nemotron-3-ultra-550b-a55b` |
| The conversation layer (Gemini Live) | `JARVIS_GEMINI_LIVE_MODEL` | `gemini-4-live` |
| The spoken voice (a voice, not a model) | `JARVIS_VOICE_NAME` | `Charon` |

Everything else on the intelligence side is a *behaviour* knob with a sane
default: `JARVIS_AGENT_MAX_SPECIALISTS` (4), `JARVIS_AGENT_CONCURRENCY` (3),
`JARVIS_AGENT_TIMEOUT_MS` (120000), `JARVIS_AGENT_MAX_RETRIES` (1),
`JARVIS_ORCHESTRATOR_REVIEW` (true), `JARVIS_NIM_REASONING_EFFORT` (high) and
`JARVIS_VOICE_THINKING_LEVEL` (MINIMAL).

The five `JARVIS_NIM_MODEL_*` profile variables still exist but are **optional
overrides**. Left empty — which is the default — every profile, and therefore
every specialist agent, runs on `JARVIS_NIM_MAIN_MODEL` with the single NVIDIA
credential. Changing one of them is the only way to make an agent use a
different model, and the ledger always records which model actually ran.
