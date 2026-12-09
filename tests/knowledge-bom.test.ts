import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { makeContext, authHeader, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(() => {
  ctx = makeContext();
});
afterAll(() => ctx?.dispose());

/**
 * Regression: Windows editors write a UTF-8 BOM. Before the fix, the indexer read the BOM as
 * part of the first line, so `# Heading` and `---` front matter were not recognised. Titles fell
 * back to the file name and wikilinks to the real title resolved to nothing.
 */
describe('KNW â€” UTF-8 BOM files are indexed like any other note', () => {
  it('derives the title from the heading and resolves wikilinks across BOM files', async () => {
    const a = path.join(ctx.workspace, 'bom-a.md');
    const b = path.join(ctx.workspace, 'bom-b.md');
    const fm = path.join(ctx.workspace, 'bom-fm.md');
    fs.writeFileSync(a, '\uFEFF# Real Heading A\n\nSee [[Real Heading B]] for the continuation.\n', 'utf8');
    fs.writeFileSync(b, '\uFEFF# Real Heading B\n\nSee [[Real Heading A]] for the predecessor.\n', 'utf8');
    fs.writeFileSync(fm, '\uFEFF---\ntitle: Front Matter Title\ncategory: Operations\n---\n\nBody without a heading.\n', 'utf8');

    const index = await request(ctx.app).post('/api/knowledge/index').set(authHeader(ctx)).send({ path: ctx.workspace });
    expect(index.status).toBe(200);
    expect(index.body.report.errors).toEqual([]);

    const graph = await request(ctx.app).get('/api/graph').set(authHeader(ctx));
    expect(graph.status).toBe(200);
    const nodes = graph.body.nodes as Array<{ id: string; title: string; category: string }>;
    const nodeA = nodes.find((node) => node.title === 'Real Heading A');
    const nodeB = nodes.find((node) => node.title === 'Real Heading B');
    expect(nodeA).toBeTruthy();
    expect(nodeB).toBeTruthy();
    expect(nodes.some((node) => node.title === 'bom-a')).toBe(false);

    const fmNode = nodes.find((node) => node.title === 'Front Matter Title');
    expect(fmNode).toBeTruthy();
    expect(fmNode!.category).toBe('Operations');

    const edges = graph.body.edges as Array<{ source: string; target: string; relation: string }>;
    const forward = edges.some((edge) => edge.source === nodeA!.id && edge.target === nodeB!.id && edge.relation === 'wikilink');
    expect(forward).toBe(true);

    // The stored content must not carry the BOM, so hashes and excerpts stay clean.
    const stored = ctx.services.db.getNote(nodeA!.id);
    expect(stored?.content.startsWith('\uFEFF')).toBe(false);
  });
});

