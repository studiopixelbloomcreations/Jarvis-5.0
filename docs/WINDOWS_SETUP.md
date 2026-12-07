# Running J.A.R.V.I.S. 5.0 on Windows

The build is browser-only: a Node service serves the React UI on `http://localhost:4173`.
Nothing is installed system-wide, no Electron shell, no admin rights required for normal use.

## 0. Requirements

| Item | Requirement |
|---|---|
| Node.js | **20 LTS or 22 LTS** (accepted range `>=20 <27`) |
| npm | ships with Node (10+) |
| Disk | ~350 MB for `node_modules`, ~1 MB for the build |
| Port | 4173 free (override with `JARVIS_PORT`) |
| Compiler | **not needed** — `better-sqlite3` 12.x ships prebuilt binaries for Windows x64 |

Check what you have:

```powershell
node -v
npm -v
```

## 1. Install a supported Node version (only if `node -v` is not 20/22/24)

Node 26 and other pre-release/odd versions have no prebuilt binary for the database driver, so
npm falls back to compiling it and demands Visual Studio C++ Build Tools. Use an LTS instead:

```powershell
winget install OpenJS.NodeJS.LTS          # or: choco install nodejs-lts
# or nvm-windows:
nvm install 22.14.0
nvm use 22.14.0
```

Close and reopen the terminal, then confirm `node -v` shows `v20.x` or `v22.x`.

*If you must stay on Node 26*, the only alternative is installing **Visual Studio Build Tools** with the
“Desktop development with C++” workload and re-running `npm ci` (slow, ~2–6 GB). The LTS route is faster.

## 2. Get the code into your folder

Target folder in this walkthrough: `C:\Users\thenu\Jarvis 5.0.1` (quote it — the path has spaces).

**Empty folder** — clone straight into it:

```powershell
cd "C:\Users\thenu\Jarvis 5.0.1"
git clone https://github.com/studiopixelbloomcreations/Jarvis-5.0.git .
```

**Already a clone** — just update:

```powershell
cd "C:\Users\thenu\Jarvis 5.0.1"
git pull --ff-only
```

**Old copy copied by hand (not a git repo)** — reset it, keeping nothing but your own notes:

```powershell
cd "C:\Users\thenu\Jarvis 5.0.1"
Remove-Item -Recurse -Force node_modules, dist -ErrorAction SilentlyContinue
git init; git remote add origin https://github.com/studiopixelbloomcreations/Jarvis-5.0.git
git fetch origin; git reset --hard origin/master
```

Do **not** delete `package-lock.json` — it is committed and pins the working versions.

## 3. Clean install

```powershell
Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force
Remove-Item -Recurse -Force node_modules -ErrorAction SilentlyContinue   # only if a previous install failed
npm ci
```

`npm ci` must finish with **0 errors**. A native-module error here is always a Node-version mismatch
(section 1), not a project problem: with Node 20/22 and `better-sqlite3 ^12.11.1` a prebuilt binary is
downloaded and no compiler is involved.

## 4. Build and run

```powershell
npm run doctor     # environment preflight: Node, driver, build output, port, data dir
npm run build      # tsc (server) + vite (web)  → dist/
npm start          # serves UI + API on http://localhost:4173
```

The console prints an owner token:

```
J.A.R.V.I.S. owner token: <token>
Open the app and paste this token to pair this browser.
```

Open <http://localhost:4173> and paste it. Keep the terminal open — closing it stops the service.

## 4b. One command from anywhere: `jarvis`

Run the installer once (no administrator rights, nothing written to a system folder):

```powershell
cd "C:\Users\thenu\Jarvis 5.0.1"
powershell -ExecutionPolicy Bypass -File .\scripts\install-jarvis-command.ps1
```

It creates `%LOCALAPPDATA%\Jarvis5\jarvis.cmd`, points it at this folder, and adds
that folder to your **user** PATH. Open a **new** PowerShell window, then from any
directory:

| Command | What it does |
|---|---|
| `jarvis` | builds on first run if needed, starts the backend in the background, waits for `/api/health`, prints the owner token, opens the browser |
| `jarvis 5.0` | exactly the same — a bare version token is ignored |
| `jarvis status` | running or not, on which port, the configured brain model and voice model |
| `jarvis logs` | last 60 lines of the newest server log in `data\logs\` |
| `jarvis stop` / `jarvis restart` | stop the background process / do both |
| `jarvis token` | print the owner token to pair a browser |
| `jarvis open` | open the browser again |
| `jarvis build` | rebuild `dist\` after pulling changes |

**About the phrase “start jarvis 5.0”.** `start` is PowerShell's built-in alias for
`Start-Process`, so typing `start jarvis 5.0` tells PowerShell to launch a *file*
called `jarvis` — it will fail no matter what this project does. Use `jarvis`
(or `jarvis 5.0`) instead; it is the same muscle memory with one fewer word. If you
want a longer name, add this to your PowerShell profile (`notepad $PROFILE`):

```powershell
function Start-Jarvis5 { jarvis @args }
```

Then `Start-Jarvis5` (and `Start-Jarvis5 stop`) work from any window.

If the installer fails with `Split-Path : Cannot bind argument to parameter 'Path'
because it is an empty string`, you are on an older copy of the script (Windows
PowerShell 5.1 does not populate `$PSScriptRoot` inside a `param()` default). Pull
the latest commit and run it again; or pass the folder explicitly:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-jarvis-command.ps1 -Repo "C:\Users\thenu\Jarvis 5.0.1"
```

Undo the install at any time:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-jarvis-command.ps1 -Uninstall
```

macOS / Linux has the same launcher as a shell script: `bash scripts/jarvis.sh`
(supports `start`, `stop`, `restart`, `status`, `logs`, `open`, `token`, `build`).

Background mode is the only difference: with `jarvis` the service keeps running
after you close the window, so remember `jarvis stop`. With `npm start` it stops
with the terminal.

## 5. First run inside the app

1. Press **LEARN** to index `data\workspace` (five starter notes ship with the repo).
2. Dock: `good morning` → real CPU/RAM telemetry, four gates, Workshop card.
3. Dock: `remember that the release train leaves on Thursday`.
4. Dock: `find the note about model routing`.
5. **Settings → Models** to add a Google key (Gemini Live voice) and NVIDIA NIM keys, then health-check.

## 6. Windows-only capabilities become real here

On `win32` the desktop adapters are live (they return `PLATFORM_UNSUPPORTED` on Linux):

| Request | Capability | Permission |
|---|---|---|
| “open notepad” / calculator / paint / explorer / task manager / control panel / cmd | `desktop.launch_app` | confirmation prompt |
| “copy X to the clipboard” | `desktop.clipboard_write` | confirmation |
| “read the clipboard” | `desktop.clipboard_read` | sensitive grant |
| “take a screenshot” | `desktop.screenshot` | sensitive grant, saved under `data\screenshots` |

Allowlisted apps only (`src/server/tools/desktopTools.ts`). Arbitrary executables are deliberately refused.

## 7. Where state lives

`data\` next to the project: `jarvis.sqlite` (database), `token.txt` (owner token, 0600-equivalent),
`vault.key` + `vault.json` (encrypted credentials), `workspace\` (indexable notes), `backups\`.
Delete the folder to start clean; nothing is written outside it.

## 8. Updating from GitHub

```powershell
git pull --ff-only
npm ci        # needed when package.json / package-lock.json changed
npm run build
npm start
```

## 9. Firewall

The service binds `0.0.0.0`. Windows may ask for network access on first start — allow it for
**private networks** only if you want to reach the app from another device on your LAN; otherwise
deny and use `http://localhost:4173` locally. There is no TLS, so do not expose the port to the
internet without a reverse proxy.
