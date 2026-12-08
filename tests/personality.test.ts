import { describe, expect, it } from 'vitest';
import { makeContext } from './helpers.js';
import { persona, personaCore, FORBIDDEN_PHRASES, PERSONA_VERSION } from '../src/server/core/persona.js';
import { AGENTS } from '../src/server/core/agents.js';
import { liveSystemPrompt } from '../src/server/core/voice.js';
import { executeAgent } from '../src/server/core/agentRuntime.js';

/**
 * PART 5 - personality regression suite.
 *
 * Two things are checked, in this order of importance:
 *   1. Integration: every conversational surface really carries the authoritative persona. The unit
 *      under test is the prompt that reaches the model, captured from the real call sites, not the
 *      persona module in isolation.
 *   2. Character: the persona says the things that make JARVIS JARVIS and forbids the register that
 *      makes assistants sound like a help desk.
 */

const core = personaCore();
// The persona is wrapped for readability; assertions are about meaning, not line breaks.
const flat = core.replace(/\s+/g, ' ');

describe('Personality — one identity across every runtime surface', () => {
  it('is versioned so a running build can be traced to a persona revision', () => {
    expect(PERSONA_VERSION).toMatch(/^jarvis\.persona\/\d+$/);
  });

  it('the central brain sends the persona with its orchestrator contract', async () => {
    const ctx = makeContext();
    try {
      ctx.services.vault.set('nvidia-nim-primary', 'NVIDIA NIM', 'nvapi-persona-test-key');
      let captured = '';
      ctx.services.models.complete = (async (req: { system: string }) => {
        captured = req.system;
        return {
          text: JSON.stringify({ complexity: 'LOW', strategy: 'answer directly', needsOrchestration: false, verificationRequired: false, specialists: [] }),
          modelId: 'nvidia/nemotron-test',
          requestedModelId: 'nvidia/nemotron-test',
          provider: 'NVIDIA_NIM' as const,
          latencyMs: 10,
          tokensIn: 10,
          tokensOut: 10
        };
      }) as typeof ctx.services.models.complete;

      // The planning call happens first; a plan the fake model returns is irrelevant to this check.
      await ctx.services.brain.plan('hello there').catch(() => undefined);
      expect(captured).toContain(core);
      expect(captured).toMatch(/central orchestrator/i);
      // The identity comes first: role text may narrow scope, never precede the character.
      expect(captured.indexOf(core)).toBeLessThan(captured.indexOf('central orchestrator'));
    } finally {
      ctx.dispose();
    }
  });

  it('specialist agents and the conversational coordinator share the same core', () => {
    const coordinator = AGENTS.find((a) => a.agentId === 'A00');
    expect(coordinator).toBeTruthy();
    expect(coordinator!.systemPrompt).toContain(core);
    expect(coordinator!.systemPrompt).toMatch(/SPEAKING ALOUD/);

    const specialist = AGENTS.find((a) => a.agentId === 'A13');
    expect(specialist!.systemPrompt).toContain(core);
    expect(specialist!.systemPrompt).toMatch(/YOUR ROLE IN THIS RUN/);
    expect(specialist!.systemPrompt).toMatch(/Evidence Synthesizer|specialist A13/);
  });

  it('every catalogue agent inherits the persona', () => {
    for (const agent of AGENTS) {
      expect(agent.systemPrompt).toContain(core);
    }
  });

  it('executing agents send the persona plus the tool contract', async () => {
    const ctx = makeContext();
    try {
      ctx.services.db.createTask({ id: 'task_persona', requestText: 'write a file', source: 'text', intent: 'build', risk: 'LOW', criteria: ['file exists'] });
      let captured = '';
      ctx.services.models.complete = (async (req: { system: string }) => {
        captured = req.system;
        return {
          text: JSON.stringify({ thought: 'done', final: 'Nothing needed a tool.' }),
          modelId: 'nvidia/nemotron-test',
          requestedModelId: 'nvidia/nemotron-test',
          provider: 'NVIDIA_NIM' as const,
          latencyMs: 5,
          tokensIn: 5,
          tokensOut: 5
        };
      }) as typeof ctx.services.models.complete;

      await executeAgent(ctx.services, {
        agent: { id: 'sp:test', name: 'Test Specialist', instructions: 'Do the thing.', allowedTools: ['fs.write'], profileId: 'nim.reasoning' },
        taskId: 'task_persona',
        stepId: 'sp_test',
        objective: 'Write the file.',
        maxIterations: 2
      });
      expect(captured).toContain(core);
      expect(captured).toMatch(/CALLING TOOLS/);
      expect(captured).toMatch(/YOUR ROLE IN THIS RUN/);
    } finally {
      ctx.dispose();
    }
  });

  it('Gemini Live is instructed with the persona and the spoken-delivery rules', () => {
    const ctx = makeContext();
    try {
      const prompt = liveSystemPrompt(ctx.services.db);
      expect(prompt).toContain(core);
      expect(prompt).toMatch(/SPEAKING ALOUD/);
      expect(prompt).toMatch(/delegate_to_jarvis/);
    } finally {
      ctx.dispose();
    }
  });

  it('a stale stored prompt cannot replace the persona (the old install bug)', () => {
    const ctx = makeContext();
    try {
      // Exactly the line shipped by earlier versions, still stored in some databases.
      ctx.services.db.setSetting?.(
        'agent.systemPrompt',
        'You are J.A.R.V.I.S. 5.0: concise, capable, politely British, lightly dry. You are the conversation layer only.'
      );
      const prompt = liveSystemPrompt(ctx.services.db);
      expect(prompt).toContain(core);
      expect(prompt).toMatch(/SPEAKING ALOUD/);
    } finally {
      ctx.dispose();
    }
  });

  it('owner preferences extend the persona without displacing it', () => {
    const prompt = persona({ channel: 'voice', extra: 'Call me Bosun. Keep answers under 40 words.' });
    expect(prompt.indexOf(core)).toBe(0);
    expect(prompt).toMatch(/Call me Bosun/);
    expect(prompt).toMatch(/never permit claiming unverified work/);
  });
});

describe('Personality — character invariants', () => {
  it('defines the identity, the philosophy and the operational discipline', () => {
    for (const marker of [
      'personal artificial intelligence assistant',
      'Calm in uncertainty',
      'Confident in competence',
      'Honest about reality',
      'Proactive without being intrusive',
      'UNDERSTAND -> PLAN -> EXECUTE -> MONITOR -> INVESTIGATE -> REPAIR -> VERIFY -> REPORT',
      'ONE INTELLIGENCE',
      'never claim to be human'
    ]) {
      expect(flat).toContain(marker);
    }
  });

  it('forbids the assistant register that makes it sound generic', () => {
    const lower = core.toLowerCase();
    const named = FORBIDDEN_PHRASES.filter((phrase) => lower.includes(phrase));
    // The prompt names the worst offenders explicitly, and always as prohibitions.
    expect(named.length).toBeGreaterThanOrEqual(8);
    expect(lower).toContain("i'd be happy to help");
    expect(lower).toContain('as an ai language model');
    expect(lower).toContain('great question');
    expect(core).toMatch(/Never open with filler/);
    // The full list is exported so real model output can be linted against it.
    expect(FORBIDDEN_PHRASES.length).toBeGreaterThanOrEqual(10);
  });

  it('requires honesty over comfort, in plain words', () => {
    expect(flat).toMatch(/never embellish a result/);
    expect(flat).toMatch(/invent a source/);
    expect(flat).toMatch(/describe work that was not executed/);
    expect(flat).toMatch(/acknowledge it, record it, correct it, verify the correction/);
  });

  it('contains no emoji, no exclamation-mark instructions and no servile register', () => {
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    expect(emoji.test(core)).toBe(false);
    expect(core).not.toMatch(/your humble servant|at your service, master/i);
    // "sir" is permitted once per reply, never as a tic.
    expect(core).toMatch(/at most once in a reply/);
  });

  it('keeps spoken and written delivery distinct without changing character', () => {
    const spoken = persona({ channel: 'voice' });
    const written = persona({ channel: 'text' });
    expect(spoken.startsWith(core)).toBe(true);
    expect(written.startsWith(core)).toBe(true);
    expect(spoken).toMatch(/no markdown/);
    expect(written).not.toMatch(/no markdown/);
  });

  it('stays a reasonable size for a system prompt', () => {
    // Long enough to carry conduct, short enough not to crowd out the task on every call.
    expect(core.length).toBeGreaterThan(1800);
    expect(core.length).toBeLessThan(7000);
  });
});

describe('Personality — routed to the model, not to a tool', () => {
  it('routes greetings and small talk to conversation', async () => {
    const { classify } = await import('../src/server/core/planner.js');
    for (const greeting of ['Morning, how are you doing?', 'Hi JARVIS', 'Good evening', 'hello', 'How are you?', 'who are you?']) {
      expect(classify(greeting).intent).toBe('chat.smalltalk');
    }
  });

  it('still sends an explicit status request to telemetry', async () => {
    const { classify } = await import('../src/server/core/planner.js');
    for (const probe of ['system status', 'give me a status report', 'diagnostics', 'show me the resource usage', 'host status']) {
      expect(classify(probe).intent).toBe('system.telemetry');
    }
  });

  it('a greeting is answered by the model with the persona, not by a template', async () => {
    const ctx = makeContext();
    try {
      let captured = '';
      let userText = '';
      ctx.services.models.complete = (async (req: { system: string; messages: Array<{ content: string }> }) => {
        // The adversarial reviewer and the planner also call the model; only the chat call is asserted.
        // Only the reviewer's own instruction, not the persona (which mentions "verdicts" in passing).
        if (/Review the following evidence digest adversarially/i.test(req.messages.at(-1)!.content)) {
          return {
            text: JSON.stringify({ verdict: 'PASS', reason: 'The reply answers the greeting directly.' }),
            modelId: 'nvidia/nemotron-test',
            requestedModelId: 'nvidia/nemotron-test',
            provider: 'NVIDIA_NIM' as const,
            latencyMs: 5,
            tokensIn: 5,
            tokensOut: 5
          };
        }
        captured = req.system;
        userText = req.messages[0]!.content;
        return {
          text: 'Morning. All systems nominal, and nothing is waiting on you.',
          modelId: 'nvidia/nemotron-test',
          requestedModelId: 'nvidia/nemotron-test',
          provider: 'NVIDIA_NIM' as const,
          latencyMs: 12,
          tokensIn: 20,
          tokensOut: 12
        };
      }) as typeof ctx.services.models.complete;

      const { taskId } = ctx.services.orchestrator.submit({ text: 'Morning, how are you doing?', source: 'text' });
      const { waitForTask } = await import('./helpers.js');
      const result = await waitForTask(ctx, taskId);
      expect(result!.status).toBe('COMPLETE');
      expect(captured).toContain(core);
      expect(userText).toMatch(/how are you doing/);
      expect(result!.spokenSummary).toMatch(/Morning\. All systems nominal/);
      // And it is not a telemetry readout.
      expect(result!.spokenSummary).not.toMatch(/CPU|memory|load average/i);
    } finally {
      ctx.dispose();
    }
  });
});
