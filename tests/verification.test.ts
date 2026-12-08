import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { makeContext, writeNote, type TestContext } from './helpers.js';
import { VerificationService, type StepRun } from '../src/server/core/verification.js';
import type { Plan } from '../src/server/core/planner.js';

let ctx: TestContext;
let verifier: VerificationService;
beforeAll(() => {
  ctx = makeContext();
  writeNote(ctx.workspace, 'a.md', '# Alpha\n\ncontent');
  ctx.services.knowledge.indexFolder(ctx.workspace);
  verifier = new VerificationService(ctx.services.db, ctx.services.knowledge);
});
afterAll(() => ctx?.dispose());

const basePlan = (over: Partial<Plan> = {}): Plan => ({
  intent: 'test',
  risk: 'READ_ONLY',
  criteria: [{ id: 'c1', text: 'the step succeeded', check: { type: 'step_ok', ref: 'step1' } }],
  steps: [],
  answerKind: 'SEARCH',
  needsModel: false,
  ...over
});

const run = (over: Partial<StepRun> = {}): StepRun => ({
  key: 'step1',
  kind: 'knowledge_search',
  agentId: 'A04',
  title: 'search',
  executor: 'local',
  status: 'DONE',
  output: { hits: [{ noteId: 'n1' }] },
  evidenceIds: ['e1'],
  ...over
});

describe('VER — gate independence and adversarial behaviour', () => {
  it('Gate 1 fails on a requirement mismatch and names the criterion (VER-001)', () => {
    const gate = verifier.gate1({
      taskId: 't1',
      requestText: 'do the thing',
      plan: basePlan({ criteria: [{ id: 'c1', text: 'the step succeeded', check: { type: 'step_ok', ref: 'missing-step' } }] }),
      runs: [run()],
      criteria: [{ id: 'c1', text: 'the step succeeded', check: { type: 'step_ok', ref: 'missing-step' } }]
    });
    expect(gate.status).toBe('FAIL');
    expect(gate.checks[0]?.detail).toMatch(/never planned/);
  });

  it('Gate 2 rejects when the tool failed but the agent claims success (VER-002)', () => {
    const gates = verifier.gate2({
      taskId: 't2',
      requestText: 'x',
      plan: basePlan(),
      runs: [run({ kind: 'note_create', status: 'DONE', output: { noteId: 'note-does-not-exist' } })],
      criteria: []
    });
    expect(gates.status).toBe('FAIL');
  });

  it('Gate 3 fails when evidence carrying a secret appears (VER-003)', async () => {
    ctx.services.db.createTask({ id: 't3', requestText: 'leak test', source: 'test', intent: 'test', risk: 'READ_ONLY', criteria: [] });
    ctx.services.db.addEvidence({
      id: 'evd_secret_1',
      taskId: 't3',
      kind: 'tool_output',
      title: 'leaky',
      body: { token: 'AIzaSyD-EXAMPLEKEY1234567890abcdefghij' }
    });
    const gate = await verifier.gate3({ taskId: 't3', requestText: 'x', plan: basePlan(), runs: [run()], criteria: [] });
    expect(gate.status).toBe('FAIL');
    expect(gate.checks.find((c) => c.name.includes('secret'))?.pass).toBe(false);
  });

  it('Gate 3 passes clean evidence and records that the reviewer is independent', async () => {
    const gate = await verifier.gate3({ taskId: 't4', requestText: 'x', plan: basePlan(), runs: [run()], criteria: [] });
    expect(gate.status).toBe('PASS');
    expect(gate.checks.some((c) => c.name === 'reviewer did not author the work' && c.pass)).toBe(true);
  });

  it('Gate 4 fails on knowledge invariant drift and passes when repaired (VER-004)', () => {
    ctx.services.db.db.prepare("INSERT INTO notes_fts (note_id, title, body) VALUES ('note-orphan', 'orphan', 'orphan')").run();
    const failing = verifier.gate4({ taskId: 't5', requestText: 'x', plan: basePlan(), runs: [], criteria: [] });
    expect(failing.status).toBe('FAIL');
    const repaired = ctx.services.knowledge.repairFts();
    expect(repaired.removed).toBeGreaterThan(0);
    const after = verifier.gate4({ taskId: 't5', requestText: 'x', plan: basePlan(), runs: [], criteria: [] });
    expect(after.status).toBe('PASS');
  });

  it('Gate 2 rejects an unverifiable claim that carries no evidence at all', () => {
    const gate = verifier.gate2({ taskId: 't6', requestText: 'x', plan: basePlan(), runs: [run({ status: 'FAILED', evidenceIds: [] })], criteria: [] });
    expect(gate.status).toBe('FAIL');
  });
});

describe('VER — Gate 4 self-repair', () => {
  it('repairs a dangling graph edge automatically instead of failing the task (VER-007)', async () => {
    const { makeContext } = await import('./helpers.js');
    const local = makeContext();
    try {
      local.services.db.db
        .prepare('INSERT INTO note_links (id, from_id, to_id, relation, confidence, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run('edge-dangling', 'note_missing_a', 'note_missing_b', 'wikilink', 0.9, 'wikilink', new Date().toISOString());
      expect(local.services.knowledge.invariants().ok).toBe(false);

      /*
       * This fixture used "good morning" because a greeting used to be a local telemetry task. Greetings
       * are now conversation and need a model, so the trigger is an explicit local task instead. The
       * assertions below are unchanged: G4 must repair the invariant, not fail the task.
       */
      const taskId = local.services.orchestrator.submit({ text: 'system status', source: 'text' }).taskId;
      const started = Date.now();
      let row = local.services.db.getTask(taskId);
      while (row && !['COMPLETE', 'PARTIAL', 'BLOCKED', 'FAILED'].includes(row.status) && Date.now() - started < 20000) {
        await new Promise((r) => setTimeout(r, 100));
        row = local.services.db.getTask(taskId);
      }
      expect(row?.status).toBe('COMPLETE');
      const gates = local.services.db.listGates(taskId);
      expect(gates.find((g) => g.gate === 'G4_REGRESSION')?.status).toBe('PASS');
      expect(local.services.knowledge.invariants().ok).toBe(true);
    } finally {
      local.dispose();
    }
  });
});
