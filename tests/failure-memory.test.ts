import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { makeContext, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(() => {
  ctx = makeContext();
});
afterAll(() => ctx?.dispose());

describe('EVO — failure memory stays readable', () => {
  it('stores an oversized context as valid JSON instead of a mid-slice string (regression)', () => {
    // Before the fix, truncate() hard-sliced serialised JSON at 4000 characters, which cut
    // strings mid-escape and made every later read of the table throw.
    const huge = { stack: 'x'.repeat(6000), note: 'long context' };
    const rec = ctx.services.failures.record({
      category: 'TOOL_ERROR',
      message: 'oversized context regression',
      context: huge
    });
    const listed = ctx.services.failures.list(50).find((f) => f.id === rec.id);
    expect(listed).toBeTruthy();
    expect(listed!.context).toBeTruthy();
    const parsed = listed!.context as { truncated?: boolean; excerpt?: string };
    expect(parsed.truncated).toBe(true);
    expect((parsed.excerpt ?? '').length).toBeLessThanOrEqual(4000 + 64);
  });

  it('reads a legacy corrupt context row as data instead of throwing', () => {
    ctx.services.db.db.exec("INSERT INTO failures (id, task_id, parent_agent_id, subagent_id, tool_or_skill, category, message, context_json, expected, actual, root_cause, repair_attempt, repair_result, verification, resolved, recurring, previous_failure_id, signature, created_at, updated_at) VALUES ('flr_legacycorrupt', NULL, NULL, NULL, NULL, 'UNKNOWN', 'legacy row', '{\"broken\": [1,2', NULL, NULL, NULL, NULL, NULL, NULL, 0, 0, NULL, 'sig_legacy', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')");
    const listed = ctx.services.failures.list(200).find((f) => f.id === 'flr_legacycorrupt');
    expect(listed).toBeTruthy();
    expect(listed!.context).toEqual({ unparseable: true, excerpt: expect.any(String) });
    const stats = ctx.services.failures.stats();
    expect(stats.total).toBeGreaterThan(0);
  });
});
