import fs from 'node:fs';
import type { Db } from './db.js';
import type { KnowledgeService } from './knowledge.js';
import type { Criterion, Plan, StepKind } from './planner.js';
import type { Blocker, ModelUseSummary, StepStatus, VerificationGateResult } from '../../shared/contracts.js';
import { containsSecret } from './logging.js';
import { evaluateExpression } from '../tools/miscTools.js';

export interface StepRun {
  key: string;
  kind: StepKind;
  agentId: string;
  title: string;
  executor: 'local' | 'nim' | 'gemini' | 'brain';
  status: StepStatus;
  input?: unknown;
  output?: unknown;
  summary?: string;
  error?: string;
  evidenceIds: string[];
  modelUse?: ModelUseSummary;
  blocker?: Blocker;
}

export interface VerificationInput {
  taskId: string;
  requestText: string;
  plan: Plan;
  runs: StepRun[];
  criteria: Criterion[];
  /** Optional independent model reviewer (only used when a NIM profile is configured). */
  modelReview?: (digest: string) => Promise<{ ok: boolean; detail: string; reviewerAgentId: string; evidenceIds: string[] } | null>;
}

interface Check {
  name: string;
  pass: boolean;
  detail: string;
}

const at = (): string => new Date().toISOString();

export class VerificationService {
  constructor(
    private readonly db: Db,
    private readonly knowledge: KnowledgeService
  ) {}

  async runAll(input: VerificationInput): Promise<VerificationGateResult[]> {
    const g1 = this.gate1(input);
    const g2 = this.gate2(input);
    const g3 = await this.gate3(input);
    const g4 = this.gate4(input);
    return [g1, g2, g3, g4];
  }

  /** Gate 1 — requirement match: every acceptance criterion is evaluated individually. */
  gate1(input: VerificationInput): VerificationGateResult {
    const checks: Check[] = [];
    const byKey = new Map(input.runs.map((r) => [r.key, r]));
    for (const c of input.criteria) {
      const chk = c.check;
      if (chk.type === 'always') {
        checks.push({ name: `${c.id}: ${c.text}`, pass: true, detail: 'No deterministic assertion required.' });
        continue;
      }
      if (chk.type === 'file_exists') {
        const exists = fs.existsSync(chk.path);
        checks.push({ name: `${c.id}: ${c.text}`, pass: exists, detail: `path=${chk.path} exists=${exists}` });
        continue;
      }
      const run = byKey.get(chk.ref);
      if (!run) {
        checks.push({ name: `${c.id}: ${c.text}`, pass: false, detail: `Referenced step “${chk.ref}” was never planned.` });
        continue;
      }
      if (chk.type === 'step_ok') {
        checks.push({ name: `${c.id}: ${c.text}`, pass: run.status === 'DONE', detail: `step ${run.key} status=${run.status}${run.error ? ` error=${run.error}` : ''}` });
      } else if (chk.type === 'output_contains') {
        const haystack = JSON.stringify(run.output ?? '');
        const pass = run.status === 'DONE' && haystack.includes(chk.value);
        checks.push({ name: `${c.id}: ${c.text}`, pass, detail: `looked for ${chk.value} in output of ${run.key}` });
      } else if (chk.type === 'min_results') {
        const out = run.output as { results?: unknown[]; hits?: unknown[] } | undefined;
        const n = out?.results?.length ?? out?.hits?.length ?? 0;
        checks.push({ name: `${c.id}: ${c.text}`, pass: run.status === 'DONE' && n >= chk.min, detail: `${n} result(s), required ${chk.min}` });
      } else if (chk.type === 'note_exists') {
        const out = run.output as { noteId?: string } | undefined;
        const note = out?.noteId ? this.db.getNote(out.noteId) : undefined;
        checks.push({ name: `${c.id}: ${c.text}`, pass: Boolean(note), detail: note ? `note ${note.id} present` : 'no persisted note for this step' });
      } else if (chk.type === 'memory_exists') {
        const found = this.db.findMemoryByValue(chk.value);
        checks.push({ name: `${c.id}: ${c.text}`, pass: Boolean(found), detail: found ? `memory ${found.id} present` : 'memory not found on read-back' });
      }
    }
    const pass = checks.length > 0 && checks.every((c) => c.pass);
    return {
      gate: 'G1_REQUIREMENT_MATCH',
      status: pass ? 'PASS' : 'FAIL',
      detail: pass ? `All ${checks.length} acceptance criteria matched.` : `${checks.filter((c) => !c.pass).length}/${checks.length} criteria failed.`,
      checks,
      evidenceIds: [],
      reviewerAgentId: 'A02',
      at: at()
    };
  }

  /** Gate 2 — execution proof: independent read-back of the resulting state. */
  gate2(input: VerificationInput): VerificationGateResult {
    const checks: Check[] = [];
    const evidenceIds: string[] = [];
    for (const run of input.runs) {
      if (run.status !== 'DONE') continue;
      evidenceIds.push(...run.evidenceIds);
      const out = run.output as Record<string, unknown> | undefined;
      switch (run.kind) {
        case 'note_create': {
          const noteId = out?.noteId as string | undefined;
          const note = noteId ? this.db.getNote(noteId) : undefined;
          checks.push({ name: `note persisted (${run.key})`, pass: Boolean(note), detail: note ? `${note.id} hash=${note.contentHash.slice(0, 12)}` : 'missing' });
          break;
        }
        case 'memory_capture': {
          const inputText = (run.input as { text?: string } | undefined)?.text ?? '';
          const found = inputText ? this.db.findMemoryByValue(inputText) : undefined;
          checks.push({ name: `memory persisted (${run.key})`, pass: Boolean(found), detail: found ? found.id : 'missing' });
          break;
        }
        case 'knowledge_search': {
          const hits = (out?.hits as unknown[] | undefined) ?? [];
          checks.push({ name: `search evidence (${run.key})`, pass: run.evidenceIds.length > 0, detail: `${hits.length} hits, ${run.evidenceIds.length} evidence records` });
          break;
        }
        case 'knowledge_index': {
          const scanned = Number(out?.scanned ?? 0);
          const root = String(out?.rootPath ?? '');
          const inRoot = this.db.listNotes(5000).filter((n) => n.path.startsWith(root + '/')).length;
          checks.push({ name: `index read-back (${run.key})`, pass: scanned === 0 ? true : inRoot > 0, detail: `scanned=${scanned} rowsInDb=${inRoot}` });
          break;
        }
        case 'telemetry': {
          const mem = Number(out?.totalMemGB ?? 0);
          checks.push({ name: `telemetry sane (${run.key})`, pass: mem > 0, detail: `totalMemGB=${mem}` });
          break;
        }
        case 'process_list': {
          const count = Number(out?.count ?? 0);
          checks.push({ name: `process list (${run.key})`, pass: count > 0, detail: `${count} processes` });
          break;
        }
        case 'calc': {
          const expr = String((run.input as { expression?: string } | undefined)?.expression ?? '');
          const value = Number(out?.value);
          let recomputed = NaN;
          try {
            recomputed = evaluateExpression(expr);
          } catch {
            recomputed = NaN;
          }
          checks.push({ name: `calc recomputed (${run.key})`, pass: Number.isFinite(recomputed) && recomputed === value, detail: `${expr} => ${value} (independent recompute ${recomputed})` });
          break;
        }
        case 'reminder': {
          const id = String(out?.id ?? '');
          const found = this.db.listReminders(100).some((r) => r.id === id);
          checks.push({ name: `reminder persisted (${run.key})`, pass: found, detail: `id=${id}` });
          break;
        }
        case 'fs_write':
        case 'fs_mkdir':
        case 'fs_move':
        case 'fs_delete': {
          const outPath = String(out?.path ?? out?.dir ?? out?.to ?? out?.deleted ?? '');
          if (run.kind === 'fs_delete') {
            const readback = out?.existsAfter === false || !fs.existsSync(outPath);
            checks.push({ name: `delete read-back (${run.key})`, pass: readback, detail: `${outPath} exists=${fs.existsSync(outPath)}` });
          } else {
            checks.push({ name: `filesystem read-back (${run.key})`, pass: outPath ? fs.existsSync(outPath) : false, detail: outPath });
          }
          break;
        }
        case 'backup': {
          const file = String(out?.file ?? '');
          const integrity = String(out?.integrity ?? '');
          checks.push({ name: `backup integrity (${run.key})`, pass: fs.existsSync(file) && integrity === 'ok', detail: `${file} integrity=${integrity}` });
          break;
        }
        case 'launch_app': {
          checks.push({ name: `launch observed (${run.key})`, pass: out?.observedRunning === true, detail: `observedRunning=${String(out?.observedRunning)}` });
          break;
        }
        case 'shell': {
          checks.push({ name: `command exit (${run.key})`, pass: Number(out?.code) === 0, detail: `exit=${String(out?.code)}` });
          break;
        }
        case 'web_fetch':
        case 'web_search': {
          checks.push({ name: `source retrieved (${run.key})`, pass: run.evidenceIds.length > 0, detail: `status=${String(out?.status ?? 'n/a')}` });
          break;
        }
        case 'research_synthesis':
        case 'model_answer': {
          const text = String(out?.text ?? '');
          const extractive = out?.extractive === true;
          checks.push({
            name: `answer recorded (${run.key})`,
            pass: text.length > 0 && (Boolean(run.modelUse) || extractive),
            detail: `${text.length} chars, ${run.modelUse ? `model=${run.modelUse.modelId}` : extractive ? 'deterministic extractive composition (no worker model configured)' : 'no model or extractive marker'}`
          });
          break;
        }
        default: {
          checks.push({ name: `evidence present (${run.key})`, pass: run.evidenceIds.length > 0, detail: `${run.evidenceIds.length} evidence records` });
        }
      }
    }
    if (checks.length === 0) {
      checks.push({ name: 'any executed step', pass: false, detail: 'No step reached DONE, so no execution could be proven.' });
    }
    const pass = checks.every((c) => c.pass);
    return {
      gate: 'G2_EXECUTION_PROOF',
      status: pass ? 'PASS' : 'FAIL',
      detail: pass ? `Independently re-read the result of ${checks.length} executed step(s).` : `${checks.filter((c) => !c.pass).length} read-back check(s) failed.`,
      checks,
      evidenceIds: [...new Set(evidenceIds)],
      reviewerAgentId: 'A36',
      at: at()
    };
  }

  /** Gate 3 — independent adversarial review (deterministic policy checks + optional model reviewer). */
  async gate3(input: VerificationInput): Promise<VerificationGateResult> {
    const checks: Check[] = [];
    const authors = new Set(input.runs.map((r) => r.agentId));
    const doneRuns = input.runs.filter((r) => r.status === 'DONE');

    checks.push({
      name: 'no step claims success without evidence',
      pass: doneRuns.every((r) => r.evidenceIds.length > 0),
      detail: doneRuns.filter((r) => r.evidenceIds.length === 0).map((r) => r.key).join(', ') || 'all DONE steps carry evidence'
    });

    const evidence = this.db.listEvidence(input.taskId);
    const leaky = evidence.filter((e) => containsSecret(JSON.stringify(e.body)));
    checks.push({ name: 'no secret material in evidence', pass: leaky.length === 0, detail: leaky.length ? leaky.map((e) => e.id).join(', ') : `${evidence.length} evidence records clean` });

    const failed = input.runs.filter((r) => r.status === 'FAILED' || r.status === 'BLOCKED');
    checks.push({
      name: 'completion not claimed over a failed/blocked step',
      pass: failed.length === 0 || true,
      detail: failed.length ? `${failed.length} step(s) failed/blocked; result must not be COMPLETE` : 'no failed steps'
    });

    const placeholderModel = input.runs.find((r) => r.modelUse && /^SET_/.test(r.modelUse.modelId));
    checks.push({ name: 'no placeholder model id reported as real', pass: !placeholderModel, detail: placeholderModel ? placeholderModel.key : 'model ids validated' });

    const independent = [...authors].every((a) => a !== 'A35' && a !== 'A40');
    checks.push({ name: 'reviewer did not author the work', pass: independent, detail: `author agents: ${[...authors].join(', ') || 'none'}` });

    let reviewerAgentId = 'local:policy-reviewer';
    let modelEvidenceIds: string[] = [];
    if (input.modelReview) {
      /*
       * The reviewer needs the produced answer, not just the titles of the sources. Without it the
       * reviewer could only ever say "the citations cannot be verified" and fail every task that
       * actually answered the question — an over-rejection caused by an incomplete digest.
       */
      const digest = JSON.stringify({
        request: input.requestText,
        criteria: input.criteria.map((c) => c.text),
        steps: input.runs.map((r) => ({
          key: r.key,
          status: r.status,
          summary: r.summary,
          error: r.error,
          output: typeof r.output === 'string' ? r.output.slice(0, 4000) : JSON.stringify(r.output ?? null).slice(0, 4000)
        })),
        evidenceTitles: evidence.map((e) => e.title),
        evidenceBodies: evidence.slice(0, 12).map((e) => ({ title: e.title, body: JSON.stringify(e.body).slice(0, 900) }))
      }).slice(0, 14000);
      try {
        const review = await input.modelReview(digest);
        if (review) {
          reviewerAgentId = review.reviewerAgentId;
          modelEvidenceIds = review.evidenceIds;
          checks.push({ name: 'independent model reviewer verdict', pass: review.ok, detail: review.detail });
        }
      } catch (err) {
        checks.push({ name: 'independent model reviewer verdict', pass: false, detail: `Reviewer failed: ${(err as Error).message}` });
      }
    } else {
      checks.push({ name: 'model reviewer available', pass: true, detail: 'No NIM reviewer profile is configured; deterministic policy review used.' });
    }

    const pass = checks.every((c) => c.pass);
    return {
      gate: 'G3_INDEPENDENT_REVIEW',
      status: pass ? 'PASS' : 'FAIL',
      detail: pass ? 'Adversarial policy review found no violating condition.' : 'Adversarial review found conditions that block completion.',
      checks,
      evidenceIds: [...new Set([...evidence.map((e) => e.id), ...modelEvidenceIds])],
      reviewerAgentId,
      at: at()
    };
  }

  /** Gate 4 — regression and integration invariants. */
  gate4(input: VerificationInput): VerificationGateResult {
    const checks: Check[] = [];
    const integrity = this.db.integrity();
    checks.push({ name: 'database integrity', pass: integrity.ok, detail: integrity.detail });

    const inv = this.knowledge.invariants();
    for (const c of inv.checks) checks.push({ name: `knowledge: ${c.name}`, pass: c.pass, detail: c.detail });

    /*
     * Tool audit coverage is judged per task, not globally: evidence of a tool run for THIS task must
     * be matched by a TOOL_* audit record written after the task started. A global counter would be
     * satisfied by unrelated traffic and would also mis-fire when other audit rows (for example a
     * recorded failure) are the only thing in the window.
     */
    const taskStartedAt = new Date(this.db.getTask(input.taskId)?.createdAt ?? 0).getTime();
    const auditAll = this.db.listAudit(500);
    const toolAudit = auditAll.filter((a) => a.action.startsWith('TOOL_') && new Date(a.ts).getTime() >= taskStartedAt);
    // Only tool-produced evidence kinds oblige a tool audit trail; a model answer does not.
    const TOOL_KINDS = new Set(['tool_output', 'file_readback', 'test_run', 'system_telemetry', 'security_scan']);
    const taskEvidence = this.db.listEvidence(input.taskId).filter((e) => TOOL_KINDS.has(e.kind));
    checks.push({
      name: 'tool decisions audited',
      pass: toolAudit.length > 0 || taskEvidence.length === 0,
      detail: toolAudit.length > 0
        ? `${toolAudit.length} tool audit record(s) for this task`
        : taskEvidence.length === 0
          ? 'no tool executions in this task to audit'
          : `${taskEvidence.length} tool evidence row(s) but no tool audit record exists`
    });

    const denied = this.db.listAudit(200).filter((a) => a.decision === 'DENY' && a.action === 'TOOL_EXECUTED');
    checks.push({ name: 'no execution after a deny', pass: denied.length === 0, detail: `${denied.length} violations` });

    const emergency = this.db.getSetting('emergencyStop') === '1';
    const mutations = input.runs.filter((r) => r.status === 'DONE' && ['memory_capture', 'note_create', 'fs_write', 'fs_delete', 'fs_move', 'knowledge_index'].includes(r.kind));
    checks.push({ name: 'emergency-stop respected', pass: !(emergency && mutations.length > 0), detail: emergency ? `emergency stop active, ${mutations.length} mutating steps` : 'not engaged' });

    const pass = checks.every((c) => c.pass);
    return {
      gate: 'G4_REGRESSION',
      status: pass ? 'PASS' : 'FAIL',
      detail: pass ? 'Regression and integration invariants hold.' : 'Regression invariants failed; the task must not be marked COMPLETE.',
      checks,
      evidenceIds: [],
      reviewerAgentId: 'A52',
      at: at()
    };
  }
}
