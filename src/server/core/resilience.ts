import type { ModelGateway, TextCallResult } from './models.js';
import type { FailureMemory } from './failures.js';
import { logger } from './logging.js';

/**
 * One bounded recovery loop for every single-shot model call.
 *
 * The failure this exists for is real and recorded: the configured reasoning model sometimes spends its
 * entire completion budget on hidden reasoning and returns `content: null` with `finish_reason: length`
 * (`EMPTY_COMPLETION`). Live runs reproduced it in two different paths - an executing agent, and the
 * knowledge synthesis worker - and in both cases the caller treated a mechanical provider quirk as a
 * reason to abandon the owner's objective.
 *
 * A bigger budget and a sharper instruction fix it, so every caller now gets that for free. The loop is
 * bounded (three attempts), classified (only truncation/empty-completion is retried), and honest: when
 * all attempts fail, the caller receives the original error and the failure register keeps an unresolved
 * entry rather than a cheerful lie.
 */

export interface RecoveryInfo {
  attempt: number;
  code: string;
  previousBudget: number;
  nextBudget: number | null;
  failureId?: string;
}

export interface RecoverOptions {
  /** Multipliers applied to the caller's budget. Default: 1x, 2x, 4x (capped at 6000). */
  budgets?: number[];
  /** Hard cap on the completion budget. */
  maxBudget?: number;
  /** Failure register, when the caller has one. Every recovered attempt is persisted. */
  failures?: FailureMemory;
  /** Identifies the failure record: task, agent, tool or skill. */
  context?: { taskId?: string; subagentId?: string; component: string };
  /** Called on each recovery attempt, before the retry runs. */
  onRetry?: (info: RecoveryInfo) => void;
}

const RECOVERABLE = new Set(['EMPTY_COMPLETION', 'TRUNCATED_COMPLETION']);

const budgetOf = (value: number | undefined): number => (Number.isFinite(value) ? Number(value) : 1200);

export async function completeWithRecovery(
  models: ModelGateway,
  request: Parameters<ModelGateway['complete']>[0],
  options: RecoverOptions = {}
): Promise<TextCallResult> {
  const base = budgetOf(request.maxTokens);
  const cap = options.maxBudget ?? 6000;
  const multipliers = options.budgets ?? [1, 2, 4];
  const budgets = multipliers
    .map((m) => Math.min(cap, Math.round(base * m)))
    .filter((value, index, all) => all.indexOf(value) === index);

  let pendingFailureId: string | undefined;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < budgets.length; attempt += 1) {
    const budget = budgets[attempt]!;
    // After a truncation, restating the reasoning is what caused it: ask for the answer only.
    const retryRequest =
      attempt === 0
        ? { ...request, maxTokens: budget }
        : {
            ...request,
            maxTokens: budget,
            reasoningEffort: 'low' as const,
            messages: [
              ...request.messages,
              {
                role: 'user' as const,
                content:
                  'Your previous reply was cut off by the completion budget before any answer text appeared. ' +
                  'Do not restate your reasoning. Produce the answer now, and nothing else.'
              }
            ]
          };

    try {
      const result = await models.complete(retryRequest);
      if (pendingFailureId && options.failures) {
        // Resolved only here, where the retry actually produced output.
        options.failures.annotate(pendingFailureId, {
          repairResult: `Recovered on attempt ${attempt + 1} with maxTokens ${budget}.`,
          verification: 'The same call returned usable output.',
          resolved: true
        });
      }
      return result;
    } catch (err) {
      lastError = err;
      const code = (err as { blockerCode?: string }).blockerCode ?? '';
      if (!RECOVERABLE.has(code)) throw err;

      const nextBudget = budgets[attempt + 1] ?? null;
      if (options.failures) {
        const record = options.failures.record({
          taskId: options.context?.taskId,
          subagentId: options.context?.subagentId,
          category: 'MODEL_ERROR',
          message: `${code}: ${(err as Error).message}`,
          context: {
            component: options.context?.component ?? 'model',
            attempt,
            budget,
            profileId: request.profileId
          },
          expected: 'a usable completion',
          actual: 'the model returned no answer text'
        });
        options.failures.annotate(record.id, {
          rootCause: 'The reasoning model exhausted its completion budget on hidden reasoning.',
          repairAttempt: nextBudget
            ? `Retrying with maxTokens ${nextBudget}, reasoning effort low, answering without restating reasoning.`
            : 'Retried up to the maximum budget.'
        });
        pendingFailureId = record.id;
      }
      logger.warn('model completion recovered', {
        component: options.context?.component ?? 'model',
        code,
        attempt,
        budget,
        nextBudget
      });
      options.onRetry?.({ attempt: attempt + 1, code, previousBudget: budget, nextBudget, failureId: pendingFailureId });
      if (!nextBudget) break;
    }
  }

  throw lastError ?? new Error('EMPTY_COMPLETION: no completion was produced.');
}
