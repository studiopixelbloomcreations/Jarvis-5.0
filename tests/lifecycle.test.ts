import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeContext, writeNote, type TestContext } from './helpers.js';

let ctx: TestContext;

beforeAll(() => {
  ctx = makeContext();
});

afterAll(() => ctx.dispose());

describe('LIFECYCLE — recovery, memory classes and graph reconciliation', () => {
  it('marks a task left mid-flight by a previous process as INTERRUPTED (FND-005)', () => {
    ctx.services.db.createTask({ id: 'task_stuck', requestText: 'open the pod bay doors', source: 'text', intent: 'system.status', risk: 'READ_ONLY', criteria: ['reply'] });
    ctx.services.db.setTaskStatus('task_stuck', 'RUNNING');
    const recovered = ctx.services.orchestrator.recoverOnStartup();
    expect(recovered).toBeGreaterThanOrEqual(1);
    expect(ctx.services.db.getTask('task_stuck')?.status).toBe('INTERRUPTED');
  });

  it('reports a duplicate memory instead of multiplying it (KNO-008)', () => {
    const first = ctx.services.memory.capture('The release train leaves on Thursday', 'project', 'test:duplicate');
    expect(first.status).toBe('CREATED');
    const second = ctx.services.memory.capture('The release train leaves on Thursday', 'project', 'test:duplicate');
    expect(second.status).toBe('DUPLICATE');
    expect(second.memory?.id).toBe(first.memory?.id);
    expect(ctx.services.memory.list().filter((m) => m.value === 'The release train leaves on Thursday')).toHaveLength(1);
  });

  it('flags a contradictory memory and keeps both records (KNO-009)', () => {
    ctx.services.memory.capture('Deployment window starts at nine', 'project', 'test:conflict');
    const clash = ctx.services.memory.capture('Deployment window starts at eleven', 'project', 'test:conflict');
    expect(clash.status).toBe('CONTRADICTION');
    expect(clash.conflicting?.value).toContain('nine');
    expect(ctx.services.memory.list().map((m) => m.value)).toEqual(expect.arrayContaining(['Deployment window starts at nine']));
  });

  it('soft-deletes a memory and audits the decision (KNO-010)', () => {
    const outcome = ctx.services.memory.capture('Temporary working note', 'episodic', 'test:delete');
    const id = outcome.memory!.id;
    expect(ctx.services.memory.remove(id)).toBe(true);
    expect(ctx.services.memory.list().some((m) => m.id === id && m.status !== 'DELETED')).toBe(false);
    const audit = ctx.services.db.listAudit(50).find((a) => a.action === 'MEMORY_DELETED' && a.target === id);
    expect(audit).toBeTruthy();
  });

  it('exports memory with provenance and never exports a credential', () => {
    const exported = JSON.stringify(ctx.services.memory.exportAll());
    expect(exported).toContain('test:conflict');
    expect(exported).not.toMatch(/nvapi-|sk-[A-Za-z0-9]{10,}/);
  });

  it('removes graph rows for a file that disappears and keeps invariants true (KNO-012)', () => {
    const file = writeNote(ctx.workspace, 'notes/temporary.md', '# Temporary\n\nThis note will be removed.\n');
    ctx.services.knowledge.indexFolder(ctx.workspace);
    const before = ctx.services.db.listNotes(200).length;
    expect(ctx.services.db.listNotes(200).some((n) => n.title === 'Temporary')).toBe(true);
    fs.rmSync(file);
    ctx.services.knowledge.indexFolder(ctx.workspace);
    expect(ctx.services.db.listNotes(200).length).toBe(before - 1);
    expect(ctx.services.db.listNotes(200).some((n) => n.title === 'Temporary')).toBe(false);
    const invariants = ctx.services.knowledge.invariants();
    expect(invariants.ok).toBe(true);
    for (const check of invariants.checks) {
      expect(check.pass, `${check.name}: ${check.detail}`).toBe(true);
    }
  });

  it('keeps the same note id across re-indexing the identical content (KNO-003)', () => {
    writeNote(ctx.workspace, 'notes/stable.md', '# Stable\n\nIdentity check.\n');
    ctx.services.knowledge.indexFolder(ctx.workspace);
    const first = ctx.services.db.listNotes(200).find((n) => n.title === 'Stable')!;
    ctx.services.knowledge.indexFolder(ctx.workspace);
    const second = ctx.services.db.listNotes(200).find((n) => n.title === 'Stable')!;
    expect(second.id).toBe(first.id);
    expect(second.contentHash).toBe(first.contentHash);
    expect(path.isAbsolute(second.path)).toBe(true);
  });
});

describe('LIFECYCLE — index reconciliation', () => {
  it('drops rows for files deleted while the app was offline', () => {
    const file = writeNote(ctx.workspace, 'notes/offline-removed.md', '# Offline removed\n\nGone before startup.\n');
    ctx.services.knowledge.indexFolder(ctx.workspace);
    const id = ctx.services.db.listNotes(200).find((n) => n.title === 'Offline removed')!.id;
    fs.rmSync(file);
    const outcome = ctx.services.knowledge.reconcileMissing();
    expect(outcome.removed).toBeGreaterThanOrEqual(1);
    expect(ctx.services.db.getNote(id)).toBeFalsy();
    expect(ctx.services.knowledge.invariants().ok).toBe(true);
  });
});
