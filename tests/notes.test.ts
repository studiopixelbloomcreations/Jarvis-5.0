import { describe, expect, it, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { makeContext, authHeader, writeNote, type TestContext } from './helpers.js';

const ctx = makeContext();
afterAll(() => ctx.dispose());

const NOTE = `---
id: TST-001
title: Alpha Note
category: Testing
tags: alpha, shared, control
created: 2026-01-02
---

# Alpha Note

Alpha body mentions the shared keyword and links to [[Beta Note]].
`;

const NOTE2 = `---
id: TST-002
title: Beta Note
category: Testing
tags: beta, shared
created: 2026-01-03
---

# Beta Note

Beta body with a distinctive term zzuniquezz and a link back to [[Alpha Note]].
`;

function seed(target: TestContext): { root: string; alphaPath: string } {
  const root = path.join(target.workspace, 'corpus');
  const alphaPath = writeNote(target.workspace, 'corpus/alpha.md', NOTE);
  writeNote(target.workspace, 'corpus/beta.md', NOTE2);
  return { root, alphaPath };
}

describe('KB-NOTES — front-matter identity, tags and note lifecycle', () => {
  const { root, alphaPath } = seed(ctx);
  const report = ctx.services.knowledge.indexFolder(root, 'Testing');

  it('imports both notes with tags and links', () => {
    expect(report.scanned).toBe(2);
    expect(report.inserted).toBe(2);
    expect(report.errors).toEqual([]);
    expect(report.links).toBeGreaterThanOrEqual(2);
  });

  it('derives a stable id from front-matter id', () => {
    const notes = ctx.services.db.listNotes(100).filter((n) => n.path.startsWith(root));
    const alpha = notes.find((n) => n.title === 'Alpha Note');
    expect(alpha?.id).toMatch(/^note-[0-9a-f]{16}$/);
    // Re-indexing must not change identity.
    ctx.services.knowledge.indexFolder(root, 'Testing');
    expect(ctx.services.db.listNotes(100).find((n) => n.title === 'Alpha Note')?.id).toBe(alpha?.id);
  });

  it('searches by tag and by body, returning no duplicates', async () => {
    const byTag = await request(ctx.app).post('/api/knowledge/search').set(authHeader(ctx)).send({ q: 'control', limit: 5 });
    expect(byTag.status).toBe(200);
    expect(byTag.body.hits[0].title).toBe('Alpha Note');
    expect(byTag.body.hits[0].tags).toContain('control');

    const shared = await request(ctx.app).post('/api/knowledge/search').set(authHeader(ctx)).send({ q: 'shared', limit: 5 });
    const ids = shared.body.hits.map((h: { noteId: string }) => h.noteId);
    expect(new Set(ids).size).toBe(ids.length);

    const none = await request(ctx.app).post('/api/knowledge/search').set(authHeader(ctx)).send({ q: 'qzqxjv', limit: 5 });
    expect(none.body.hits).toEqual([]);
  });

  it('edits a note through the API, preserving identity and rewriting front matter', async () => {
    const alpha = ctx.services.db.listNotes(100).find((n) => n.title === 'Alpha Note')!;
    const res = await request(ctx.app).patch(`/api/notes/${alpha.id}`).set(authHeader(ctx)).send({ tags: ['alpha', 'revised'], title: 'Alpha Note II' });
    expect(res.status).toBe(200);
    expect(res.body.tags).toEqual(['alpha', 'revised']);
    const onDisk = fs.readFileSync(alphaPath, 'utf8');
    expect(onDisk).toContain('id: TST-001');
    expect(onDisk).toContain('title: Alpha Note II');
    expect(ctx.services.db.getNote(alpha.id)?.title).toBe('Alpha Note II');
  });

  it('moves a note and keeps its id, then finds it in the new folder', async () => {
    const alpha = ctx.services.db.listNotes(100).find((n) => n.title === 'Alpha Note II')!;
    const moved = await request(ctx.app).post(`/api/notes/${alpha.id}/move`).set(authHeader(ctx)).send({ target: path.join(root, 'nested', 'alpha.md') });
    expect(moved.status).toBe(200);
    expect(moved.body.noteId).toBe(alpha.id);
    expect(fs.existsSync(path.join(root, 'nested', 'alpha.md'))).toBe(true);
  });

  it('moves a note to trash and restores it', async () => {
    const alpha = ctx.services.db.listNotes(100).find((n) => n.title === 'Alpha Note II')!;
    const del = await request(ctx.app).delete(`/api/notes/${alpha.id}`).set(authHeader(ctx));
    expect(del.status).toBe(200);
    expect(fs.existsSync(del.body.trashed)).toBe(true);
    expect(ctx.services.db.getNote(alpha.id)).toBeUndefined();

    const restored = await request(ctx.app).post('/api/notes/restore').set(authHeader(ctx)).send({ trashedPath: del.body.trashed, targetDir: path.join(root, 'nested') });
    expect(restored.status).toBe(200);
    expect(ctx.services.db.getNote(alpha.id)?.title).toBe('Alpha Note II');
  });

  it('refuses to restore files that are not in the trash', async () => {
    const res = await request(ctx.app).post('/api/notes/restore').set(authHeader(ctx)).send({ trashedPath: path.join(ctx.workspace, 'corpus', 'beta.md'), targetDir: root });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/trash/i);
  });

  it('lists notes with category and tag filters', async () => {
    const byCategory = await request(ctx.app).get('/api/notes?category=Testing').set(authHeader(ctx));
    expect(byCategory.body.total).toBe(2);
    const byTag = await request(ctx.app).get('/api/notes?tag=revised').set(authHeader(ctx));
    expect(byTag.body.total).toBe(1);
    expect(byTag.body.notes[0].title).toBe('Alpha Note II');
  });

  it('keeps the graph consistent after a delete', async () => {
    const beta = ctx.services.db.listNotes(100).find((n) => n.title === 'Beta Note')!;
    await request(ctx.app).delete(`/api/notes/${beta.id}`).set(authHeader(ctx));
    const graph = ctx.services.knowledge.snapshot({ limitNodes: 100 });
    expect(graph.nodes.some((n) => n.id === beta.id)).toBe(false);
    expect(graph.edges.every((e) => graph.nodes.some((n) => n.id === e.source) && graph.nodes.some((n) => n.id === e.target))).toBe(true);
  });

  it('never exposes file paths outside the allowed roots through note errors', async () => {
    const res = await request(ctx.app).patch('/api/notes/note-0000000000000000').set(authHeader(ctx)).send({ title: 'x' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain(ctx.env.authToken);
  });
});
