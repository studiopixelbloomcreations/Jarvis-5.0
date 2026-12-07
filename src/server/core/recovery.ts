import crypto from 'node:crypto';
import type { Db } from './db.js';
import type { FailureMemory, FailureRecord } from './failures.js';
import { bus } from './events.js';
import { logger } from './logging.js';

/**
 * Background recovery.
 *
 * A recovery is a durable row: it survives a restart because the decision to retry lives in the
 * database, not in a timer in memory. On boot, every non-terminal recovery is reloaded and resumed —
 * that is the difference between "JARVIS retried" and "JARVIS says it retried".
 *
 * Retry intelligence:
 *  - exponential backoff with jitter, bounded by the attempt budget;
 *  - an identical failure signature is never retried blindly: the recovery escalates instead;
 *  - when the budget is exhausted the row ends `ESCALATED` with the exact blocker, and the UI shows it.
 */

export type RecoveryStatus = 'PENDING' | 'RETRYING' | 'RECOVERED' | 'FAILED' | 'ESCALATED' | 'CANCELLED';

export interface RecoveryRecord {
  id: string;
  taskId: string;
  stepKey: string | null;
  failureId: string | null;
  strategy: string;
  status: RecoveryStatus;
  attempts: number;
  detail: string | null;
  createdAt: string;
  updatedAt: string;
  /** Milliseconds until the next attempt, derived from the attempt count (0 when not pending). */
  nextAttemptAt: string | null;
}

interface RecoveryRow {
  id: string; task_id: string; step_key: string | null; failure_id: string | null; strategy: string;
  status: string; attempts: number; detail: string | null; created_at: string; updated_at: string;
}

export interface RecoveryExecutor {
  /**
   * Attempt the underlying work again. Must return a real outcome — recovery never assumes success.
   */
  (recovery: { taskId: string; stepKey: string | null; strategy: string; attempt: number }): Promise<{ ok: boolean; detail: string }>;
}

export class RecoveryEngine {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private executor: RecoveryExecutor | null = null;

  constructor(
    private readonly db: Db,
    private readonly failures: FailureMemory,
    private readonly options: { maxAttempts?: number; baseDelayMs?: number; tickMs?: number } = {}
  ) {}

  attach(executor: RecoveryExecutor): void {
    this.executor = executor;
  }

  private get maxAttempts(): number {
    return this.options.maxAttempts ?? 3;
  }

  private backoffMs(attempt: number): number {
    const base = this.options.baseDelayMs ?? 2000;
    const exp = base * Math.pow(2, Math.max(0, attempt - 1));
    const jitter = Math.floor(Math.random() * (base / 2));
    return Math.min(exp + jitter, 60_000);
  }

  list(filter: { status?: string; taskId?: string; limit?: number } = {}): RecoveryRecord[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.status) {
      where.push('status = ?');
      params.push(filter.status);
    }
    if (filter.taskId) {
      where.push('task_id = ?');
      params.push(filter.taskId);
    }
    const sql = `SELECT * FROM recoveries ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`;
    return (this.db.db.prepare(sql).all(...params, filter.limit ?? 100) as RecoveryRow[]).map((r) => this.toRecord(r));
  }

  private toRecord(row: RecoveryRow): RecoveryRecord {
    const pending = row.status === 'PENDING' || row.status === 'RETRYING';
    return {
      id: row.id,
      taskId: row.task_id,
      stepKey: row.step_key,
      failureId: row.failure_id,
      strategy: row.strategy,
      status: row.status as RecoveryStatus,
      attempts: row.attempts,
      detail: row.detail,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      nextAttemptAt: pending && row.attempts > 0 ? new Date(new Date(row.updated_at).getTime() + this.backoffMs(row.attempts)).toISOString() : pending ? row.created_at : null
    };
  }

  /**
   * Decides the strategy for a failure using the failure memory: a signature that has been solved
   * before reuses the known fix; a signature that has failed its budget escalates.
   */
  enqueue(taskId: string, stepKey: string | null, failure: FailureRecord): RecoveryRecord {
    const known = this.failures.knownFix({ category: failure.category, message: failure.message, toolOrSkill: failure.toolOrSkill ?? undefined });
    // Count earlier *unresolved* occurrences of the same signature, never the record we were just
    // handed: otherwise a max-attempts setting of 1 would escalate on the very first failure.
    const prior = this.failures
      .similar({ category: failure.category, message: failure.message, toolOrSkill: failure.toolOrSkill ?? undefined })
      .filter((p) => p.id !== failure.id);
    const exhausted = prior.filter((p) => !p.resolved).length >= this.maxAttempts;
    const strategy = known
      ? `reuse-known-fix:${known.id}`
      : exhausted
        ? 'escalate:repeat-offender'
        : 'retry-with-backoff';
    const status: RecoveryStatus = exhausted && !known ? 'ESCALATED' : 'PENDING';
    const id = `rec_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    this.db.db
      .prepare('INSERT INTO recoveries (id, task_id, step_key, failure_id, strategy, status, attempts, detail, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)')
      .run(id, taskId, stepKey, failure.id, strategy, status, exhausted && !known ? `Same failure seen ${prior.length} times without a verified fix.` : null, now, now);
    this.db.audit({ actor: 'system', action: 'RECOVERY_ENQUEUED', target: id, decision: 'ALLOW', detail: `${taskId} / ${stepKey ?? 'task'} → ${strategy} (${status})` });
    bus.publish({ type: 'recovery.updated', payload: { id, taskId, status, attempts: 0 } });
    logger.info('recovery enqueued', { id, taskId, strategy, status });
    return this.get(id)!;
  }

  /** Re-attempts one due recovery. Returns the updated record. */
  async attempt(id: string): Promise<RecoveryRecord | null> {
    const row = this.db.db.prepare('SELECT * FROM recoveries WHERE id = ?').get(id) as RecoveryRow | undefined;
    if (!row) return null;
    const record = this.toRecord(row);
    if (record.status !== 'PENDING' && record.status !== 'RETRYING') return record;
    if (!this.executor) {
      this.update(id, { status: 'ESCALATED', detail: 'No recovery executor is attached in this process, so the retry could not be attempted.' });
      return this.get(id) ?? record;
    }
    if (record.attempts >= this.maxAttempts) {
      this.update(id, { status: 'ESCALATED', detail: `Attempt budget (${this.maxAttempts}) exhausted. Last error: ${record.detail ?? 'unknown'}` });
      return this.get(id);
    }
    const attempt = record.attempts + 1;
    this.update(id, { status: 'RETRYING', attempts: attempt, detail: `attempt ${attempt}/${this.maxAttempts} via ${record.strategy}` });
    try {
      const outcome = await this.executor({ taskId: record.taskId, stepKey: record.stepKey, strategy: record.strategy, attempt });
      if (outcome.ok) {
        this.update(id, { status: 'RECOVERED', detail: outcome.detail.slice(0, 500) });
        if (record.failureId) this.failures.annotate(record.failureId, { repairResult: outcome.detail.slice(0, 500), resolved: true, verification: 'recovery run succeeded' });
        return this.get(id);
      }
      if (attempt >= this.maxAttempts) {
        this.update(id, { status: 'ESCALATED', detail: `Attempt budget exhausted after ${attempt} tries: ${outcome.detail.slice(0, 400)}` });
      } else {
        this.update(id, { status: 'PENDING', detail: outcome.detail.slice(0, 500) });
      }
      return this.get(id);
    } catch (err) {
      const message = (err as Error).message;
      if (attempt >= this.maxAttempts) this.update(id, { status: 'ESCALATED', detail: `Executor threw on the last attempt: ${message.slice(0, 400)}` });
      else this.update(id, { status: 'PENDING', detail: `Executor threw: ${message.slice(0, 400)}` });
      return this.get(id);
    }
  }

  private update(id: string, patch: Partial<{ status: RecoveryStatus; attempts: number; detail: string }>): void {
    const existing = this.db.db.prepare('SELECT * FROM recoveries WHERE id = ?').get(id) as RecoveryRow | undefined;
    if (!existing) return;
    const status = patch.status ?? (existing.status as RecoveryStatus);
    const attempts = patch.attempts ?? existing.attempts;
    const detail = patch.detail ?? existing.detail;
    this.db.db.prepare('UPDATE recoveries SET status = ?, attempts = ?, detail = ?, updated_at = ? WHERE id = ?').run(status, attempts, detail, new Date().toISOString(), id);
    bus.publish({ type: 'recovery.updated', payload: { id, taskId: existing.task_id, status, attempts } });
  }

  get(id: string): RecoveryRecord | null {
    const row = this.db.db.prepare('SELECT * FROM recoveries WHERE id = ?').get(id) as RecoveryRow | undefined;
    return row ? this.toRecord(row) : null;
  }

  /** Processes every due recovery once. Called by the timer and by the boot resume. */
  async tick(): Promise<{ processed: number; recovered: number; escalated: number }> {
    if (this.running) return { processed: 0, recovered: 0, escalated: 0 };
    this.running = true;
    let processed = 0;
    let recovered = 0;
    let escalated = 0;
    try {
      const due = this.list({ status: 'PENDING' }).filter((r) => {
        if (!r.nextAttemptAt) return true;
        return new Date(r.nextAttemptAt).getTime() <= Date.now();
      });
      for (const record of due.slice(0, 5)) {
        const updated = await this.attempt(record.id);
        processed += 1;
        if (updated?.status === 'RECOVERED') recovered += 1;
        if (updated?.status === 'ESCALATED') escalated += 1;
      }
    } finally {
      this.running = false;
    }
    return { processed, recovered, escalated };
  }

  /** Resumes any recovery left non-terminal by a previous process. */
  resumeOnBoot(): { resumed: number; escalated: number } {
    const open = this.list({ status: 'PENDING' }).concat(this.list({ status: 'RETRYING' }));
    for (const record of open.filter((r) => r.status === 'RETRYING')) {
      // A RETRYING row at boot means the process died mid-attempt; make it due again without
      // counting a phantom attempt that never finished.
      this.update(record.id, { status: 'PENDING', detail: `resumed after restart (${record.attempts} attempt(s) already made)` });
    }
    const escalated = this.list({ status: 'ESCALATED' }).length;
    if (open.length) {
      this.db.audit({ actor: 'system', action: 'RECOVERY_RESUMED', target: 'boot', decision: 'ALLOW', detail: `${open.length} recovery record(s) reloaded` });
      logger.info('recovery resumed on boot', { resumed: open.length });
    }
    return { resumed: open.length, escalated };
  }

  start(): void {
    if (this.timer) return;
    this.resumeOnBoot();
    this.timer = setInterval(() => {
      void this.tick();
    }, this.options.tickMs ?? 15_000);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  stats(): { total: number; pending: number; recovered: number; escalated: number; failed: number } {
    const rows = this.db.db.prepare('SELECT status, COUNT(*) AS count FROM recoveries GROUP BY status').all() as Array<{ status: string; count: number }>;
    const get = (s: string): number => rows.find((r) => r.status === s)?.count ?? 0;
    return {
      total: rows.reduce((sum, r) => sum + r.count, 0),
      pending: get('PENDING') + get('RETRYING'),
      recovered: get('RECOVERED'),
      escalated: get('ESCALATED'),
      failed: get('FAILED')
    };
  }
}
