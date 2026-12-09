import crypto from 'node:crypto';
import fs from 'node:fs';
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
import { runSpecialist, chatReply, getAgent } from './agents.js';
import { executeAgent } from './agentRuntime.js';
import type { FailureMemory } from './failures.js';
import { BrainUnavailableError, NemotronBrain, type BrainPlan, type SpecialistRun } from './brain.js';
import { getRole } from './roles.js';
import { ArtifactService } from './artifacts.js';
import { InventoryService, renderInventoryMarkdown, renderInventorySummary, type CapabilityInventory } from './inventory.js';
import { bus } from './events.js';
import { checkTransition, type TransitionContext } from './task-machine.js';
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



const pathExists = (p: string): boolean => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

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
    private readonly tools: ToolGateway,
    private readonly brain: NemotronBrain,
    private readonly failures: FailureMemory,
    private readonly artifacts: ArtifactService,
    private readonly inventory: InventoryService
  ) {
    this.verification = new VerificationService(db, knowledge);
  }

  private recovery: { enqueue: (taskId: string, stepKey: string | null, failure: ReturnType<FailureMemory['record']>) => unknown } | null = null;

  /** Recovery is attached after construction to keep the dependency graph acyclic. */
  attachRecovery(recovery: { enqueue: (taskId: string, stepKey: string | null, failure: ReturnType<FailureMemory['record']>) => unknown }): void {
    this.recovery = recovery;
  }

  /** Re-runs a task's original request as a new, linked task. Used by the recovery engine. */
  retry(taskId: string): { taskId: string } | null {
    const task = this.db.getTask(taskId);
    if (!task) return null;
    const submitted = this.submit({ text: task.requestText, source: 'api' });
    this.db.audit({ actor: 'system', action: 'TASK_RETRIED', target: submitted.taskId, decision: 'ALLOW', detail: `retry of ${taskId}` });
    return submitted;
  }

  /** Waits for a task to reach a terminal state, or gives up honestly. */
  async awaitTerminal(taskId: string, timeoutMs = 120_000): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const task = this.db.getTask(taskId);
      const status = task?.status ?? 'UNKNOWN';
      if (['COMPLETE', 'PARTIAL', 'FAILED', 'CANCELLED', 'BLOCKED'].includes(status)) return status;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    return this.db.getTask(taskId)?.status ?? 'TIMEOUT';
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
    this.db.recordTaskTransition({ taskId, from: null, to: 'PLANNING', reason: `Classified as ${intent} (${risk}).` });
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

  /**
   * The single door for task status. A transition the state machine refuses is recorded as a refusal
   * instead of being written, so the timeline can never show a state the system did not earn.
   */
  private transition(
    taskId: string,
    to: TaskStatus,
    ctx: TransitionContext & { result?: TaskResult; completed?: boolean } = {}
  ): boolean {
    const from = (this.db.getTask(taskId)?.status ?? null) as TaskStatus | null;
    const check = checkTransition(from, to, ctx);
    if (!check.ok) {
      logger.warn('task transition refused', { taskId, from, to, refusal: check.refusal });
      this.db.audit({ actor: 'orchestrator', action: 'TASK_TRANSITION_REFUSED', target: taskId, decision: 'DENY', detail: check.refusal ?? '' });
      this.emit(taskId, 'STATE_REFUSED', `${from ?? 'new task'} -> ${to} refused: ${check.refusal ?? 'illegal transition'}`);
      return false;
    }
    this.db.recordTaskTransition({ taskId, from, to, reason: ctx.reason });
    this.db.setTaskStatus(taskId, to, { result: ctx.result, completed: ctx.completed });
    bus.publish({ type: 'task.updated', payload: { taskId, status: to } });
    return true;
  }

  private async execute(taskId: string, requestText: string, plan: Plan): Promise<void> {
    const state = this.running.get(taskId)!;
    const runs = new Map<string, StepRun>();
    const blockers: Blocker[] = [];
    const incidentIds: string[] = [];
    const modelsUsed: ModelUseSummary[] = [];
    const artifacts: ArtifactRef[] = [];

    try {
      if (plan.answerKind === 'CLARIFY') {
        this.transition(taskId, 'BLOCKED', { reason: 'The request needs one detail before it can run.' });
      } else {
        this.transition(taskId, 'RUNNING', { reason: `Plan accepted: ${plan.steps.length} step(s).` });
      }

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
            const out = run.output as { path?: string; noteId?: string; file?: string; title?: string; dir?: string } | undefined;
            const filePath = out?.path ?? out?.file;
            if (filePath && pathExists(filePath)) {
              try {
                artifacts.push(this.artifacts.referenceFile({ id: `art_${taskId}_${run.key}_file`, taskId, stepId: `${taskId}_${run.key}`, filePath, title: run.title, kind: 'file' }));
              } catch {
                /* not inside the allowed roots or not a regular file: do not claim an artifact */
              }
            }
            if (out?.noteId) {
              const note = this.db.getNote(out.noteId);
              if (note) {
                try {
                  artifacts.push(this.artifacts.referenceFile({ id: `art_${taskId}_${run.key}_note`, taskId, stepId: `${taskId}_${run.key}`, filePath: note.path, title: out.title ?? note.title, kind: 'note' }));
                } catch {
                  /* note path outside the allowed roots: keep the result text only */
                }
              }
            }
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
        this.transition(taskId, 'VERIFYING', { reason: `Verification cycle ${repairCycle + 1}.` });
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
        this.transition(taskId, 'RETRYING', { reason: `Bounded repair after gate failure (${repairCycle}/${this.env.config.orchestration.repairCycles}).` });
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
      // Some work was genuinely completed but the whole task was not verified:
      // that is PARTIAL (usable, explicitly incomplete), never COMPLETE.
      else if ([...runs.values()].some((r) => r.status === 'DONE')) status = 'PARTIAL';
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
      if (spec.kind === 'brain_orchestrate') {
        return await this.brainOrchestrate(taskId, spec, blockers, modelsUsed, run, state);
      }
      if (spec.kind === 'research_synthesis') {
        return await this.researchSynthesis(taskId, spec, runs, blockers, modelsUsed, run);
      }
      if (spec.kind === 'capability_inventory') {
        return await this.inventoryStep(taskId, spec, run);
      }
      if (!spec.toolId) {
        run.status = 'FAILED';
        run.error = 'No tool bound to this step.';
        return run;
      }

      // The task is waiting on a capability, not running: say so rather than hiding it under RUNNING.
      this.transition(taskId, 'AWAITING_TOOL', { reason: `Invoking ${spec.toolId}.` });
      let result = await this.tools.invoke({ toolId: spec.toolId, input: spec.input, taskId, stepId, actor: spec.agentId });
      this.transition(taskId, 'RUNNING', { reason: `${spec.toolId} returned ${result.status}.` });
      if (result.status === 'CONFIRM_REQUIRED') {
        const confirmationId = `conf_${taskId}_${spec.key}`;
        this.db.createConfirmation({ id: confirmationId, taskId, stepId, capabilityId: result.capabilityId ?? spec.toolId, args: spec.input, preview: result.preview ?? spec.title });
        this.transition(taskId, 'WAITING_FOR_PERMISSION', { reason: `${result.capabilityId ?? spec.toolId} needs the owner's approval.` });
        bus.publish({ type: 'task.confirmationRequired', payload: { taskId, confirmationId, capabilityId: result.capabilityId ?? spec.toolId, preview: result.preview ?? spec.title } });
        this.emit(taskId, 'WAITING_FOR_PERMISSION', `Awaiting your approval for ${result.capabilityId}.`);
        const approved = await this.awaitConfirmation(confirmationId);
        this.transition(taskId, 'RUNNING', { reason: approved ? 'Approval received; resuming.' : 'Approval declined; unwinding the step.' });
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

  /* ---------------------- live registry inventory -------------------- */

  /**
   * Reads the assistant's own registries at execution time. This is deliberately
   * a local step: asking a model what it can do produces plausible fiction, and
   * indexed notes describe the past, not the capabilities currently loaded.
   */
  private async inventoryStep(taskId: string, spec: StepSpec, run: StepRun): Promise<StepRun> {
    const stepId = `${taskId}_${spec.key}`;
    try {
      const inventory = this.inventory.collect();
      const markdown = renderInventoryMarkdown(inventory);
      const summary = renderInventorySummary(inventory);
      run.status = 'DONE';
      run.output = { inventory, markdown, summary };
      run.summary = summary;
      const ev = this.db.addEvidence({
        id: `evd_${taskId}_${spec.key}_inventory`,
        taskId,
        stepId,
        kind: 'db_readback',
        title: 'Live capability inventory',
        body: {
          generatedAt: inventory.generatedAt,
          counts: inventory.counts,
          capabilities: inventory.capabilities.map((c) => ({ id: c.id, state: c.state })),
          tools: inventory.tools.map((t) => t.id),
          roles: inventory.roles.map((r) => r.key),
          agents: inventory.agents.map((a) => ({ id: a.id, origin: a.origin })),
          skills: inventory.skills.map((s) => s.id),
          mcp: inventory.mcp.map((s) => ({ id: s.id, status: s.status }))
        }
      });
      run.evidenceIds.push(ev.id);
      this.db.updateStep(stepId, {
        status: 'DONE',
        output: { counts: inventory.counts, generatedAt: inventory.generatedAt },
        finishedAt: new Date().toISOString()
      });
      return run;
    } catch (err) {
      run.status = 'FAILED';
      run.error = redact((err as Error).message);
      this.db.updateStep(stepId, { status: 'FAILED', error: run.error, finishedAt: new Date().toISOString() });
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

  /* --------------------- central brain orchestration ------------------ */

  /**
   * Runs one request through the central brain: plan → specialist agents →
   * independent review → final answer. Specialists are the same configured
   * model with different role instructions, so no agent needs its own key.
   *
   * If the brain is unavailable the step is BLOCKED with an explicit blocker.
   * No other provider or model is substituted, and no answer is fabricated.
   */
  private async brainOrchestrate(
    taskId: string,
    spec: StepSpec,
    blockers: Blocker[],
    modelsUsed: ModelUseSummary[],
    run: StepRun,
    state: { cancelled: boolean; paused: boolean }
  ): Promise<StepRun> {
    const task = this.db.getTask(taskId);
    const request = task?.requestText ?? '';
    const status = this.brain.status();

    if (!status.configured) {
      run.status = 'BLOCKED';
      run.error = `Orchestration unavailable: ${status.detail}`;
      blockers.push({
        code: /^SET_/.test(status.mainModel) ? 'CREDENTIAL_MISSING' : 'CREDENTIAL_MISSING',
        message: `The NVIDIA main brain is not configured, so no agent can run. ${status.detail}`,
        requiredAction: status.requiredAction ?? 'Configure JARVIS_NIM_MAIN_MODEL and the NVIDIA credential, then restart.'
      });
      this.db.updateStep(`${taskId}_${spec.key}`, { status: 'BLOCKED', error: run.error, finishedAt: new Date().toISOString() });
      const ev = this.db.addEvidence({
        id: `evd_${taskId}_${spec.key}_blocked`,
        taskId,
        stepId: `${taskId}_${spec.key}`,
        kind: 'db_readback',
        title: 'Central brain configuration check',
        body: { configured: false, mainModel: status.mainModel, credentialPresent: status.credentialPresent, detail: status.detail }
      });
      run.evidenceIds.push(ev.id);
      return run;
    }

    // Ground the plan in the owner's own knowledge when anything matches.
    let context = '';
    try {
      const hits = await this.knowledge.search(request, 5);
      if (hits.length) {
        context = hits.map((h, i) => `[${i + 1}] ${h.title} (note ${h.noteId})\n${h.snippet}`).join('\n\n');
      }
    } catch {
      /* grounding is best effort; the brain is told when there is none */
    }

    this.emit(taskId, 'PLANNING', 'Central brain is decomposing the request.');
    let plan: BrainPlan;
    const started = Date.now();
    try {
      plan = await this.brain.plan(request, { context });
    } catch (err) {
      const message = err instanceof BrainUnavailableError ? err.message : redact((err as Error).message);
      const code = err instanceof BrainUnavailableError ? err.code : 'PROVIDER_UNREACHABLE';
      run.status = 'FAILED';
      run.error = `Planning failed: ${message}`;
      blockers.push({
        code: code === 'RATE_LIMITED' ? 'RATE_LIMITED' : code === 'CREDENTIAL_MISSING' || code === 'MODEL_NOT_CONFIGURED' ? 'CREDENTIAL_MISSING' : 'PROVIDER_UNREACHABLE',
        message: `The central brain could not plan this task: ${message}`,
        requiredAction: err instanceof BrainUnavailableError ? err.requiredAction ?? 'Check the NVIDIA endpoint, credential and model id.' : 'Check the NVIDIA endpoint and retry.'
      });
      this.db.updateStep(`${taskId}_${spec.key}`, { status: 'FAILED', error: run.error, finishedAt: new Date().toISOString() });
      const ev = this.db.addEvidence({
        id: `evd_${taskId}_${spec.key}_plan`,
        taskId,
        stepId: `${taskId}_${spec.key}`,
        kind: 'invariant_check',
        title: 'Central brain planning failure',
        body: { error: message, code }
      });
      run.evidenceIds.push(ev.id);
      return run;
    }

    if (plan.planModelId) {
      modelsUsed.push({
        agentId: 'A02',
        agentName: 'Central brain (planning)',
        profileId: this.brain.profileId(),
        provider: 'NVIDIA_NIM',
        modelId: plan.planModelId,
        latencyMs: plan.latencyMs
      });
    }

    const planEvidence = this.db.addEvidence({
      id: `evd_${taskId}_${spec.key}_plan`,
      taskId,
      stepId: `${taskId}_${spec.key}`,
      kind: 'db_readback',
      title: 'Central brain plan',
      body: {
        source: plan.source,
        complexity: plan.complexity,
        strategy: plan.strategy,
        requestedModelId: plan.requestedModelId,
        planModelId: plan.planModelId,
        needsOrchestration: plan.needsOrchestration,
        verificationRequired: plan.verificationRequired,
        notes: plan.notes,
        specialists: plan.specialists.map((sp) => ({ key: sp.key, role: sp.role, roleName: sp.roleName, roleOrigin: sp.roleOrigin, objective: sp.objective, tools: sp.tools, dependsOn: sp.dependsOn }))
      }
    });
    run.evidenceIds.push(planEvidence.id);

    // Record each selected specialist as a real ledger step so the UI shows the
    // actual multi-agent plan with the model that executed each one.
    plan.specialists.forEach((sp, idx) => {
      const stepId = `${taskId}_sp_${sp.key}`;
      this.db.createStep({
        id: stepId,
        taskId,
        ord: 100 + idx,
        agentId: `sp:${sp.role}`,
        title: `${sp.roleName}: ${sp.objective.slice(0, 120)}`,
        dependsOn: sp.dependsOn.map((d) => `${taskId}_sp_${d}`),
        executor: 'nim',
        profileId: this.brain.profileId()
      });
    });

    // Execute with dependency ordering, concurrency ceiling, cancellation and timeout.
    const results: SpecialistRun[] = [];
    const completed = new Set<string>();
    const failed = new Set<string>();
    const deadline = Date.now() + this.env.config.orchestration.agentTimeoutMs;
    let guard = 0;
    while (completed.size + failed.size < plan.specialists.length && guard < 40) {
      guard += 1;
      if (state.cancelled) break;
      if (Date.now() > deadline) {
        for (const sp of plan.specialists) {
          if (!completed.has(sp.key) && !failed.has(sp.key)) {
            failed.add(sp.key);
            results.push({
              key: sp.key,
              role: sp.role,
              roleName: sp.roleName,
              roleOrigin: sp.roleOrigin,
              objective: sp.objective,
              ok: false,
              text: '',
              error: `Agent run exceeded JARVIS_AGENT_TIMEOUT_MS (${this.env.config.orchestration.agentTimeoutMs} ms).`,
              requestedModelId: plan.requestedModelId,
              actualModelId: null,
              latencyMs: 0,
              substituted: false
            });
            this.db.updateStep(`${taskId}_sp_${sp.key}`, { status: 'FAILED', error: 'Agent run exceeded the orchestration deadline.', finishedAt: new Date().toISOString() });
          }
        }
        break;
      }
      const ready = plan.specialists.filter(
        (sp) => !completed.has(sp.key) && !failed.has(sp.key) && sp.dependsOn.every((d) => completed.has(d) || failed.has(d))
      );
      if (ready.length === 0) break;
      const batch = ready.slice(0, Math.max(1, this.env.config.orchestration.agentConcurrency));
      const batchResults = await Promise.all(
        batch.map(async (sp) => {
          const dependencyOutput = sp.dependsOn
            .map((d) => results.find((r) => r.key === d))
            .filter((r): r is SpecialistRun => Boolean(r && r.ok))
            .map((r) => `### Output from ${r.roleName} (${r.key})\n${r.text.slice(0, 5000)}`)
            .join('\n\n');
          const agentContext = [context, dependencyOutput].filter(Boolean).join('\n\n') || '(no grounding material was supplied)';
          this.db.updateStep(`${taskId}_sp_${sp.key}`, { status: 'RUNNING', startedAt: new Date().toISOString() });
          this.emit(taskId, 'RUNNING', `${sp.roleName} is working.`);
          // A specialist whose plan binds tools executes them for real. A specialist that only
          // inherited its role's capability list reasons over what it was given — the executor would
          // otherwise demand tool calls from steps the plan designed as analysis.
          if (sp.tools.length > 0 && sp.toolsBound) {
            const role = getRole(sp.role);
            const execution = await executeAgent(
              { db: this.db, models: this.models, tools: this.tools, failures: this.failures },
              {
                agent: {
                  id: `sp:${sp.role}`,
                  name: sp.roleName,
                  instructions: [role?.instruction ?? '', sp.instruction ?? '', role ? `Role nuance: ${role.remit}` : ''].filter(Boolean).join('\n'),
                  profileId: this.brain.profileId(),
                  allowedTools: sp.tools
                },
                taskId,
                stepId: `${taskId}_sp_${sp.key}`,
                objective: sp.objective,
                ownerRequest: request,
                context: agentContext,
                onTrace: (trace) => {
                  this.emit(taskId, 'RUNNING', `${sp.roleName} ran ${trace.tool}: ${trace.summary.slice(0, 160)}`);
                }
              }
            );
            const perStepId = `${taskId}_sp_${sp.key}`;
            const toolCallLog = execution.traces.map((t) => `${t.tool} → ${t.status}: ${t.summary}`).join('\n');
            this.db.addEvidence({
              id: `evd_${taskId}_sp_${sp.key}_tools`,
              taskId,
              stepId: perStepId,
              kind: 'tool_output',
              title: `${sp.roleName} tool trace (${execution.traces.length} call(s))`,
              body: { traces: execution.traces.map((t) => ({ tool: t.tool, input: t.input, status: t.status, summary: t.summary })), iterations: execution.iterations }
            });
            return {
              key: sp.key,
              role: sp.role,
              roleName: sp.roleName,
              roleOrigin: sp.roleOrigin,
              objective: sp.objective,
              ok: execution.ok,
              text: execution.ok ? `${execution.finalText}\n\nTool calls made:\n${toolCallLog}` : toolCallLog,
              error: execution.error,
              requestedModelId: execution.modelUse?.modelId ?? 'nvidia-nemotron',
              actualModelId: execution.modelUse?.modelId ?? null,
              latencyMs: execution.modelUse?.latencyMs ?? 0,
              tokensIn: execution.modelUse?.tokensIn,
              tokensOut: execution.modelUse?.tokensOut,
              substituted: false
            } as SpecialistRun;
          }
          const outcome = await this.brain.runSpecialist({ taskId, key: sp.key, role: sp.role, objective: sp.objective, context: agentContext, instruction: sp.instruction });
          return outcome;
        })
      );
      for (const outcome of batchResults) {
        results.push(outcome);
        const stepId = `${taskId}_sp_${outcome.key}`;
        if (outcome.ok) {
          completed.add(outcome.key);
          this.db.updateStep(stepId, { status: 'DONE', output: { text: outcome.text }, actualModelId: outcome.actualModelId ?? undefined, finishedAt: new Date().toISOString() });
          modelsUsed.push({
            agentId: `sp:${outcome.role}`,
            agentName: outcome.roleName,
            profileId: this.brain.profileId(),
            provider: 'NVIDIA_NIM',
            modelId: outcome.actualModelId ?? outcome.requestedModelId,
            latencyMs: outcome.latencyMs,
            tokensIn: outcome.tokensIn,
            tokensOut: outcome.tokensOut
          });
          const ev = this.db.addEvidence({
            id: `evd_${taskId}_sp_${outcome.key}`,
            taskId,
            stepId,
            kind: 'model_response',
            title: `${outcome.roleName} output`,
            body: {
              role: outcome.role,
              roleOrigin: outcome.roleOrigin,
              objective: outcome.objective,
              requestedModelId: outcome.requestedModelId,
              actualModelId: outcome.actualModelId,
              substituted: outcome.substituted,
              text: outcome.text.slice(0, 6000)
            }
          });
          if (outcome.substituted) {
            blockers.push({
              code: 'INTERNAL_DEFECT',
              message: `The provider reported model "${outcome.actualModelId}" for a request addressed to "${outcome.requestedModelId}". The ledger records the model that actually ran.`,
              requiredAction: 'Verify the model id in JARVIS_NIM_MAIN_MODEL — the endpoint is not honouring it.'
            });
          }
          void ev;
        } else {
          failed.add(outcome.key);
          this.db.updateStep(stepId, { status: 'FAILED', error: outcome.error ?? 'Agent failed.', finishedAt: new Date().toISOString() });
          blockers.push({
            code: 'PROVIDER_UNREACHABLE',
            message: `${outcome.roleName} could not complete: ${outcome.error ?? 'unknown error'}`,
            requiredAction: 'Retry the task; if it repeats, check the NVIDIA provider status and rate limits.'
          });
          const ev = this.db.addEvidence({
            id: `evd_${taskId}_sp_${outcome.key}_error`,
            taskId,
            stepId,
            kind: 'invariant_check',
            title: `${outcome.roleName} failure`,
            body: { role: outcome.role, error: outcome.error ?? 'unknown' }
          });
          void ev;
        }
      }
      this.emit(taskId, 'RUNNING', `${completed.size}/${plan.specialists.length} specialist(s) complete.`);
    }

    // Independent review by the brain before anything is reported as complete.
    let review: Awaited<ReturnType<NemotronBrain['review']>> | null = null;
    if (this.env.config.orchestration.orchestratorReview) {
      this.emit(taskId, 'VERIFYING', 'Central brain is reviewing the agents\' output.');
      try {
        review = await this.brain.review({ request, runs: results, plan });
        modelsUsed.push({
          agentId: 'A35',
          agentName: 'Central brain (review)',
          profileId: this.brain.profileId(),
          provider: 'NVIDIA_NIM',
          modelId: review.actualModelId,
          latencyMs: review.latencyMs
        });
      } catch (err) {
        const message = err instanceof BrainUnavailableError ? err.message : redact((err as Error).message);
        blockers.push({
          code: 'PROVIDER_UNREACHABLE',
          message: `The review by the central brain could not run: ${message}`,
          requiredAction: 'Retry the task. A result without review is reported as PARTIAL, never COMPLETE.'
        });
      }
    }

    const anyOk = results.some((r) => r.ok);
    const allOk = results.length > 0 && results.every((r) => r.ok);
    const finalText = review?.finalAnswer?.trim() ? review.finalAnswer : results.filter((r) => r.ok).map((r) => `**${r.roleName}**\n${r.text}`).join('\n\n');

    run.output = {
      text: finalText || 'No agent produced usable output; nothing is being reported as done.',
      plan: {
        source: plan.source,
        complexity: plan.complexity,
        strategy: plan.strategy,
        specialists: plan.specialists.map((sp) => ({ key: sp.key, role: sp.role, roleName: sp.roleName, roleOrigin: sp.roleOrigin, objective: sp.objective, tools: sp.tools, dependsOn: sp.dependsOn })),
        notes: plan.notes
      },
      agents: results.map((r) => ({
        key: r.key,
        role: r.role,
        roleName: r.roleName,
        roleOrigin: r.roleOrigin,
        ok: r.ok,
        error: r.error ?? null,
        requestedModelId: r.requestedModelId,
        actualModelId: r.actualModelId,
        latencyMs: r.latencyMs
      })),
      review: review
        ? {
            approved: review.approved,
            issues: review.issues,
            unsupportedClaims: review.unsupportedClaims,
            confidence: review.confidence,
            actualModelId: review.actualModelId
          }
        : { approved: false, issues: ['The brain review is disabled (JARVIS_ORCHESTRATOR_REVIEW=false); the result is unverified.'], unsupportedClaims: [], confidence: 'LOW' }
    };

    const reviewApproved = Boolean(review?.approved);
    if (allOk && reviewApproved) {
      run.status = 'DONE';
      run.summary = `${results.length} specialist agent(s) completed and the brain approved the synthesis.`;
    } else if (anyOk) {
      run.status = 'DONE';
      run.summary = `${results.filter((r) => r.ok).length}/${results.length} specialist agent(s) completed; the brain did not approve the full result. Reported as partial.`;
      if (review && !review.approved) {
        blockers.push({
          code: 'GATE_FAILED',
          message: `The brain did not approve the result${review.issues.length ? `: ${review.issues.slice(0, 3).join('; ')}` : '.'}`,
          requiredAction: 'Ask for the work again with a narrower scope, or repair the issues listed in the result.'
        });
      }
    } else {
      run.status = 'FAILED';
      run.error = 'No specialist agent completed successfully.';
    }
    run.modelUse = plan.planModelId
      ? {
          agentId: 'A02',
          agentName: 'Central brain',
          profileId: this.brain.profileId(),
          provider: 'NVIDIA_NIM',
          modelId: plan.planModelId,
          latencyMs: Date.now() - started
        }
      : undefined;

    const summaryEvidence = this.db.addEvidence({
      id: `evd_${taskId}_${spec.key}_review`,
      taskId,
      stepId: `${taskId}_${spec.key}`,
      kind: 'db_readback',
      title: 'Orchestration outcome',
      body: {
        planSource: plan.source,
        agents: results.map((r) => ({ role: r.role, ok: r.ok, actualModelId: r.actualModelId })),
        review: review ? { approved: review.approved, confidence: review.confidence, unsupportedClaims: review.unsupportedClaims, issues: review.issues } : 'disabled',
        modelId: plan.planModelId
      }
    });
    run.evidenceIds.push(summaryEvidence.id);
    this.db.updateStep(`${taskId}_${spec.key}`, {
      status: run.status,
      output: run.output,
      error: run.error ?? null,
      actualModelId: plan.planModelId ?? undefined,
      finishedAt: new Date().toISOString()
    });
    return run;
  }

  private async modelAnswer(
    taskId: string,
    spec: StepSpec,
    runs: Map<string, StepRun>,
    blockers: Blocker[],
    modelsUsed: ModelUseSummary[],
    run: StepRun
  ): Promise<StepRun> {
    const mode = (spec.input as { mode?: string } | undefined)?.mode;
    if (mode === 'chat') {
      /*
       * Conversation, not retrieval. No search, no citations, no template: the model answers with the
       * persona and the reply is recorded as evidence like any other executed step.
       */
      const text = (spec.input as { text?: string } | undefined)?.text ?? this.db.getTask(taskId)?.requestText ?? '';
      const reply = await chatReply(this.models, { taskId, text, failures: this.failures, profileId: spec.profileId });
      if (!reply.ok || !reply.text) {
        run.status = 'FAILED';
        run.error = reply.error ?? 'the model produced no conversational reply';
        if (reply.blocker) blockers.push(reply.blocker);
        this.db.updateStep(`${taskId}_${spec.key}`, { status: 'FAILED', error: run.error, finishedAt: new Date().toISOString() });
        return run;
      }
      run.status = 'DONE';
      run.output = { text: reply.text };
      run.summary = 'Conversational reply produced by the configured model with the JARVIS persona.';
      run.modelUse = reply.modelUse;
      if (reply.modelUse) modelsUsed.push(reply.modelUse);
      this.db.updateStep(`${taskId}_${spec.key}`, { status: 'DONE', output: run.output, finishedAt: new Date().toISOString() });
      const ev = this.db.addEvidence({
        id: `evd_${taskId}_${run.key}_reply`,
        taskId,
        stepId: `${taskId}_${spec.key}`,
        kind: 'model_response',
        title: 'Conversational reply',
        body: { text: reply.text.slice(0, 4000), modelId: reply.modelUse?.modelId }
      });
      run.evidenceIds.push(ev.id);
      return run;
    }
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
    /*
     * The owner's own words have to reach the worker. The instruction used to say "answer the user
     * request" without ever including it, so the model replied "The request is not specified." and
     * the adversarial reviewer correctly blocked the task.
     */
    const request = this.db.getTask(taskId)?.requestText?.trim() ?? '';
    const specialist = await runSpecialist(this.models, 'A13', {
      taskId,
      instruction: [
        request ? `Owner request:\n"""${request}"""` : 'The owner request is unavailable; say so instead of guessing.',
        'Answer that request using ONLY the numbered sources.',
        'Cite each claim as [n]. If the sources do not answer it, say so plainly and do not invent content. Keep it under 250 words.'
      ].join('\n\n'),
      context
    }, this.failures);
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
    const mode = (spec.input as { mode?: string } | undefined)?.mode;
    if (mode === 'chat') {
      /*
       * Conversation, not retrieval. No search, no citations, no template: the model answers with the
       * persona and the reply is recorded as evidence like any other executed step.
       */
      const text = (spec.input as { text?: string } | undefined)?.text ?? this.db.getTask(taskId)?.requestText ?? '';
      const reply = await chatReply(this.models, { taskId, text, failures: this.failures, profileId: spec.profileId });
      if (!reply.ok || !reply.text) {
        run.status = 'FAILED';
        run.error = reply.error ?? 'the model produced no conversational reply';
        if (reply.blocker) blockers.push(reply.blocker);
        this.db.updateStep(`${taskId}_${spec.key}`, { status: 'FAILED', error: run.error, finishedAt: new Date().toISOString() });
        return run;
      }
      run.status = 'DONE';
      run.output = { text: reply.text };
      run.summary = 'Conversational reply produced by the configured model with the JARVIS persona.';
      run.modelUse = reply.modelUse;
      if (reply.modelUse) modelsUsed.push(reply.modelUse);
      this.db.updateStep(`${taskId}_${spec.key}`, { status: 'DONE', output: run.output, finishedAt: new Date().toISOString() });
      const ev = this.db.addEvidence({
        id: `evd_${taskId}_${run.key}_reply`,
        taskId,
        stepId: `${taskId}_${spec.key}`,
        kind: 'model_response',
        title: 'Conversational reply',
        body: { text: reply.text.slice(0, 4000), modelId: reply.modelUse?.modelId }
      });
      run.evidenceIds.push(ev.id);
      return run;
    }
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
      case 'CHAT': {
        const reply = runs.find((r) => r.key === 'reply');
        const text = (reply?.output as { text?: string } | undefined)?.text;
        parts.push(text ?? reply?.error ?? 'I did not manage to produce a reply.');
        break;
      }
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
      case 'INVENTORY': {
        const r = runs.find((x) => x.key === 'inventory');
        parts.push(r?.status === 'DONE' ? String(r.summary) : (r?.error ?? 'The registry inventory could not be read.'));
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
    let finalStatus = status;
    const summary = this.composeSummary(plan, allRuns, finalStatus);

    // Durable output. A completed task must leave behind something the owner can
    // reopen, so the report is part of completion rather than a UI afterthought.
    const artifactFailure = (err: unknown, label: string): void => {
      const message = redact((err as Error).message);
      blockers.push({
        code: 'INTERNAL_DEFECT',
        message: `${label} could not be stored: ${message}`,
        requiredAction: 'Check disk space and database integrity. The task result exists, but its artifact is missing.'
      });
      const inc = this.incidents.create({
        component: 'artifact-service',
        expected: label,
        observed: 'artifact write failed',
        error: message,
        taskId,
        impact: 'MEDIUM'
      });
      incidentIds.push(inc.id);
      if (finalStatus === 'COMPLETE') finalStatus = 'PARTIAL';
    };

    const inventoryRun = allRuns.find((r) => r.key === 'inventory' && r.status === 'DONE');
    const inventoryOutput = inventoryRun?.output as { inventory?: CapabilityInventory; markdown?: string; summary?: string } | undefined;
    if (inventoryOutput?.inventory && inventoryOutput.markdown) {
      try {
        artifacts.push(...this.artifacts.createInventory(taskId, inventoryOutput.inventory, inventoryOutput.markdown, inventoryOutput.summary ?? summary, `${taskId}_inventory`));
      } catch (err) {
        artifactFailure(err, 'The capability inventory');
      }
    }

    try {
      artifacts.push(this.artifacts.createReport({
        taskId,
        requestText,
        status: finalStatus,
        summary,
        runs: allRuns,
        evidence,
        gates: gateResults,
        blockers,
        artifacts
      }));
    } catch (err) {
      artifactFailure(err, 'The task report');
    }

    const result: TaskResult = {
      taskId,
      status: finalStatus,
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
    /*
     * COMPLETE is only reachable with validation asserted. If a caller ever tries to finish a task
     * without passing gates, the state machine refuses and the refusal is visible in the timeline.
     */
    const validated = finalStatus === 'COMPLETE' && gateResults.length === 4 && gateResults.every((g) => g.status === 'PASS');
    const written = this.transition(taskId, finalStatus, {
      result,
      completed: true,
      validated,
      reason: finalStatus === 'COMPLETE' ? 'All four verification gates passed.' : `Ended ${finalStatus}: ${blockers[0]?.message ?? 'no blocker recorded'}`.slice(0, 300)
    });
    if (!written) {
      this.transition(taskId, finalStatus === 'COMPLETE' ? 'PARTIAL' : 'FAILED', { result, completed: true, reason: 'Final status was refused by the state machine; recorded the honest fallback.' });
    }
    if (finalStatus !== 'COMPLETE') {
      const failedSteps = allRuns.filter((r) => r.status !== 'DONE' && r.status !== 'SKIPPED');
      const failure = this.failures.record({
        taskId,
        category: blockers.some((b) => b.code === 'GATE_FAILED') ? 'VERIFICATION' : failedSteps.length ? 'AGENT_FAILURE' : 'UNKNOWN',
        message: blockers[0]?.message ?? `Task ended ${finalStatus}.`,
        context: { blockers: blockers.map((b) => b.code), steps: failedSteps.map((s) => `${s.key}:${s.status}:${s.error ?? ''}`.slice(0, 200)) },
        expected: 'COMPLETE',
        actual: finalStatus,
        toolOrSkill: failedSteps[0]?.key ?? null
      });
      this.failures.annotate(failure.id, { rootCause: blockers[0]?.message ?? 'unresolved' });
      // Retry only what is retryable; an escalated verdict is left for the owner.
      if (this.recovery && finalStatus !== 'CANCELLED') this.recovery.enqueue(taskId, failedSteps[0]?.key ?? null, failure);
    }
    this.db.addMessage(`conv_${taskId}`, 'user', requestText);
    this.db.addMessage(`conv_${taskId}`, 'assistant', summary, { taskId, status: finalStatus });
    bus.publish({ type: 'task.updated', payload: { taskId, status: finalStatus } });
    // The event stream carries a one-line status, never a whole report: the report is the artifact.
    const headline = summary.replace(/\s+/g, ' ').trim().slice(0, 240);
    bus.publish({ type: 'task.event', payload: { taskId, phase: finalStatus, message: headline, at: new Date().toISOString() } });
    logger.info('task finalised', { taskId, status: finalStatus, artifacts: artifacts.length, gates: gateResults.map((g) => `${g.gate}:${g.status}`) });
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
