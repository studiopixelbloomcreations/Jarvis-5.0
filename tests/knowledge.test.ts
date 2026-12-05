import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeContext, writeNote, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(() => {
  ctx = makeContext();
});
afterAll(() => ctx?.dispose());

describe('KNO — knowledge galaxy indexing', () => {
  it('indexes selected markdown, with stable content-addressed ids (KNO-001/003)', () => {
    writeNote(ctx.workspace, 'alpha/one.md', '---\ntitle: One\ncategory: Alpha\n---\n# One\n\nLinks to [[Two]].');
    writeNote(ctx.workspace, 'beta/two.md', '# Two\n\nSecond note.');
    const first = ctx.services.knowledge.indexFolder(ctx.workspace);
    expect(first.scanned).toBe(2);
    expect(first.inserted).toBe(2);
    const idsBefore = ctx.services.db.listNotes(10).map((n) => n.id).sort();

    const second = ctx.services.knowledge.indexFolder(ctx.workspace);
    expect(second.unchanged).toBe(2);
    expect(second.inserted).toBe(0);
    const idsAfter = ctx.services.db.listNotes(10).map((n) => n.id).sort();
    expect(idsAfter).toEqual(idsBefore);
    // ids are hashes of the canonical path, never array positions
    expect(idsAfter.every((id) => /^note-[0-9a-f]{16}$/.test(id))).toBe(true);
  });

  it('keeps an identical filename in two folders distinct (KNO-002)', () => {
    writeNote(ctx.workspace, 'alpha/same.md', '# Same A\n\nalpha variant');
    writeNote(ctx.workspace, 'beta/same.md', '# Same B\n\nbeta variant');
    ctx.services.knowledge.indexFolder(ctx.workspace);
    const notes = ctx.services.db.listNotes(20).filter((n) => n.title.includes('Same'));
    expect(notes.length).toBe(2);
    expect(new Set(notes.map((n) => n.id)).size).toBe(2);
  });

  it('re-indexes only the changed file (KNO-004)', () => {
    const changed = path.join(ctx.workspace, 'alpha', 'same.md');
    fs.writeFileSync(changed, '# Same A\n\nalpha variant, updated copy', 'utf8');
    const report = ctx.services.knowledge.indexFolder(ctx.workspace);
    expect(report.updated).toBe(1);
    expect(report.unchanged).toBeGreaterThanOrEqual(3);
  });

  it('builds wikilink edges and reports them in the snapshot', () => {
    ctx.services.knowledge.rebuildLinks();
    const snapshot = ctx.services.knowledge.snapshot();
    const wiki = snapshot.edges.filter((e) => e.origin === 'wikilink');
    expect(wiki.length).toBeGreaterThanOrEqual(1);
    expect(snapshot.categories.some((c) => c.name === 'Alpha')).toBe(true);
  });

  it('searches with FTS and returns provenance (KNO-005)', () => {
    const hits = ctx.services.knowledge.search('alpha variant');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.path).toContain('same.md');
    expect(hits[0]?.noteId).toMatch(/^note-/);
  });

  it('reports genuinely missing coverage instead of inventing an answer (KNO-006)', () => {
    const hits = ctx.services.knowledge.search('quantum chromodynamics lattice');
    expect(hits.length).toBe(0);
  });

  it('keeps FTS and graph invariants true (KNO-012)', () => {
    const inv = ctx.services.knowledge.invariants();
    expect(inv.checks.find((c) => c.name === 'fts_in_sync')?.pass).toBe(true);
    expect(inv.checks.find((c) => c.name === 'edges_reference_existing_nodes')?.pass).toBe(true);
    expect(inv.ok).toBe(true);
  });

  it('captures a note into the galaxy and confirms on read-back (KNO-007)', () => {
    const created = ctx.services.knowledge.capture('Captured from the test harness.', 'Captures', 'Harness capture');
    const note = ctx.services.db.getNote(created.noteId);
    expect(note).toBeTruthy();
    expect(note?.category).toBe('Captures');
    expect(ctx.services.knowledge.snapshot().nodes.some((n) => n.id === created.noteId)).toBe(true);
  });

  it('removes rows for files that disappear (recoverable indexing)', () => {
    const temp = path.join(ctx.workspace, 'beta', 'same.md');
    const id = ctx.services.db.listNotes(50).find((n) => n.path === temp)?.id;
    expect(id).toBeTruthy();
    fs.rmSync(temp);
    const report = ctx.services.knowledge.indexFolder(ctx.workspace);
    expect(report.removed).toBeGreaterThanOrEqual(1);
    expect(ctx.services.db.getNote(id!)).toBeUndefined();
  });
});

describe('KNO — totals and idempotent capture', () => {
  it('reports totals that are not bounded by a render limit', () => {
    for (let i = 0; i < 3; i += 1) writeNote(ctx.workspace, `bulk/note-${i}.md`, `# Bulk ${i}\n\nBulk body ${i}.\n`);
    ctx.services.knowledge.indexFolder(ctx.workspace);
    const totals = ctx.services.knowledge.totals();
    expect(totals.notes).toBeGreaterThanOrEqual(3);
    const limited = ctx.services.knowledge.snapshot({ limitNodes: 1 });
    expect(limited.nodeCount).toBe(1);
    expect(totals.notes).toBeGreaterThan(limited.nodeCount);
    expect(totals.edges).toBeGreaterThanOrEqual(0);
  });

  it('captures the same body twice without creating a second note (KNO-008)', () => {
    const first = ctx.services.knowledge.capture('Owner prefers 24-hour time', 'Memory', 'Owner prefers 24-hour time');
    const second = ctx.services.knowledge.capture('Owner prefers 24-hour time', 'Memory', 'Owner prefers 24-hour time');
    expect(second.noteId).toBe(first.noteId);
    expect(second.duplicate).toBe(true);
    expect(ctx.services.db.listNotes(200).filter((n) => n.title === 'Owner prefers 24-hour time')).toHaveLength(1);
  });
});
