# Troubleshooting

Start with `npm run doctor` — it checks Node, the SQLite driver, the build output, the port and the
data directory, and prints the exact fix for whatever fails.

---

## `npm ci` fails building better-sqlite3 (`gyp ERR! find VS`)

**Cause:** the native module has no prebuilt binary for your Node version, so npm tries to compile it
and there is no C++ toolchain.

Seen in the wild with Node **26.11.1** + `better-sqlite3@11.10.0`:

```
prebuild-install warn install No prebuilt binaries found (target=26.11.1 ... win32)
gyp ERR! find VS ... Could not find any Visual Studio installation to use
```

**Fix (in order):**

1. Use a supported Node LTS — `winget install OpenJS.NodeJS.LTS` (or `nvm install 22.14.0` / `nvm use 22.14.0`).
2. This repository now pins `better-sqlite3@^12.11.1`, which declares support for Node 20–26 and ships
   Windows x64 prebuilds. Pull the latest commit and reinstall:
   ```powershell
   git pull --ff-only
   Remove-Item -Recurse -Force node_modules
   npm ci
   ```
3. Last resort on an unusual Node version: install Visual Studio Build Tools with the
   “Desktop development with C++” workload, then `npm ci` again.

## `npm ci` fails with `EPERM: operation not permitted, rmdir ...node_modules\...`

**Cause:** files are locked by another process (antivirus scan, VS Code, Explorer preview, a running
`node`/`tsc` watcher).

```powershell
Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force
Remove-Item -Recurse -Force node_modules
npm ci
```

If it persists: reboot (or pause real-time AV scanning for the project folder) and retry.

## `'tsc' is not recognized as an internal or external command`

`npm ci` did not complete, so `devDependencies` (TypeScript, Vite) are absent. Fix the install first —
do **not** install a global `tsc`. Verify with `npm run doctor` then `npm run build`.

## `Error: Cannot find module '...\dist\server\src\server\index.js'`

The build never ran. `npm run build` must succeed first (it produces `dist/server` and `dist/web`).

## `Port 4173 is already in use` — and the UI still shows old behaviour

Another instance is running, and **the browser is talking to that one**. It keeps the code it loaded
when it started, so `npm run build` followed by `npm start` changes nothing you can see: the rebuild
never served a request.

```powershell
npm run stop            # finds the listener on JARVIS_PORT and stops it, then reports the port free
npm start
```

`npm run stop` works on Windows, macOS and Linux (`npm run stop -- --dry-run` only reports the pid).
The equivalents by hand:

```powershell
Get-NetTCPConnection -LocalPort 4173 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```

```bash
lsof -ti tcp:4173 | xargs -r kill
```

`npm start` now refuses to bind before checking the port (`scripts/doctor.mjs --fast` probes it), and
if it still loses the race the server prints which program holds the port instead of an
`EADDRINUSE` stack trace. Starting on another port works but leaves the old instance serving the
browser: `$env:JARVIS_PORT=4200; npm start`.

## The browser says “unauthorized” / pairing fails

The token changed (a new `data\token.txt` is generated when the data directory is recreated).
Copy the token printed by `npm start`, or set a fixed one:

```powershell
$env:JARVIS_AUTH_TOKEN="my-long-random-owner-token"; npm start
```

## Where do `JARVIS_AUTH_TOKEN` and `JARVIS_VAULT_KEY` come from?

Neither has a "correct" value — you choose them, or you leave them empty and the app generates them.

| Variable | What it is | Rules | If you leave it empty |
|---|---|---|---|
| `JARVIS_AUTH_TOKEN` | The owner password the browser presents to the local API | any string, **16+ characters** (shorter values are ignored with a warning) | a random 32-byte token is generated and written to `data/token.txt`, then printed at startup |
| `JARVIS_VAULT_KEY` | Master passphrase for the credential vault | **32+ characters**; hashed with SHA-256 into the AES-256-GCM key | a random key file `data/vault.key` (0600) is generated and used |

Put them in a `.env` file next to `package.json` (copy `.env.example`) or export them in the shell;
`.env` is read automatically and a real environment variable always wins. **Never** put real values in
`.env.example` — it is committed and pushed to GitHub.

Generate strong values:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

**Warning:** changing `JARVIS_VAULT_KEY` (or adding one after credentials were stored with the generated
key) makes existing vault entries undecryptable — the app will report those credentials as missing. Re-enter
them in Settings → Models & Credentials. Rotate the owner token any time; it only invalidates paired browsers.

## Everything shows `CONFIGURATION_REQUIRED`

Expected with no credentials. Models are configuration, not code: **Settings → Models** → store a
Google key (`google-gemini-primary`) and/or a NVIDIA NIM key (`nvidia-nim-primary`), set the **exact**
model id, then press **Health check**. `SET_...` placeholder ids are intentionally rejected.
See `docs/MODEL_SETUP.md`.

## Voice stays `UNCONFIGURED`

Needs three things, in this order: a Google credential, the exact Gemini Live model id on the
`gemini.live` profile, and a browser microphone permission. Charon is a *voice name*, not a model id —
they are separate fields by design. There is no fallback speech engine in this build.

## `desktop.*` tools return `PLATFORM_UNSUPPORTED`

You are not on Windows (or the backend is running under WSL/Linux). Run the service natively on the
Windows host — see `docs/WINDOWS_SETUP.md` §5.

## Tasks end `BLOCKED` with `CREDENTIAL_MISSING`

Working as designed: research needs a search key, NIM synthesis needs a NIM key. The blocker names the
exact remediation. Nothing is faked to turn it green.

## `gate G4_REGRESSION` fails

A knowledge invariant broke (dangling graph edge or FTS drift). The orchestrator repairs these
automatically and re-runs the gates. If it persists, re-index from the app (**LEARN**) and check
`npm run doctor` for a read-only data directory.

## Sync to GitHub asks for credentials

`docs/GITHUB_SYNC.md` — set `GITHUB_TOKEN` or add the deploy key in `~/.ssh/jarvis_deploy.pub`.

## The app is missing features that the code clearly has (no Evolution button, old graph)

Almost always the browser, not the build. Until this fix the server sent `Cache-Control: public,
max-age=3600` for `index.html` and every asset, so after a rebuild Chrome replayed the previous bundle
for up to an hour. `/api/health` reported the new build the whole time, which made it look as if the
rebuild had done nothing.

Now: `index.html` and the SPA fallback are `no-store`; content-hashed files under `/assets` are
`immutable`; the served document carries `<meta name="jarvis-build">`, and the app reloads itself once
when `/api/health` reports a different build (that is what `useBuildWatch` does). Verify with:

```powershell
curl -sI http://127.0.0.1:4173/ | findstr /i cache     # must say no-store
```

If you are upgrading from a build older than this fix, press Ctrl+F5 once, by hand, and never again.

## `jarvis` prints `launcher crashed: ENOENT: mkdir 'C:\C:\Users\...%205.0.1\data\launcher'`

Windows-only path bug that existed briefly in `scripts/jarvis.mjs`: the project root was derived from
`new URL(import.meta.url).pathname`, which on Windows is `/C:/Users/name/Jarvis%205.0.1/...`. Resolving
that produces the doubled drive letter and leaves `%20` in the folder name, so every path was wrong.
Fixed by using `fileURLToPath(import.meta.url)`.

The same bug made the source walk find nothing, which produced the fingerprint
`e3b0c44298fc1c14...` - that is `sha256("")`, the hash of an empty input. If you ever see it again, the
launcher cannot see your source tree; it now refuses with `no source files found under <root>` instead
of building a meaningless stamp.

## `jarvis` prints `node_modules is missing - run: npm install`

It no longer asks. A puller that re-syncs the checkout can drop `node_modules`, so the launcher runs
`npm ci` itself (falling back to `npm install`), then builds and starts. Pass `--no-install` on the
launcher if you deliberately want an offline start.

## `jarvis` fails immediately with `Unexpected token 'the' in expression or statement`

A Windows PowerShell 5.1 encoding fault, not a logic fault: PS 5.1 reads `.ps1` files as ANSI unless they
start with a UTF-8 byte-order mark, so a single non-ASCII character (an em dash, a curly quote) is decoded
into mojibake and the string terminator appears to vanish.

Both launcher scripts now ship with a BOM **and** are ASCII-only, and `tests/windows-scripts.test.ts`
fails the build if either changes. If you hit it on an older checkout, fix the file in place without
waiting for a pull:

```powershell
$p = ".\scripts\jarvis.ps1"
(Get-Content $p -Raw -Encoding UTF8) -replace ([char]0x2014), '-' -replace ([char]0x2013), '-' |
  Set-Content $p -Encoding UTF8
jarvis
```

## `jarvis` started the old codebase (this is the one to read first)

`jarvis` now owns the whole lifecycle, and the wrappers (`scripts/jarvis.ps1` on Windows,
`scripts/jarvis.sh` elsewhere) only call it. Every start does all four steps:

1. fingerprint the source tree (content hashes, not Git, not timestamps);
2. rebuild when the fingerprint differs from the one stamped in `dist/build-info.json`, or an artifact is
   missing — a failed build rolls back and **nothing is started**;
3. stop the previous instance of *this project* (identified by the data directory it reports on
   `/api/health`), leaving any unrelated process alone;
4. start the new build and verify that `/api/health.build.fingerprint` equals the fingerprint just built.

If step 4 does not match, the launcher prints `STARTED THE WRONG BUILD` and exits with code 3 instead of
letting the browser talk to a stale process.

| Exit code | Meaning |
| --- | --- |
| 0 | running the current build |
| 1 | build or configuration failure (previous artifacts restored, nothing started) |
| 2 | the port is held by another program — nothing was killed |
| 3 | started, but the answering process is not the build that was just produced |

Diagnose without changing anything:

```powershell
jarvis status      # project, source fingerprint, built fingerprint, commit, what is serving, current?
jarvis check       # same report, explicit "what would happen"
jarvis build       # force a rebuild only (no start, no stop)
```

Because your puller already syncs the repo, `jarvis` needs no `git pull`: the pulled files change the
fingerprint, and the next `jarvis` rebuilds and restarts automatically.

## `jarvis` rebuilt when nothing important changed, or refuses to start

`node scripts/jarvis.mjs --check` prints the decision and the reason, without changing anything:

```json
{ "changed": false, "needBuild": false, "reasons": [], "listener": { "listening": true, "sameProject": true } }
```

- The fingerprint covers `src/`, `scripts/`, `package.json`, lockfile, tsconfigs, vite config. It
  **excludes** `data/`, `dist/`, `node_modules/`, `*.sqlite*`, `*.log`, `.env` and notes. Editing a note,
  a database or a log therefore never triggers a rebuild.
- “artifacts older than the last build” means a build finished without rewriting an artifact: run
  `node scripts/jarvis.mjs --force` once.
- If the port is held by a process that is **not** this project, the launcher refuses to kill it:
  `port 4173 is held by a process that is not this project (dataDir=…); refusing to kill it`. Set
  `JARVIS_PORT` or stop that process yourself.
- A failed build rolls back to the previous artifact set under `data/launcher/artifacts/` and does not
  touch the running server.

## A skill refuses to run

That is the design. `GET /api/skills` shows the stage each skill reached. Only `PUBLISHED` skills run;
`POST /api/skills/:id/test` re-runs the sandbox suite, `POST /api/skills/:id/verify` re-checkes the test
evidence, and only then does `POST /api/skills/:id/publish` succeed.

## A recovery row is stuck in ESCALATED

The attempt budget (`JARVIS_AGENT_MAX_RETRIES`) was exhausted, or the same failure signature had already
failed. The row names the exact blocker in `detail`. Fix the cause, then re-run the original request —
escalations are never silently retried in a loop.
