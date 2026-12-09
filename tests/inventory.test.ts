import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { authHeader, makeContext, waitForTask, writeNote, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(() => {
  ctx = makeContext();
  writeNote(
    ctx.workspace,
    'notes/legacy.md',
    [
      '---',
      'title: Legacy inventory',
      'category: Models',
      '---',
      '# Legacy inventory',
      '',
      'A note written long ago claims JARVIS has 99 capabilities and a fake agent called ORACLE.'
    ].join('\n')
  );
  ctx.services.knowledge.indexFolder(ctx.workspace);
});
afterAll(() => ctx?.dispose());

const INVENTORY_REQUESTS = [
  'List all the available capabilities in your registry.',
  'what can you do',
  'show me your capability registry',
  'List the tools you have available'
];

describe('INV — live capability inventory', () => {
  it('routes registry questions to the live inventory, not to indexed notes', async () => {
    const { buildPlan } = await import('../src/server/core/planner.js');
    for (const text of INVENTORY_REQUESTS) {
      const plan = buildPlan(text);
      expect(plan.answerKind, text).toBe('INVENTORY');
      expect(plan.steps.map((s) => s.kind), text).toEqual(['capability_inventory']);
      expect(plan.needsModel, text).toBe(false);
    }
    // Ordinary knowledge questions must not be captured by the rule.
    expect(buildPlan('what do you know about legacy inventory').answerKind).toBe('SEARCH');
    expect(buildPlan('how do I list the tools in my workflow').answerKind).toBe('SEARCH');
  });

  it('answers from the running registries with real counts and no fabricated entries', async () => {
    const { taskId } = ctx.services.orchestrator.submit({ text: 'List all the available capabilities in your registry.', source: 'text' });
    const result = await waitForTask(ctx, taskId);
    expect(result).toBeTruthy();
    expect(result!.status).toBe('COMPLETE');
    expect(result!.verification.map((g) => g.status)).toEqual(['PASS', 'PASS', 'PASS', 'PASS']);

    const evidence = result!.evidence.find((e) => e.title === 'Live capability inventory');
    expect(evidence).toBeTruthy();
    const body = evidence!.body as {
      counts: { capabilities: number; tools: number; roles: number; agents: number; skills: number; mcpServers: number };
      capabilities: Array<{ id: string; state: string }>;
      tools: string[];
      roles: string[];
      agents: Array<{ id: string; origin: string }>;
    };

    // The counts are the sizes of the live registries, not a coded list.
    const tools = ctx.services.tools.list();
    const agents = ctx.services.agents.list();
    const roles = ctx.services.skills ? ctx.services.skills.list() : [];
    expect(body.counts.tools).toBe(tools.length);
    expect(body.counts.agents).toBe(agents.length);
    expect(body.counts.skills).toBe(roles.length);
    expect(body.counts.mcpServers).toBe(ctx.services.mcp.list().length);
    expect(body.tools).toEqual(tools.map((t) => t.id));
    expect(body.agents.map((a) => a.id).sort()).toEqual(agents.map((a) => a.id).sort());
    expect(body.counts.capabilities).toBe(body.capabilities.length);
    expect(body.counts.capabilities).toBeGreaterThan(30);
    expect(body.counts.roles).toBeGreaterThan(10);

    // The stale note's claim must not leak into the answer.
    expect(JSON.stringify(result!.spokenSummary)).not.toContain('99');
    expect(JSON.stringify(result!.spokenSummary)).not.toContain('ORACLE');
  });

  it('stores the inventory as durable Markdown and JSON artifacts', async () => {
    const { taskId } = ctx.services.orchestrator.submit({ text: 'List all the available capabilities in your registry.', source: 'text' });
    const result = await waitForTask(ctx, taskId);
    const kinds = result!.artifacts.map((a) => a.kind);
    expect(kinds).toContain('markdown');
    expect(kinds).toContain('json');

    const md = result!.artifacts.find((a) => a.kind === 'markdown' && /inventory/i.test(a.title));
    const json = result!.artifacts.find((a) => a.kind === 'json');
    expect(md).toBeTruthy();
    expect(json).toBeTruthy();

    const mdDetail = ctx.services.artifacts.detail(md!.id);
    expect(mdDetail?.content).toContain('# Capability inventory');
    expect(mdDetail?.content).toContain('## Specialist roles');
    const jsonDetail = ctx.services.artifacts.detail(json!.id);
    const parsed = JSON.parse(jsonDetail!.content) as { counts: { capabilities: number } };
    expect(parsed.counts.capabilities).toBeGreaterThan(0);

    // Persisted, not held in memory: a fresh read from the database finds them.
    const fromDb = ctx.services.db.listArtifacts(taskId);
    expect(fromDb.map((a) => a.id).sort()).toEqual(result!.artifacts.map((a) => a.id).sort());
  });

  it('serves artifact content and downloads over the API', async () => {
    const { taskId } = ctx.services.orchestrator.submit({ text: 'List all the available capabilities in your registry.', source: 'text' });
    const result = await waitForTask(ctx, taskId);
    const report = result!.artifacts.find((a) => /task report/i.test(a.title));
    expect(report).toBeTruthy();

    const list = await request(ctx.app).get(`/api/artifacts?taskId=${taskId}`).set(authHeader(ctx));
    expect(list.status).toBe(200);
    expect((list.body as { artifacts: unknown[] }).artifacts.length).toBe(result!.artifacts.length);

    const detail = await request(ctx.app).get(`/api/artifacts/${report!.id}`).set(authHeader(ctx));
    expect(detail.status).toBe(200);
    const content = (detail.body as { artifact: { content: string; checksum: string } }).artifact;
    expect(content.content).toContain('# COMPLETE — task report');
    expect(content.checksum).toMatch(/^[0-9a-f]{64}$/);

    const download = await request(ctx.app).get(`/api/artifacts/${report!.id}/download`).set(authHeader(ctx));
    expect(download.status).toBe(200);
    expect(download.headers['content-disposition']).toContain('attachment');

    const missing = await request(ctx.app).get('/api/artifacts/art_does_not_exist').set(authHeader(ctx));
    expect(missing.status).toBe(404);

    const unauthorised = await request(ctx.app).get(`/api/artifacts/${report!.id}`);
    expect(unauthorised.status).toBe(401);
  });
});
