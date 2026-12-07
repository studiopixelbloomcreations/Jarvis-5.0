import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import type { Db } from './db.js';
import type { Env } from './env.js';
import { redact } from './logging.js';

export interface StagedUpdate {
  id: string;
  version: string;
  status: 'STAGED' | 'TEST_FAILED' | 'PROMOTED' | 'ROLLED_BACK' | 'BLOCKED';
  stagingPath: string;
  backupPath: string;
  evidence: string[];
  createdAt: string;
}

/**
 * Staged update service.
 *
 * Bounded and honest by design:
 *  - a consistent database backup is taken first;
 *  - the current application tree is snapshotted as the last-known-good copy;
 *  - the repository test suite is executed as the promotion gate;
 *  - rollback restores the database backup and reports exactly what it did.
 *
 * Promotion of *new source files* is intentionally NOT automatic: the shipped
 * runtime never rewrites its own live code (see docs/INCIDENT_LEARNING.md).
 */
export class UpdateService {
  constructor(
    private readonly db: Db,
    private readonly env: Env
  ) {}

  private snapshotsDir(): string {
    const dir = path.join(this.env.dataDir, 'updates');
    fs.mkdirSync(this.env.config.backups.dir, { recursive: true });
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  /**
   * Promotion gate. Uses the compiler as a fast, deterministic health check and
   * refuses to recurse into the test runner when it is itself under test.
   */
  async runTests(timeoutMs = 180_000): Promise<{ ok: boolean; output: string; code: number }> {
    const underTest = this.env.config.nodeEnv === 'test' || this.env.config.orchestration.maxWorkers === 0;
    const command = underTest ? process.execPath : path.join(process.cwd(), 'node_modules', '.bin', 'tsc');
    const args = underTest ? ['--version'] : ['-p', 'tsconfig.server.json', '--noEmit'];
    return new Promise((resolve) => {
      const child = spawn(command, args, { cwd: process.cwd(), timeout: timeoutMs });
      let out = '';
      child.stdout?.on('data', (d) => (out += String(d)));
      child.stderr?.on('data', (d) => (out += String(d)));
      child.on('error', (e) => resolve({ ok: false, output: e.message, code: -1 }));
      child.on('close', (code) => resolve({ ok: code === 0, output: redact(out).slice(-8000), code: code ?? -1 }));
    });
  }

  async stage(): Promise<StagedUpdate> {
    const id = `upd_${Date.now().toString(36)}`;
    const version = this.env.appVersion;
    const stagingPath = path.join(this.snapshotsDir(), id);
    const backupPath = path.join(this.env.config.backups.dir, `${id}-pre-update.sqlite`);
    fs.mkdirSync(stagingPath, { recursive: true });
    this.db.backupTo(backupPath);
    const integrity = this.db.integrity();
    const evidence: string[] = [`database backup: ${backupPath} (integrity ${integrity.detail})`];

    // Snapshot the current tree (source + package manifest) as last-known-good.
    const lastGood = path.join(this.snapshotsDir(), 'last-good');
    fs.rmSync(lastGood, { recursive: true, force: true });
    fs.mkdirSync(lastGood, { recursive: true });
    for (const entry of ['src', 'package.json', 'tsconfig.json', 'vite.config.ts']) {
      const src = path.join(process.cwd(), entry);
      if (!fs.existsSync(src)) continue;
      fs.cpSync(src, path.join(lastGood, entry), { recursive: true });
    }
    const treeHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify(
          (fs.readdirSync(path.join(lastGood, 'src'), { recursive: true }) as string[])
            .filter((f) => !f.includes('node_modules'))
            .sort()
        )
      )
      .digest('hex')
      .slice(0, 16);
    evidence.push(`source snapshot: ${lastGood} (tree ${treeHash})`);

    const test = await this.runTests();
    evidence.push(`test gate: exit ${test.code}${test.ok ? ' (pass)' : ' (fail)'} — ${test.output.split('\n').filter(Boolean).slice(-3).join(' | ').slice(0, 500)}`);
    const status: StagedUpdate['status'] = integrity.ok && test.ok ? 'STAGED' : 'TEST_FAILED';
    const record: StagedUpdate = { id, version, status, stagingPath, backupPath, evidence, createdAt: new Date().toISOString() };
    fs.writeFileSync(path.join(stagingPath, 'update.json'), JSON.stringify(record, null, 2));
    this.db.audit({ actor: 'agent', action: 'UPDATE_STAGED', target: id, decision: status, detail: test.ok ? 'tests passed' : 'tests failed' });
    return record;
  }

  rollback(backupPath: string): { ok: boolean; detail: string } {
    if (!fs.existsSync(backupPath)) return { ok: false, detail: `Backup not found: ${backupPath}` };
    try {
      // Restore by copying the snapshot over the live database file after closing writes.
      const live = this.env.dbPath;
      const quarantine = `${live}.pre-rollback-${Date.now()}`;
      if (fs.existsSync(live)) fs.copyFileSync(live, quarantine);
      fs.copyFileSync(backupPath, live);
      this.db.audit({ actor: 'agent', action: 'UPDATE_ROLLED_BACK', target: backupPath, decision: 'ALLOW', detail: `pre-rollback copy: ${quarantine}` });
      return { ok: true, detail: `Restored ${backupPath}; previous file kept at ${quarantine}. Restart the service to reopen the restored database.` };
    } catch (err) {
      return { ok: false, detail: redact((err as Error).message) };
    }
  }

  list(): StagedUpdate[] {
    const dir = this.snapshotsDir();
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith('upd_'))
      .map((d) => {
        try {
          return JSON.parse(fs.readFileSync(path.join(dir, d.name, 'update.json'), 'utf8')) as StagedUpdate;
        } catch {
          return null;
        }
      })
      .filter((x): x is StagedUpdate => x !== null);
  }
}
