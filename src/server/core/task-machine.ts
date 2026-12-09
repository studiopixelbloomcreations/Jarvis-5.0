import { TASK_STATUSES, type TaskStatus } from '../../shared/contracts.js';

/*
 * The task state machine.
 *
 * The orchestrator used to write task status wherever it happened to be convenient, which is how a
 * task can look finished while validation never ran. Status changes now go through one table: a
 * transition that is not listed here is a defect, not a shortcut, and the guard refuses it rather
 * than writing a state the rest of the system would have to lie about.
 */

export type TaskStage = 'queued' | 'running' | 'awaiting_tool' | 'validating' | 'completed';

/** The five stages the owner sees, in order. Everything else is a deviation from the spine. */
export const STAGE_LABELS: Record<TaskStage, string> = {
  queued: 'Queued',
  running: 'Running',
  awaiting_tool: 'Awaiting tool',
  validating: 'Validating',
  completed: 'Completed'
};

export const STAGE_ORDER: TaskStage[] = ['queued', 'running', 'awaiting_tool', 'validating', 'completed'];

export function stageOf(status: TaskStatus): TaskStage | 'other' {
  switch (status) {
    case 'PLANNING':
      return 'queued';
    case 'RUNNING':
    case 'RETRYING':
      return 'running';
    case 'AWAITING_TOOL':
      return 'awaiting_tool';
    case 'VERIFYING':
      return 'validating';
    case 'COMPLETE':
    case 'PARTIAL':
      return 'completed';
    default:
      return 'other';
  }
}

const T = (from: TaskStatus, to: TaskStatus[]): [TaskStatus, TaskStatus[]] => [from, to];

/** Every legal edge. A status not listed as a key only ever exists as a starting point. */
export const TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = Object.fromEntries([
  // Queued: planning is the first thing that happens to a fresh task.
  T('PLANNING', [
    'RUNNING',
    'WAITING_FOR_PERMISSION',
    'WAITING_FOR_CONFIGURATION',
    'NEEDS_AUTHORIZATION',
    'BLOCKED',
    'FAILED',
    'CANCELLED'
  ]),
  // Running may reach the tool boundary, back off and retry, or fall straight into validation.
  T('RUNNING', [
    'AWAITING_TOOL',
    'RETRYING',
    'VERIFYING',
    'WAITING_FOR_PERMISSION',
    'WAITING_FOR_CONFIGURATION',
    'NEEDS_AUTHORIZATION',
    'BLOCKED',
    'FAILED',
    'CANCELLED',
    'INTERRUPTED'
  ]),
  // A tool is executing: the task is not running, it is waiting on a specific capability.
  T('AWAITING_TOOL', ['RUNNING', 'RETRYING', 'VERIFYING', 'WAITING_FOR_PERMISSION', 'NEEDS_AUTHORIZATION', 'BLOCKED', 'FAILED', 'CANCELLED', 'INTERRUPTED']),
  T('RETRYING', ['RUNNING', 'AWAITING_TOOL', 'VERIFYING', 'BLOCKED', 'FAILED', 'CANCELLED']),
  // Validation is the only door to COMPLETE. That is the whole point of the state machine.
  // A failed gate can send the task back out for a bounded repair; that is a retry, not a silent loop.
  T('VERIFYING', ['RETRYING', 'COMPLETE', 'PARTIAL', 'BLOCKED', 'FAILED', 'CANCELLED']),
  T('WAITING_FOR_PERMISSION', ['RUNNING', 'AWAITING_TOOL', 'BLOCKED', 'FAILED', 'CANCELLED']),
  T('WAITING_FOR_CONFIGURATION', ['RUNNING', 'PLANNING', 'BLOCKED', 'FAILED', 'CANCELLED']),
  T('NEEDS_AUTHORIZATION', ['RUNNING', 'AWAITING_TOOL', 'PLANNING', 'BLOCKED', 'FAILED', 'CANCELLED']),
  // Terminal states stay terminal, except a restart-resumed task, which is re-opened deliberately.
  T('COMPLETE', []),
  T('PARTIAL', []),
  T('BLOCKED', ['PLANNING', 'RUNNING']),
  T('FAILED', ['PLANNING', 'RETRYING']),
  T('CANCELLED', []),
  T('INTERRUPTED', ['PLANNING', 'RUNNING'])
]) as Record<TaskStatus, TaskStatus[]>;

export interface TransitionContext {
  /** Set only after verification gates have actually run and passed. */
  validated?: boolean;
  /** The reason, recorded with the transition so the timeline is readable. */
  reason?: string;
}

export interface TransitionCheck {
  ok: boolean;
  /** Why it was refused — empty when ok. */
  refusal?: string;
}

export function isTerminal(status: TaskStatus): boolean {
  return TASK_TRANSITIONS[status] !== undefined && TASK_TRANSITIONS[status].length === 0;
}

/**
 * Decides whether a status change is allowed. `from === null` means "the task is being created".
 */
export function checkTransition(from: TaskStatus | null, to: TaskStatus, ctx: TransitionContext = {}): TransitionCheck {
  if (!TASK_STATUSES.includes(to)) return { ok: false, refusal: `${String(to)} is not a task status.` };
  if (from === null) {
    if (to !== 'PLANNING') return { ok: false, refusal: `A task must start at PLANNING, not ${to}.` };
    return { ok: true };
  }
  if (from === to) return { ok: true };
  if (!TASK_STATUSES.includes(from)) return { ok: false, refusal: `${String(from)} is not a task status.` };

  const legal = TASK_TRANSITIONS[from] ?? [];
  if (!legal.includes(to)) {
    if (to === 'COMPLETE' && from !== 'VERIFYING') {
      return { ok: false, refusal: `A task cannot reach COMPLETE from ${from}: validation has not run.` };
    }
    return { ok: false, refusal: `${from} cannot become ${to}. Legal next states: ${legal.length ? legal.join(', ') : 'none (terminal)'}.` };
  }
  if (to === 'COMPLETE' && ctx.validated !== true) {
    return { ok: false, refusal: 'COMPLETE requires validation gates to have passed; validated was not asserted.' };
  }
  return { ok: true };
}

/** Human-readable lifecycle for the UI: the spine, plus where this task sits on it. */
export function lifecycleOf(status: TaskStatus): { stage: TaskStage; reached: boolean }[] {
  const current = stageOf(status);
  const index = current === 'other' ? -1 : STAGE_ORDER.indexOf(current);
  return STAGE_ORDER.map((stage, i) => ({ stage, reached: index >= 0 && i <= index }));
}
