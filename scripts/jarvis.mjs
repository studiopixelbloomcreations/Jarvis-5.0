#!/usr/bin/env node
/**
 * `jarvis` - the one command that owns the lifecycle.
 *
 * Guarantee this file exists to provide: **the app you get is always the app in the source tree.**
 *
 *  1. Fingerprint the source (content hashes, not Git, not timestamps). Notes, databases, logs and
 *     data/ can never trigger - or mask - a rebuild.
 *  2. If the fingerprint differs from the one baked into `dist/build-info.json`, or an artifact is
 *     missing, rebuild. A failed build rolls back to the previous artifact set and refuses to start.
 *  3. Stop any *previous instance of this project* (matched by the data directory it reports), then
 *     start the freshly built one. An unrelated process on the port is reported, never killed.
 *  4. After starting, verify `/api/health` reports the fingerprint that was just built. If it does
 *     not, the old process is still answering - say so loudly instead of pretending.
 *
 * Usage
 *   jarvis                  start in the foreground (rebuild/restart as needed)
 *   jarvis --background     start detached, wait for health, print the summary and exit
 *   jarvis --restart        force a restart even if the running build already matches
 *   jarvis --force          rebuild even if the fingerprint matches
 *   jarvis --check          report what would happen; change nothing
 *   jarvis --stop           stop this project's instance
 *   jarvis --status         running instance, its build, and whether it is current
 *
 * Exit codes: 0 ok * 1 build/config failure * 2 port held by another program * 3 started but the
 * wrong build answered.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

// fileURLToPath, not url.pathname: on Windows the latter is "/C:/Users/name/Jarvis%205.0.1/...",
// which resolves to "C:\C:\Users\name\Jarvis%205.0.1" and breaks every path in this file.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IS_WINDOWS = process.platform === 'win32';
const STATE_DIR = path.join(ROOT, 'data', 'launcher');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const BACKUP_DIR = path.join(STATE_DIR, 'artifacts');
const BUILD_INFO = path.join(ROOT, 'dist', 'build-info.json');
const PID_FILE = path.join(ROOT, 'data', 'jarvis.pid');
const LOG_DIR = path.join(ROOT, 'data', 'logs');
const SERVER_ENTRY = path.join(ROOT, 'dist', 'server', 'src', 'server', 'index.js');
const WEB_ENTRY = path.join(ROOT, 'dist', 'web', 'index.html');

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);

/** Configuration comes from .env / the environment, exactly as the server reads it. */
const readEnvFile = () => {
  const out = {};
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (match) out[match[1]] = match[2].replace(/^["']|["']$/g, '').trim();
  }
  return out;
};
const ENV_FILE = readEnvFile();
const PORT = Number(process.env.JARVIS_PORT || ENV_FILE.JARVIS_PORT || 4173);
const HOST = process.env.JARVIS_HOST || ENV_FILE.JARVIS_HOST || '0.0.0.0';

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
/** Windows paths are case-insensitive and may arrive with either separator. */
const normPath = (p) => {
  const normalized = path.resolve(p).replace(/[\\/]+/g, path.sep);
  return IS_WINDOWS ? normalized.toLowerCase() : normalized;
};
const samePath = (a, b) => normPath(a) === normPath(b);
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

const walk = (target, files = []) => {
  if (!fs.existsSync(target)) return files;
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(target)) walk(path.join(target, entry), files);
  } else {
    files.push(rel(target));
  }
  return files;
};

export function fingerprint() {
  const files = [];
  for (const entry of FINGERPRINT_INCLUDE) files.push(...walk(path.join(ROOT, entry)));
  const relevant = files.filter((file) => !FINGERPRINT_EXCLUDE.some((re) => re.test(file))).sort();
  const hash = crypto.createHash('sha256');
  for (const file of relevant) {
    hash.update(file);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(ROOT, file)));
    hash.update('\0');
  }
  return { digest: hash.digest('hex').slice(0, 32), files: relevant.length };
}

const gitCommit = () => {
  const out = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  return out.status === 0 ? out.stdout.trim() : null;
};

const gitRef = () => {
  const out = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  return out.status === 0 ? out.stdout.trim() : null;
};

const readBuildInfo = () => {
  try {
    return JSON.parse(fs.readFileSync(BUILD_INFO, 'utf8'));
  } catch {
    return null;
  }
};

const writeBuildInfo = (info) => {
  ensureDir(path.dirname(BUILD_INFO));
  fs.writeFileSync(BUILD_INFO, JSON.stringify(info, null, 2));
};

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

const artifactsPresent = () =>
  [SERVER_ENTRY, WEB_ENTRY].map((p) => ({ path: p, exists: fs.existsSync(p), mtime: fs.existsSync(p) ? fs.statSync(p).mtimeMs : 0 }));

const backupArtifacts = () => {
  ensureDir(BACKUP_DIR);
  const target = path.join(BACKUP_DIR, new Date().toISOString().replace(/[:.]/g, '-'));
  ensureDir(target);
  for (const dir of ['dist/server', 'dist/web']) {
    const from = path.join(ROOT, dir);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(target, dir), { recursive: true });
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

/** Runs a project-local CLI with the current node binary - no shell, no `npx`, works on Windows. */
const runLocal = (relativeScript, cliArgs) => {
  const script = path.join(ROOT, 'node_modules', ...relativeScript.split('/'));
  if (!fs.existsSync(script)) return { status: 1, stdout: '', stderr: `missing ${rel(script)} - run: npm install` };
  const out = spawnSync(process.execPath, [script, ...cliArgs], { cwd: ROOT, encoding: 'utf8' });
  return { status: out.status ?? 1, stdout: out.stdout ?? '', stderr: out.stderr ?? '' };
};

const REQUIRED_MODULES = ['typescript/bin/tsc', 'vite/bin/vite.js'];

const depsMissing = () =>
  !fs.existsSync(path.join(ROOT, 'node_modules')) ||
  REQUIRED_MODULES.some((m) => !fs.existsSync(path.join(ROOT, 'node_modules', ...m.split('/'))));

/**
 * A puller that re-syncs the checkout can drop node_modules. Installing dependencies is part of
 * "build it if it is not built", so the launcher does it instead of telling the user to.
 */
const installDeps = () => {
  const npm = IS_WINDOWS ? 'npm.cmd' : 'npm';
  const lock = fs.existsSync(path.join(ROOT, 'package-lock.json'));
  const npmArgs = lock ? ['ci', '--no-audit', '--no-fund'] : ['install', '--no-audit', '--no-fund'];
  console.log(`node_modules is missing or incomplete - installing dependencies (npm ${npmArgs[0]})...`);
  const out = spawnSync(npm, npmArgs, { cwd: ROOT, encoding: 'utf8', shell: IS_WINDOWS, stdio: 'inherit' });
  const status = out.status ?? 1;
  if (status !== 0) {
    // npm ci refuses when the lockfile and package.json disagree; npm install is the fallback.
    if (lock) {
      const retry = spawnSync(npm, ['install', '--no-audit', '--no-fund'], { cwd: ROOT, encoding: 'utf8', shell: IS_WINDOWS, stdio: 'inherit' });
      if ((retry.status ?? 1) === 0) return { ok: true, detail: 'npm install' };
    }
    return { ok: false, detail: `npm ${npmArgs[0]} failed (exit ${status})` };
  }
  return { ok: true, detail: `npm ${npmArgs[0]}` };
};

const build = () => {
  const startedAt = new Date().toISOString();
  if (depsMissing()) {
    if (flag('--no-install')) {
      return { ok: false, startedAt, exitCodes: {}, artifacts: [], backup: null, detail: 'node_modules is missing or incomplete and --no-install was given' };
    }
    const install = installDeps();
    if (!install.ok || depsMissing()) {
      return { ok: false, startedAt, exitCodes: {}, artifacts: [], backup: null, detail: `dependencies could not be installed (${install.detail})` };
    }
  }
  const previous = backupArtifacts();
  const tsc = runLocal('typescript/bin/tsc', ['-p', 'tsconfig.server.json']);
  const vite = tsc.status === 0 ? runLocal('vite/bin/vite.js', ['build']) : { status: 1, stdout: '', stderr: 'skipped: tsc failed' };
  const artifacts = artifactsPresent();
  const ok = tsc.status === 0 && vite.status === 0 && artifacts.every((a) => a.exists);
  return {
    ok,
    startedAt,
    exitCodes: { tsc: tsc.status, vite: vite.status },
    artifacts,
    backup: previous,
    detail: ok
      ? 'build verified'
      : `build failed (tsc=${tsc.status}, vite=${vite.status}) ${(tsc.stderr || vite.stderr || '').split('\n').slice(0, 4).join(' ').slice(0, 400)}`
  };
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

const portOpen = (port, host = '127.0.0.1', timeoutMs = 800) =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });

/** Finds the pid listening on a port on Windows, macOS and Linux. */
const findListenerPid = (port) => {
  if (IS_WINDOWS) {
    const out = spawnSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' });
    for (const line of (out.stdout || '').split(/\r?\n/)) {
      // ":4173" alone also matches ":41730", so require the port to end the address token.
      if (!new RegExp(`:${port}\\s`).test(line) || !/LISTENING/i.test(line)) continue;
      const parts = line.trim().split(/\s+/);
      const pid = Number(parts[parts.length - 1]);
      if (Number.isFinite(pid)) return pid;
    }
    return null;
  }
  const ss = spawnSync('sh', ['-c', `ss -lntp 2>/dev/null | grep ':${port} ' || true`], { encoding: 'utf8' });
  const fromSs = /pid=(\d+)/.exec(ss.stdout || '');
  if (fromSs) return Number(fromSs[1]);
  const lsof = spawnSync('sh', ['-c', `lsof -ti tcp:${port} 2>/dev/null | head -1 || true`], { encoding: 'utf8' });
  const fromLsof = /^(\d+)/m.exec(lsof.stdout || '');
  return fromLsof ? Number(fromLsof[1]) : null;
};

const killPid = (pid, force = false) => {
  try {
    if (IS_WINDOWS) {
      // A console node process ignores the window-close message, so always terminate the tree.
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { encoding: 'utf8' });
    } else {
      process.kill(pid, force ? 'SIGKILL' : 'SIGTERM');
    }
    return true;
  } catch {
    return false;
  }
};

const readPidFile = () => {
  try {
    const pid = Number(fs.readFileSync(PID_FILE, 'utf8').trim());
    return Number.isFinite(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
};

/**
 * Who is on our port? "Ours" means: the health payload names this app AND reports this project's
 * data directory. Anything else is somebody else's program and is left alone.
 */
const identifyListener = async () => {
  const health = await probeHealth(PORT);
  const pid = health?.pid ?? findListenerPid(PORT) ?? null;
  if (!health) {
    const occupied = await portOpen(PORT);
    return occupied
      ? { listening: true, responsive: false, sameProject: false, pid, health: null, build: null }
      : { listening: false };
  }
  const sameProject = health.app === 'j.a.r.v.i.s' && health.dataDir && samePath(health.dataDir, path.join(ROOT, 'data'));
  return { listening: true, responsive: true, sameProject, pid, health, build: health.build ?? null };
};

const stopProjectInstance = async ({ quiet = false } = {}) => {
  const listener = await identifyListener();
  const pidFromFile = readPidFile();

  if (!listener.listening) {
    if (pidFromFile && !isAlive(pidFromFile)) fs.rmSync(PID_FILE, { force: true });
    return { stopped: false, reason: 'nothing is listening' };
  }
  if (!listener.sameProject) {
    return {
      stopped: false,
      foreign: true,
      reason: listener.responsive
        ? `port ${PORT} is held by another program (it reports dataDir=${listener.health?.dataDir ?? 'unknown'}); refusing to kill it`
        : `port ${PORT} is held by a process that does not answer /api/health (pid ${listener.pid ?? 'unknown'}); not this project, nothing killed`
    };
  }
  const pid = listener.pid;
  if (!pid) return { stopped: false, reason: 'this project is running but its pid could not be read; stop it manually' };
  if (!quiet) {
    const served = listener.build?.fingerprint ? `build ${listener.build.fingerprint.slice(0, 12)}` : 'an older build (no build stamp)';
    console.log(`stopping the running instance - pid ${pid}, ${served}`);
  }
  killPid(pid, false);
  for (let i = 0; i < 60; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    if (!(await probeHealth(PORT, 400)) && !(await portOpen(PORT))) {
      fs.rmSync(PID_FILE, { force: true });
      return { stopped: true, pid, reason: `stopped pid ${pid}` };
    }
  }
  killPid(pid, true);
  await new Promise((r) => setTimeout(r, 400));
  fs.rmSync(PID_FILE, { force: true });
  return { stopped: true, pid, reason: `forced stop of pid ${pid}` };
};

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const waitForHealth = async ({ timeoutMs = 90_000, expectedFingerprint = null } = {}) => {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    const health = await probeHealth(PORT, 1200);
    if (health) {
      last = health;
      if (!expectedFingerprint || health.build?.fingerprint === expectedFingerprint) return health;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return last;
};

const plan = async () => {
  const current = fingerprint();
  const state = readState();
  const stamped = readBuildInfo();
  const artifacts = artifactsPresent();
  const missing = artifacts.filter((a) => !a.exists);
  const staleVsInfo = stamped && stamped.fingerprint !== current.digest;
  const needBuild = flag('--force') || !stamped || staleVsInfo || missing.length > 0;
  const listener = await identifyListener();
  const runningIsCurrent = Boolean(listener.listening && listener.build?.fingerprint === current.digest);
  return {
    current,
    state,
    stamped,
    artifacts,
    missing,
    needBuild,
    reasons: [
      flag('--force') ? 'forced' : null,
      !stamped ? 'no build stamp (dist was never produced by this launcher)' : null,
      staleVsInfo ? `source changed since the last build (source ${current.digest.slice(0, 12)} vs build ${stamped?.fingerprint?.slice(0, 12)})` : null,
      missing.length ? `missing artifacts: ${missing.map((m) => rel(m.path)).join(', ')}` : null
    ].filter(Boolean),
    listener,
    runningIsCurrent
  };
};

const printStatus = (p) => {
  const line = (label, value) => console.log(`  ${label.padEnd(22)} ${value}`);
  console.log('\nJ.A.R.V.I.S. launcher status\n');
  line('project', ROOT);
  line('source fingerprint', `${p.current.digest.slice(0, 16)}... (${p.current.files} files)`);
  line('built fingerprint', p.stamped ? `${String(p.stamped.fingerprint).slice(0, 16)}... at ${p.stamped.builtAt}` : 'none (never built by this launcher)');
  line('build commit', p.stamped?.commit ?? 'unknown');
  line('rebuild needed', p.needBuild ? `yes - ${p.reasons.join('; ')}` : 'no');
  line('dependencies', depsMissing() ? 'MISSING or incomplete - the next start installs them' : 'installed');
  line('port', `${PORT}`);
  if (!p.listener.listening) line('listener', 'nothing is listening');
  else if (!p.listener.sameProject) line('listener', `another program (pid ${p.listener.pid}) - will not be touched`);
  else {
    line('listener', `this project, pid ${p.listener.pid}`);
    line('serving build', p.listener.build?.fingerprint ? `${String(p.listener.build.fingerprint).slice(0, 16)}...` : 'no build stamp (pre-launcher build)');
    line('serving current code', p.runningIsCurrent ? 'yes' : 'NO - restart needed');
  }
  console.log('');
};

const startServer = ({ background }) => {
  ensureDir(LOG_DIR);
  const logFile = path.join(LOG_DIR, `jarvis-${new Date().toISOString().replace(/[:.]/g, '-')}.log`);
  if (background) {
    const out = fs.openSync(logFile, 'a');
    const child = spawn(process.execPath, [SERVER_ENTRY], {
      cwd: ROOT,
      detached: true,
      stdio: ['ignore', out, out],
      env: { ...process.env, JARVIS_PORT: String(PORT), JARVIS_HOST: HOST }
    });
    child.unref();
    fs.writeFileSync(PID_FILE, String(child.pid));
    return { child, pid: child.pid, logFile, detached: true };
  }
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, JARVIS_PORT: String(PORT), JARVIS_HOST: HOST }
  });
  fs.writeFileSync(PID_FILE, String(child.pid));
  return { child, pid: child.pid, logFile: null, detached: false };
};

const launch = async () => {
  if (flag('--status')) {
    printStatus(await plan());
    return 0;
  }

  if (flag('--stop')) {
    const result = await stopProjectInstance();
    console.log(result.stopped ? result.reason : `nothing stopped: ${result.reason}`);
    return result.foreign ? 2 : 0;
  }

  const p = await plan();

  // sha256("") is e3b0c442...: a fingerprint over zero files means the launcher cannot see the source
  // tree at all, so any build stamp would be meaningless. Refuse instead of guessing.
  if (p.current.files === 0) {
    console.error(`\nno source files found under ${ROOT}`);
    console.error('  expected src/, scripts/ and package.json - the checkout is incomplete or this');
    console.error('  script is being run from outside the project. Nothing was built or started.\n');
    return 1;
  }

  if (flag('--check')) {
    printStatus(p);
    return 0;
  }

  if (p.listener.listening && !p.listener.sameProject) {
    console.error(`\nport ${PORT} is in use by another program - nothing was killed and nothing was started.`);
    console.error(`  ${p.listener.responsive ? `it answered /api/health as "${p.listener.health?.app ?? 'unknown'}" (dataDir ${p.listener.health?.dataDir ?? 'unknown'})` : `pid ${p.listener.pid ?? 'unknown'} does not answer /api/health`}`);
    console.error('  free the port, or start on another one:  set JARVIS_PORT=4200 && jarvis\n');
    return 2;
  }

  // Build-only: used by `jarvis build`. Never starts or stops anything.
  if (flag('--build-only')) {
    if (!p.needBuild && !flag('--force')) {
      console.log(`build is current (fingerprint ${p.current.digest.slice(0, 12)}...) - nothing rebuilt`);
      return 0;
    }
    console.log(`building (${p.reasons.join('; ') || 'forced'})...`);
    const result = build();
    if (!result.ok) {
      if (result.backup && fs.existsSync(result.backup)) restoreArtifacts(result.backup);
      console.error(`build failed: ${result.detail}`);
      return 1;
    }
    writeBuildInfo({ fingerprint: p.current.digest, files: p.current.files, commit: gitCommit(), ref: gitRef(), builtAt: new Date().toISOString(), node: process.version, platform: process.platform });
    writeState({ ...readState(), fingerprint: p.current.digest, builtAt: new Date().toISOString(), lastExitCode: 0, lastAction: 'build' });
    console.log(`build ok - tsc=0, vite=0, stamped ${p.current.digest.slice(0, 12)}...`);
    return 0;
  }

  let buildResult = null;
  if (p.needBuild) {
    console.log(`source fingerprint ${p.current.digest.slice(0, 16)}... - ${p.reasons.join('; ')}`);
    console.log('building...');
    buildResult = build();
    if (!buildResult.ok) {
      if (buildResult.backup && fs.existsSync(buildResult.backup)) {
        restoreArtifacts(buildResult.backup);
        console.error(`build failed: ${buildResult.detail}`);
        console.error(`rolled back to ${rel(buildResult.backup)} - the previous build is intact. Nothing was started.`);
      } else {
        console.error(`build failed: ${buildResult.detail}. Nothing was started.`);
      }
      writeState({ ...readState(), lastExitCode: 1, lastAction: 'build-failed-rollback' });
      return 1;
    }
    writeBuildInfo({
      fingerprint: p.current.digest,
      files: p.current.files,
      commit: gitCommit(),
      ref: gitRef(),
      builtAt: new Date().toISOString(),
      node: process.version,
      platform: process.platform
    });
    writeState({ ...readState(), fingerprint: p.current.digest, builtAt: new Date().toISOString(), lastExitCode: 0, lastAction: 'build' });
    console.log(`build ok - tsc=0, vite=0, artifacts written, stamped ${p.current.digest.slice(0, 12)}... (${gitCommit() ?? 'no git'})`);
  } else {
    console.log(`source fingerprint ${p.current.digest.slice(0, 16)}... unchanged - build is current`);
  }

  // Always replace a running instance so the browser can only ever reach the current build.
  if (p.listener.listening && p.listener.sameProject) {
    const stopped = await stopProjectInstance();
    console.log(stopped.stopped ? stopped.reason : `could not stop the running instance: ${stopped.reason}`);
  }

  const started = startServer({ background: flag('--background') });
  const expected = p.current.digest;
  const health = await waitForHealth({ expectedFingerprint: expected });

  if (!health) {
    console.error(`the server did not answer on port ${PORT} within 90s. Log: ${started.logFile ?? 'foreground output'}`);
    return 1;
  }

  const servedFingerprint = health.build?.fingerprint ?? null;
  if (servedFingerprint !== expected) {
    console.error('\nSTARTED THE WRONG BUILD - this is the exact failure you were seeing.');
    console.error(`  expected ${expected.slice(0, 16)}...  but /api/health reports ${servedFingerprint ? `${servedFingerprint.slice(0, 16)}...` : 'no build stamp'}`);
    console.error('  another process is answering on the port. Stop it and run `jarvis` again.');
    return 3;
  }

  console.log(`
J.A.R.V.I.S. 5.0 is running the current build
  url         http://localhost:${PORT}
  pid         ${health.pid ?? started.pid}
  build       ${expected.slice(0, 16)}... (${gitCommit() ?? 'no git'})
  source      ${p.current.files} files fingerprinted
  voice       ${health.voice ?? 'see /api/status'}
  ${started.logFile ? `log         ${rel(started.logFile)}` : ''}
`);

  if (!started.detached) {
    const code = await new Promise((resolve) => started.child.on('exit', (c) => resolve(c ?? 0)));
    writeState({ ...readState(), lastExitCode: code, lastAction: 'exit' });
    return code;
  }
  return 0;
};

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('jarvis.mjs')) {
  launch().then((code) => process.exit(code)).catch((err) => {
    console.error('launcher crashed:', err?.message ?? err);
    process.exit(1);
  });
}

export { launch, stopProjectInstance, identifyListener, fingerprint as sourceFingerprint };
