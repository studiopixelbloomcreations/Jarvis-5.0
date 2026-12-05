import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { makeContext, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(() => {
  ctx = makeContext();
});
afterAll(() => ctx?.dispose());

describe('EVO — incident learning lifecycle', () => {
  it('creates a sanitized incident and redacts secrets (EVO-001/EVO-008)', () => {
    const { id, deduplicated } = ctx.services.incidents.create({
      component: 'provider:nim',
      expected: 'call succeeds',
      observed: 'HTTP 401',
      error: 'auth failed with key sk-abcdefghijklmnopqrstuvwx',
      impact: 'HIGH'
    });
    expect(deduplicated).toBe(false);
    const inc = ctx.services.db.getIncident(id);
    expect(inc?.sanitizedError).not.toContain('sk-abcdefghijklmnopqrstuvwx');
  });

  it('deduplicates a repeat failure instead of multiplying records (EVO-002)', () => {
    const first = ctx.services.incidents.create({ component: 'dup', expected: 'a', observed: 'b', error: 'boom' });
    const second = ctx.services.incidents.create({ component: 'dup', expected: 'a', observed: 'b', error: 'boom' });
    expect(second.deduplicated).toBe(true);
    expect(second.id).toBe(first.id);
  });

  it('keeps a model suggestion as HYPOTHESIS, never verified (EVO-003)', () => {
    const { id } = ctx.services.incidents.create({ component: 'c', expected: 'a', observed: 'b', error: 'e' });
    ctx.services.incidents.setHypothesis(id, 'The retry loop swallows the 401.');
    const inc = ctx.services.db.getIncident(id);
    expect(inc?.status).toBe('HYPOTHESIS');
    expect(inc?.rootCause).toBe('HYPOTHESIS');
  });

  it('refuses verification without a regression test id (EVO-004)', () => {
    const { id } = ctx.services.incidents.create({ component: 'c2', expected: 'a', observed: 'b', error: 'e2' });
    ctx.services.incidents.markFixedUnverified(id, 'patch#1', ['manual test']);
    const refused = ctx.services.incidents.promoteToVerified(id, { regressionTestId: '', evidence: ['x'] });
    expect(refused.ok).toBe(false);
    expect(ctx.services.db.getIncident(id)?.status).toBe('FIXED_UNVERIFIED');
    const promoted = ctx.services.incidents.promoteToVerified(id, { regressionTestId: 'tests/incidents.test.ts#c2', evidence: ['suite green'] });
    expect(promoted.ok).toBe(true);
    expect(ctx.services.db.getIncident(id)?.status).toBe('VERIFIED');
  });

  it('reopens a verified incident on recurrence (EVO-005)', () => {
    const { id } = ctx.services.incidents.create({ component: 'c2', expected: 'a', observed: 'b', error: 'e2' });
    ctx.services.incidents.reopen(id, 'recurred after upgrade');
    expect(ctx.services.db.getIncident(id)?.status).toBe('REGRESSION');
  });

  it('exposes verified playbooks only', () => {
    const playbooks = ctx.services.incidents.verifiedPlaybooks();
    expect(playbooks.every((p) => p.regressionTestId)).toBe(true);
  });
});
