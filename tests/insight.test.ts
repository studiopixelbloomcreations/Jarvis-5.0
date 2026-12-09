import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { makeContext, authHeader, writeNote, type TestContext } from './helpers.js';
import { analyseGraph, buildTimeline, percentile } from '../src/server/core/insight.js';
import type { GraphEdge, GraphNode } from '../src/shared/contracts.js';

const note = (id: string, category = 'Notes', degree = 1): GraphNode => ({
  id,
  title: `Note ${id}`,
  category,
  tags: [],
  excerpt: '',
  sourceKind: 'file',
  sourcePath: `/tmp/${id}.md`,
  contentHash: `hash-${id}`,
  updatedAt: new Date().toISOString(),
  degree,
  provenance: `file:/tmp/${id}.md`
});

const edge = (source: string, target: string, relation = 'wikilink'): GraphEdge => ({
  id: `${source}->${target}`,
  source,
  target,
  relation,
  confidence: 0.9,
  origin: 'wikilink'
});

describe('INS â€” pure graph analytics', () => {
  const nodes = [note('a'), note('b'), note('c'), note('d', 'Notes', 0), note('e'), note('f')];
  const edges = [edge('a', 'b'), edge('b', 'c'), edge('e', 'f')];
  const result = analyseGraph(nodes, edges);

  it('counts components, the largest component and isolated notes honestly', () => {
    expect(result.nodeCount).toBe(5 + 1);
    expect(result.edgeCount).toBe(3);
    expect(result.components).toBe(3);
    expect(result.largestComponent).toBe(3);
    expect(result.orphans.map((n) => n.id)).toEqual(['d']);
  });

  it('reports density and average degree from real edges', () => {
    expect(result.density).toBeCloseTo((2 * 3) / (6 * 5), 4);
    expect(result.avgDegree).toBeCloseTo(1, 2);
  });

  it('groups connected notes into communities without randomness', () => {
    const sizes = result.communities.map((c) => c.size).sort((x, y) => y - x);
    expect(sizes).toEqual([3, 2, 1]);
    const first = result.communities.find((c) => c.size === 3)!;
    expect(first.label).toBe('Notes');
    expect(first.members.length).toBe(3);
    expect(result.communities[0]!.hue).toBeGreaterThanOrEqual(0);
  });

  it('ranks hubs by degree and keeps bridge data consistent', () => {
    expect(result.hubs.length).toBeGreaterThan(0);
    expect(result.hubs[0]!.id).toBe('b');
    for (const bridge of result.bridges) expect(bridge.communities).toBeGreaterThan(1);
    expect(result.relations).toEqual([{ relation: 'wikilink', count: 3 }]);
  });

  it('handles an empty brain without dividing by zero', () => {
    const empty = analyseGraph([], []);
    expect(empty).toMatchObject({ nodeCount: 0, edgeCount: 0, density: 0, avgDegree: 0, components: 0 });
  });

  it('computes nearest-rank percentiles deterministically', () => {
    expect(percentile([], 95)).toBeNull();
    expect(percentile([10], 50)).toBe(10);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
  });
});

describe('INS â€” pure task timeline', () => {
  it('orders real ledger rows and computes step and task durations', () => {
    const t0 = '2026-01-01T00:00:00.000Z';
    const at = (ms: number): string => new Date(Date.parse(t0) + ms).toISOString();
    const timeline = buildTimeline({
      task: { id: 'task_1', status: 'COMPLETE', createdAt: t0, completedAt: at(11_000), intent: 'fs.write', risk: 'SAFE_REVERSIBLE' },
      steps: [
        { id: 's1', ord: 0, agentId: 'A22', title: 'Write the file', status: 'DONE', startedAt: at(1_000), finishedAt: at(9_000), error: null }
      ],
      evidence: [{ id: 'e1', kind: 'file_readback', title: 'File read back', createdAt: at(2_000) }],
      gates: [{ gate: 'G1_REQUIREMENT_MATCH', status: 'PASS', detail: 'matched', at: at(10_000) }],
      artifacts: [{ id: 'a1', title: 'report.md', kind: 'markdown', createdAt: at(9_500) }]
    });
    expect(timeline.totalMs).toBe(11_000);
    expect(timeline.events.map((e) => e.type)).toEqual(['task', 'evidence', 'step', 'artifact', 'gate', 'result']);
    const step = timeline.events.find((e) => e.type === 'step')!;
    expect(step.durationMs).toBe(8_000);
    expect(step.agentId).toBe('A22');
  });
});

describe('INS â€” API over the real ledger', () => {
  let ctx: TestContext;
  beforeAll(() => {
    ctx = makeContext();
  });
  afterAll(() => ctx?.dispose());

  it('indexes notes and returns grouped global search hits', async () => {
    writeNote(ctx.workspace, 'notes/routing.md', '# Model routing\n\nThe routing table maps profiles to providers.\n');
    writeNote(ctx.workspace, 'notes/dupe-a.md', '# Same body\n\nThis identical paragraph appears twice in the vault for the duplicate check.\n');
    writeNote(ctx.workspace, 'notes/dupe-b.md', '# Same body\n\nThis identical paragraph appears twice in the vault for the duplicate check.\n');
    writeNote(ctx.workspace, 'notes/lonely.md', '# Lonely note\n\nNothing links here.\n');
    const index = await request(ctx.app).post('/api/knowledge/index').set(authHeader(ctx)).send({ path: ctx.workspace });
    expect(index.status).toBe(200);

    const search = await request(ctx.app).get('/api/search?q=routing').set(authHeader(ctx));
    expect(search.status).toBe(200);
    expect(search.body.query).toBe('routing');
    expect(search.body.groups.notes.length).toBeGreaterThan(0);
    expect(search.body.groups.notes[0].title).toMatch(/routing/i);
    expect(search.body.total).toBeGreaterThan(0);

    const short = await request(ctx.app).get('/api/search?q=r').set(authHeader(ctx));
    expect(short.body.total).toBe(0);
  });

  it('serves whole-brain graph analytics', async () => {
    const res = await request(ctx.app).get('/api/graph/analytics').set(authHeader(ctx));
    expect(res.status).toBe(200);
    expect(res.body.nodeCount).toBeGreaterThan(0);
    expect(Array.isArray(res.body.communities)).toBe(true);
    expect(res.body.communities.reduce((sum: number, c: { size: number }) => sum + c.size, 0)).toBe(res.body.nodeCount);
  });

  it('detects duplicates and orphans as knowledge hygiene, not decoration', async () => {
    const res = await request(ctx.app).get('/api/knowledge/health').set(authHeader(ctx));
    expect(res.status).toBe(200);
    expect(res.body.totals.notes).toBeGreaterThanOrEqual(4);
    expect(res.body.duplicateGroups.length).toBeGreaterThanOrEqual(1);
    const dupe = res.body.duplicateGroups[0] as { noteIds: string[] };
    expect(dupe.noteIds.length).toBeGreaterThanOrEqual(2);
    expect(res.body.orphans.length).toBeGreaterThanOrEqual(1);
    expect(res.body.totals.brokenLinks).toBe(0);
  });

  it('reports agent performance from executed steps', async () => {
    const taskId = 'task_perf';
    ctx.services.db.createTask({ id: taskId, requestText: 'perf probe', source: 'text', intent: 'fs.write', risk: 'SAFE_REVERSIBLE', criteria: [] });
    ctx.services.db.createStep({ id: 'task_perf_s0', taskId, ord: 0, agentId: 'A22', title: 'write', dependsOn: [], executor: 'local', profileId: 'local' });
    ctx.services.db.createStep({ id: 'task_perf_s1', taskId, ord: 1, agentId: 'A22', title: 'verify', dependsOn: [], executor: 'local', profileId: 'local' });
    ctx.services.db.updateStep('task_perf_s0', { status: 'DONE', startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:00:02.000Z' });
    ctx.services.db.updateStep('task_perf_s1', { status: 'FAILED', error: 'probe' });
    ctx.services.db.addEvidence({ id: 'ev_task_perf_s0', taskId, stepId: 'task_perf_s0', kind: 'file_readback', title: 'read back', body: {} });

    const res = await request(ctx.app).get('/api/swarm/performance').set(authHeader(ctx));
    expect(res.status).toBe(200);
    const row = (res.body.rows as Array<{ agentId: string; steps: number; done: number; failed: number; avgDurationMs: number; toolCalls: number; successRate: number }>).find((r) => r.agentId === 'A22')!;
    expect(row.steps).toBe(2);
    expect(row.done).toBe(1);
    expect(row.failed).toBe(1);
    expect(row.successRate).toBe(0.5);
    expect(row.avgDurationMs).toBe(2000);
    expect(row.toolCalls).toBe(1);
  });

  it('turns recorded failures into signature-level playbooks without claiming verification', async () => {
    ctx.services.failures.record({ category: 'TOOL_ERROR', message: 'uploader retry exhausted', context: { step: 'upload' } });
    ctx.services.failures.record({ category: 'TOOL_ERROR', message: 'uploader retry exhausted', context: { step: 'upload' } });
    const res = await request(ctx.app).get('/api/playbooks').set(authHeader(ctx));
    expect(res.status).toBe(200);
    expect(res.body.totals.signatures).toBeGreaterThanOrEqual(1);
    const playbook = res.body.playbooks[0] as { occurrences: number; verified: boolean; failureIds: string[] };
    expect(playbook.occurrences).toBeGreaterThanOrEqual(2);
    expect(playbook.verified).toBe(false);
    expect(playbook.failureIds.length).toBeGreaterThanOrEqual(2);
  });

  it('serves a task timeline built from the durable ledger', async () => {
    const taskId = 'task_timeline';
    ctx.services.db.createTask({ id: taskId, requestText: 'timeline probe', source: 'text', intent: 'fs.write', risk: 'SAFE_REVERSIBLE', criteria: ['file exists'] });
    ctx.services.db.createStep({ id: 'task_timeline_s0', taskId, ord: 0, agentId: 'A22', title: 'write file', dependsOn: [], executor: 'local', profileId: 'local' });
    ctx.services.db.updateStep('task_timeline_s0', { status: 'DONE', startedAt: new Date().toISOString(), finishedAt: new Date().toISOString() });
    ctx.services.db.addEvidence({ id: 'ev_timeline', taskId, stepId: 'task_timeline_s0', kind: 'file_readback', title: 'read back', body: {} });
    ctx.services.db.addGate(taskId, {
      gate: 'G1_REQUIREMENT_MATCH',
      status: 'PASS',
      detail: 'criteria matched',
      checks: [],
      evidenceIds: [],
      at: new Date().toISOString()
    });
    ctx.services.db.setTaskStatus(taskId, 'COMPLETE', { completed: true });

    const res = await request(ctx.app).get(`/api/tasks/${taskId}/timeline`).set(authHeader(ctx));
    expect(res.status).toBe(200);
    expect(res.body.timeline.taskId).toBe(taskId);
    expect(res.body.timeline.events.map((e: { type: string }) => e.type)).toContain('gate');
    expect(res.body.timeline.events.at(-1).type).toBe('result');
    expect(res.body.timeline.totalMs).toBeGreaterThanOrEqual(0);

    const missing = await request(ctx.app).get('/api/tasks/nope/timeline').set(authHeader(ctx));
    expect(missing.status).toBe(404);
  });

  it('reports real process, database, gate and model observability', async () => {
    const res = await request(ctx.app).get('/api/observability').set(authHeader(ctx));
    expect(res.status).toBe(200);
    expect(res.body.process.pid).toBe(process.pid);
    expect(res.body.process.rssMb).toBeGreaterThan(0);
    expect(res.body.db.sizeBytes + res.body.db.walBytes).toBeGreaterThan(0);
    expect(res.body.db.path).toBeTruthy();
    expect(res.body.tasks.total).toBeGreaterThanOrEqual(2);
    expect(res.body.gates.find((g: { gate: string }) => g.gate === 'G1_REQUIREMENT_MATCH')?.pass).toBeGreaterThanOrEqual(1);
    expect(res.body.knowledge.notes).toBeGreaterThan(0);
    expect(JSON.stringify(res.body)).not.toContain(ctx.env.authToken);
  });
});
