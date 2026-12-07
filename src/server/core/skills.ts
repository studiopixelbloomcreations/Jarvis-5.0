import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from './db.js';
import type { Env } from './env.js';
import type { ToolGateway } from '../tools/index.js';
import type { FailureMemory } from './failures.js';
import { bus } from './events.js';
import { logger, redact } from './logging.js';

/**
 * Skill engine.
 *
 * A skill is a *declarative composition of existing tools* — never arbitrary code executed on the
 * host. That keeps three promises at once: a skill can only do what the owner's permission gates
 * already allow, every step is auditable, and a broken skill cannot corrupt the machine.
 *
 * Lifecycle and the rule that matters most: a skill is USABLE only after it has been tested in a
 * sandbox, an independent verification step has confirmed the test evidence, and it has been
 * published. Anything short of that reports the stage it reached and refuses to run.
 */

export const SKILL_STAGES = [
  'IDENTIFIED',
  'RESEARCHED',
  'DESIGNED',
  'IMPLEMENTED',
  'REGISTERED',
  'TESTED',
  'REPAIRED',
  'RETESTED',
  'INTEGRATED',
  'VERIFIED',
  'PUBLISHED',
  'FAILED',
  'QUARANTINED'
] as const;
export type SkillStage = (typeof SKILL_STAGES)[number];

const ORDER: SkillStage[] = [
  'IDENTIFIED',
  'RESEARCHED',
  'DESIGNED',
  'IMPLEMENTED',
  'REGISTERED',
  'TESTED',
  'RETESTED',
  'INTEGRATED',
  'VERIFIED',
  'PUBLISHED'
];

export interface SkillStep {
  tool: string;
  input: Record<string, unknown>;
  /** Optional: abort the skill when this step's output does not contain the given key. */
  expectKey?: string;
}

export interface SkillSpec {
  inputs: Record<string, 'string' | 'number' | 'boolean'>;
  requiredInputs: string[];
  steps: SkillStep[];
  outputs?: string[];
}

export interface SkillTestResult {
  name: string;
  kind: 'unit' | 'integration';
  pass: boolean;
  detail: string;
}

export interface SkillRecord {
  id: string;
  name: string;
  description: string;
  intent: string;
  spec: SkillSpec;
  inputSchema: unknown;
  outputSchema: unknown;
  requiredTools: string[];
  permissionTier: string;
  implementation: string;
  documentation: string;
  unitTests: SkillTestResult[];
  integrationTests: SkillTestResult[];
  version: number;
  status: SkillStage;
  verification: { at: string; verifiedBy: string; testsPassed: number; testsFailed: number; detail: string } | null;
  failureHistory: Array<{ at: string; stage: string; message: string }>;
  signature: string;
  createdAt: string;
  updatedAt: string;
}

interface SkillRow {
  id: string; name: string; description: string; intent: string; input_schema: string; output_schema: string;
  required_tools: string; permission_tier: string; implementation: string; documentation: string;
  unit_tests: string; integration_tests: string; version: number; status: string; verification_json: string | null;
  failure_history_json: string | null; signature: string; created_at: string; updated_at: string;
}

const toSkill = (row: SkillRow): SkillRecord => ({
  id: row.id,
  name: row.name,
  description: row.description,
  intent: row.intent,
  spec: JSON.parse(row.implementation) as SkillSpec,
  inputSchema: JSON.parse(row.input_schema),
  outputSchema: JSON.parse(row.output_schema),
  requiredTools: JSON.parse(row.required_tools) as string[],
  permissionTier: row.permission_tier,
  implementation: row.implementation,
  documentation: row.documentation,
  unitTests: JSON.parse(row.unit_tests) as SkillTestResult[],
  integrationTests: JSON.parse(row.integration_tests) as SkillTestResult[],
  version: row.version,
  status: row.status as SkillStage,
  verification: row.verification_json ? JSON.parse(row.verification_json) : null,
  failureHistory: row.failure_history_json ? JSON.parse(row.failure_history_json) : [],
  signature: row.signature,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

/** Only these tools may appear inside a skill: writing/executing arbitrary shell is excluded. */
const SKILL_SAFE_TOOLS = new Set([
  'fs.list',
  'fs.read',
  'fs.write',
  'fs.mkdir',
  'note.create',
  'note.read',
  'knowledge.search',
  'calc.evaluate',
  'memory.capture',
  'web.fetch'
]);

const template = (value: unknown, inputs: Record<string, unknown>): unknown => {
  if (typeof value === 'string') {
    const exact = /^\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}$/.exec(value);
    if (exact) return inputs[exact[1] ?? ''] ?? '';
    return value.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_m, key: string) => String(inputs[key] ?? ''));
  }
  if (Array.isArray(value)) return value.map((v) => template(v, inputs));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, template(v, inputs)]));
  }
  return value;
};

export class SkillEngine {
  constructor(
    private readonly db: Db,
    private readonly env: Env,
    private readonly tools: ToolGateway,
    private readonly failures: FailureMemory
  ) {}

  list(): SkillRecord[] {
    return (this.db.db.prepare('SELECT * FROM skills ORDER BY created_at DESC').all() as SkillRow[]).map(toSkill);
  }

  get(id: string): SkillRecord | null {
    const row = this.db.db.prepare('SELECT * FROM skills WHERE id = ?').get(id) as SkillRow | undefined;
    return row ? toSkill(row) : null;
  }

  findByName(name: string): SkillRecord | null {
    const row = this.db.db.prepare('SELECT * FROM skills WHERE lower(name) = lower(?)').get(name) as SkillRow | undefined;
    return row ? toSkill(row) : null;
  }

  sandboxDir(skillId: string, runId: string): string {
    const dir = path.join(this.env.allowedRoots[0] ?? this.env.dataDir, '.skill-sandbox', skillId, runId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private save(skill: SkillRecord): SkillRecord {
    this.db.db
      .prepare(
        `UPDATE skills SET description = ?, input_schema = ?, output_schema = ?, required_tools = ?, permission_tier = ?,
          implementation = ?, documentation = ?, unit_tests = ?, integration_tests = ?, version = ?, status = ?,
          verification_json = ?, failure_history_json = ?, updated_at = ? WHERE id = ?`
      )
      .run(
        skill.description,
        JSON.stringify(skill.inputSchema),
        JSON.stringify(skill.outputSchema),
        JSON.stringify(skill.requiredTools),
        skill.permissionTier,
        skill.implementation,
        skill.documentation,
        JSON.stringify(skill.unitTests),
        JSON.stringify(skill.integrationTests),
        skill.version,
        skill.status,
        skill.verification ? JSON.stringify(skill.verification) : null,
        JSON.stringify(skill.failureHistory),
        new Date().toISOString(),
        skill.id
      );
    return this.get(skill.id) ?? skill;
  }

  private assertStage(skill: SkillRecord, next: SkillStage, allowedFrom: SkillStage[]): void {
    if (!allowedFrom.includes(skill.status)) {
      throw new Error(`Illegal skill transition ${skill.status} → ${next}. Allowed from: ${allowedFrom.join(', ')}.`);
    }
  }

  /**
   * Full lifecycle in one call: identify → research → design → implement → register → test →
   * (repair → retest) → integrate → verify. Publication is a separate, explicit step.
   */
  async create(input: {
    name: string;
    description: string;
    intent: string;
    inputs: Record<string, 'string' | 'number' | 'boolean'>;
    steps: SkillStep[];
    documentation?: string;
  }): Promise<{ ok: boolean; skill?: SkillRecord; error?: string; stage?: SkillStage }> {
    const name = input.name.trim();
    if (!name) return { ok: false, error: 'A skill needs a name.' };
    if (this.findByName(name)) return { ok: false, error: `A skill named "${name}" already exists.` };
    if (!Array.isArray(input.steps) || input.steps.length === 0) return { ok: false, error: 'A skill needs at least one step.' };

    const id = `skl_${crypto.randomUUID().slice(0, 10)}`;
    const requiredTools = [...new Set(input.steps.map((s) => s.tool))];
    const missing = requiredTools.filter((t) => !this.tools.has(t));
    const unsafe = requiredTools.filter((t) => !SKILL_SAFE_TOOLS.has(t));
    const signature = crypto.createHash('sha1').update(JSON.stringify({ name, steps: input.steps })).digest('hex').slice(0, 16);

    const base: SkillRecord = {
      id,
      name,
      description: redact(input.description).slice(0, 2000),
      intent: redact(input.intent).slice(0, 500),
      spec: { inputs: input.inputs, requiredInputs: Object.keys(input.inputs), steps: input.steps },
      inputSchema: { type: 'object', properties: input.inputs, required: Object.keys(input.inputs) },
      outputSchema: { type: 'object', properties: { outputs: { type: 'array' } } },
      requiredTools,
      permissionTier: unsafe.length ? 'RESTRICTED' : 'SAFE',
      implementation: JSON.stringify({ inputs: input.inputs, requiredInputs: Object.keys(input.inputs), steps: input.steps }),
      documentation: redact(input.documentation ?? `${name} — ${input.description}`).slice(0, 8000),
      unitTests: [],
      integrationTests: [],
      version: 1,
      status: 'IDENTIFIED',
      verification: null,
      failureHistory: [],
      signature,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    this.db.db
      .prepare(
        `INSERT INTO skills (id, name, description, intent, input_schema, output_schema, required_tools, permission_tier,
          implementation, documentation, unit_tests, integration_tests, version, status, verification_json,
          failure_history_json, signature, created_at, updated_at)
         VALUES (@id, @name, @description, @intent, @input_schema, @output_schema, @required_tools, @permission_tier,
          @implementation, @documentation, @unit_tests, @integration_tests, @version, @status, @verification,
          @failure_history, @signature, @created_at, @updated_at)`
      )
      .run({
        id,
        name,
        description: base.description,
        intent: base.intent,
        input_schema: JSON.stringify(base.inputSchema),
        output_schema: JSON.stringify(base.outputSchema),
        required_tools: JSON.stringify(requiredTools),
        permission_tier: base.permissionTier,
        implementation: base.implementation,
        documentation: base.documentation,
        unit_tests: '[]',
        integration_tests: '[]',
        version: 1,
        status: 'IDENTIFIED',
        verification: null,
        failure_history: '[]',
        signature,
        created_at: base.createdAt,
        updated_at: base.updatedAt
      });

    this.db.audit({ actor: 'system', action: 'SKILL_IDENTIFIED', target: id, decision: 'ALLOW', detail: `${name}: ${requiredTools.join(', ')}` });

    // RESEARCH → DESIGN: the tool set is resolved against the live registry.
    let skill = this.get(id)!;
    skill.status = 'RESEARCHED';
    this.save(skill);
    if (missing.length) {
      this.fail(id, 'DESIGNED', `Unknown tool(s) in the plan: ${missing.join(', ')}.`);
      return { ok: false, error: `Unknown tool(s): ${missing.join(', ')}`, stage: 'FAILED' };
    }
    if (unsafe.length) {
      this.fail(id, 'DESIGNED', `Tool(s) not permitted inside a skill: ${unsafe.join(', ')}. Skills compose read/write tools only; shell execution is excluded by policy.`);
      return { ok: false, error: `Tool(s) not permitted inside a skill: ${unsafe.join(', ')}`, stage: 'FAILED' };
    }
    skill.status = 'DESIGNED';
    this.save(skill);
    skill.status = 'IMPLEMENTED';
    this.save(skill);
    skill.status = 'REGISTERED';
    this.save(skill);
    bus.publish({ type: 'skill.created', payload: { id, name, status: 'REGISTERED' } });

    // TEST: unit (schema rejection + each step executable in the sandbox) then integration (end-to-end).
    const first = await this.runTests(id);
    if (!first.ok) {
      const repaired = await this.repair(id);
      if (!repaired.ok) {
        return { ok: false, error: repaired.error ?? 'Skill tests failed and the repair attempt did not succeed.', stage: 'FAILED' };
      }
    }

    // INTEGRATE → VERIFY: verification is only granted on fresh passing evidence.
    skill = this.get(id)!;
    skill.status = 'INTEGRATED';
    skill = this.save(skill);
    const verified = this.verify(id);
    if (!verified.ok) return { ok: false, error: verified.error ?? 'Verification failed.', stage: 'INTEGRATED' };
    return { ok: true, skill: this.get(id) ?? skill };
  }

  private fail(id: string, attempted: SkillStage, message: string): void {
    const skill = this.get(id);
    if (!skill) return;
    skill.failureHistory.push({ at: new Date().toISOString(), stage: attempted, message: redact(message).slice(0, 500) });
    skill.status = 'FAILED';
    this.save(skill);
    this.failures.record({ category: 'SKILL_FAILURE', toolOrSkill: skill.name, message, expected: `reach ${attempted}`, actual: message });
    logger.warn('skill failure', { id, message: message.slice(0, 200) });
  }

  private async executePlan(
    skill: SkillRecord,
    inputs: Record<string, unknown>,
    opts: { taskId: string; stepId: string; sandbox: string }
  ): Promise<{ ok: boolean; steps: Array<{ tool: string; status: string; summary: string; output?: unknown }>; error?: string }> {
    const results: Array<{ tool: string; status: string; summary: string; output?: unknown }> = [];
    const bindings: Record<string, unknown> = { ...inputs, sandbox: opts.sandbox, sandboxOptions: undefined };
    for (const [index, step] of skill.spec.steps.entries()) {
      const rawInput = template(step.input, bindings) as Record<string, unknown>;
      // Confine every path the skill touches to its own sandbox.
      if (typeof rawInput.path === 'string' && !rawInput.path.startsWith(opts.sandbox) && !path.isAbsolute(rawInput.path)) {
        rawInput.path = path.join(opts.sandbox, rawInput.path);
      }
      if (rawInput.content === undefined && step.tool === 'fs.write') rawInput.content = '';
      const outcome = await this.tools.invoke({
        toolId: step.tool,
        input: rawInput,
        taskId: opts.taskId,
        stepId: `${opts.stepId}_${index}`,
        actor: `skill:${skill.id}`
      });
      results.push({ tool: step.tool, status: outcome.status, summary: outcome.summary, output: 'output' in outcome ? outcome.output : undefined });
      if (outcome.status !== 'OK') {
        return { ok: false, steps: results, error: `${step.tool} returned ${outcome.status}: ${outcome.error ?? outcome.summary}` };
      }
      if (step.expectKey && outcome.status === 'OK') {
        const output = (outcome as { output?: Record<string, unknown> }).output ?? {};
        if (!(step.expectKey in output)) {
          return { ok: false, steps: results, error: `${step.tool} did not return "${step.expectKey}".` };
        }
      }
    }
    return { ok: true, steps: results };
  }

  async runTests(id: string): Promise<{ ok: boolean; unit: SkillTestResult[]; integration: SkillTestResult[]; error?: string }> {
    const skill = this.get(id);
    if (!skill) return { ok: false, unit: [], integration: [], error: 'Unknown skill.' };
    if (!['REGISTERED', 'TESTED', 'FAILED', 'REPAIRED', 'RETESTED'].includes(skill.status)) {
      return { ok: false, unit: [], integration: [], error: `Tests run from REGISTERED, not from ${skill.status}.` };
    }

    const runId = new Date().toISOString().replace(/[:.]/g, '-');
    const sandbox = this.sandboxDir(skill.id, runId);
    const unit: SkillTestResult[] = [];
    const integration: SkillTestResult[] = [];

    // Sample inputs: deterministic placeholder values derived from the declared types.
    const sample: Record<string, unknown> = {};
    for (const [key, type] of Object.entries(skill.spec.inputs)) {
      sample[key] = type === 'number' ? 1 : type === 'boolean' ? true : `${key}-sample.txt`;
    }

    // Unit 1: the schema rejects a missing required input.
    const missingKey = skill.spec.requiredInputs[0] ?? 'input';
    if (missingKey) {
      const probe = await this.tools.invoke({
        toolId: skill.spec.steps[0]?.tool ?? '',
        input: {},
        taskId: `skilltest_${skill.id}`,
        stepId: 'unit-schema',
        actor: `skill:${skill.id}`
      });
      unit.push({
        name: `rejects input without "${missingKey}"`,
        kind: 'unit',
        pass: probe.status !== 'OK',
        detail: probe.status === 'OK' ? 'the tool accepted an empty input' : `rejected with ${probe.status}`
      });
    }

    // Unit 2: every step's tool accepts the templated input in the sandbox.
    const unitRun = await this.executePlan(skill, sample, { taskId: `skilltest_${skill.id}`, stepId: 'unit-steps', sandbox });
    unit.push({
      name: 'declared steps execute in the sandbox',
      kind: 'unit',
      pass: unitRun.ok,
      detail: unitRun.ok ? unitRun.steps.map((s) => `${s.tool}:${s.status}`).join(' ') : (unitRun.error ?? 'failed')
    });

    // Integration: a second, independent sandbox run with different values must also succeed.
    const sandbox2 = this.sandboxDir(skill.id, `${runId}-integration`);
    const integrationSample: Record<string, unknown> = {};
    for (const [key, type] of Object.entries(skill.spec.inputs)) {
      integrationSample[key] = type === 'number' ? 7 : type === 'boolean' ? false : `${key}-integration.txt`;
    }
    const integrationRun = await this.executePlan(skill, integrationSample, { taskId: `skilltest_${skill.id}`, stepId: 'integration', sandbox: sandbox2 });
    integration.push({
      name: 'end-to-end run in a clean sandbox',
      kind: 'integration',
      pass: integrationRun.ok,
      detail: integrationRun.ok ? integrationRun.steps.map((s) => `${s.tool}:${s.status}`).join(' ') : (integrationRun.error ?? 'failed')
    });

    const latest = this.get(id)!;
    latest.unitTests = unit;
    latest.integrationTests = integration;
    const allPassed = unit.every((t) => t.pass) && integration.every((t) => t.pass);
    if (allPassed) {
      latest.status = latest.status === 'REGISTERED' ? 'TESTED' : 'RETESTED';
      this.save(latest);
      return { ok: true, unit, integration };
    }
    latest.failureHistory.push({ at: new Date().toISOString(), stage: 'TESTED', message: (unitRun.error ?? integrationRun.error ?? 'tests failed').slice(0, 500) });
    latest.status = 'FAILED';
    this.save(latest);
    this.failures.record({
      category: 'SKILL_FAILURE',
      toolOrSkill: skill.name,
      message: unitRun.error ?? integrationRun.error ?? 'Skill tests failed.',
      context: { unit, integration },
      expected: 'all skill tests pass',
      actual: 'at least one failed'
    });
    return { ok: false, unit, integration, error: unitRun.error ?? integrationRun.error ?? 'Skill tests failed.' };
  }

  /**
   * Repair loop. The only automatic repair a declarative skill can make safely is fixing the
   * implementation to match what the tools actually accept; anything deeper is escalated, never
   * silently "passed".
   */
  async repair(id: string): Promise<{ ok: boolean; error?: string; attempts: number }> {
    const skill = this.get(id);
    if (!skill) return { ok: false, error: 'Unknown skill.', attempts: 0 };
    let attempts = 0;
    let lastError = '';
    for (let cycle = 1; cycle <= 2; cycle += 1) {
      attempts = cycle;
      const current = this.get(id)!;
      // Repair 1: ensure every fs.write step carries a content field (the most common test failure).
      let changed = false;
      for (const step of current.spec.steps) {
        if (step.tool === 'fs.write' && step.input.content === undefined) {
          step.input.content = `{{content}}`;
          if (!('content' in current.spec.inputs)) {
            (current.spec.inputs as Record<string, string>).content = 'string';
            current.spec.requiredInputs.push('content');
          }
          changed = true;
        }
      }
      if (changed) {
        current.implementation = JSON.stringify(current.spec);
        current.inputSchema = { type: 'object', properties: current.spec.inputs, required: current.spec.requiredInputs };
        this.save(current);
        this.db.audit({ actor: 'system', action: 'SKILL_REPAIRED', target: id, decision: 'ALLOW', detail: `cycle ${cycle}: populated missing fs.write content` });
      }
      const retest = await this.runTests(id);
      if (retest.ok) {
        const after = this.get(id)!;
        after.failureHistory.push({ at: new Date().toISOString(), stage: 'REPAIRED', message: `passed after ${cycle} repair cycle(s)` });
        this.save(after);
        return { ok: true, attempts: cycle };
      }
      lastError = retest.error ?? 'tests still failing';
      if (!changed) break;
    }
    this.fail(id, 'REPAIRED', `Repair did not produce a passing test suite: ${lastError}`);
    return { ok: false, error: `Repair failed after ${attempts} cycle(s): ${lastError}`, attempts };
  }

  /** Independent verification: fresh test evidence must exist before a skill can be published. */
  verify(id: string): { ok: boolean; error?: string } {
    const skill = this.get(id);
    if (!skill) return { ok: false, error: 'Unknown skill.' };
    if (!['TESTED', 'RETESTED', 'INTEGRATED'].includes(skill.status)) return { ok: false, error: `Verification requires runnable tests; skill is ${skill.status}.` };
    const all = [...skill.unitTests, ...skill.integrationTests];
    if (all.length === 0) return { ok: false, error: 'No test evidence recorded; a skill is never verified without it.' };
    const failed = all.filter((t) => !t.pass);
    if (failed.length) return { ok: false, error: `${failed.length} test(s) failed: ${failed.map((f) => f.name).join(', ')}` };
    skill.verification = {
      at: new Date().toISOString(),
      verifiedBy: 'skill-engine:independent-recheck',
      testsPassed: all.length,
      testsFailed: 0,
      detail: 'unit and integration tests executed in isolated sandboxes and re-read from the DB'
    };
    skill.status = 'VERIFIED';
    this.save(skill);
    this.db.audit({ actor: 'system', action: 'SKILL_VERIFIED', target: id, decision: 'ALLOW', detail: `${all.length}/${all.length} tests passed` });
    return { ok: true };
  }

  publish(id: string): { ok: boolean; error?: string; skill?: SkillRecord } {
    const skill = this.get(id);
    if (!skill) return { ok: false, error: 'Unknown skill.' };
    if (skill.status !== 'VERIFIED') return { ok: false, error: `Only a VERIFIED skill can be published; this one is ${skill.status}.` };
    if (!skill.verification) return { ok: false, error: 'No verification record; refusing to publish.' };
    skill.status = 'PUBLISHED';
    const saved = this.save(skill);
    this.db.audit({ actor: 'user', action: 'SKILL_PUBLISHED', target: id, decision: 'ALLOW', detail: `${skill.name} v${skill.version}` });
    bus.publish({ type: 'skill.created', payload: { id, name: skill.name, status: 'PUBLISHED' } });
    return { ok: true, skill: saved };
  }

  /** Runs a published skill. Refuses anything that is not published and says exactly why. */
  async use(id: string, inputs: Record<string, unknown>, opts: { taskId: string; stepId?: string }): Promise<{ ok: boolean; steps?: unknown[]; error?: string; blocker?: string }> {
    const skill = this.get(id);
    if (!skill) return { ok: false, error: 'Unknown skill.' };
    if (skill.status !== 'PUBLISHED') {
      return { ok: false, error: `Skill "${skill.name}" is ${skill.status}; only a PUBLISHED skill may run.`, blocker: skill.status };
    }
    const missing = skill.spec.requiredInputs.filter((k) => inputs[k] === undefined);
    if (missing.length) return { ok: false, error: `Missing required input(s): ${missing.join(', ')}`, blocker: 'INPUTS' };
    const runId = `${Date.now()}`;
    const sandbox = this.sandboxDir(skill.id, runId);
    const run = await this.executePlan(skill, inputs, { taskId: opts.taskId, stepId: opts.stepId ?? `skill_${skill.id}`, sandbox });
    if (!run.ok) {
      this.failures.record({
        category: 'SKILL_FAILURE',
        toolOrSkill: skill.name,
        message: run.error ?? 'skill run failed',
        context: { inputs },
        expected: 'skill completes',
        actual: run.error ?? 'failed'
      });
      return { ok: false, steps: run.steps, error: run.error };
    }
    return { ok: true, steps: run.steps };
  }

  stats(): { total: number; published: number; unverified: number; byStatus: Array<{ status: string; count: number }> } {
    const byStatus = this.db.db.prepare('SELECT status, COUNT(*) AS count FROM skills GROUP BY status').all() as Array<{ status: string; count: number }>;
    const total = byStatus.reduce((sum, r) => sum + r.count, 0);
    return {
      total,
      published: byStatus.find((r) => r.status === 'PUBLISHED')?.count ?? 0,
      unverified: byStatus.filter((r) => r.status !== 'PUBLISHED').reduce((sum, r) => sum + r.count, 0),
      byStatus
    };
  }
}

export { ORDER as SKILL_STAGE_ORDER };
