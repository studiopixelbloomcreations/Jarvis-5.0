#!/usr/bin/env node
/*
 * Re-checks the JARVIS_PRE_GOD_MODE_BACKUP recovery point: checksums, git bundle completeness and
 * database integrity. Exits non-zero if the recovery point can no longer be trusted.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BK = process.env.JARVIS_BACKUP_DIR || '/home/user/backups/JARVIS_PRE_GOD_MODE_BACKUP';
const fail = (msg) => { console.error(`  FAIL  ${msg}`); process.exitCode = 1; };
const pass = (msg) => console.log(`  PASS  ${msg}`);

if (!fs.existsSync(BK)) { fail(`backup directory missing: ${BK}`); process.exit(1); }

// 1. checksums
const sums = path.join(BK, 'SHA256SUMS');
if (!fs.existsSync(sums)) fail('SHA256SUMS missing');
else {
  try {
    execFileSync('sha256sum', ['-c', 'SHA256SUMS'], { cwd: BK, stdio: 'pipe' });
    pass(`checksums verified (${fs.readFileSync(sums, 'utf8').trim().split('\n').length} artefacts)`);
  } catch (e) {
    fail(`checksum mismatch: ${String(e.stderr ?? e.message).slice(0, 300)}`);
  }
}

// 2. git bundle
const bundle = fs.readdirSync(BK).find((f) => f.endsWith('.bundle'));
if (!bundle) fail('history bundle missing');
else {
  try {
    execFileSync('git', ['bundle', 'verify', path.join(BK, bundle)], { cwd: process.cwd(), stdio: 'pipe' });
    pass(`git history bundle verified: ${bundle}`);
  } catch (e) {
    fail(`bundle unverifiable (run from inside a git work tree): ${String(e.stderr ?? e.message).slice(0, 200)}`);
  }
}

// 3. database snapshot
const dbFile = fs.readdirSync(BK).find((f) => f.endsWith('.sqlite'));
if (!dbFile) fail('database snapshot missing');
else {
  try {
    const out = execFileSync('python3', ['-c', `import sqlite3,json;c=sqlite3.connect(${JSON.stringify(path.join(BK, dbFile))});print(json.dumps({"integrity":c.execute("PRAGMA integrity_check").fetchone()[0],"tables":c.execute("select count(*) from sqlite_master where type='table'").fetchone()[0]}))`], { encoding: 'utf8' });
    const r = JSON.parse(out.trim());
    if (r.integrity !== 'ok') fail(`database integrity: ${r.integrity}`);
    else pass(`database snapshot ok: ${r.tables} tables, integrity ok`);
  } catch (e) {
    fail(`database snapshot unreadable: ${String(e.message).slice(0, 200)}`);
  }
}

// 4. the archive is readable and complete-looking
const tar = fs.readdirSync(BK).find((f) => f.endsWith('.tar.gz'));
if (!tar) fail('source archive missing');
else {
  try {
    const n = execFileSync('tar', ['-tzf', path.join(BK, tar)], { encoding: 'utf8' }).trim().split('\n').length;
    if (n < 100) fail(`source archive lists only ${n} entries`);
    else pass(`source archive readable: ${n} entries`);
  } catch (e) {
    fail(`source archive unreadable: ${String(e.message).slice(0, 200)}`);
  }
}

console.log(process.exitCode ? 'BACKUP VERIFICATION FAILED' : 'BACKUP VERIFICATION PASSED');
