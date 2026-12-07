# Configuration

J.A.R.V.I.S. 5.0 loads **every** setting through one validated module: `src/server/core/config.ts`.
No other file in the repository is allowed to read `process.env` — `npm run config:check` enforces
that rule and fails if a second reader appears.

```
shell environment  >  <repo>/.env  >  defaults declared in config.ts
```

A real environment variable always wins over the file, so a one-off value can be tested without
editing `.env`. `JARVIS_ENV_FILE=off` disables file loading entirely (useful for CI and for
reproducing a “clean machine” start).

## Bootstrap variables versus vault secrets

| | Environment (`JARVIS_*`, provider `*_API_KEY`) | Vault |
|---|---|---|
| Contains | ports, paths, limits, feature flags, **development** provider keys | the credentials the app actually uses |
| Storage | plain text in the shell or `.env` (git-ignored) | AES-256-GCM, key derived from `JARVIS_VAULT_KEY` or the generated `data/vault.key` (0600) |
| Display | names only, values shown as `•••••• (N chars)` | never displayed after saving |
| Rotation | edit `.env` and restart | re-enter in Settings → Models & Credentials |

Provider keys in the environment are labelled **development bootstrap**: they are convenient for a
first run on your own machine, and the vault is the recommended place for anything long-lived. On
Windows the vault file stays DPAPI-protected by the operating system's file permissions; nothing in
this repository weakens that.

## Diagnostics

```bash
npm run config:check     # read-only validator, never prints a secret
npm run doctor           # broader preflight; fixes what it safely can
npm run config:template  # regenerate .env.example from the schema
```

`config:check` reports one of six states per variable:

| Status | Meaning |
|---|---|
| `CONFIGURED` | set explicitly and valid |
| `DEFAULTED` | not set; the declared default is in force |
| `OPTIONAL` | not set and not needed for this feature |
| `SEALED` | a secret that is empty here because the vault holds it (never a failure) |
| `MISSING` | required and absent — the app refuses to start or the feature reports `CONFIGURATION_REQUIRED` |
| `INVALID` | present but malformed (bad port, bad URL, too short a secret) — never silently replaced |

It also checks the database (integrity + table count), the MCP registry URL, that the browser bundle
contains no secret material, and that no competing config file (`config.json`, `.env.local`, …)
exists.

Exit code is `0` only for `CONFIGURED`; anything else is a real problem to fix, not a warning.

## Validation rules

* Ports: integers `1–65535`.
* URLs: absolute `http(s)` URLs; a malformed value is reported as `INVALID`, not swapped for a default.
* Paths: resolved against the repository, created if missing, and logged as absolute paths.
* Secrets: `JARVIS_AUTH_TOKEN` ≥ 16 characters, `JARVIS_VAULT_KEY` ≥ 32 characters. Shorter values are
  rejected with an explanation rather than truncated.
* Numbers: bounded ranges (for example `JARVIS_MAX_BODY_KB` 16–10240).
* Enumerations: an unknown value fails validation (`JARVIS_LOG_LEVEL`, `JARVIS_SEARCH_PROVIDER`, …).

## What may reach the browser

Only `GET /api/config` — a whitelist of non-secret, owner-visible settings (app name, version,
voice name, low-power default, galaxy node cap, platform, feature flags). It is built from the
`PUBLIC_CONFIG_KEYS` list, never by filtering a full config object, so a new secret cannot leak by
accident. Tokens, keys and database paths never appear in the bundle, in responses, in logs or in
error messages; the log redactor strips anything that looks like a credential.

## Filling in your own `.env`

`config:check` already reports **CONFIGURED** with an empty `.env`, because every secret falls back
to a sealed local secret (generated token file, generated vault key) and every optional feature
reports `CONFIGURATION_REQUIRED` instead of failing. Editing `.env` is about *turning features on*,
not about making the app start.

What to fill, in order of usefulness:

| Variable | Minimum | What it unlocks | If you leave it empty |
|---|---|---|---|
| `JARVIS_AUTH_TOKEN` | 16 characters | a fixed owner token you choose instead of the generated one in `data/token.txt` | the app generates and stores one (mode 0600) |
| `JARVIS_VAULT_KEY` | 32 characters | a vault passphrase you control | a random key is generated in `data/vault.key`; **changing it later makes existing vault entries unreadable** |
| `GOOGLE_GEMINI_API_KEY` | — | Gemini text + **Gemini Live audio / Charon voice** | voice stays `CONFIGURATION_REQUIRED` |
| `JARVIS_GEMINI_LIVE_MODEL_ID` | — | the exact Live model id (a voice name is not a model id) | voice stays `CONFIGURATION_REQUIRED` |
| `NVIDIA_NIM_API_KEY` | — | NIM workers (synthesis, research briefs) | answers stay extractive and say so |
| `JARVIS_NIM_MODEL_ID` | — | the exact NIM model id for that key | workers stay `CONFIGURATION_REQUIRED` |
| `JARVIS_BRAVE_API_KEY` | — | web search in research tasks | research reports `CREDENTIAL_MISSING` |

Rules that matter:

* A malformed value is **rejected, not replaced**. A 12-character `JARVIS_AUTH_TOKEN` makes
  `config:check` exit with `ACTION REQUIRED` and `INVALID … (12 chars)`; the app will not start on a
  configuration it cannot honour.
* Secrets are only ever shown as `•••••• (N chars)`. `config:check` never prints a value.
* Provider keys in `.env` are labelled *development bootstrap*; the vault is the recommended home for
  anything long-lived.
* After editing `.env`, **restart the app** — configuration is read once at startup — then re-run
  `npm run config:check`. Nothing else is needed; no file is regenerated and no migration runs.

```bash
npm run config:check     # expect: RESULT: CONFIGURED
npm run start            # or: node dist/server/src/server/index.js
```

## The intelligence layer (orchestration)

The configuration model is deliberately small: you configure the NVIDIA provider
and model **once**, and the Gemini Live voice **once**. There is no per-agent
model screen, no per-task model choice, and no agent → model mapping to maintain.

```ini
JARVIS_NIM_API_KEY=nvapi-...
JARVIS_NIM_MAIN_MODEL=nvidia/nemotron-3-ultra-550b-a55b
JARVIS_GEMINI_API_KEY=AIza...
JARVIS_GEMINI_LIVE_MODEL=gemini-4-live
JARVIS_VOICE_NAME=Charon
```

That is the whole of it. `JARVIS_VOICE_NAME` is a **voice name**, never a model
id; `JARVIS_GEMINI_LIVE_MODEL` is a **model id**, never a voice.

### Policy keys (all new, all defaulted, all logged at startup)

| Variable | Default | What it changes |
|---|---|---|
| `JARVIS_NIM_MAIN_MODEL` | `nvidia/nemotron-3-ultra-550b-a55b` | The one central brain. Every agent role runs on it. |
| `JARVIS_NIM_REASONING_EFFORT` | `high` | Provider reasoning effort. Planning and review use it as-is; specialist writing steps down one level. |
| `JARVIS_AGENT_MAX_SPECIALISTS` | `4` | Ceiling on dynamic specialists for one task. |
| `JARVIS_AGENT_CONCURRENCY` | `3` | Specialists that may run at once. |
| `JARVIS_AGENT_TIMEOUT_MS` | `120000` | Wall-clock ceiling for one orchestrated task. |
| `JARVIS_AGENT_MAX_RETRIES` | `1` | Retries for a transient provider failure before the agent is reported failed. |
| `JARVIS_ORCHESTRATOR_REVIEW` | `true` | The brain must review before anything is called complete. |
| `JARVIS_VOICE_THINKING_LEVEL` | `MINIMAL` | `MINIMAL`/omitted is the fast Live path; `LOW`/`MEDIUM`/`HIGH` add background reasoning and require non-blocking function calls. |

`JARVIS_NIM_MODEL_FAST`, `_REASONING`, `_CODING`, `_TOOLUSE` and `_VISION` still
exist as **optional overrides**. Empty (the default) means "use the main brain",
so a fresh install needs no agent-level configuration at all. If you do set one,
the ledger records the model that actually ran, and the startup log names the
profile as an explicit override.

### How to prove the wiring

```bash
npm run config:check                  # 56 variables, RESULT: CONFIGURED
node scripts/verify-brain.mjs         # real provider probe + a real orchestrated task
node scripts/e2e-orchestration.mjs     # full pipeline through the HTTP API
curl -s -H "authorization: Bearer $(cat data/token.txt)" \
     http://localhost:4173/api/orchestration | head -40
```

`POST /api/orchestration/registry` asks the provider which model ids this
credential may actually use. If the configured brain id is not in that list, the
answer says so — and the system does **not** pick a different model.

## Where `.env` lives

`.env` sits next to `package.json`, is listed in `.gitignore`, and is never read by the frontend
build. `.env.example` is generated by `npm run config:template` and committed: it documents all 56
variables with their groups, defaults and consumers, and contains no values.

On Windows the same commands work in PowerShell:

```powershell
Copy-Item .env.example .env
notepad .env
npm run config:check
```
