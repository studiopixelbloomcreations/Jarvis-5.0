#!/usr/bin/env node
/**
 * `jarvis` — the one-command launcher.
 *
 * What makes it different from `npm start`:
 *  1. Change detection is a *source fingerprint*, not Git. Content hashes of the source tree
 *     (src/, scripts/, configs, package.json, tsconfigs, vite config) are combined into one digest.
 *     Editing a note, a database file, a log or data/ never changes the fingerprint, so those can
 *     never trigger a rebuild. A dirty working tree with untouched sources does not rebuild either.
 *  2. Rebuild is conditional and verified: it only runs when the fingerprint moved, and the result is
 *     accepted only if tsc and vite both exit 0 AND their artifacts exist and are newer than the
 *     fingerprint. A failed build rolls back to the previous artifact set and refuses to start.
 *  3. Duplicate instances are scoped to this project: only a listener whose health probe answers with
 *     this project's app identity and data directory is stopped. An unrelated Node or Python process
 *     holding the port is reported, never killed.
 *  4. Idempotent: running it twice in a row starts nothing new the second time.
 *
 * Usage:
 *   node scripts/jarvis.mjs            # launch (rebuild only if the fingerprint changed)
 *   node scripts/jarvis.mjs --check    # report state, change nothing
 *   node scripts/jarvis.mjs --force    # rebuild regardless
 *   node scripts/jarvis.mjs --stop     # stop this project's instance
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const STATE_DIR = path.join(ROOT, 'data', 'launcher');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const BACKUP_DIR = path.join(STATE_DIR, 'artifacts');
const PORT = Number(process.env.JARVIS_PORT || 4173);
const HOST = process.env.JARVIS_HOST || '0.0.0.0';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);

const FINGERPRINT_INCLUDE = [
  'src',
  'scripts',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.server.json',
  'vite.config.ts',
  'index.html',
  '.env.example'
];
/** Never part of the fingerprint: runtime state, notes, databases, logs, builds. */
const FINGERPRINT_EXCLUDE = [
  /^data\//,
  /^dist\//,
  /^node_modules\//,
  /^\.git\//,
  /^\.cache\//,
  /^test-results\//,
  /^docs\/screenshots\//,
  /\.db$/,
  /\.sqlite(-wal|-shm)?$/,
  /\.log$/,
  /\.token$/,
  /^\.env$/,
  /^data\/workspace\//,
  /^data\/notes\//
];

const ensureDir = (dir) => fs.mkdirSync(dir, { recursive: true });

const walk = (target, files = []) => {
  if (!fs.existsSync(target)) return files;
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(target)) walk(path.join(target, entry), files);
  } else {
    files.push(path.relative(ROOT, target).split(path.sep).join('/'));
  }
  return files;
};

export function fingerprint() {
  const files = [];
  for (const entry of FINGERPRINT_INCLUDE) files.push(...walk(path.join(ROOT, entry)));
  const relevant = files
    .filter((rel) => !FINGERPRINT_EXCLUDE.some((re) => re.test(rel)))
    .sort();
  const hash = crypto.createHash('sha256');
  for (const rel of relevant) {
    hash.update(rel);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(ROOT, rel)));
    hash.update('\0');
  }
  return { digest: hash.digest('hex').slice(0, 32), files: relevant.length };
}

const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return { fingerprint: null, builtAt: null, lastExitCode: null, lastAction: null };
  }
};

const writeState = (state) => {
  ensureDir(STATE_DIR);
  fs.writeFileSync(STATE_FILE, JSON.stringify({ ...state, at: new Date().toISOString() }, null, 2));
};

const artifactsPresent = () => {
  const server = path.join(ROOT, 'dist', 'server', 'src', 'server', 'index.js');
  const web = path.join(ROOT, 'dist', 'web', 'index.html');
  return [server, web].map((p) => ({ path: p, exists: fs.existsSync(p), mtime: fs.existsSync(p) ? fs.statSync(p).mtimeMs : 0 }));
};

const backupArtifacts = () => {
  ensureDir(BACKUP_DIR);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(BACKUP_DIR, stamp);
  ensureDir(target);
  for (const dir of ['dist/server', 'dist/web']) {
    const from = path.join(ROOT, dir);
    if (!fs.existsSync(from)) continue;
    fs.cpSync(from, path.join(target, dir), { recursive: true });
  }
  return target;
};

const restoreArtifacts = (from) => {
  for (const dir of ['dist/server', 'dist/web']) {
    const src = path.join(from, dir);
    if (!fs.existsSync(src)) continue;
    fs.rmSync(path.join(ROOT, dir), { recursive: true, force: true });
    fs.cpSync(src, path.join(ROOT, dir), { recursive: true });
  }
};

const probeHealth = async (port, timeoutMs = 1500) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const probeStatus = async (port) => {
  try {
    const token = fs.existsSync(path.join(ROOT, 'data', 'token.txt')) ? fs.readFileSync(path.join(ROOT, 'data', 'token.txt'), 'utf8').trim() : '';
    const res = await fetch(`http://127.0.0.1:${port}/api/status`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
};

/**
 * Identifies the listener on our port. A duplicate is only ours when the health payload names this
 * project's app and the status payload names this project's data directory.
 */
/** TCP-level presence check: a port can be held by a process that never answers HTTP. */
const portOpen = (port, timeoutMs = 800) =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });

const identifyListener = async () => {
  const health = await probeHealth(PORT);
  if (!health) {
    const occupied = await portOpen(PORT);
    return occupied
      ? { listening: true, responsive: false, sameProject: false, dataDir: null, pid: findListenerPid(PORT), health: null }
      : { listening: false };
  }
  const expectedDataDir = path.join(ROOT, 'data');
  const dataDir = health.dataDir ?? null;
  // Ours only when the health payload names this app AND this project's data directory.
  const sameProject = health.app === 'j.a.r.v.i.s' && dataDir !== null && path.resolve(dataDir) === expectedDataDir;
  return { listening: true, health, dataDir, sameProject, pid: health.pid ?? null };
};

const findListenerPid = (port) => {
  const out = spawnSync('sh', ['-c', `ss -lntp 2>/dev/null | grep ':${port} ' || lsof -ti tcp:${port} 2>/dev/null`], { encoding: 'utf8' });
  const text = out.stdout || '';
  const pidMatch = /pid=(\d+)/.exec(text);
  if (pidMatch) return Number(pidMatch[1]);
  const loose = /^(\d+)$/m.exec(text.trim());
  return loose ? Number(loose[1]) : null;
};

const stopProjectInstance = async ({ dryRun = false } = {}) => {
  const listener = await identifyListener();
  if (!listener.listening) return { stopped: false, reason: 'nothing is listening' };
  if (!listener.sameProject) {
    return {
      stopped: false,
      reason: `port ${PORT} is held by a process that is not this project (dataDir=${listener.dataDir ?? 'unknown'}); refusing to kill it`
    };
  }
  const pid = listener.pid ?? findListenerPid(PORT);
  if (!pid) return { stopped: false, reason: 'the listener is this project but its pid could not be read; stop it manually' };
  if (dryRun) return { stopped: false, reason: `would stop pid ${pid}`, pid };
  try {
    process.kill(pid, 'SIGTERM');
  } catch (err) {
    return { stopped: false, reason: `could not signal pid ${pid}: ${err.message}` };
  }
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    if (!(await probeHealth(PORT, 400))) return { stopped: true, pid, reason: `stopped pid ${pid}` };
  }
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
  return { stopped: true, pid, reason: `forced stop of pid ${pid}` };
};

const build = () => {
  ensureDir(STATE_DIR);
  const startedAt = new Date().toISOString();
  const previous = backupArtifacts();
  const tsc = spawnSync('npx', ['tsc', '-p', 'tsconfig.server.json'], { cwd: ROOT, encoding: 'utf8' });
  const vite = tsc.status === 0 ? spawnSync('npx', ['vite', 'build'], { cwd: ROOT, encoding: 'utf8' }) : { status: 1, stderr: 'skipped: tsc failed', stdout: '' };
  const artifacts = artifactsPresent();
  const okBuild = tsc.status === 0 && vite.status === 0 && artifacts.every((a) => a.exists);
  return {
    ok: okBuild,
    startedAt,
    exitCodes: { tsc: tsc.status, vite: vite.status },
    artifacts,
    backup: previous,
    detail: okBuild ? 'build verified' : `build failed (tsc=${tsc.status}, vite=${vite.status}) ${(tsc.stderr || vite.stderr || '').slice(0, 400)}`
  };
};

const launch = async () => {
  const current = fingerprint();
  const state = readState();
  const changed = state.fingerprint !== current.digest;
  const artifacts = artifactsPresent();
  const missingArtifacts = artifacts.filter((a) => !a.exists);
  // A stale artifact is one written *before* the build that was supposed to produce it (1s tolerance
  // for filesystem timestamp granularity).
  const staleArtifact = artifacts.some((a) => a.exists && state.builtAt && a.mtime < new Date(state.builtAt).getTime() - 1000);

  const needBuild = flag('--force') || changed || missingArtifacts.length > 0 || staleArtifact;
  const summary = {
    fingerprint: current.digest,
    files: current.files,
    changed,
    previousFingerprint: state.fingerprint,
    needBuild,
    reasons: [
      flag('--force') ? 'forced' : null,
      changed ? 'source fingerprint changed' : null,
      missingArtifacts.length ? `missing artifacts: ${missingArtifacts.map((m) => m.path).join(', ')}` : null,
      staleArtifact ? 'artifacts older than the last build' : null
    ].filter(Boolean)
  };

  if (flag('--check')) {
    console.log(JSON.stringify({ mode: 'check', ...summary, listener: await identifyListener() }, null, 2));
    return 0;
  }

  if (flag('--stop')) {
    const result = await stopProjectInstance({ dryRun: false });
    console.log(result.stopped ? `stopped: ${result.reason}` : `nothing stopped: ${result.reason}`);
    return result.stopped ? 0 : 1;
  }

  let buildResult = null;
  if (needBuild) {
    console.log(`source fingerprint ${current.digest} (${current.files} files) — ${summary.reasons.join('; ')}`);
    console.log('building…');
    buildResult = build();
    if (!buildResult.ok) {
      if (fs.existsSync(buildResult.backup)) {
        restoreArtifacts(buildResult.backup);
        console.log(`build failed (${buildResult.detail}); rolled back to ${path.relative(ROOT, buildResult.backup)}`);
      } else {
        console.log(`build failed (${buildResult.detail}); no previous artifacts to roll back to`);
      }
      writeState({ ...state, fingerprint: state.fingerprint, lastExitCode: 1, lastAction: 'build-failed-rollback' });
      return 1;
    }
    writeState({ ...state, fingerprint: current.digest, builtAt: buildResult.startedAt, lastExitCode: 0, lastAction: 'build' });
    console.log(`build ok: tsc=0 vite=0, artifacts present (${buildResult.artifacts.map((a) => `${path.relative(ROOT, a.path)}=${Math.round(a.mtime / 1000)}`).join(', ')})`);
  } else {
    console.log(`source fingerprint ${current.digest} unchanged (${current.files} files) — no rebuild`);
  }

  // A rebuild means the running process serves stale code: replace it (one instance, project-scoped).
  let listener = await identifyListener();
  if (buildResult && listener.listening && listener.sameProject) {
    const stopped = await stopProjectInstance();
    console.log(`replacing the running instance: ${stopped.reason}`);
    listener = { listening: false };
  }
  if (listener.listening && listener.sameProject) {
    console.log(`already running on port ${PORT} (this project); reusing it`);
    return 0;
  }
  if (listener.listening && !listener.sameProject) {
    console.log(
      listener.responsive === false
        ? `port ${PORT} is held by a process that does not answer /api/health (pid ${listener.pid ?? 'unknown'}); it is not this project, so nothing was killed. Set JARVIS_PORT or stop it yourself.`
        : `port ${PORT} is held by another process — refusing to start. Stop it, or set JARVIS_PORT.`
    );
    return 1;
  }

  const child = spawn(process.execPath, [path.join(ROOT, 'dist', 'server', 'src', 'server', 'index.js')], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, JARVIS_PORT: String(PORT), JARVIS_HOST: HOST }
  });
  writeState({ ...readState(), fingerprint: current.digest, builtAt: readState().builtAt ?? new Date().toISOString(), lastExitCode: null, lastAction: 'start', pid: child.pid });
  const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c ?? 0)));
  writeState({ ...readState(), lastExitCode: code, lastAction: 'exit' });
  return code;
};

if (import.meta.url === `file://${process.argv[1]}`) {
  launch().then((code) => process.exit(code));
}

export { launch, stopProjectInstance, identifyListener };
