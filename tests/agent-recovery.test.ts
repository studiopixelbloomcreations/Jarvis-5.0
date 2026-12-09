import { describe, expect, it } from 'vitest';
import { makeContext } from './helpers.js';
import { executeAgent } from '../src/server/core/agentRuntime.js';

/**
 * Replays the exact failure recorded in uploads/task_mxecdmlg_a3b6ce-result.json:
 *
 *   EMPTY_COMPLETION from nvidia/nemotron-...: finish_reason=length,
 *   5130 chars of reasoning were produced but no answer text.
 *
 * The reasoning model spent its budget on hidden reasoning, returned `content: null`, and the whole
 * objective was abandoned as PARTIAL. These tests assert that the runtime now recovers from it.
 */

const agent = (ctx: ReturnType<typeof makeContext>) => ({
  id: 'sp:backend',
  name: 'Backend Engineer',
  role: 'backend',
  instructions: 'Implement the endpoint.',
  allowedTools: ['fs.write'],
  profileId: 'nim.reasoning'
});

const decision = (body: unknown): { text: string; modelId: string; requestedModelId: string; provider: 'NVIDIA_NIM'; latencyMs: number; tokensIn: number; tokensOut: number } => ({
  text: JSON.stringify(body),
  modelId: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  requestedModelId: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  provider: 'NVIDIA_NIM',
  latencyMs: 1200,
  tokensIn: 900,
  tokensOut: 300
});

const createTask = (ctx: ReturnType<typeof makeContext>, id: string): void =>
  ctx.services.db.createTask({ id, requestText: 'create an activation endpoint', source: 'text', intent: 'build', risk: 'LOW', criteria: ['endpoint exists'] });

const emptyCompletion = (): Error => Object.assign(new Error('EMPTY_COMPLETION from nim: finish_reason=length, 5130 chars of reasoning were produced but no answer text.'), {
  blockerCode: 'EMPTY_COMPLETION'
});

describe('AGT — a reasoning model that returns no answer text', () => {
  it('retries with a larger budget instead of abandoning the objective', async () => {
    const ctx = makeContext();
    try {
      createTask(ctx, 'task_recover');
      let calls = 0;
      const budgets: number[] = [];
      ctx.services.models.complete = (async (req: { maxTokens?: number }) => {
        calls += 1;
        budgets.push(req.maxTokens ?? 0);
        if (calls === 1) throw emptyCompletion();
        if (calls === 2) return decision({ tool: 'fs.write', input: { path: 'activation_api.py', content: 'print(1)' } });
        return decision({ final: 'Wrote activation_api.py.' });
      }) as typeof ctx.services.models.complete;

      const result = await executeAgent(ctx.services, {
        agent: agent(ctx) as never,
        taskId: 'task_recover',
        stepId: 'sp_backend',
        objective: 'Implement the activation endpoint.',
        maxIterations: 4
      });

      expect(result.ok).toBe(true);
      // The decision starts at a reasoning-sized budget (2400) and a retry escalates further.
      expect(budgets[0]).toBe(2400);
      expect(budgets[1]).toBeGreaterThan(2400);
      expect(result.traces.at(0)?.status).toBe('OK');
    } finally {
      ctx.dispose();
    }
  });

  it('records the failure and marks it resolved only after the retry actually succeeds', async () => {
    const ctx = makeContext();
    try {
      createTask(ctx, 'task_learn');
      let calls = 0;
      ctx.services.models.complete = (async () => {
        calls += 1;
        if (calls === 1) throw emptyCompletion();
        return decision({ tool: 'fs.write', input: { path: 'a.txt', content: 'x' } });
      }) as typeof ctx.services.models.complete;

      await executeAgent(ctx.services, {
        agent: agent(ctx) as never,
        taskId: 'task_learn',
        stepId: 'sp_backend',
        objective: 'Write a file.',
        maxIterations: 3
      });

      const recorded = ctx.services.db.db.prepare("SELECT * FROM failures WHERE category = 'MODEL_ERROR'").all() as Array<{
        id: string;
        root_cause: string | null;
        repair_attempt: string | null;
        repair_result: string | null;
        resolved: number;
      }>;
      expect(recorded.length).toBe(1);
      const first = recorded[0]!;
      expect(first.root_cause).toMatch(/completion budget/i);
      expect(first.repair_result).toMatch(/Recovered/i);
      expect(first.resolved).toBe(1);
    } finally {
      ctx.dispose();
    }
  });

  it('gives up honestly when every budget is exhausted, and does not claim resolution', async () => {
    const ctx = makeContext();
    try {
      createTask(ctx, 'task_exhausted');
      let calls = 0;
      ctx.services.models.complete = (async () => {
        calls += 1;
        throw emptyCompletion();
      }) as typeof ctx.services.models.complete;

      const result = await executeAgent(ctx.services, {
        agent: agent(ctx) as never,
        taskId: 'task_exhausted',
        stepId: 'sp_backend',
        objective: 'Write a file.',
        maxIterations: 3
      });

      expect(result.ok).toBe(false);
      expect(calls).toBe(3); // three bounded attempts, never an unbounded loop
      const recorded = ctx.services.db.db.prepare("SELECT * FROM failures WHERE category = 'MODEL_ERROR'").all() as Array<{ resolved: number }>;
      expect(recorded.length).toBe(3);
      expect(recorded.every((r) => r.resolved === 0)).toBe(true);
      expect(result.error).toMatch(/EMPTY_COMPLETION/);
    } finally {
      ctx.dispose();
    }
  });
});
