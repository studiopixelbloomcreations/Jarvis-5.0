import crypto from 'node:crypto';
import type { Db } from './db.js';
import { redact } from './logging.js';
import { bus } from './events.js';

/**
 * Persistent failure memory.
 *
 * Every meaningful failure JARVIS hits is recorded here: model and tool errors, bad tool selection,
 * agent failures, missing skills, verification rejections. The record is what makes the next
 * identical failure cheap instead of novel — the recovery engine searches it by signature before
 * inventing a new strategy.
 *
 * Secrets never reach this table: every string is passed through `redact` before it is stored.
 */

export type FailureCategory =
  | 'MODEL_ERROR'
  | 'TOOL_ERROR'
  | 'TOOL_SELECTION'
  | 'INVALID_ARGUMENTS'
  | 'AGENT_FAILURE'
  | 'SUBAGENT_FAILURE'
  | 'SKILL_FAILURE'
  | 'MISSING_SKILL'
  | 'PLANNING'
  | 'VERIFICATION'
  | 'INTEGRATION'
  | 'CONFIGURATION'
  | 'PERMISSION'
  | 'SEARCH_EMPTY'
  | 'REASONING'
  | 'UNKNOWN';

export interface FailureRecord {
  id: string;
  taskId: string | null;
  parentAgentId: string | null;
  subagentId: string | null;
  toolOrSkill: string | null;
  category: FailureCategory;
  message: string;
  context: unknown;
  expected: string | null;
  actual: string | null;
  rootCause: string | null;
  repairAttempt: string | null;
  repairResult: string | null;
  verification: string | null;
  resolved: boolean;
  recurring: boolean;
  previousFailureId: string | null;
  signature: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecordFailureInput {
  taskId?: string | null;
  parentAgentId?: string | null;
  subagentId?: string | null;
  toolOrSkill?: string | null;
  category: FailureCategory;
  message: string;
  context?: unknown;
  expected?: string | null;
  actual?: string | null;
}

const truncate = (value: unknown, limit = 2000): string => {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  const safe = redact(text ?? '');
  if (safe.length <= limit) return safe;
  /* A hard slice through serialised JSON cuts the string mid-escape and stores invalid JSON,
   * which then breaks every later read of the whole table. Oversized values are stored as a
   * bounded excerpt object that is valid JSON on its own. */
  return JSON.stringify({ truncated: true, excerpt: safe.slice(0, limit) });
};

const parseContext = (raw: string | null): unknown => {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return { unparseable: true, excerpt: raw.slice(0, 400) };
  }
};

/**
 * A signature is what "the same failure again" means: category plus the normalised message and the
 * tool/skill involved. Numbers and ids are stripped so two timeouts count as one problem.
 */
export function failureSignature(input: {
  category: FailureCategory;
  message: string;
  toolOrSkill?: string | null;
}): string {
  const normalised = input.message
    .toLowerCase()
    .replace(/\b[0-9a-f]{8,}\b/g, '<id>')
    .replace(/\d+/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
  return crypto
    .createHash('sha1')
    .update(`${input.category}|${input.toolOrSkill ?? ''}|${normalised}`)
    .digest('hex')
    .slice(0, 20);
}

interface FailureRow {
  id: string; task_id: string | null; parent_agent_id: string | null; subagent_id: string | null;
  tool_or_skill: string | null; category: string; message: string; context_json: string | null;
  expected: string | null; actual: string | null; root_cause: string | null; repair_attempt: string | null;
  repair_result: string | null; verification: string | null; resolved: number; recurring: number;
  previous_failure_id: string | null; signature: string; created_at: string; updated_at: string;
}

const toRecord = (row: FailureRow): FailureRecord => ({
  id: row.id,
  taskId: row.task_id,
  parentAgentId: row.parent_agent_id,
  subagentId: row.subagent_id,
  toolOrSkill: row.tool_or_skill,
  category: row.category as FailureCategory,
  message: row.message,
  // A record written by an older build may hold a mid-slice JSON string that no longer parses
  // (see the write-side note in `truncate`); it is surfaced as an object, never a thrown error.
  context: parseContext(row.context_json),
  expected: row.expected,
  actual: row.actual,
  rootCause: row.root_cause,
  repairAttempt: row.repair_attempt,
  repairResult: row.repair_result,
  verification: row.verification,
  resolved: row.resolved === 1,
  recurring: row.recurring === 1,
  previousFailureId: row.previous_failure_id,
  signature: row.signature,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

export class FailureMemory {
  constructor(private db: Db) {}

  /** Records a failure and reports whether the same signature has been seen before. */
  record(input: RecordFailureInput): FailureRecord {
    const now = new Date().toISOString();
    const signature = failureSignature(input);
    const previous = this.db.db
      .prepare('SELECT * FROM failures WHERE signature = ? ORDER BY created_at DESC LIMIT 1')
      .get(signature) as FailureRow | undefined;
    const id = `flr_${crypto.randomUUID().slice(0, 12)}`;
    const row: FailureRow = {
      id,
      task_id: input.taskId ?? null,
      parent_agent_id: input.parentAgentId ?? null,
      subagent_id: input.subagentId ?? null,
      tool_or_skill: input.toolOrSkill ?? null,
      category: input.category,
      message: truncate(input.message),
      context_json: input.context === undefined ? null : truncate(input.context, 4000),
      expected: input.expected ? truncate(input.expected) : null,
      actual: input.actual ? truncate(input.actual) : null,
      root_cause: null,
      repair_attempt: null,
      repair_result: null,
      verification: null,
      resolved: 0,
      recurring: previous ? 1 : 0,
      previous_failure_id: previous?.id ?? null,
      signature,
      created_at: now,
      updated_at: now
    };
    this.db.db
      .prepare(
        `INSERT INTO failures (id, task_id, parent_agent_id, subagent_id, tool_or_skill, category, message,
          context_json, expected, actual, root_cause, repair_attempt, repair_result, verification,
          resolved, recurring, previous_failure_id, signature, created_at, updated_at)
         VALUES (@id, @task_id, @parent_agent_id, @subagent_id, @tool_or_skill, @category, @message,
          @context_json, @expected, @actual, @root_cause, @repair_attempt, @repair_result, @verification,
          @resolved, @recurring, @previous_failure_id, @signature, @created_at, @updated_at)`
      )
      .run(row);
    this.db.audit({
      actor: 'system',
      action: 'FAILURE_RECORDED',
      target: input.toolOrSkill ?? input.category,
      decision: 'ALLOW',
      detail: `${id} ${input.category}${previous ? ` (recurring of ${previous.id})` : ' (first occurrence)'}: ${truncate(input.message, 200)}`
    });
    bus.publish({ type: 'failure.recorded', payload: { id, category: input.category, recurring: Boolean(previous), taskId: input.taskId ?? null } });
    return toRecord(row);
  }

  list(limit = 100, filter: { unresolvedOnly?: boolean; taskId?: string } = {}): FailureRecord[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.unresolvedOnly) where.push('resolved = 0');
    if (filter.taskId) {
      where.push('task_id = ?');
      params.push(filter.taskId);
    }
    const sql = `SELECT * FROM failures ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`;
    return (this.db.db.prepare(sql).all(...params, limit) as FailureRow[]).map(toRecord);
  }

  get(id: string): FailureRecord | null {
    const row = this.db.db.prepare('SELECT * FROM failures WHERE id = ?').get(id) as FailureRow | undefined;
    return row ? toRecord(row) : null;
  }

  /** Prior occurrences of the same signature, newest first — the input to "have we solved this?" */
  similar(input: { category: FailureCategory; message: string; toolOrSkill?: string | null }): FailureRecord[] {
    const signature = failureSignature(input);
    return (this.db.db.prepare('SELECT * FROM failures WHERE signature = ? ORDER BY created_at DESC LIMIT 25').all(signature) as FailureRow[]).map(toRecord);
  }

  /** The repair that actually worked for this signature, if one was verified. */
  knownFix(input: { category: FailureCategory; message: string; toolOrSkill?: string | null }): FailureRecord | null {
    const signature = failureSignature(input);
    const row = this.db.db
      .prepare('SELECT * FROM failures WHERE signature = ? AND resolved = 1 ORDER BY updated_at DESC LIMIT 1')
      .get(signature) as FailureRow | undefined;
    return row ? toRecord(row) : null;
  }

  annotate(
    id: string,
    patch: Partial<{ rootCause: string; repairAttempt: string; repairResult: string; verification: string; resolved: boolean }>
  ): FailureRecord | null {
    const existing = this.get(id);
    if (!existing) return null;
    const updatedAt = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE failures SET root_cause = COALESCE(?, root_cause), repair_attempt = COALESCE(?, repair_attempt),
          repair_result = COALESCE(?, repair_result), verification = COALESCE(?, verification),
          resolved = COALESCE(?, resolved), updated_at = ? WHERE id = ?`
      )
      .run(
        patch.rootCause ? truncate(patch.rootCause) : null,
        patch.repairAttempt ? truncate(patch.repairAttempt) : null,
        patch.repairResult ? truncate(patch.repairResult) : null,
        patch.verification ? truncate(patch.verification) : null,
        patch.resolved === undefined ? null : patch.resolved ? 1 : 0,
        updatedAt,
        id
      );
    return this.get(id);
  }

  stats(): { total: number; unresolved: number; recurring: number; byCategory: Array<{ category: string; count: number }> } {
    const total = (this.db.db.prepare('SELECT COUNT(*) AS n FROM failures').get() as { n: number }).n;
    const unresolved = (this.db.db.prepare('SELECT COUNT(*) AS n FROM failures WHERE resolved = 0').get() as { n: number }).n;
    const recurring = (this.db.db.prepare('SELECT COUNT(*) AS n FROM failures WHERE recurring = 1').get() as { n: number }).n;
    const byCategory = this.db.db
      .prepare('SELECT category, COUNT(*) AS count FROM failures GROUP BY category ORDER BY count DESC')
      .all() as Array<{ category: string; count: number }>;
    return { total, unresolved, recurring, byCategory };
  }
}
// launcher stale-code test 1796711058
