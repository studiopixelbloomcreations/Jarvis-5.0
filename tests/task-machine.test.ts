import { describe, expect, it } from 'vitest';
import { TASK_STATUSES, type TaskStatus } from '../src/shared/contracts.js';
import { checkTransition, isTerminal, lifecycleOf, stageOf, TASK_TRANSITIONS } from '../src/server/core/task-machine.js';

describe('task state machine', () => {
  it('a task can only be created in PLANNING', () => {
    expect(checkTransition(null, 'PLANNING').ok).toBe(true);
    for (const s of TASK_STATUSES) {
      if (s === 'PLANNING') continue;
      const r = checkTransition(null, s);
      expect(r.ok, `${s} should not be a valid starting state`).toBe(false);
      expect(r.refusal).toContain('must start at PLANNING');
    }
  });

  it('walking the spine is legal at every step', () => {
    const spine: TaskStatus[] = ['PLANNING', 'RUNNING', 'AWAITING_TOOL', 'RUNNING', 'VERIFYING', 'COMPLETE'];
    let from: TaskStatus | null = null;
    for (const to of spine) {
      const r = checkTransition(from, to, { validated: to === 'COMPLETE' });
      expect(r.ok, `${from} -> ${to} should be legal (${r.refusal ?? ''})`).toBe(true);
      from = to;
    }
  });

  it('COMPLETE is unreachable without validation', () => {
    expect(checkTransition('RUNNING', 'COMPLETE', { validated: true }).ok).toBe(false);
    expect(checkTransition('AWAITING_TOOL', 'COMPLETE', { validated: true }).refusal).toContain('validation has not run');
    const noAssert = checkTransition('VERIFYING', 'COMPLETE');
    expect(noAssert.ok).toBe(false);
    expect(noAssert.refusal).toContain('requires validation gates');
    expect(checkTransition('VERIFYING', 'COMPLETE', { validated: true }).ok).toBe(true);
  });

  it('PARTIAL and BLOCKED are reachable from validation, terminal states are not left', () => {
    expect(checkTransition('VERIFYING', 'PARTIAL').ok).toBe(true);
    expect(checkTransition('VERIFYING', 'BLOCKED').ok).toBe(true);
    for (const t of ['COMPLETE', 'PARTIAL', 'CANCELLED'] as TaskStatus[]) {
      expect(isTerminal(t), `${t} is terminal`).toBe(true);
      // Re-writing the same terminal status is an idempotent no-op; any other edge is refused.
      for (const to of TASK_STATUSES.filter((x) => x !== t)) expect(checkTransition(t, to).ok).toBe(false);
    }
  });

  it('a failed task may be retried, a cancelled one may not be silently revived', () => {
    expect(checkTransition('FAILED', 'RETRYING').ok).toBe(true);
    expect(checkTransition('CANCELLED', 'RUNNING').ok).toBe(false);
    // Restart recovery is the one deliberate exception: an interrupted task can be re-opened.
    expect(checkTransition('INTERRUPTED', 'RUNNING').ok).toBe(true);
  });

  it('unknown statuses are rejected rather than written', () => {
    expect(checkTransition('RUNNING', 'DONE' as TaskStatus).ok).toBe(false);
    expect(checkTransition('BOGUS' as TaskStatus, 'RUNNING').ok).toBe(false);
  });

  it('every status is reachable from PLANNING, and every edge target is a real status', () => {
    const reachable = new Set<TaskStatus>(['PLANNING']);
    const queue: TaskStatus[] = ['PLANNING'];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const next of TASK_TRANSITIONS[cur] ?? []) {
        if (reachable.has(next)) continue;
        reachable.add(next);
        queue.push(next);
      }
    }
    const unreachable = TASK_STATUSES.filter((s) => !reachable.has(s));
    expect(unreachable).toEqual([]);
    for (const [from, edges] of Object.entries(TASK_TRANSITIONS)) {
      for (const to of edges) expect(TASK_STATUSES).toContain(to);
      expect(TASK_STATUSES).toContain(from as TaskStatus);
    }
  });

  it('maps statuses onto the five stages the owner sees', () => {
    expect(stageOf('PLANNING')).toBe('queued');
    expect(stageOf('RUNNING')).toBe('running');
    expect(stageOf('AWAITING_TOOL')).toBe('awaiting_tool');
    expect(stageOf('VERIFYING')).toBe('validating');
    expect(stageOf('COMPLETE')).toBe('completed');
    expect(stageOf('FAILED')).toBe('other');
    const strip = lifecycleOf('VERIFYING');
    expect(strip.map((s) => s.reached)).toEqual([true, true, true, true, false]);
  });
});
