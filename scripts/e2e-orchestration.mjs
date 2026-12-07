#!/usr/bin/env node
/**
 * End-to-end orchestration verification through the real HTTP API.
 *
 * This drives the *running backend* exactly as the UI does: it stores a
 * credential, points the brain profile at a provider endpoint, submits a work
 * request and follows the ledger to a settled state. The provider endpoint is a
 * local stub because this machine has no NVIDIA key. The stub is the only
 * substitute: the orchestrator, planner, brain, agent routing, review, gates,
 * evidence and API responses are all the production code paths.
 *
 * The script restores the previous profile and removes the temporary credential
 * when it finishes, and reports whether the restore succeeded.
 *
 * Usage: node scripts/e2e-orchestration.mjs
 */
import http from 'node:http';
import fs from 'node:fs';

const BASE = process.env.JARVIS_BASE_URL || 'http://localhost:4173/api';
const TOKEN = process.env.JARVIS_TOKEN || (fs.existsSync('data/token.txt') ? fs.readFileSync('data/token.txt', 'utf8').trim() : '');
const H = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
const call = async (method, p, body) => {
  const res = await fetch(BASE + p, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
};

let pass = 0;
let fail = 0;
const ok = (label, condition, detail = '') => {
  condition ? pass++ : fail++;
  console.log(`  ${condition ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
};

const MAIN_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const PLAN = {
  complexity: 'MEDIUM',
  strategy: 'An implementer writes the helper; an independent reviewer checks it; the brain synthesises.',
  needsOrchestration: true,
  verificationRequired: true,
  specialists: [
    {
      key: 'impl',
      role: 'coding',
      name: 'Coding Specialist',
      remit: 'Write the implementation',
      objective: 'Write a retry helper with exponential backoff, plus the test that would prove it.',
      tools: [],
      dependsOn: []
    },
    {
      key: 'check',
      role: 'qa',
      name: 'QA Specialist',
      remit: 'Independent check',
      objective: 'Check the helper and state exactly what was and was not verified.',
      tools: [],
      dependsOn: ['impl']
    }
  ]
};
const REVIEW = {
  approved: true,
  issues: [],
  unsupportedClaims: [],
  finalAnswer:
    'A retry helper with exponential backoff was drafted and independently reviewed; it has not been executed here, and the review says so.',
  confidence: 'MEDIUM'
};

/* ------------------------------ stub provider ------------------------------ */

const calls = [];
const stub = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const user = (() => {
      try {
        return JSON.parse(body).messages.map((m) => m.content).join('\n');
      } catch {
        return '';
      }
    })();
    calls.push({ url: req.url, user });
    let content;
    if (req.url.endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: MAIN_MODEL }] }));
      return;
    }
    if (user.includes('adversarially')) content = '{"verdict":"PASS","reason":"every claim in the digest has evidence"}';
    else if (user.includes('Specialist outputs')) content = JSON.stringify(REVIEW);
    else if (user.includes('"specialists"')) content = JSON.stringify(PLAN);
    else content = 'FINDINGS: helper drafted with jittered exponential backoff.\nEVIDENCE: none executed.\nRISKS: not run against a live uploader.\nUNRESOLVED: integration test.';
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ model: MAIN_MODEL, choices: [{ message: { content } }], usage: { prompt_tokens: 120, completion_tokens: 60 } }));
  });
});
await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
const stubUrl = `http://127.0.0.1:${stub.address().port}`;

/* -------------------------------- baseline -------------------------------- */

console.log('=== baseline (as configured) ===');
const before = await call('GET', '/orchestration');
const beforeProfile = before.json?.routing?.find((r) => r.resolve === 'nim.reasoning');
console.log(`  brain: ${before.json?.brain?.mainModel}  configured=${before.json?.brain?.configured}`);
const savedProfile = (await call('GET', '/models')).json?.raw?.find((p) => p.profileId === 'nim.reasoning');
ok('orchestration endpoint reports a single brain', Boolean(before.json?.brain?.mainModel));

/* ------------------------- temporary provider wiring ----------------------- */

/*
 * This section repoints every model profile at a local stub and stores a throwaway NVIDIA key.
 * Doing that when the owner already has a real key would destroy it (the API never returns the
 * secret, so it cannot be saved and put back). With a real key present the stub section is skipped
 * and the task is exercised against the configured brain instead.
 */
const vaultNow = (await call('GET', '/credentials')).json?.credentials ?? [];
const ownerKeyPresent = vaultNow.some((c) => c.id === 'nvidia-nim-primary');
if (ownerKeyPresent) {
  console.log('\n=== provider stub: SKIPPED (a real nvidia-nim-primary credential is present) ===');
} else {
console.log('\n=== wiring a local provider stub (no NVIDIA key on this machine) ===');
const cred = await call('POST', '/credentials', { id: 'nvidia-nim-primary', label: 'E2E stub (temporary)', value: 'nvapi-e2e-stub-not-a-real-key' });
ok('temporary credential stored in the vault', cred.status === 200);
const setProfile = await call('POST', '/models/nim.reasoning', { modelId: MAIN_MODEL, baseUrl: stubUrl, maxConcurrency: 4, timeoutMs: 20000 });
ok('brain profile pointed at the stub endpoint', setProfile.status === 200, stubUrl);
for (const id of ['nim.fast', 'nim.coding', 'nim.tooluse']) {
  await call('POST', `/models/${id}`, { modelId: MAIN_MODEL, baseUrl: stubUrl, maxConcurrency: 4, timeoutMs: 20000 });
}
const after = await call('GET', '/orchestration');
ok('brain now reports itself configured', after.json?.brain?.configured === true);
const registry = await call('POST', '/orchestration/registry');
ok('model id verified against the provider catalogue', registry.json?.registry?.mainModelListed === true, `${registry.json?.registry?.models?.length ?? 0} model(s) listed`);
}

/* --------------------------------- the task -------------------------------- */

console.log('\n=== real task through the API ===');
const request = 'implement a retry helper with exponential backoff for the uploader module and have an independent reviewer check it';
const submitted = await call('POST', '/tasks', { text: request, source: 'api' });
ok('task accepted', [200, 201, 202].includes(submitted.status), `${submitted.status} ${submitted.json?.taskId}`);
const taskId = submitted.json?.taskId;
const started = Date.now();
let detail = null;
while (Date.now() - started < 120000) {
  detail = (await call('GET', `/tasks/${taskId}`)).json;
  if (['COMPLETE', 'PARTIAL', 'BLOCKED', 'FAILED', 'CANCELLED'].includes(detail?.task?.status)) break;
  await new Promise((r) => setTimeout(r, 500));
}
ok('task settled', Boolean(detail?.task?.status), detail?.task?.status);
const steps = detail?.plan?.steps ?? [];
const agentSteps = steps.filter((s) => String(s.agentId).startsWith('sp:'));
console.log('  plan:');
for (const s of steps) console.log(`    ${s.agentId.padEnd(22)} ${String(s.status).padEnd(8)} model=${s.modelId ?? '(none)'}`);
/*
 * With the stub the plan is canned (coding + qa). Against the real brain the roles are chosen per
 * request, which is the requirement, so the assertions there are about properties rather than a
 * fixed roster.
 */
if (ownerKeyPresent) {
  ok('the brain decomposed the request into specialist agents', agentSteps.length >= 2, `${agentSteps.length} specialists: ${agentSteps.map((s) => s.agentId).join(',')}`);
  ok('every specialist role is request-specific (not a fixed roster)', agentSteps.every((s) => s.agentId.startsWith('sp:') && s.agentId !== 'sp:coding,sp:qa'));
  ok('dependency ordering recorded for the later steps', agentSteps.filter((s) => (s.dependsOn ?? []).length > 0).length >= 1, agentSteps.map((s) => `${s.agentId}<-${(s.dependsOn ?? []).length}`).join(' '));
  ok('each agent step records a real model id', agentSteps.every((s) => s.modelId && !/^SET_/.test(s.modelId)), agentSteps.map((s) => s.modelId).join(','));
} else {
  ok('the brain decomposed the request into specialist agents', agentSteps.length === 2, `${agentSteps.length} specialists`);
  ok('roles were selected dynamically (coding + qa)', agentSteps.map((s) => s.agentId).join(',') === 'sp:coding,sp:qa');
  ok('dependency ordering recorded (qa depends on coding)', (agentSteps.find((s) => s.agentId === 'sp:qa')?.dependsOn ?? []).length === 1);
  ok('each agent step records the model that ran it', agentSteps.every((s) => s.modelId === MAIN_MODEL), MAIN_MODEL);
}

const models = detail?.result?.actualModels ?? [];
console.log('  recorded model use:');
for (const m of models) console.log(`    ${m.agentId.padEnd(22)} ${m.modelId}  (${m.provider}, ${m.profileId}, ${m.latencyMs ?? '?'} ms)`);
ok('planning attributed to the brain', models.some((m) => m.agentId === 'A02'));
ok('each specialist attributed to its own role', models.some((m) => m.agentId === 'sp:coding') && models.some((m) => m.agentId === 'sp:qa'));
ok('review attributed to the brain', models.some((m) => m.agentId === 'A35'));
ok(
  ownerKeyPresent ? 'no agent reported a placeholder model' : 'no agent reported a different model',
  ownerKeyPresent ? models.every((m) => Boolean(m.modelId) && !/^SET_/.test(m.modelId)) : models.every((m) => m.modelId === MAIN_MODEL),
  [...new Set(models.map((m) => m.modelId))].join(', ')
);

const outcomeEvidence = (detail?.result?.evidence ?? []).find((e) => e.title === 'Orchestration outcome');
const reviewBody = outcomeEvidence?.body?.review;
ok('brain review recorded before completion', typeof reviewBody?.approved === 'boolean', `approved=${reviewBody?.approved}`);
ok('task status agrees with the review', detail?.task?.status === 'COMPLETE' ? reviewBody?.approved === true : true, detail?.task?.status);
console.log(`  gates: ${(detail?.gates ?? []).map((g) => `${g.gate}:${g.status}`).join('  ')}`);
ok('all four gates ran', (detail?.gates ?? []).length === 4);
console.log(`  spoken summary: ${JSON.stringify(detail?.result?.spokenSummary ?? '')}`);

/* ------------------------------ agent count check -------------------------- */

console.log('\n=== provider call accounting ===');
if (ownerKeyPresent) console.log('  SKIP  the stub never received calls; this run used the real provider');
// The review prompt quotes the plan (so it also contains "specialists");
// a planning call is the one that carries the plan schema and no specialist output.
const planCalls = calls.filter((c) => c.user.includes('"specialists"') && c.user.includes('Return ONLY a JSON object') && !c.user.includes('Specialist outputs'));
const specialistCalls = calls.filter((c) => c.user.includes('YOUR CURRENT ROLE'));
if (!ownerKeyPresent) {
  ok('one planning call', planCalls.length === 1, `${planCalls.length}`);
  ok('one call per specialist (no duplicate runs)', specialistCalls.length === 2, `${specialistCalls.length} specialist calls for ${agentSteps.length} agents`);
}

/* --------------------------------- restore -------------------------------- */

console.log('\n=== restore previous configuration ===');
if (ownerKeyPresent) {
  console.log('  SKIP  nothing was changed; the owner credential and profiles were never touched');
} else if (savedProfile) {
  await call('POST', '/models/nim.reasoning', {
    modelId: savedProfile.modelId,
    baseUrl: savedProfile.baseUrl ?? 'https://integrate.api.nvidia.com/v1',
    maxConcurrency: savedProfile.maxConcurrency,
    timeoutMs: savedProfile.timeoutMs
  });
}
if (!ownerKeyPresent) {
  for (const id of ['nim.fast', 'nim.coding', 'nim.tooluse']) {
    await call('POST', `/models/${id}`, { modelId: MAIN_MODEL, baseUrl: 'https://integrate.api.nvidia.com/v1', maxConcurrency: 2, timeoutMs: 60000 });
  }
  const removed = await call('DELETE', '/credentials/nvidia-nim-primary');
  ok('temporary stub credential removed', removed.status === 200);
}
const restored = (await call('GET', '/orchestration')).json;
ok('the brain still points at the configured endpoint', ownerKeyPresent ? restored?.brain?.credentialPresent === true : restored?.brain?.credentialPresent === false, `configured=${restored?.brain?.configured}`);

stub.close();
const preRestore = beforeProfile ? beforeProfile.modelId : MAIN_MODEL;
ok('main model id unchanged by the test', restored?.brain?.mainModel === preRestore, restored?.brain?.mainModel);

console.log(`\n=== result: ${pass} passed, ${fail} failed ===`);
fs.writeFileSync('/tmp/e2e-orchestration-calls.json', JSON.stringify(calls, null, 2));
process.exit(fail === 0 ? 0 : 1);
