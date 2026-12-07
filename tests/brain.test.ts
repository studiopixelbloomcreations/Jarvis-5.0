import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { makeContext, waitForTask, type TestContext } from './helpers.js';

/**
 * These tests exercise the *client* logic of the central-brain orchestration
 * against a local stub NVIDIA endpoint. The stub stands in for the remote
 * provider (no paid key is available in this environment); the product code
 * under test is the real routing, planning, agent execution, review and
 * failure-handling code path.
 */

const MAIN_MODEL = 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning';
const PLAN = {
  complexity: 'MEDIUM',
  strategy: 'Split the work between an implementer and an independent checker.',
  needsOrchestration: true,
  verificationRequired: true,
  specialists: [
    {
      key: 'impl',
      role: 'coding',
      name: 'Coding Specialist',
      remit: 'Write the implementation',
      objective: 'Write a retry helper for the uploader with exponential backoff.',
      tools: [],
      dependsOn: []
    },
    {
      key: 'check',
      role: 'qa',
      name: 'QA Specialist',
      remit: 'Check the implementation',
      objective: 'Check the retry helper for correctness and state what was not tested.',
      tools: [],
      dependsOn: ['impl']
    }
  ]
};
const REVIEW = {
  approved: true,
  issues: [],
  unsupportedClaims: [],
  finalAnswer: 'A retry helper was drafted and independently checked; it has not been executed against a real uploader.',
  confidence: 'MEDIUM'
};

type Stub = {
  server: http.Server;
  url: string;
  requests: Array<{ url: string; body: string }>;
  maxInFlight: number;
  inFlight: number;
};

function startStub(handler: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void): Promise<Stub> {
  const state = { inFlight: 0, maxInFlight: 0 } as { inFlight: number; maxInFlight: number };
  const requests: Stub['requests'] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      requests.push({ url: req.url ?? '', body });
      state.inFlight += 1;
      state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
      const done = (): void => {
        state.inFlight -= 1;
      };
      res.on('finish', done);
      res.on('close', done);
      handler(req, res, body);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        server,
        url: `http://127.0.0.1:${port}`,
        requests,
        get maxInFlight() {
          return state.maxInFlight;
        },
        get inFlight() {
          return state.inFlight;
        }
      } as Stub);
    });
  });
}

const json = (res: http.ServerResponse, code: number, payload: unknown): void => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
};

const completion = (content: string, model = MAIN_MODEL) => ({
  model,
  choices: [{ message: { content } }],
  usage: { prompt_tokens: 100, completion_tokens: 40 }
});

let ctx: TestContext;
let stub: Stub | null = null;

beforeAll(() => {
  ctx = makeContext();
});

afterEach(async () => {
  ctx.services.models.resetBreakers();
  ctx.services.db.setSetting('nim.mainModel', MAIN_MODEL);
  if (stub) {
    await new Promise<void>((resolve) => stub!.server.close(() => resolve()));
    stub = null;
  }
});

afterAll(() => {
  ctx.dispose();
});

function configureBrain(baseUrl: string, patch: { modelId?: string; maxConcurrency?: number } = {}): void {
  ctx.services.db.updateModelProfile('nim.reasoning', {
    modelId: patch.modelId ?? MAIN_MODEL,
    baseUrl,
    maxConcurrency: patch.maxConcurrency ?? 4,
    timeoutMs: 15000
  });
  ctx.services.db.setSetting('nim.mainModel', patch.modelId ?? MAIN_MODEL);
  ctx.services.vault.set('nvidia-nim-primary', 'NVIDIA NIM', 'nvapi-test-secret-value');
}

describe('BRAIN — configuration, registry and honest unavailability', () => {
  it('reports the brain as unconfigured when the credential is missing, and never invents a run', () => {
    const status = ctx.services.brain.status();
    if (!status.credentialPresent) {
      expect(status.configured).toBe(false);
      expect(status.detail).toMatch(/credential|model id/i);
      expect(status.requiredAction).toBeTruthy();
    }
    // Regardless of vault state, the main model is reported exactly as configured.
    expect(status.mainModel).toBe(ctx.services.db.getSetting('nim.mainModel'));
  });

  it('verifies the main model against the account catalogue instead of assuming it', async () => {
    stub = await startStub((_req, res) => json(res, 200, { data: [{ id: MAIN_MODEL }, { id: 'meta/llama-3.3-70b-instruct' }] }));
    configureBrain(stub.url);
    const ok = await ctx.services.brain.refreshRegistry(true);
    expect(ok.ok).toBe(true);
    expect(ok.mainModelListed).toBe(true);
    expect(ok.models).toContain(MAIN_MODEL);

    stub.requests.length = 0;
    stub.server.close();
    stub = await startStub((_req, res) => json(res, 200, { data: [{ id: 'meta/llama-3.3-70b-instruct' }] }));
    configureBrain(stub.url);
    const missing = await ctx.services.brain.refreshRegistry(true);
    expect(missing.ok).toBe(true);
    expect(missing.mainModelListed).toBe(false);
    expect(missing.detail).toMatch(/not in the account/i);
    // The brain reports the mismatch; it does not silently adopt the other model.
    expect(ctx.services.brain.mainModel()).toBe(MAIN_MODEL);
  });

  it('blocks an orchestrated task with CONFIGURATION_REQUIRED when no brain is configured', async () => {
    // Remove the credential and put the profile back to a placeholder.
    ctx.services.db.updateModelProfile('nim.reasoning', { modelId: 'SET_VALIDATED_NIM_MODEL_ID', baseUrl: 'https://integrate.api.nvidia.com/v1' });
    ctx.services.db.setSetting('nim.mainModel', 'SET_VALIDATED_NIM_MODEL_ID');
    const { taskId } = ctx.services.orchestrator.submit({ text: 'implement a retry helper for the uploader module', source: 'api' });
    const result = await waitForTask(ctx, taskId, 15000);
    expect(result).not.toBeNull();
    expect(['BLOCKED', 'FAILED', 'PARTIAL']).toContain(result!.status);
    expect(result!.blockers.length).toBeGreaterThan(0);
    expect(result!.blockers[0]!.message).toMatch(/brain|credential|model/i);
    expect(result!.actualModels).toHaveLength(0);
    expect(JSON.stringify(result)).not.toMatch(/written|implemented|completed successfully/i);
    ctx.services.db.setSetting('nim.mainModel', MAIN_MODEL);
  });
});

describe('BRAIN — planning, dynamic roles and coordination', () => {
  it('has the brain plan the task, runs the selected specialists and reviews the result', async () => {
    stub = await startStub((_req, res, body) => {
      const parsed = JSON.parse(body) as { messages?: Array<{ content?: string }> };
      const user = parsed.messages?.map((m) => m.content ?? '').join('\n') ?? '';
      if (user.includes('adversarially')) return json(res, 200, completion('{"verdict":"PASS","reason":"each claim carries evidence"}'));
      if (user.includes('Specialist outputs')) return json(res, 200, completion(JSON.stringify(REVIEW)));
      if (user.includes('"specialists"') && user.includes('Return ONLY a JSON object')) return json(res, 200, completion(JSON.stringify(PLAN)));
      if (user.includes('YOUR CURRENT ROLE')) {
        return json(res, 200, completion(`FINDINGS from ${/YOUR CURRENT ROLE — ([^(]+)/.exec(user)?.[1]?.trim()}\nEVIDENCE: none\nRISKS: untested\nUNRESOLVED: integration`));
      }
      return json(res, 400, { error: 'unexpected prompt' });
    });
    configureBrain(stub.url);

    const { taskId } = ctx.services.orchestrator.submit({ text: 'implement a retry helper for the uploader and have it checked', source: 'text' });
    const result = await waitForTask(ctx, taskId, 25000);
    expect(result).not.toBeNull();

    // The plan really came from the model.
    const plan = ctx.services.orchestrator.getPlanFor(taskId).steps;
    const agentSteps = plan.filter((s) => s.agentId.startsWith('sp:'));
    expect(agentSteps.length).toBe(2);
    expect(agentSteps.map((s) => s.agentId)).toEqual(['sp:coding', 'sp:qa']);
    expect(agentSteps.every((s) => s.modelId === MAIN_MODEL)).toBe(true);

    // Each agent's actual model is recorded against the role that ran.
    const roles = result!.actualModels.map((m) => `${m.agentId}@${m.modelId}`);
    expect(roles).toContain(`sp:coding@${MAIN_MODEL}`);
    expect(roles).toContain(`sp:qa@${MAIN_MODEL}`);
    expect(roles.every((r) => r.endsWith(`@${MAIN_MODEL}`))).toBe(true);
    // Planning and review are also attributed to the brain.
    expect(result!.actualModels.some((m) => m.agentId === 'A02')).toBe(true);
    expect(result!.actualModels.some((m) => m.agentId === 'A35')).toBe(true);

    // Evidence exists for the plan, each agent and the review outcome.
    const titles = result!.evidence.map((e) => e.title);
    expect(titles).toContain('Central brain plan');
    expect(titles).toContain('Coding Specialist output');
    expect(titles).toContain('QA Specialist output');
    expect(titles).toContain('Orchestration outcome');

    // A QA step depends on the implementation step (ordering was honoured).
    expect(plan.find((s) => s.agentId === 'sp:qa')?.dependsOn.length).toBe(1);
    expect(result!.blockers).toHaveLength(0);
  });

  it('creates a specialist role for a task the catalogue does not cover', async () => {
    const dynamicPlan = {
      complexity: 'HIGH',
      strategy: 'One invented specialist for a novel domain.',
      needsOrchestration: true,
      verificationRequired: false,
      specialists: [
        {
          key: 'regattas',
          role: 'new',
          name: 'Sailing Regatta Analyst',
          remit: 'Reason about yacht racing handicaps',
          instruction: 'Apply IRC handicap rules and state every assumption.',
          objective: 'Design a handicap review checklist for a coastal regatta.',
          tools: [],
          dependsOn: []
        }
      ]
    };
    stub = await startStub((_req, res, body) => {
      const user = (JSON.parse(body) as { messages?: Array<{ content?: string }> }).messages?.map((m) => m.content ?? '').join('\n') ?? '';
      if (user.includes('adversarially')) return json(res, 200, completion('{"verdict":"PASS","reason":"claims match evidence"}'));
      if (user.includes('Specialist outputs')) return json(res, 200, completion(JSON.stringify({ ...REVIEW, finalAnswer: 'A checklist was designed.', approved: true })));
      if (user.includes('Return ONLY a JSON object') && user.includes('"specialists"')) return json(res, 200, completion(JSON.stringify(dynamicPlan)));
      return json(res, 200, completion('FINDINGS: checklist drafted with stated assumptions.'));
    });
    configureBrain(stub.url);

    const { taskId } = ctx.services.orchestrator.submit({ text: 'design a handicap review checklist for a coastal sailing regatta', source: 'text' });
    const result = await waitForTask(ctx, taskId, 25000);
    const steps = ctx.services.orchestrator.getPlanFor(taskId).steps.filter((s) => s.agentId.startsWith('sp:'));
    expect(steps).toHaveLength(1);
    expect(steps[0]!.agentId).toMatch(/^sp:dyn_/);
    const planEvidence = result!.evidence.find((e) => e.title === 'Central brain plan');
    expect(JSON.stringify(planEvidence?.body)).toMatch(/"roleOrigin":"dynamic"/);
  });

  it('runs specialists in parallel up to the configured ceiling and never more than once each', async () => {
    const parallelPlan = {
      complexity: 'HIGH',
      strategy: 'Three independent specialists.',
      needsOrchestration: true,
      verificationRequired: false,
      specialists: ['research', 'analysis', 'documentation'].map((role) => ({
        key: role,
        role,
        name: `${role} specialist`,
        remit: `Do ${role}`,
        objective: `Produce the ${role} section of the brief.`,
        tools: [],
        dependsOn: []
      }))
    };
    stub = await startStub((_req, res, body) => {
      const user = (JSON.parse(body) as { messages?: Array<{ content?: string }> }).messages?.map((m) => m.content ?? '').join('\n') ?? '';
      if (user.includes('adversarially')) return json(res, 200, completion('{"verdict":"PASS","reason":"sections backed by evidence"}'));
      if (user.includes('Specialist outputs')) return json(res, 200, completion(JSON.stringify(REVIEW)));
      if (user.includes('"specialists"') && user.includes('Return ONLY a JSON object')) return json(res, 200, completion(JSON.stringify(parallelPlan)));
      setTimeout(() => json(res, 200, completion('FINDINGS: section drafted.')), 120);
    });
    configureBrain(stub.url, { maxConcurrency: 4 });

    const { taskId } = ctx.services.orchestrator.submit({ text: 'produce an analysis brief comparing three approaches and document the findings', source: 'api' });
    await waitForTask(ctx, taskId, 25000);
    const calls = stub.requests.length;
    expect(stub.maxInFlight).toBeGreaterThan(1); // genuinely parallel
    expect(stub.maxInFlight).toBeLessThanOrEqual(4); // but bounded
    // plan + 3 specialists + brain review + gate-3 adversarial reviewer = 6 calls,
    // each role executed exactly once.
    expect(calls).toBe(6);
  });
});

describe('BRAIN — failures stay transparent', () => {
  it('reports a provider outage as unavailable instead of answering anyway', async () => {
    stub = await startStub((_req, res) => json(res, 503, { error: 'upstream unavailable' }));
    configureBrain(stub.url);
    const { taskId } = ctx.services.orchestrator.submit({ text: 'implement a rate limiter for the API client', source: 'api' });
    const result = await waitForTask(ctx, taskId, 25000);
    expect(result).not.toBeNull();
    expect(['FAILED', 'BLOCKED', 'PARTIAL']).toContain(result!.status);
    expect(result!.blockers.some((b) => /brain|unavailable|HTTP 503/i.test(b.message + (b.requiredAction ?? '')))).toBe(true);
    expect(result!.actualModels).toHaveLength(0);
  });

  it('records the model that actually ran when the provider ignores the requested id', async () => {
    const other = 'meta/llama-3.3-70b-instruct';
    stub = await startStub((_req, res, body) => {
      const user = (JSON.parse(body) as { messages?: Array<{ content?: string }> }).messages?.map((m) => m.content ?? '').join('\n') ?? '';
      if (user.includes('adversarially')) return json(res, 200, completion('{"verdict":"PASS","reason":"ok"}', other));
      if (user.includes('Specialist outputs')) return json(res, 200, completion(JSON.stringify(REVIEW), other));
      if (user.includes('"specialists"') && user.includes('Return ONLY a JSON object')) return json(res, 200, completion(JSON.stringify({ ...PLAN, specialists: [PLAN.specialists[0]] }), other));
      return json(res, 200, completion('FINDINGS: drafted.', other));
    });
    configureBrain(stub.url);
    const { taskId } = ctx.services.orchestrator.submit({ text: 'implement a retry helper for the uploader module', source: 'api' });
    const result = await waitForTask(ctx, taskId, 25000);
    // The ledger says what ran, and flags the discrepancy rather than hiding it.
    expect(result!.actualModels.every((m) => m.modelId === other)).toBe(true);
    const sub = result!.evidence.find((e) => e.title === 'Coding Specialist output');
    expect(JSON.stringify(sub?.body)).toContain(`"requestedModelId":"${MAIN_MODEL}"`);
    expect(JSON.stringify(sub?.body)).toContain(`"actualModelId":"${other}"`);
    expect(result!.blockers.some((b) => b.code === 'INTERNAL_DEFECT')).toBe(true);
  });

  it('refuses to report completion when the brain rejects the work', async () => {
    stub = await startStub((_req, res, body) => {
      const user = (JSON.parse(body) as { messages?: Array<{ content?: string }> }).messages?.map((m) => m.content ?? '').join('\n') ?? '';
      if (user.includes('adversarially')) return json(res, 200, completion('{"verdict":"PASS","reason":"ok"}'));
      if (user.includes('Specialist outputs')) {
        return json(res, 200, completion(JSON.stringify({ approved: false, issues: ['The helper was never executed.'], unsupportedClaims: ['Claims tests passed.'], finalAnswer: 'Drafted but unverified.', confidence: 'LOW' })));
      }
      if (user.includes('"specialists"') && user.includes('Return ONLY a JSON object')) return json(res, 200, completion(JSON.stringify(PLAN)));
      return json(res, 200, completion('FINDINGS: drafted. Claims tests passed.'));
    });
    configureBrain(stub.url);
    const { taskId } = ctx.services.orchestrator.submit({ text: 'implement a retry helper and confirm the tests pass', source: 'api' });
    const result = await waitForTask(ctx, taskId, 25000);
    expect(result!.status).not.toBe('COMPLETE');
    expect(result!.blockers.some((b) => b.code === 'GATE_FAILED')).toBe(true);
    expect(result!.status).toBe('PARTIAL');
    const outcome = result!.evidence.find((e) => e.title === 'Orchestration outcome');
    expect(JSON.stringify(outcome?.body)).toContain('"approved":false');
  });
});

describe('GATEWAY — streaming and tool calling', () => {
  it('streams deltas from the provider in order', async () => {
    stub = await startStub((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const word of ['Jarvis ', 'is ', 'streaming ', 'correctly.']) {
        res.write(`data: ${JSON.stringify({ model: MAIN_MODEL, choices: [{ delta: { content: word } }] })}\n\n`);
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });
    configureBrain(stub.url);
    const deltas: string[] = [];
    const result = await ctx.services.models.completeStream({ profileId: 'nim.reasoning', system: 's', messages: [{ role: 'user', content: 'go' }] }, (d) => deltas.push(d));
    expect(deltas).toEqual(['Jarvis ', 'is ', 'streaming ', 'correctly.']);
    expect(result.text).toBe('Jarvis is streaming correctly.');
    expect(result.modelId).toBe(MAIN_MODEL);
    expect(result.requestedModelId).toBe(MAIN_MODEL);
  });

  it('returns provider tool calls without executing them', async () => {
    stub = await startStub((_req, res) =>
      json(res, 200, {
        model: MAIN_MODEL,
        choices: [
          {
            message: {
              content: '',
              tool_calls: [{ id: 'call_1', function: { name: 'lookup_note', arguments: '{"id":"note-1"}' } }]
            }
          }
        ]
      })
    );
    configureBrain(stub.url);
    const result = await ctx.services.models.completeWithTools(
      { profileId: 'nim.reasoning', system: 's', messages: [{ role: 'user', content: 'find note 1' }] },
      [{ name: 'lookup_note', description: 'Find a note', parameters: { type: 'object', properties: { id: { type: 'string' } } } }]
    );
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0]!.name).toBe('lookup_note');
    expect(result.toolCalls[0]!.arguments).toBe('{"id":"note-1"}');
  });
});

describe('VOICE — conversation layer configuration', () => {
  it('classifies Live failures precisely instead of blaming the model id', async () => {
    const { classifyLiveFailure } = await import('../src/server/core/voice.js');

    // The field report: the app said "model not available" for a model that was available.
    const auth = classifyLiveFailure('API key not valid. Please pass a valid API key.', 1008);
    expect(auth.state).toBe('AUTHENTICATION_FAILED');
    expect(auth.detail).toContain('API key not valid');

    const quota = classifyLiveFailure('RESOURCE_EXHAUSTED: quota exceeded', 1008);
    expect(quota.state).toBe('QUOTA_LIMITED');

    const missing = classifyLiveFailure('models/gemini-2.5-flash is not found for API version v1beta, or is not supported for bidiGenerateContent');
    expect(missing.state).toBe('UNAVAILABLE');
    expect(missing.stage).toBe('model');

    const network = classifyLiveFailure('getaddrinfo ENOTFOUND generativelanguage.googleapis.com');
    expect(network.state).toBe('UNAVAILABLE');
    expect(network.stage).toBe('endpoint');

    const hangUp = classifyLiveFailure('socket hang up unexpectedly', 1006);
    expect(hangUp.state).toBe('UNAVAILABLE');
    expect(hangUp.stage).toBe('endpoint');

    const other = classifyLiveFailure('session closed unexpectedly by peer', 1011);
    expect(other.state).toBe('DEGRADED');
  });

  it('never substitutes a different Live model, and no longer gates on the generic catalogue', async () => {
    ctx.services.db.updateModelProfile('gemini.live', { modelId: 'gemini-9-imaginary-live' });
    ctx.services.vault.set('google-gemini-primary', 'Google Gemini', 'google-test-key');
    expect(ctx.services.voice.status().liveModelId).toBe('gemini-9-imaginary-live');

    // The gate must be a real handshake; the catalogue may only be advisory. This assertions
    // pins the fix for the defect where 0-of-50 listed Live models blocked a working session.
    const source = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/server/core/voice.ts', import.meta.url), 'utf8'));
    expect(source).toContain('BidiGenerateContent');
    expect(source).toContain('setupComplete');
    expect(source).toContain('advisory only');
    // The catalogue lookup that used to decide the outcome is gone entirely.
    expect(source).not.toContain('verifyLiveModel');
    expect(source).toContain('async probeLive(');
  });

  it('exposes the delegate tool contract the Live session is given', async () => {
    const source = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/server/core/voice.ts', import.meta.url), 'utf8'));
    expect(source).toContain('delegate_to_jarvis');
    expect(source).toContain('this.orchestrator.submit({ text: instruction, source: \'voice\' })');
    expect(source).toContain('Only delegate_to_jarvis may be called');
  });
});
