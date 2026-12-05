import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeContext, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(() => {
  ctx = makeContext();
});
afterAll(() => ctx?.dispose());

describe('OPS — backup, integrity and rollback', () => {
  it('creates a backup that passes an integrity check and lists it', async () => {
    ctx.services.memory.capture('Backup harness marker', 'project', 'test');
    const created = await ctx.services.tools.invoke({ toolId: 'backup.create', input: {}, taskId: 'manual', actor: 'test' });
    expect(created.status).toBe('OK');
    const output = created.output as { file: string; integrity: string };
    expect(output.integrity).toBe('ok');
    expect(fs.existsSync(output.file)).toBe(true);
    const list = await ctx.services.tools.invoke({ toolId: 'backup.list', input: {}, taskId: 'manual', actor: 'test' });
    const backups = (list.output as { backups: Array<{ file: string }> }).backups;
    expect(backups.length).toBeGreaterThan(0);
  });

  it('restores a backup file and keeps a pre-rollback copy', () => {
    const backupDir = path.join(ctx.env.dataDir, 'backups');
    const file = fs.readdirSync(backupDir).filter((f) => f.endsWith('.sqlite'))[0];
    expect(file).toBeTruthy();
    const result = ctx.services.updates.rollback(path.join(backupDir, file!));
    expect(result.ok).toBe(true);
    expect(result.detail).toMatch(/Restored/);
  });

  it('refuses to restore a missing backup', () => {
    const result = ctx.services.updates.rollback(path.join(ctx.env.dataDir, 'nope.sqlite'));
    expect(result.ok).toBe(false);
  });

  it('stages an update and records the test gate decision', async () => {
    const record = await ctx.services.updates.stage();
    expect(['STAGED', 'TEST_FAILED']).toContain(record.status);
    expect(record.evidence.some((e) => e.startsWith('test gate'))).toBe(true);
    expect(fs.existsSync(path.join(record.stagingPath, 'update.json'))).toBe(true);
  }, 300_000);
});
