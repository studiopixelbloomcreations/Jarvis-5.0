#!/usr/bin/env node
/**
 * Central-brain orchestration verification.
 *
 * Two layers, both real:
 *
 *  1. PROVIDER PROBE — uses the NVIDIA key from the environment (or the key the
 *     running server reports as present) to talk to the actual NIM endpoint:
 *     model catalogue, one non-streaming completion, one SSE streaming
 *     completion, and one tool-calling completion. Every response records the
 *     model id the provider says it ran.
 *  2. PIPELINE PROBE — submits a genuine work request through the running
 *     backend and follows it to a settled state, then reports the plan source,
 *     the specialist roles, the model recorded for each agent and whether the
 *     brain approved the result.
 *
 * If no credential is available, every provider-layer check is reported as
 * CONFIGURATION_REQUIRED with the exact variable to set. Nothing is simulated
 * and nothing is reported as passing that did not run.
 *
 * Usage: node scripts/verify-brain.mjs [--task "your request"]
 */
import fs from 'node:fs';

const BASE = process.env.JARVIS_BASE_URL || 'http://localhost:4173/api';
const RAW_BASE = BASE.replace(/\/api$/, '');
let TOKEN = process.env.JARVIS_TOKEN || '';
if (!TOKEN) {
  try {
    TOKEN = fs.readFileSync('data/token.txt', 'utf8').trim();
  } catch {
    TOKEN = '';
  }
}
const H = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
const call = async (method, p, body) => {
  const res = await fetch(BASE + p, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
};

let pass = 0;
let fail = 0;
let blocked = 0;
const ok = (label, condition, detail = '') => {
  if (condition) pass += 1;
  else fail += 1;
  console.log(`  ${condition ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
};
const required = (label, detail) => {
  blocked += 1;
  console.log(`  CONFIGURATION_REQUIRED  ${label}${detail ? ` — ${detail}` : ''}`);
};

/* ---------- 0. configuration as the running server sees it ---------- */

console.log('=== central brain ===');
const status = await call('GET', '/status');
if (status.status !== 200) {
  console.log(`  FAIL  backend not reachable at ${BASE} (HTTP ${status.status}). Start it with "npm run build && node dist/server/src/server/index.js".`);
  process.exit(1);
}
const brain = status.json?.brain ?? {};
const orchestration = (await call('GET', '/orchestration')).json ?? {};
console.log(`  main model        ${brain.mainModel}`);
console.log(`  profile           ${brain.profileId}  (credential ${brain.credentialRef}, present=${brain.credentialPresent})`);
console.log(`  roles in catalogue ${orchestration.roles?.catalogue ?? '?'}`);
console.log(`  specialists/file  ≤${orchestration.settings?.maxSpecialists}  concurrency ${orchestration.settings?.agentConcurrency}  timeout ${orchestration.settings?.agentTimeoutMs} ms`);
console.log(`  review required   ${orchestration.settings?.orchestratorReview}`);
console.log(`  routing           ${(orchestration.routing ?? []).map((r) => `${r.role}→${r.modelId}`).join(' | ')}`);
ok('one brain, one model, all roles', (orchestration.routing ?? []).filter((r) => r.role !== 'voice').every((r) => r.modelId === brain.mainModel));
ok('voice is a separate layer', (orchestration.routing ?? []).find((r) => r.role === 'voice')?.modelId !== brain.mainModel);

/* ---------- 1. provider probe with the real key ---------- */

console.log('\n=== provider probe (real endpoint) ===');
const nimKey = process.env.JARVIS_NIM_API_KEY || process.env.NVIDIA_API_KEY || '';
const nimBase = process.env.JARVIS_NIM_BASE_URL || 'https://integrate.api.nvidia.com/v1';
const model = process.env.JARVIS_NIM_MAIN_MODEL || brain.mainModel;

if (!nimKey) {
  required('NVIDIA credential not present in this shell (JARVIS_NIM_API_KEY)', brain.credentialPresent ? 'the server has it in the vault; re-run with JARVIS_NIM_API_KEY exported to probe the endpoint directly' : 'export JARVIS_NIM_API_KEY=nvapi-… before running this script');
} else {
  const auth = { authorization: `Bearer ${nimKey}`, 'content-type': 'application/json' };
  try {
    const list = await fetch(`${nimBase}/models`, { headers: auth, signal: AbortSignal.timeout(20000) });
    const listJson = await list.json().catch(() => ({}));
    const ids = (listJson.data ?? []).map((m) => m.id);
    ok('model catalogue reachable', list.ok, `HTTP ${list.status}, ${ids.length} models`);
    ok(`main model "${model}" is offered to this key`, ids.includes(model));
  } catch (err) {
    ok('model catalogue reachable', false, err.message);
  }

  try {
    const started = Date.now();
    const res = await fetch(`${nimBase}/chat/completions`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'Answer with the single word: ready.' },
          { role: 'user', content: 'Ping.' }
        ],
        max_tokens: 32,
        temperature: 0,
        reasoning_effort: process.env.JARVIS_NIM_REASONING_EFFORT || 'high'
      }),
      signal: AbortSignal.timeout(120000)
    });
    const body = await res.json().catch(() => ({}));
    ok('non-streaming completion', res.ok, `HTTP ${res.status} in ${Date.now() - started} ms`);
    ok('provider reported the requested model', body.model === model, `requested ${model}, reported ${body.model}`);
    console.log(`  reply: ${JSON.stringify((body.choices?.[0]?.message?.content ?? '').slice(0, 120))}`);
  } catch (err) {
    ok('non-streaming completion', false, err.message);
  }

  try {
    const res = await fetch(`${nimBase}/chat/completions`, {
      method: 'POST',
      headers: { ...auth, accept: 'text/event-stream' },
      body: JSON.stringify({
        model,
        stream: true,
        messages: [{ role: 'user', content: 'Count from one to five, comma separated.' }],
        max_tokens: 64
      }),
      signal: AbortSignal.timeout(120000)
    });
    let chunks = 0;
    let text = '';
    if (res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const line of decoder.decode(value, { stream: true }).split('\n')) {
          if (!line.trim().startsWith('data:')) continue;
          const payload = line.trim().slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const chunk = JSON.parse(payload);
            const delta = chunk.choices?.[0]?.delta?.content ?? '';
            if (delta) {
              chunks += 1;
              text += delta;
            }
          } catch {
            /* skip malformed frame */
          }
        }
      }
    }
    ok('streaming completion', res.ok && chunks > 1, `${chunks} deltas, ${text.trim().slice(0, 60)}`);
  } catch (err) {
    ok('streaming completion', false, err.message);
  }

  try {
    const res = await fetch(`${nimBase}/chat/completions`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'What is the weather in Colombo? Use the tool, do not guess.' }],
        max_tokens: 200,
        tools: [
          {
            type: 'function',
            function: {
              name: 'get_weather',
              description: 'Current weather for a city',
              parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] }
            }
          }
        ],
        tool_choice: 'auto'
      }),
      signal: AbortSignal.timeout(120000)
    });
    const body = await res.json().catch(() => ({}));
    const calls = body.choices?.[0]?.message?.tool_calls ?? [];
    ok('tool calling', res.ok && calls.length > 0, calls.length ? `${calls[0].function?.name}(${calls[0].function?.arguments})` : 'no tool call returned (model may have answered directly)');
  } catch (err) {
    ok('tool calling', false, err.message);
  }
}

/* ---------- 2. live pipeline through the backend ---------- */

console.log('\n=== orchestration pipeline (real task through the backend) ===');
const taskIndex = process.argv.indexOf('--task');
const request =
  taskIndex > -1
    ? process.argv[taskIndex + 1]
    : 'implement a retry helper with exponential backoff for the uploader module, and have an independent reviewer check it';

if (!brain.configured) {
  required('orchestrated task', `the server reports the brain as unconfigured: ${brain.detail}`);
  console.log('\n  No task was submitted: without the brain the orchestrator reports BLOCKED and runs nothing. That is the correct behaviour, not a test failure.');
} else {
  const submitted = await call('POST', '/tasks', { text: request, source: 'api' });
  ok('task accepted by the backend', submitted.status === 201 || submitted.status === 200, submitted.json?.taskId);
  const taskId = submitted.json?.taskId;
  const started = Date.now();
  let settled = null;
  while (Date.now() - started < 10 * 60_000) {
    const detail = await call('GET', `/tasks/${taskId}`);
    const statusValue = detail.json?.task?.status;
    if (['COMPLETE', 'PARTIAL', 'BLOCKED', 'FAILED', 'CANCELLED'].includes(statusValue)) {
      settled = detail.json;
      break;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!settled) {
    ok('task settled', false, 'timed out after 10 minutes');
  } else {
    ok('task settled', true, settled.task.status);
    const steps = settled.plan?.steps ?? [];
    const agentSteps = steps.filter((s) => String(s.agentId).startsWith('sp:'));
    ok('brain planned the task (not the deterministic fallback)', agentSteps.length > 0, `${agentSteps.length} specialist step(s)`);
    console.log('  specialists:');
    for (const s of agentSteps) console.log(`    ${s.agentId.padEnd(22)} model=${s.modelId ?? '(none)'}  status=${s.status}`);
    const models = (settled.result?.actualModels ?? []).map((m) => `${m.agentId}→${m.modelId}`);
    ok('each agent run recorded its actual model', models.length >= agentSteps.length, models.join(', ') || 'none recorded');
    ok('every recorded model is the configured brain', (settled.result?.actualModels ?? []).every((m) => m.modelId === brain.mainModel), `${brain.mainModel}`);
    const outcome = (settled.result?.evidence ?? []).find((e) => e.title === 'Orchestration outcome');
    const approved = outcome ? JSON.parse(JSON.stringify(outcome.body)).review?.approved : undefined;
    ok('brain reviewed the work before completion', approved !== undefined, approved === undefined ? 'no review record' : `approved=${approved}`);
    ok('status matches the review', settled.task.status === 'COMPLETE' ? approved === true : true, settled.task.status);
    for (const g of settled.gates ?? []) console.log(`    gate ${g.gate}: ${g.status}`);
    if (settled.result?.blockers?.length) {
      console.log('  blockers reported (this is the honest part):');
      for (const b of settled.result.blockers) console.log(`    ${b.code}: ${b.message}`);
    }
    console.log(`  final text: ${JSON.stringify((settled.result?.spokenSummary ?? '').slice(0, 240))}`);
  }
}

/* ---------- 3. voice layer ---------- */

console.log('\n=== gemini live (conversation layer) ===');
const voice = (await call('GET', '/voice')).json ?? {};
console.log(`  model  ${voice.config?.liveModelId}`);
console.log(`  voice  ${voice.config?.voiceName}   (voice name, never a model id)`);
console.log(`  state  ${voice.voice?.state}`);
if (!voice.config?.credentialPresent) {
  required('live audio session', 'no Google credential in the vault (JARVIS_GEMINI_API_KEY or vault id google-gemini-primary)');
} else {
  const started = await call('POST', '/voice/start');
  ok('live session start accepted', started.json?.ok === true, started.json?.detail ?? started.json?.voice?.detail);
  ok('live model is a Live model id (not a text model)', /live/.test(voice.config?.liveModelId ?? ''), voice.config?.liveModelId);
  await call('POST', '/voice/stop');
}

console.log(`\n=== result: ${pass} passed, ${fail} failed, ${blocked} configuration-required ===`);
process.exit(fail === 0 ? 0 : 1);
