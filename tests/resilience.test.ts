import { describe, expect, it } from 'vitest';
import { makeContext } from './helpers.js';
import { completeWithRecovery } from '../src/server/core/resilience.js';
import { runSpecialist } from '../src/server/core/agents.js';

/**
 * The shared model-call recovery.
 *
 * Live evidence that this is needed in more than one place: a real knowledge question sent through the
 * running application produced
 *
 *   EMPTY_COMPLETION from nvidia/nemotron-...: finish_reason=length, 4962 chars of reasoning ...
 *
 * in the Evidence Synthesizer, and the task fell back to an extractive answer. The agent runtime had
 * already been fixed; the synthesis worker had not. Both now share one bounded loop.
 */

const result = (text: string) => ({
  text,
  modelId: 'nvidia/nemotron-test',
  requestedModelId: 'nvidia/nemotron-test',
  provider: 'NVIDIA_NIM' as const,
  latencyMs: 5,
  tokensIn: 5,
  tokensOut: 5
});

const empty = (): Error =>
  Object.assign(new Error('EMPTY_COMPLETION from nim: finish_reason=length, 4962 chars of reasoning were produced but no answer text.'), {
    blockerCode: 'EMPTY_COMPLETION'
  });

describe('RES — bounded recovery for single-shot model calls', () => {
  it('retries a truncated completion with a larger budget and lower reasoning effort', async () => {
    const ctx = makeContext();
    try {
      const budgets: number[] = [];
      const efforts: Array<string | undefined> = [];
      let addedMessage = '';
      ctx.services.models.complete = (async (req: { maxTokens?: number; reasoningEffort?: string; messages: Array<{ content: string }> }) => {
        budgets.push(req.maxTokens ?? 0);
        efforts.push(req.reasoningEffort);
        if (budgets.length === 1) throw empty();
        addedMessage = req.messages.at(-1)!.content;
        return result('answered');
      }) as typeof ctx.services.models.complete;

      const out = await completeWithRecovery(ctx.services.models, {
        profileId: 'nim.reasoning',
        system: 's',
        messages: [{ role: 'user', content: 'question' }],
        maxTokens: 1200
      });

      expect(out.text).toBe('answered');
      expect(budgets).toEqual([1200, 2400]);
      expect(efforts[1]).toBe('low');
      expect(addedMessage).toMatch(/cut off by the completion budget/);
    } finally {
      ctx.dispose();
    }
  });

  it('does not retry errors that a bigger budget cannot fix', async () => {
    const ctx = makeContext();
    try {
      let calls = 0;
      ctx.services.models.complete = (async () => {
        calls += 1;
        throw Object.assign(new Error('NIM returned HTTP 401'), { blockerCode: 'AUTHENTICATION_FAILED' });
      }) as typeof ctx.services.models.complete;

      await expect(
        completeWithRecovery(ctx.services.models, { profileId: 'nim.reasoning', system: 's', messages: [{ role: 'user', content: 'q' }] })
      ).rejects.toThrow(/401/);
      expect(calls).toBe(1);
    } finally {
      ctx.dispose();
    }
  });

  it('records each attempt and resolves only on success', async () => {
    const ctx = makeContext();
    try {
      let calls = 0;
      ctx.services.models.complete = (async () => {
        calls += 1;
        if (calls === 1) throw empty();
        return result('fine');
      }) as typeof ctx.services.models.complete;

      await completeWithRecovery(
        ctx.services.models,
        { profileId: 'nim.reasoning', system: 's', messages: [{ role: 'user', content: 'q' }] },
        { failures: ctx.services.failures, context: { component: 'test' } }
      );

      const rows = ctx.services.db.db.prepare("SELECT resolved, repair_result FROM failures WHERE category='MODEL_ERROR'").all() as Array<{ resolved: number; repair_result: string | null }>;
      expect(rows).toHaveLength(1);
      expect(rows[0]!.resolved).toBe(1);
      expect(rows[0]!.repair_result).toMatch(/Recovered on attempt 2/);
    } finally {
      ctx.dispose();
    }
  });

  it('gives up after the bounded attempts and leaves the failure unresolved', async () => {
    const ctx = makeContext();
    try {
      let calls = 0;
      ctx.services.models.complete = (async () => {
        calls += 1;
        throw empty();
      }) as typeof ctx.services.models.complete;

      await expect(
        completeWithRecovery(
          ctx.services.models,
          { profileId: 'nim.reasoning', system: 's', messages: [{ role: 'user', content: 'q' }] },
          { failures: ctx.services.failures, context: { component: 'test' } }
        )
      ).rejects.toThrow(/EMPTY_COMPLETION/);
      expect(calls).toBe(3);
      const rows = ctx.services.db.db.prepare("SELECT resolved FROM failures WHERE category='MODEL_ERROR'").all() as Array<{ resolved: number }>;
      expect(rows).toHaveLength(3);
      expect(rows.every((r) => r.resolved === 0)).toBe(true);
    } finally {
      ctx.dispose();
    }
  });

  it('the Evidence Synthesizer path recovers, so a knowledge answer is synthesised rather than dumped', async () => {
    const ctx = makeContext();
    try {
      let calls = 0;
      ctx.services.models.complete = (async () => {
        calls += 1;
        if (calls === 1) throw empty();
        return result('The default port is 4173 [1].');
      }) as typeof ctx.services.models.complete;

      const out = await runSpecialist(
        ctx.services.models,
        'A13',
        { taskId: 'task_synth', instruction: 'Answer from the sources.', context: '[1] env.ts: JARVIS_PORT defaults to 4173' },
        ctx.services.failures
      );

      expect(out.ok).toBe(true);
      expect(out.text).toMatch(/4173/);
      expect(calls).toBe(2);
    } finally {
      ctx.dispose();
    }
  });
});
