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

## 2. Clean install

```powershell
cd "C:\Users\thenu\Jarvis 5.0"

# if a previous install failed, clear it first (EPERM means files were locked)
Remove-Item -Recurse -Force node_modules, package-lock.json -ErrorAction SilentlyContinue

npm ci
```

`npm ci` must complete with **0 errors**. A native-module error here is always a Node-version mismatch
(section 1), not a project problem.

## 3. Build and run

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

## 4. First run inside the app

1. Press **LEARN** to index `data\workspace` (five starter notes ship with the repo).
2. Dock: `good morning` → real CPU/RAM telemetry, four gates, Workshop card.
3. Dock: `remember that the release train leaves on Thursday`.
4. Dock: `find the note about model routing`.
5. **Settings → Models** to add a Google key (Gemini Live voice) and NVIDIA NIM keys, then health-check.

## 5. Windows-only capabilities become real here

On `win32` the desktop adapters are live (they return `PLATFORM_UNSUPPORTED` on Linux):

| Request | Capability | Permission |
|---|---|---|
| “open notepad” / calculator / paint / explorer / task manager / control panel / cmd | `desktop.launch_app` | confirmation prompt |
| “copy X to the clipboard” | `desktop.clipboard_write` | confirmation |
| “read the clipboard” | `desktop.clipboard_read` | sensitive grant |
| “take a screenshot” | `desktop.screenshot` | sensitive grant, saved under `data\screenshots` |

Allowlisted apps only (`src/server/tools/desktopTools.ts`). Arbitrary executables are deliberately refused.

## 6. Where state lives

`data\` next to the project: `jarvis.sqlite` (database), `token.txt` (owner token, 0600-equivalent),
`vault.key` + `vault.json` (encrypted credentials), `workspace\` (indexable notes), `backups\`.
Delete the folder to start clean; nothing is written outside it.

## 7. Updating from GitHub

```powershell
git pull --ff-only
npm ci        # needed when package.json / package-lock.json changed
npm run build
npm start
```

## 8. Firewall

The service binds `0.0.0.0`. Windows may ask for network access on first start — allow it for
**private networks** only if you want to reach the app from another device on your LAN; otherwise
deny and use `http://localhost:4173` locally. There is no TLS, so do not expose the port to the
internet without a reverse proxy.
