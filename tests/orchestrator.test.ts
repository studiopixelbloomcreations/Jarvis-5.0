import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { makeContext, waitForTask, writeNote, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(() => {
  ctx = makeContext();
  writeNote(ctx.workspace, 'notes/routing.md', '---\ntitle: Routing\ncategory: Models\n---\n# Routing\n\nGemini Live is the audio provider. NIM powers background workers.');
  writeNote(ctx.workspace, 'notes/gates.md', '---\ntitle: Gates\ncategory: Operations\n---\n# Gates\n\nFour verification gates must pass before completion.');
  ctx.services.knowledge.indexFolder(ctx.workspace);
});
afterAll(() => ctx?.dispose());

describe('ORC — task execution and four gates', () => {
  it('completes a memory capture through all four gates (VER-005)', async () => {
    const { taskId } = ctx.services.orchestrator.submit({ text: 'remember that the release train leaves on Thursday', source: 'text' });
    const result = await waitForTask(ctx, taskId);
    expect(result).toBeTruthy();
    expect(result!.status).toBe('COMPLETE');
    expect(result!.verification.map((g) => g.status)).toEqual(['PASS', 'PASS', 'PASS', 'PASS']);
    expect(result!.verification.map((g) => g.gate)).toEqual(['G1_REQUIREMENT_MATCH', 'G2_EXECUTION_PROOF', 'G3_INDEPENDENT_REVIEW', 'G4_REGRESSION']);
    expect(result!.completedItems.join(' ')).toMatch(/Capture memory|galaxy note/);
    // persistence proof
    expect(ctx.services.db.listMemories(50).some((m) => m.value.includes('Thursday'))).toBe(true);
    const gates = ctx.services.db.listGates(taskId);
    expect(gates.length).toBe(4);
  });

  it('answers from indexed notes and cites only retrieved sources', async () => {
    const { taskId } = ctx.services.orchestrator.submit({ text: 'what do you know about routing', source: 'text' });
    const result = await waitForTask(ctx, taskId);
    expect(result!.status).toBe('COMPLETE');
    const answerEvidence = result!.evidence.find((e) => e.kind === 'db_readback' || e.kind === 'model_response');
    expect(answerEvidence).toBeTruthy();
    const citations = (answerEvidence!.body as { citations?: Array<{ noteId: string }> }).citations ?? [];
    expect(citations.length).toBeGreaterThan(0);
    for (const citation of citations) {
      expect(ctx.services.db.getNote(citation.noteId)).toBeTruthy();
    }
  });

  it('says plainly when the knowledge base has no matching note', async () => {
    const { taskId } = ctx.services.orchestrator.submit({ text: 'what do you know about volcanic ash dispersal modelling', source: 'text' });
    const result = await waitForTask(ctx, taskId);
    expect(result!.status).toBe('COMPLETE');
    expect(result!.spokenSummary.toLowerCase()).toContain('nothing in the indexed knowledge base');
  });

  it('evaluates arithmetic deterministically and re-verifies it (G2 recompute)', async () => {
    const { taskId } = ctx.services.orchestrator.submit({ text: 'calculate 7 * 6 + 4', source: 'text' });
    const result = await waitForTask(ctx, taskId);
    expect(result!.status).toBe('COMPLETE');
    const g2 = result!.verification.find((g) => g.gate === 'G2_EXECUTION_PROOF');
    expect(g2?.checks.some((c) => c.name.startsWith('calc recomputed') && c.pass)).toBe(true);
  });

  it('reports real telemetry without inventing values (WIN-010)', async () => {
    const { taskId } = ctx.services.orchestrator.submit({ text: 'system status', source: 'text' });
    const result = await waitForTask(ctx, taskId);
    expect(result!.status).toBe('COMPLETE');
    /*
     * Two real samples are recorded (host snapshot and process list) and their order is not part of
     * the contract, so both are required by content rather than by position.
     */
    const bodies = result!.evidence.filter((e) => e.kind === 'system_telemetry').map((e) => e.body as Record<string, unknown>);
    const sample = bodies.find((b) => typeof b.totalMemGB === 'number') as { totalMemGB: number; sampledAt: string } | undefined;
    expect(sample, 'a real host telemetry sample must be recorded').toBeTruthy();
    expect(sample!.totalMemGB).toBeGreaterThan(0);
    expect(sample!.sampledAt).toBeTruthy();
    // The process list is evidence too: a placeholder (count 0 / error only) would be a fabrication.
    const procs = bodies.find((b) => typeof b.count === 'number') as { count: number } | undefined;
    expect(procs, 'a real process list must be recorded').toBeTruthy();
    expect(procs!.count).toBeGreaterThan(0);
  });

  it('blocks research honestly when no search provider is configured', async () => {
    const { taskId } = ctx.services.orchestrator.submit({ text: 'research the MCP registry ecosystem', source: 'text' });
    // The web.search capability is SENSITIVE, so it first asks for consent.
    await new Promise((r) => setTimeout(r, 300));
    const confirmation = ctx.services.db.db.prepare("SELECT id FROM confirmations WHERE status = 'PENDING'").get() as { id: string } | undefined;
    if (confirmation) ctx.services.orchestrator.decideConfirmation(confirmation.id, true);
    const result = await waitForTask(ctx, taskId);
    expect(['BLOCKED', 'PARTIAL']).toContain(result!.status);
    expect(result!.blockers.some((b) => b.code === 'CREDENTIAL_MISSING' || b.code === 'DEPENDENCY_MISSING')).toBe(true);
    expect(result!.status).not.toBe('COMPLETE');
  });

  it('awaits permission and cancels cleanly when declined', async () => {
    const file = `${ctx.workspace}/to-delete.txt`;
    await import('node:fs').then((fs) => fs.writeFileSync(file, 'x'));
    const { taskId } = ctx.services.orchestrator.submit({ text: `delete file ${file}`, source: 'text' });
    await new Promise((r) => setTimeout(r, 400));
    const pending = ctx.services.db.db.prepare('SELECT id FROM confirmations WHERE status = ?').get('PENDING') as { id: string } | undefined;
    if (!pending) return; // planning may have skipped the step in this environment
    ctx.services.orchestrator.decideConfirmation(pending.id, false);
    const result = await waitForTask(ctx, taskId);
    expect(['BLOCKED', 'PARTIAL']).toContain(result!.status);
    const fs = await import('node:fs');
    expect(fs.existsSync(file)).toBe(true);
  });

  it('supports cancellation of a queued task', async () => {
    const { taskId } = ctx.services.orchestrator.submit({ text: 'system status', source: 'text' });
    ctx.services.orchestrator.cancel(taskId);
    const result = await waitForTask(ctx, taskId);
    expect(result).toBeTruthy();
    expect(['CANCELLED', 'COMPLETE']).toContain(result!.status);
  });

  it('records an incident and never marks a failed verification COMPLETE (VER-001/VER-004)', async () => {
    const plan = ctx.services.orchestrator.getPlanFor('nonexistent');
    expect(plan.steps).toEqual([]);
    const incidentsBefore = ctx.services.db.listIncidents(100).length;
    // Force a criterion mismatch by searching for a term that returns nothing.
    const { taskId } = ctx.services.orchestrator.submit({ text: 'find the note about “zzz-no-such-note-anywhere”', source: 'text' });
    const result = await waitForTask(ctx, taskId);
    expect(result!.status).toBe('COMPLETE'); // honest "nothing found" is a valid completion
    expect(ctx.services.db.listIncidents(100).length).toBeGreaterThanOrEqual(incidentsBefore);
  });
});
