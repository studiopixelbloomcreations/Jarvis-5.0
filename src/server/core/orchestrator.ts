import crypto from 'node:crypto';
import type { Db } from './db.js';
import type { Env } from './env.js';
import type { PermissionService } from './permissions.js';
import type { KnowledgeService } from './knowledge.js';
import type { MemoryService } from './memory.js';
import type { IncidentService } from './incidents.js';
import type { ModelGateway } from './models.js';
import { buildPlan, classify, type Plan, type StepSpec } from './planner.js';
import { VerificationService, type StepRun } from './verification.js';
import type { ToolGateway, InvokeResult } from '../tools/index.js';
import { runSpecialist, getAgent } from './agents.js';
import { bus } from './events.js';
import { logger, redact } from './logging.js';
import type {
  AgentRunSummary,
  ArtifactRef,
  Blocker,
  EvidenceRef,
  ModelUseSummary,
  TaskResult,
  TaskStatus,
  VerificationGateResult
} from '../../shared/contracts.js';



export interface SubmitInput {
  text: string;
  source: 'text' | 'voice' | 'api';
  conversationId?: string;
}

interface PendingConfirmation {
  resolve: (approved: boolean) => void;
  timer: NodeJS.Timeout;
}

export class Orchestrator {
  private readonly pending = new Map<string, PendingConfirmation>();
  private readonly verification: VerificationService;
  private readonly running = new Map<string, { cancelled: boolean; paused: boolean }>();

  constructor(
    private readonly db: Db,
    private readonly env: Env,
    private readonly permissions: PermissionService,
    private readonly knowledge: KnowledgeService,
    private readonly memory: MemoryService,
    private readonly incidents: IncidentService,
    private readonly models: ModelGateway,
    private readonly tools: ToolGateway
  ) {
    this.verification = new VerificationService(db, knowledge);
  }

  /* ---------------------------- lifecycle ---------------------------- */

  submit(input: SubmitInput): { taskId: string } {
    const taskId = `task_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const { intent, risk } = classify(input.text);
    const plan = buildPlan(input.text);
    this.db.createTask({
      id: taskId,
      requestText: input.text,
      source: input.source,
      intent,
      risk,
      criteria: plan.criteria.map((c) => c.text),
      conversationId: input.conversationId ?? null
    });
    this.running.set(taskId, { cancelled: false, paused: false });
    bus.publish({ type: 'task.updated', payload: { taskId, status: 'PLANNING' } });
    bus.publish({ type: 'task.event', payload: { taskId, phase: 'PLANNING', message: `Classified as ${intent} (${risk}).`, at: new Date().toISOString() } });
    void this.execute(taskId, input.text, plan);
    return { taskId };
  }

  cancel(taskId: string): boolean {
    const state = this.running.get(taskId);
    if (state) state.cancelled = true;
    this.db.requestCancel(taskId);
    for (const [id, p] of this.pending) {
      if (id.startsWith(`conf_${taskId}`)) {
        clearTimeout(p.timer);
        p.resolve(false);
        this.pending.delete(id);
      }
    }
    this.db.audit({ actor: 'user', action: 'TASK_CANCEL_REQUESTED', target: taskId, decision: 'ALLOW' });
    bus.publish({ type: 'task.event', payload: { taskId, phase: 'CANCELLING', message: 'Cancellation requested.', at: new Date().toISOString() } });
    return Boolean(this.db.getTask(taskId));
  }

  decideConfirmation(confirmationId: string, approve: boolean): boolean {
    const pending = this.pending.get(confirmationId);
    this.db.decideConfirmation(confirmationId, approve);
    if (!pending) return false;
    clearTimeout(pending.timer);
    this.pending.delete(confirmationId);
    pending.resolve(approve);
    return true;
  }

  isRunning(taskId: string): boolean {
    return this.running.has(taskId);
  }

  /* ----------------------------- execution --------------------------- */

  private emit(taskId: string, phase: string, message: string): void {
    bus.publish({ type: 'task.event', payload: { taskId, phase, message: redact(message), at: new Date().toISOString() } });
  }

  private async execute(taskId: string, requestText: string, plan: Plan): Promise<void> {
    const state = this.running.get(taskId)!;
    const runs = new Map<string, StepRun>();
    const blockers: Blocker[] = [];
    const incidentIds: string[] = [];
    const modelsUsed: ModelUseSummary[] = [];
    const artifacts: ArtifactRef[] = [];

    try {
      this.db.setTaskStatus(taskId, plan.answerKind === 'CLARIFY' ? 'BLOCKED' : 'RUNNING');
      bus.publish({ type: 'task.updated', payload: { taskId, status: plan.answerKind === 'CLARIFY' ? 'BLOCKED' : 'RUNNING' } });

      if (plan.answerKind === 'CLARIFY') {
        blockers.push({
          code: 'USER_CONFIRMATION_REQUIRED',
          message: 'That request needs one detail before I can act: the folder path to index.',
          requiredAction: 'Repeat with the absolute folder path, e.g. “index folder /path/to/notes”.'
        });
        await this.finalise(taskId, requestText, plan, runs, blockers, incidentIds, modelsUsed, artifacts, 'BLOCKED');
        return;
      }

      // Persist the plan.
      plan.steps.forEach((spec, idx) => {
        // Step ids are derived from the plan key (not the index) so that the status updates and the
        // evidence records written later resolve to the same row.
        this.db.createStep({
          id: `${taskId}_${spec.key}`,
          taskId,
          ord: idx,
          agentId: spec.agentId,
          title: spec.title,
          dependsOn: spec.dependsOn.map((k) => `${taskId}_${k}`),
          executor: spec.executor,
          profileId: spec.profileId
        });
      });

      const completed = new Set<string>();
      const failed = new Set<string>();
      let guard = 0;

      while (completed.size + failed.size < plan.steps.length && guard < 60) {
        guard += 1;
        if (state.cancelled) {
          for (const s of plan.steps) {
            if (!completed.has(s.key) && !failed.has(s.key)) runs.set(s.key, this.skippedRun(s, 'Task cancelled before this step ran.'));
          }
          await this.finalise(taskId, requestText, plan, runs, blockers, incidentIds, modelsUsed, artifacts, 'CANCELLED');
          return;
        }
        const ready = plan.steps.filter(
          (s) => !completed.has(s.key) && !failed.has(s.key) && s.dependsOn.every((d) => completed.has(d) || failed.has(d))
        );
        if (ready.length === 0) break;
        const batch = ready.slice(0, this.env.config.orchestration.maxWorkers);
        const results = await Promise.all(batch.map((s) => this.executeStep(taskId, s, runs, state, blockers, incidentIds, modelsUsed)));
        for (const run of results) {
          runs.set(run.key, run);
          if (run.status === 'DONE') completed.add(run.key);
          else failed.add(run.key);
          if (run.evidenceIds.length) {
            const out = run.output as { path?: string; noteId?: string; file?: string; title?: string } | undefined;
            const path = out?.path ?? out?.file;
            if (path) artifacts.push({ id: `art_${run.key}`, kind: 'file', path, title: run.title, createdAt: new Date().toISOString() });
            if (out?.noteId) artifacts.push({ id: `art_${run.key}`, kind: 'note', title: out.title ?? run.title, createdAt: new Date().toISOString() });
          }
        }
        // Skip dependants of failed steps.
        for (const s of plan.steps) {
          if (!completed.has(s.key) && !failed.has(s.key) && s.dependsOn.some((d) => failed.has(d))) {
            runs.set(s.key, this.skippedRun(s, 'A dependency failed, so this step was not run.'));
            failed.add(s.key);
          }
        }
      }

      // Verification (four gates) with bounded repair.
      let gates: VerificationGateResult[] = [];
      let repairCycle = 0;
      for (;;) {
        this.db.setTaskStatus(taskId, 'VERIFYING');
        bus.publish({ type: 'task.updated', payload: { taskId, status: 'VERIFYING' } });
        this.emit(taskId, 'VERIFYING', `Running four verification gates (cycle ${repairCycle + 1}).`);
        gates = await this.verification.runAll({
          taskId,
          requestText,
          plan,
          runs: [...runs.values()],
          criteria: plan.criteria,
          modelReview: async (digest) => {
            const result = await runSpecialist(this.models, 'A35', { taskId, instruction: 'Review the following evidence digest adversarially. Reply with JSON: {"verdict":"PASS"|"FAIL","reason":"..."}. Fail if any claim lacks evidence or appears fabricated.', context: digest });
            if (!result.ok || !result.text) return null;
            if (result.modelUse) modelsUsed.push(result.modelUse);
            const verdict = /"verdict"\s*:\s*"(PASS|FAIL)"/.exec(result.text)?.[1];
            return {
              ok: verdict === 'PASS',
              detail: result.text.slice(0, 500),
              reviewerAgentId: 'A35',
              evidenceIds: []
            };
          }
        });
        gates.forEach((g) => this.db.addGate(taskId, g));
        const failedGates = gates.filter((g) => g.status !== 'PASS');
        if (failedGates.length === 0) break;
        if (repairCycle >= this.env.config.orchestration.repairCycles) break;
        repairCycle += 1;
        const inc = this.incidents.create({
          component: 'verification',
          expected: 'All four gates pass for the task result.',
          observed: failedGates.map((g) => `${g.gate}:${g.status} ${g.detail}`).join(' | '),
          error: failedGates.flatMap((g) => g.checks.filter((c) => !c.pass).map((c) => `${g.gate}/${c.name}: ${c.detail}`)).join('\n'),
          taskId,
          impact: 'MEDIUM',
          reproduction: [`Re-run the verification gates for task ${taskId}`]
        });
        incidentIds.push(inc.id);
        this.emit(taskId, 'REPAIR', `Gate failure recorded as ${inc.id}; attempting bounded repair (${repairCycle}/${this.env.config.orchestration.repairCycles}).`);
        const repaired = this.attemptRepair(failedGates);
        if (!repaired) {
          this.emit(taskId, 'REPAIR', 'No automatic repair applies; stopping the repair loop.');
          break;
        }
      }

      for (const g of gates) {
        if (g.status !== 'FAIL') continue;
        // A gate that failed only because a dependency was unavailable is not an
        // internal defect; report the real cause so the owner sees one honest reason.
        const causal = blockers.find((b) =>
          ['CREDENTIAL_MISSING', 'DEPENDENCY_MISSING', 'PLATFORM_UNSUPPORTED', 'PERMISSION_DENIED', 'RESOURCE_LIMIT'].includes(b.code)
        );
        blockers.push(
          causal
            ? {
                code: causal.code,
                message: `${g.gate} could not be satisfied: ${g.detail} (root cause: ${causal.message})`,
                requiredAction: causal.requiredAction,
                evidenceIds: g.evidenceIds
              }
            : { code: 'GATE_FAILED', message: `${g.gate} failed: ${g.detail}`, evidenceIds: g.evidenceIds }
        );
      }

      const anyFailed = [...runs.values()].some((r) => r.status === 'FAILED' || r.status === 'BLOCKED');
      const allGatesPass = gates.length === 4 && gates.every((g) => g.status === 'PASS');
      let status: TaskStatus;
      if (state.cancelled) status = 'CANCELLED';
      else if (allGatesPass && !anyFailed) status = 'COMPLETE';
      else if ([...runs.values()].some((r) => r.status === 'DONE')) status = anyFailed && blockers.some((b) => b.code === 'CREDENTIAL_MISSING' || b.code === 'PROVIDER_UNREACHABLE') ? 'PARTIAL' : anyFailed ? 'PARTIAL' : 'BLOCKED';
      else status = blockers.length > 0 ? 'BLOCKED' : 'FAILED';

      await this.finalise(taskId, requestText, plan, runs, blockers, incidentIds, modelsUsed, artifacts, status, gates);
    } catch (err) {
      const message = redact((err as Error).message);
      logger.error('task crashed', { taskId, error: message });
      const inc = this.incidents.create({ component: 'orchestrator', expected: 'Task completes without an unhandled exception.', observed: 'Orchestrator threw while executing the task.', error: message, taskId, impact: 'HIGH' });
      incidentIds.push(inc.id);
      blockers.push({ code: 'INTERNAL_DEFECT', message: `Orchestrator error: ${message}` });
      await this.finalise(taskId, requestText, plan, runs, blockers, incidentIds, modelsUsed, artifacts, 'FAILED');
    } finally {
      this.running.delete(taskId);
    }
  }

  private skippedRun(spec: StepSpec, reason: string): StepRun {
    return { key: spec.key, kind: spec.kind, agentId: spec.agentId, title: spec.title, executor: spec.executor, status: 'SKIPPED', error: reason, evidenceIds: [] };
  }

  private attemptRepair(gates: VerificationGateResult[]): boolean {
    let didSomething = false;
    for (const g of gates) {
      for (const check of g.checks.filter((c) => !c.pass)) {
        if (check.name.endsWith('fts_in_sync')) {
          try {
            this.knowledge.repairFts();
            didSomething = true;
          } catch {
            /* leave for the incident */
          }
        }
        if (check.name.endsWith('edges_reference_existing_nodes')) {
          try {
            this.knowledge.repairLinks();
            didSomething = true;
          } catch {
            /* leave for the incident */
          }
        }
      }
    }
    return didSomething;
  }

  private async executeStep(
    taskId: string,
    spec: StepSpec,
    runs: Map<string, StepRun>,
    state: { cancelled: boolean; paused: boolean },
    blockers: Blocker[],
    incidentIds: string[],
    modelsUsed: ModelUseSummary[]
  ): Promise<StepRun> {
    const stepId = `${taskId}_${spec.key}`;
    const run: StepRun = { key: spec.key, kind: spec.kind, agentId: spec.agentId, title: spec.title, executor: spec.executor, status: 'RUNNING', input: spec.input, evidenceIds: [] };
    if (state.cancelled) return this.skippedRun(spec, 'Cancelled.');
    this.db.updateStep(stepId, { status: 'RUNNING', startedAt: new Date().toISOString() });
    this.emit(taskId, 'RUNNING', `${getAgent(spec.agentId)?.name ?? spec.agentId}: ${spec.title}`);

    try {
      if (spec.kind === 'model_answer') {
        return await this.modelAnswer(taskId, spec, runs, blockers, modelsUsed, run);
      }
      if (spec.kind === 'research_synthesis') {
        return await this.researchSynthesis(taskId, spec, runs, blockers, modelsUsed, run);
      }
      if (!spec.toolId) {
        run.status = 'FAILED';
        run.error = 'No tool bound to this step.';
        return run;
      }

      let result = await this.tools.invoke({ toolId: spec.toolId, input: spec.input, taskId, stepId, actor: spec.agentId });
      if (result.status === 'CONFIRM_REQUIRED') {
        const confirmationId = `conf_${taskId}_${spec.key}`;
        this.db.createConfirmation({ id: confirmationId, taskId, stepId, capabilityId: result.capabilityId ?? spec.toolId, args: spec.input, preview: result.preview ?? spec.title });
        this.db.setTaskStatus(taskId, 'WAITING_FOR_PERMISSION');
        bus.publish({ type: 'task.updated', payload: { taskId, status: 'WAITING_FOR_PERMISSION' } });
        bus.publish({ type: 'task.confirmationRequired', payload: { taskId, confirmationId, capabilityId: result.capabilityId ?? spec.toolId, preview: result.preview ?? spec.title } });
        this.emit(taskId, 'WAITING_FOR_PERMISSION', `Awaiting your approval for ${result.capabilityId}.`);
        const approved = await this.awaitConfirmation(confirmationId);
        this.db.setTaskStatus(taskId, 'RUNNING');
        bus.publish({ type: 'task.updated', payload: { taskId, status: 'RUNNING' } });
        if (!approved) {
          run.status = 'BLOCKED';
          run.error = 'The owner did not approve this action.';
          blockers.push({ code: 'PERMISSION_DENIED', message: `You declined “${result.capabilityId}”.`, requiredAction: 'Re-run the request and approve when prompted if you change your mind.' });
          return run;
        }
        result = await this.tools.invoke({ toolId: spec.toolId, input: spec.input, taskId, stepId, actor: spec.agentId, confirmed: true });
      }

      this.applyResult(taskId, stepId, run, result);
      if (run.status === 'DONE') this.db.updateStep(stepId, { status: 'DONE', output: run.output, finishedAt: new Date().toISOString() });
      else this.db.updateStep(stepId, { status: run.status, error: run.error ?? run.summary, finishedAt: new Date().toISOString() });

      if (run.blocker) {
        blockers.push(run.blocker);
        if (run.blocker.code === 'INTERNAL_DEFECT') {
          const inc = this.incidents.create({ component: `tool:${spec.toolId}`, expected: spec.title, observed: run.summary ?? 'tool failure', error: run.error ?? 'unknown', taskId, impact: 'MEDIUM' });
          incidentIds.push(inc.id);
        }
      }
      return run;
    } catch (err) {
      run.status = 'FAILED';
      run.error = redact((err as Error).message);
      this.db.updateStep(stepId, { status: 'FAILED', error: run.error, finishedAt: new Date().toISOString() });
      const inc = this.incidents.create({ component: `step:${spec.kind}`, expected: spec.title, observed: 'Step threw', error: run.error, taskId, impact: 'MEDIUM' });
      incidentIds.push(inc.id);
      return run;
    }
  }

  private applyResult(taskId: string, stepId: string, run: StepRun, result: InvokeResult): void {
    if (result.status === 'OK') {
      run.status = 'DONE';
      run.output = result.output;
      run.summary = result.summary;
    } else {
      run.status = result.status === 'BLOCKED' ? 'BLOCKED' : result.status === 'DENIED' ? 'BLOCKED' : 'FAILED';
      run.error = result.error ?? result.summary;
      run.summary = result.summary;
      run.blocker = result.blocker;
    }
    for (const ev of result.evidence ?? []) {
      const stored = this.db.addEvidence({
        id: `evd_${taskId}_${run.key}_${run.evidenceIds.length}`,
        taskId,
        stepId,
        kind: ev.kind as EvidenceRef['kind'],
        title: ev.title,
        body: ev.body
      });
      run.evidenceIds.push(stored.id);
    }
  }

  private async modelAnswer(
    taskId: string,
    spec: StepSpec,
    runs: Map<string, StepRun>,
    blockers: Blocker[],
    modelsUsed: ModelUseSummary[],
    run: StepRun
  ): Promise<StepRun> {
    const search = runs.get('search');
    const hits = ((search?.output as { hits?: Array<{ title: string; snippet: string; noteId: string; path: string }> } | undefined)?.hits ?? []);
    if (hits.length === 0) {
      run.status = 'DONE';
      run.output = { text: 'Nothing in the indexed knowledge base matches that request. I have not fabricated an answer.', citations: [], extractive: true };
      run.summary = 'No matching sources; answered honestly without inventing content.';
      this.db.updateStep(`${taskId}_${spec.key}`, { status: 'DONE', output: run.output, finishedAt: new Date().toISOString() });
      const ev = this.db.addEvidence({ id: `evd_${taskId}_${run.key}_0`, taskId, stepId: `${taskId}_${spec.key}`, kind: 'db_readback', title: 'Knowledge base coverage check', body: { hits: 0 } });
      run.evidenceIds.push(ev.id);
      return run;
    }

    const context = hits.map((h, i) => `[${i + 1}] ${h.title} (note ${h.noteId})\n${h.snippet}`).join('\n\n');
    const specialist = await runSpecialist(this.models, 'A13', {
      taskId,
      instruction: 'Answer the user request using ONLY the numbered sources. Cite sources as [n]. If the sources do not answer it, say so plainly.',
      context
    });
    if (specialist.ok && specialist.text) {
      run.status = 'DONE';
      run.output = { text: specialist.text, citations: hits.map((h) => ({ noteId: h.noteId, title: h.title, path: h.path })) };
      run.summary = 'Model-synthesised answer grounded in retrieved notes.';
      run.modelUse = specialist.modelUse;
      if (specialist.modelUse) modelsUsed.push(specialist.modelUse);
    } else {
      const extractive = hits
        .slice(0, 5)
        .map((h, i) => `[${i + 1}] ${h.title}: ${h.snippet}`)
        .join('\n\n');
      run.status = 'DONE';
      run.output = { text: `Extractive answer from your indexed notes (no worker model configured):\n\n${extractive}`, citations: hits.map((h) => ({ noteId: h.noteId, title: h.title, path: h.path })), extractive: true };
      run.summary = 'Extractive answer from retrieved notes; no model synthesis available.';
      if (specialist.blocker) blockers.push({ ...specialist.blocker, message: `${specialist.blocker.message} (answer composed extractively from your notes instead.)` });
    }
    this.db.updateStep(`${taskId}_${spec.key}`, { status: 'DONE', output: run.output, actualModelId: run.modelUse?.modelId, finishedAt: new Date().toISOString() });
    const ev = this.db.addEvidence({
      id: `evd_${taskId}_${run.key}_0`,
      taskId,
      stepId: `${taskId}_${spec.key}`,
      kind: run.modelUse ? 'model_response' : 'db_readback',
      title: run.modelUse ? `Model answer (${run.modelUse.modelId})` : 'Extractive answer',
      body: { text: (run.output as { text: string }).text.slice(0, 4000), citations: (run.output as { citations: unknown[] }).citations }
    });
    run.evidenceIds.push(ev.id);
    return run;
  }

  private async researchSynthesis(
    taskId: string,
    spec: StepSpec,
    runs: Map<string, StepRun>,
    blockers: Blocker[],
    modelsUsed: ModelUseSummary[],
    run: StepRun
  ): Promise<StepRun> {
    const search = runs.get('search');
    const results = ((search?.output as { results?: Array<{ title: string; url: string; snippet: string }> } | undefined)?.results ?? []);
    if (results.length === 0) {
      run.status = 'BLOCKED';
      run.error = 'No sources were retrieved, so no synthesis could be produced.';
      const reason = search?.blocker ?? { code: 'DEPENDENCY_MISSING' as const, message: 'Web search did not return sources.', requiredAction: 'Configure a web search provider in Settings.' };
      run.blocker = reason;
      blockers.push(reason);
      this.db.updateStep(`${taskId}_${spec.key}`, { status: 'BLOCKED', error: run.error, finishedAt: new Date().toISOString() });
      return run;
    }
    const context = results.map((r, i) => `[${i + 1}] ${r.title} — ${r.url}\n${r.snippet}`).join('\n\n');
    const specialist = await runSpecialist(this.models, 'A13', {
      taskId,
      instruction: 'Synthesise a short research brief from ONLY these search results. Cite [n] for every claim, note dates when available, and flag uncertainty. Never invent a source.',
      context
    });
    if (!specialist.ok || !specialist.text) {
      run.status = specialist.blocker ? 'BLOCKED' : 'FAILED';
      run.error = specialist.error;
      run.blocker = specialist.blocker;
      if (specialist.blocker) blockers.push(specialist.blocker);
      this.db.updateStep(`${taskId}_${spec.key}`, { status: run.status, error: run.error, finishedAt: new Date().toISOString() });
      return run;
    }
    run.status = 'DONE';
    run.output = { text: specialist.text, sources: results };
    run.summary = 'Research brief synthesised from retrieved sources.';
    run.modelUse = specialist.modelUse;
    if (specialist.modelUse) modelsUsed.push(specialist.modelUse);
    this.db.updateStep(`${taskId}_${spec.key}`, { status: 'DONE', output: run.output, actualModelId: run.modelUse?.modelId, finishedAt: new Date().toISOString() });
    const ev = this.db.addEvidence({
      id: `evd_${taskId}_${run.key}_0`,
      taskId,
      stepId: `${taskId}_${spec.key}`,
      kind: 'model_response',
      title: `Research synthesis (${run.modelUse?.modelId ?? 'model'})`,
      body: { text: specialist.text.slice(0, 4000), sources: results }
    });
    run.evidenceIds.push(ev.id);
    return run;
  }

  private awaitConfirmation(confirmationId: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(confirmationId);
        resolve(false);
      }, this.env.config.orchestration.confirmTimeoutMs);
      this.pending.set(confirmationId, { resolve, timer });
    });
  }

  /* ----------------------------- finalise ---------------------------- */

  private composeSummary(plan: Plan, runs: StepRun[], status: TaskStatus): string {
    const done = [...runs.values()].filter((r) => r.status === 'DONE');
    const failed = [...runs.values()].filter((r) => r.status !== 'DONE' && r.status !== 'SKIPPED');
    const searchRun = runs.find((r) => r.key === 'search');

    const parts: string[] = [];
    switch (plan.answerKind) {
      case 'SEARCH': {
        const answerRun = runs.find((r) => r.key === 'answer');
        const text = (answerRun?.output as { text?: string } | undefined)?.text;
        if (text) parts.push(text);
        break;
      }
      case 'MEMORY': {
        const mem = runs.find((r) => r.key === 'capture');
        const note = runs.find((r) => r.key === 'note');
        if (mem?.status === 'DONE' && note?.status === 'DONE') parts.push(`Stored, sir. I have saved that to memory and indexed it as a note, so it is in the galaxy and searchable.`);
        else parts.push(mem?.error ?? note?.error ?? 'The memory capture did not complete.');
        break;
      }
      case 'INDEX': {
        const r = runs.find((x) => x.key === 'index');
        parts.push(r?.summary ?? r?.error ?? 'Indexing did not complete.');
        break;
      }
      case 'TELEMETRY': {
        const t = runs.find((r) => r.key === 'telemetry');
        parts.push(t?.summary ?? 'Telemetry was unavailable.');
        break;
      }
      case 'CALC': {
        const r = runs.find((x) => x.key === 'calc');
        parts.push(r?.status === 'DONE' ? String(r.summary) : (r?.error ?? 'That calculation failed.'));
        break;
      }
      case 'REMINDER': {
        const r = runs.find((x) => x.key === 'remind');
        parts.push(r?.status === 'DONE' ? String(r.summary) : (r?.error ?? 'The reminder was not set.'));
        break;
      }
      case 'NOTE': {
        const r = runs.find((x) => x.key === 'note');
        parts.push(r?.status === 'DONE' ? String(r.summary) : (r?.error ?? 'The note was not saved.'));
        break;
      }
      case 'RESEARCH': {
        const r = runs.find((x) => x.key === 'synth');
        parts.push(r?.status === 'DONE' ? String((r.output as { text?: string })?.text ?? r.summary) : (r?.error ?? 'Research did not complete.'));
        break;
      }
      case 'LAUNCH':
      case 'SHELL':
      case 'FILE':
      case 'BACKUP':
      case 'WEB': {
        parts.push(done.map((r) => r.summary).filter(Boolean).join(' '));
        break;
      }
      case 'CLARIFY':
        parts.push('I need one detail before I proceed: which folder should I index?');
        break;
      default:
        parts.push(done.map((r) => r.summary).filter(Boolean).join(' '));
    }
    if (status !== 'COMPLETE' && failed.length > 0) {
      parts.push(`Incomplete: ${failed.map((f) => `${f.title} (${f.error ?? f.status})`).join('; ')}`);
    }
    if (plan.answerKind === 'SEARCH' && searchRun) {
      const hits = (searchRun.output as { hits?: unknown[] } | undefined)?.hits ?? [];
      if (hits.length > 0) parts.push(`Grounded in ${hits.length} indexed note(s).`);
    }
    return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }

  private async finalise(
    taskId: string,
    requestText: string,
    plan: Plan,
    runs: Map<string, StepRun>,
    blockers: Blocker[],
    incidentIds: string[],
    modelsUsed: ModelUseSummary[],
    artifacts: ArtifactRef[],
    status: TaskStatus,
    gates?: VerificationGateResult[]
  ): Promise<TaskResult> {
    const allRuns = [...runs.values()];
    const evidence = this.db.listEvidence(taskId);
    const gateResults = gates ?? this.db.listGates(taskId);
    const completedItems = allRuns.filter((r) => r.status === 'DONE').map((r) => `${r.title}${r.summary ? ` — ${r.summary}` : ''}`);
    const incompleteItems = allRuns.filter((r) => r.status !== 'DONE' && r.status !== 'SKIPPED').map((r) => `${r.title} — ${r.error ?? r.status}`);
    const agents: AgentRunSummary[] = allRuns.map((r) => ({
      agentId: r.agentId,
      agentName: getAgent(r.agentId)?.name ?? r.agentId,
      stepId: `${taskId}_${r.key}`,
      status: r.status,
      startedAt: new Date().toISOString(),
      summary: r.summary
    }));
    const summary = this.composeSummary(plan, allRuns, status);
    const result: TaskResult = {
      taskId,
      status,
      requestSummary: requestText.slice(0, 300),
      completedItems,
      incompleteItems,
      artifacts,
      evidence,
      agents,
      actualModels: modelsUsed,
      verification: gateResults,
      blockers,
      incidentIds,
      spokenSummary: summary,
      completedAt: new Date().toISOString()
    };
    this.db.setTaskStatus(taskId, status, { result, completed: true });
    this.db.addMessage(`conv_${taskId}`, 'user', requestText);
    this.db.addMessage(`conv_${taskId}`, 'assistant', summary, { taskId, status });
    bus.publish({ type: 'task.updated', payload: { taskId, status } });
    bus.publish({ type: 'task.event', payload: { taskId, phase: status, message: summary, at: new Date().toISOString() } });
    logger.info('task finalised', { taskId, status, gates: gateResults.map((g) => `${g.gate}:${g.status}`) });
    return result;
  }

  /** Recover tasks left mid-flight by a previous process. */
  recoverOnStartup(): number {
    const n = this.db.recoverInterruptedTasks();
    if (n > 0) logger.warn('interrupted tasks marked on startup', { count: n });
    return n;
  }

  getTaskResult(taskId: string): TaskResult | null {
    const row = this.db.getTask(taskId);
    if (!row?.resultJson) return null;
    try {
      return JSON.parse(row.resultJson) as TaskResult;
    } catch {
      return null;
    }
  }

  getPlanFor(taskId: string): { steps: Array<{ key: string; agentId: string; title: string; status: string; dependsOn: string[]; executor: string; profileId: string; modelId: string | null; error: string | null }> } {
    return {
      steps: this.db.listSteps(taskId).map((s) => ({
        key: s.id,
        agentId: s.agentId,
        title: s.title,
        status: s.status,
        dependsOn: JSON.parse(s.dependsOn) as string[],
        executor: s.executor,
        profileId: s.profileId,
        modelId: s.actualModelId,
        error: s.error
      }))
    };
  }
}
