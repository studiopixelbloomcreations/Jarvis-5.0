#!/usr/bin/env node
// Preflight: fail fast with an actionable message instead of a stack trace.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const args = new Set(process.argv.slice(2));
const fast = args.has('--fast');
const problems = [];
const notes = [];

const major = Number(process.versions.node.split('.')[0]);
if (major < 20 || major > 26) {
  problems.push(`Node ${process.versions.node} is not supported. Use Node 20 or 22 LTS (engines: >=20 <27).`);
} else {
  notes.push(`node ${process.versions.node} (${process.platform}-${process.arch})`);
}

if (!fs.existsSync('package.json')) {
  console.error('Run this from the project root (package.json not found).');
  process.exit(2);
}

if (!fs.existsSync(path.join('node_modules', '.bin'))) {
  problems.push('Dependencies are missing. Run: npm ci');
}

let Database = null;
try {
  Database = (await import('better-sqlite3')).default;
  const db = new Database(':memory:');
  db.prepare('SELECT 1 AS ok').get();
  db.close();
  notes.push(`better-sqlite3 ${JSON.parse(fs.readFileSync('node_modules/better-sqlite3/package.json', 'utf8')).version} loads`);
} catch (err) {
  problems.push(
    `better-sqlite3 failed to load (${String(err.message).split('\n')[0]}).\n` +
      '  The native module must match your Node version. Either use Node 20/22 LTS, or reinstall:\n' +
      '  Windows:  rmdir /s /q node_modules  &&  npm ci\n' +
      '  Linux/macOS: rm -rf node_modules && npm ci'
  );
}

const serverEntry = path.join('dist', 'server', 'src', 'server', 'index.js');
if (!fs.existsSync(serverEntry)) problems.push('Build output missing (dist/server). Run: npm run build');
if (!fs.existsSync(path.join('dist', 'web', 'index.html'))) problems.push('Web bundle missing (dist/web). Run: npm run build');

if (!fast) {
  const port = Number(process.env.JARVIS_PORT ?? 4173);
  const free = await new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '0.0.0.0');
  });
  if (!free) problems.push(`Port ${port} is already in use. Stop the other J.A.R.V.I.S. instance or set JARVIS_PORT.`);

  try {
    const env = await import('../dist/server/src/server/core/env.js');
    const e = env.loadEnv();
    fs.mkdirSync(e.dataDir, { recursive: true });
    fs.accessSync(e.dataDir, fs.constants.W_OK);
    notes.push(`data dir ${e.dataDir} writable, roots: ${e.allowedRoots.join(', ')}`);
  } catch {
    problems.push('Data directory is not writable. Check permissions for ./data (JARVIS_DATA_DIR).');
  }
}

for (const n of notes) console.log(`  ok   ${n}`);
if (problems.length === 0) {
  console.log(fast ? 'preflight ok' : '\nEnvironment looks good. Start the app with: npm start');
  process.exit(0);
}
console.error('\nBlocking problems:');
for (const p of problems) console.error(`  x    ${p}`);
console.error('\nTroubleshooting: docs/TROUBLESHOOTING.md');
process.exit(1);
