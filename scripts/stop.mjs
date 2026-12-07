#!/usr/bin/env node
/**
 * Stops a J.A.R.V.I.S. instance that is holding the port.
 *
 * Why this exists: a second `npm start` dies with EADDRINUSE, but the browser keeps talking to the
 * first process — which still runs whatever code it loaded when it started. Rebuilding then appears
 * to do nothing at all. This command finds the listener and stops it, on Windows, macOS or Linux.
 *
 *   npm run stop              # stop whatever holds JARVIS_PORT (default 4173)
 *   npm run stop -- --dry-run # only report the process
 */
import net from 'node:net';
import { execFileSync } from 'node:child_process';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const port = Number(process.env.JARVIS_PORT ?? 4173);

const isWindows = process.platform === 'win32';

function listening() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(true));
    srv.once('listening', () => srv.close(() => resolve(false)));
    srv.listen(port, '0.0.0.0');
  });
}

function run(cmd, argv) {
  try {
    return execFileSync(cmd, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function findPids() {
  if (isWindows) {
    const ps = run('powershell', [
      '-NoProfile',
      '-Command',
      `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess`
    ]);
    if (ps) return [...new Set(ps.split(/\s+/).map(Number).filter((n) => Number.isFinite(n) && n > 0))];
    // Fallback for older PowerShell / restricted environments.
    const netstat = run('netstat', ['-ano']);
    return [
      ...new Set(
        netstat
          .split(/\r?\n/)
          .filter((line) => line.includes(`:${port}`) && /LISTENING/i.test(line))
          .map((line) => Number(line.trim().split(/\s+/).pop()))
          .filter((n) => Number.isFinite(n) && n > 0)
      )
    ];
  }
  const lsof = run('lsof', ['-ti', `tcp:${port}`]);
  if (lsof) return [...new Set(lsof.split(/\s+/).map(Number).filter((n) => Number.isFinite(n) && n > 0))];
  const ss = run('ss', ['-ltnp', `sport = :${port}`]);
  return [...new Set([...ss.matchAll(/pid=(\d+)/g)].map((m) => Number(m[1])))];
}

function killPid(pid) {
  if (dryRun) return;
  if (isWindows) {
    run('taskkill', ['/PID', String(pid), '/F']);
    return;
  }
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    /* already gone */
  }
}

const busy = await listening();
if (!busy) {
  console.log(`Nothing is listening on port ${port}. Start J.A.R.V.I.S. with: npm start`);
  process.exit(0);
}

const pids = findPids();
if (pids.length === 0) {
  console.log(
    `Port ${port} is in use, but no process id could be read.\n` +
      (isWindows
        ? `Run this in PowerShell as administrator:\n  Get-NetTCPConnection -LocalPort ${port} -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`
        : `Run this:\n  lsof -ti tcp:${port} | xargs -r kill`)
  );
  process.exit(1);
}

for (const pid of pids) {
  console.log(`${dryRun ? 'would stop' : 'stopping'} pid ${pid} (port ${port})`);
  killPid(pid);
}

if (dryRun) process.exit(0);

// Give the process a moment to release the socket before reporting.
let free = false;
for (let i = 0; i < 20 && !free; i += 1) {
  await new Promise((r) => setTimeout(r, 250));
  free = !(await listening());
}

if (free) {
  console.log(`Port ${port} is free. Start J.A.R.V.I.S. with: npm start`);
  process.exit(0);
}
console.log(`Port ${port} is still in use. Stop the process manually, or start on another port: JARVIS_PORT=${port + 1} npm start`);
process.exit(1);
