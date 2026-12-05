import crypto from 'node:crypto';
import type { Db, IncidentRow } from './db.js';
import { redact } from './logging.js';

export type IncidentStatus = 'OPEN' | 'HYPOTHESIS' | 'FIXED_UNVERIFIED' | 'VERIFIED' | 'REGRESSION' | 'BLOCKED' | 'WONT_FIX';

export interface NewIncident {
  component: string;
  expected: string;
  observed: string;
  error: string;
  taskId?: string | null;
  impact?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  reproduction?: string[];
}

/**
 * Incident lifecycle. A hypothesis can never be promoted to VERIFIED by this
 * service alone: promotion() requires a regression test id plus repeatable
 * evidence, mirroring the spec's EVO-003/004 rules.
 */
export class IncidentService {
  constructor(private readonly db: Db) {}

  create(input: NewIncident): { id: string; deduplicated: boolean } {
    const sanitized = redact(input.error).slice(0, 4000);
    const fingerprint = crypto.createHash('sha1').update(`${input.component}|${sanitized}|${input.observed}`).digest('hex').slice(0, 10);
    const existing = this.db.listIncidents(200).find((i) => i.id.endsWith(fingerprint));
    if (existing) {
      this.db.updateIncident(existing.id, { attempts: JSON.parse(existing.attemptsJson).concat([{ at: new Date().toISOString(), note: 'recurrence observed' }]) });
      return { id: existing.id, deduplicated: true };
    }
    const id = `INC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${fingerprint}`;
    this.db.createIncident({
      id,
      status: 'OPEN',
      component: input.component,
      taskId: input.taskId ?? null,
      expected: input.expected.slice(0, 1000),
      observed: input.observed.slice(0, 1000),
      sanitizedError: sanitized,
      impact: input.impact ?? 'MEDIUM',
      rootCause: 'UNKNOWN',
      fixReference: null,
      regressionTestId: null,
      reproduction: input.reproduction ?? []
    });
    return { id, deduplicated: false };
  }

  setHypothesis(id: string, hypothesis: string): void {
    const inc = this.db.getIncident(id);
    if (!inc) throw new Error(`Incident not found: ${id}`);
    this.db.updateIncident(id, {
      status: inc.status === 'OPEN' ? 'HYPOTHESIS' : inc.status,
      rootCause: 'HYPOTHESIS',
      attempts: JSON.parse(inc.attemptsJson).concat([{ at: new Date().toISOString(), type: 'HYPOTHESIS', text: redact(hypothesis).slice(0, 2000) }])
    });
  }

  markFixedUnverified(id: string, fixReference: string, tests: string[]): void {
    this.db.updateIncident(id, { status: 'FIXED_UNVERIFIED', fixReference, tests });
  }

  /** Promotion requires a regression test id and at least one passing evidence entry. */
  promoteToVerified(id: string, args: { regressionTestId: string; evidence: string[] }): { ok: boolean; reason?: string } {
    const inc = this.db.getIncident(id);
    if (!inc) return { ok: false, reason: 'Incident not found.' };
    if (!args.regressionTestId) return { ok: false, reason: 'A regression test id is required for verification.' };
    if (args.evidence.length === 0) return { ok: false, reason: 'Repeatable evidence is required for verification.' };
    this.db.updateIncident(id, { status: 'VERIFIED', rootCause: 'CONFIRMED', regressionTestId: args.regressionTestId, evidence: args.evidence, tests: [args.regressionTestId] });
    return { ok: true };
  }

  reopen(id: string, note: string): void {
    const inc = this.db.getIncident(id);
    if (!inc) throw new Error('Incident not found');
    this.db.updateIncident(id, {
      status: 'REGRESSION',
      attempts: JSON.parse(inc.attemptsJson).concat([{ at: new Date().toISOString(), type: 'REGRESSION', text: redact(note).slice(0, 1000) }])
    });
  }

  list(): IncidentRow[] {
    return this.db.listIncidents(200);
  }

  verifiedPlaybooks(): Array<{ id: string; component: string; fixReference: string | null; regressionTestId: string | null }> {
    return this.db
      .listIncidents(500)
      .filter((i) => i.status === 'VERIFIED')
      .map((i) => ({ id: i.id, component: i.component, fixReference: i.fixReference, regressionTestId: i.regressionTestId }));
  }
}
