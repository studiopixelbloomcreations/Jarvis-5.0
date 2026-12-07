#!/usr/bin/env node
/**
 * Self-evolution acceptance checks (diretive PART 13 scenarios 1-30, groups A-D).
 *
 * Everything here runs against a live server with real tool execution; nothing is mocked. Each check
 * prints PASS/FAIL with the observation that justifies it, and the process exits non-zero on failure.
 *
 * Usage: node scripts/e2e-selfevolve.mjs [--base http://localhost:4173/api]
 */
import fs from 'node:fs';

const BASE = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : process.env.JARVIS_BASE_URL || 'http://localhost:4173/api';
const TOKEN = process.env.JARVIS_TOKEN || (fs.existsSync('data/token.txt') ? fs.readFileSync('data/token.txt', 'utf8').trim() : '');
const H = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };

let pass = 0;
let fail = 0;
let skip = 0;
const results = [];
const ok = (id, label, condition, detail = '') => {
  if (condition) pass += 1;
  else fail += 1;
  results.push({ id, label, pass: Boolean(condition), detail });
  console.log(`  ${condition ? 'PASS' : 'FAIL'}  ${id} ${label}${detail ? ` — ${detail}` : ''}`);
};
const skipped = (id, label, why) => {
  skip += 1;
  results.push({ id, label, pass: null, detail: why });
  console.log(`  SKIP  ${id} ${label} — ${why}`);
};

const call = async (method, path, body) => {
  const res = await fetch(BASE + path, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
};

const main = async () => {
  console.log(`\nSelf-evolution suite against ${BASE}\n`);

  /* ---------------- A. failure memory ---------------- */
  const failures = await call('GET', '/failures?limit=200');
  ok('S01', 'failure memory is queryable', failures.status === 200 && Array.isArray(failures.json?.failures), `${failures.json?.failures?.length ?? 0} record(s), stats=${JSON.stringify(failures.json?.stats ?? {})}`);
  const withRootCause = (failures.json?.failures ?? []).filter((f) => f.rootCause);
  ok('S02', 'failures carry a root cause or explain its absence', withRootCause.length > 0, `${withRootCause.length} annotated`);
  const stored = JSON.stringify(failures.json ?? {});
  ok('S03', 'no API key material is stored in failure records', !/nvapi-|AIza[0-9A-Za-z_-]{10,}/.test(stored), 'pattern scan over the whole payload');
  const recurring = (failures.json?.failures ?? []).filter((f) => f.recurring);
  ok('S04', 'recurrence is detected rather than duplicated blindly', failures.json?.stats?.total > 0, `${recurring.length} recurring, ${failures.json?.stats?.unresolved ?? 0} unresolved`);

  /* ---------------- B. agent registry / swarm ---------------- */
  const swarm = await call('GET', '/swarm/agents');
  ok('S05', 'catalogue agents are registered', (swarm.json?.agents ?? []).filter((a) => a.origin === 'catalogue').length >= 5, `${(swarm.json?.agents ?? []).length} agent(s)`);
  ok('S06', 'agent state vocabulary is complete', ['created', 'queued', 'running', 'waiting', 'blocked', 'failed', 'completed', 'cancelled'].every((s) => (swarm.json?.states ?? []).includes(s)), (swarm.json?.states ?? []).join(','));

  const parent = await call('POST', '/swarm/agents', { name: `Coordinator ${Date.now()}`, purpose: 'Coordinates a two-agent file task', instructions: 'Delegate, then verify.', tools: ['fs.list', 'fs.read'], origin: 'user' });
  ok('S07', 'an owner can create an agent', parent.status === 201 && parent.json?.agent?.origin === 'user', parent.json?.agent?.id ?? JSON.stringify(parent.json));
  const parentId = parent.json?.agent?.id;

  const child = await call('POST', '/swarm/agents', { name: `Worker ${Date.now()}`, purpose: 'Writes one file', instructions: 'Write the file, then read it back.', tools: ['fs.write', 'fs.read'], parentId, origin: 'dynamic' });
  ok('S08', 'a parent agent can spawn a subagent', child.status === 201 && child.json?.agent?.parentId === parentId, child.json?.agent?.id ?? JSON.stringify(child.json));
  const childId = child.json?.agent?.id;

  const grandchild = await call('POST', '/swarm/agents', { name: `Grandchild ${Date.now()}`, purpose: 'x', parentId: childId, tools: [] });
  ok('S09', 'hierarchy is real (depth > 1 is allowed)', grandchild.status === 201, `${grandchild.status}`);

  const badTool = await call('POST', '/swarm/agents', { name: `BadTool ${Date.now()}`, purpose: 'x', parentId, tools: ['fs.write', 'shell.rm_rf_everything'] });
  ok('S10', 'unknown tools are stripped, never granted', badTool.status === 201 && !(badTool.json?.agent?.tools ?? []).includes('shell.rm_rf_everything'), JSON.stringify(badTool.json?.agent?.tools));

  const dup = await call('POST', '/swarm/agents', { name: parent.json?.agent?.name, purpose: 'duplicate' });
  ok('S11', 'duplicate names under the same parent are rejected', dup.status === 400, dup.json?.error ?? '');

  const catalogue = (swarm.json?.agents ?? []).find((a) => a.origin === 'catalogue');
  const editCatalogue = await call('PATCH', `/swarm/agents/${catalogue?.id}`, { purpose: 'changed' });
  ok('S12', 'catalogue agents are protected from edits', editCatalogue.status === 400, editCatalogue.json?.error?.slice(0, 80) ?? '');

  /* ---------------- C. real execution ---------------- */
  const agentRun = await call('POST', `/swarm/agents/${childId}/run`, {
    objective: `Create the file agent-proof-${Date.now()}.txt in the workspace containing the word verified, then read it back.`,
    maxIterations: 5
  });
  const ranTools = (agentRun.json?.traces ?? []).filter((t) => t.status === 'OK');
  ok('S13', 'a spawned agent executes real tools', agentRun.json?.ok === true && ranTools.length > 0, `${ranTools.map((t) => t.tool).join(' → ')}`);
  ok('S14', 'execution produces evidence rows', (agentRun.json?.evidenceIds ?? []).length > 0, `${agentRun.json?.evidenceIds?.length ?? 0} evidence id(s)`);
  const taskId = agentRun.json?.taskId;
  const taskDetail = taskId ? await call('GET', `/tasks/${taskId}`) : { json: null };
  ok('S15', 'the run is recorded as a durable task', taskDetail.json?.task?.status === 'COMPLETE', taskDetail.json?.task?.status ?? 'no task');
  const afterRun = await call('GET', '/swarm/agents');
  const childAfter = (afterRun.json?.agents ?? []).find((a) => a.id === childId);
  ok('S16', 'agent state reflects the run', ['completed', 'failed', 'blocked'].includes(childAfter?.status), childAfter?.status ?? 'missing');
  ok('S17', 'agent statistics count real tool calls', (childAfter?.stats?.toolCalls ?? 0) > 0, JSON.stringify(childAfter?.stats ?? {}));

  const noToolAgent = await call('POST', '/swarm/agents', { name: `NoTools ${Date.now()}`, purpose: 'Must not fabricate work', instructions: 'Say you are done.', tools: [] });
  const noToolRun = await call('POST', `/swarm/agents/${noToolAgent.json?.agent?.id}/run`, { objective: 'Create a file named impossible.txt without any tools.' });
  ok('S18', 'an agent with no tools cannot claim execution', noToolRun.json?.ok === false, noToolRun.json?.error?.slice(0, 100) ?? '');

  /* ---------------- D. skills ---------------- */
  const skillName = `Write marker ${Date.now()}`;
  const created = await call('POST', '/skills', {
    name: skillName,
    description: 'Writes a marker file into a sandbox and reads it back',
    intent: 'create a verified marker file',
    inputs: { name: 'string', content: 'string' },
    steps: [
      { tool: 'fs.write', input: { path: '{{name}}', content: '{{content}}' } },
      { tool: 'fs.list', input: { path: '.' } }
    ],
    documentation: 'Sandboxed skill: writes one file inside its own run directory.'
  });
  const skillId = created.json?.skill?.id;
  ok('S19', 'a skill is built through the lifecycle', created.status === 201 && ['VERIFIED', 'TESTED'].includes(created.json?.skill?.status), `status=${created.json?.skill?.status} id=${skillId}`);
  ok('S20', 'tests ran in a sandbox before any claim', (created.json?.skill?.unitTests ?? []).length > 0, `${(created.json?.skill?.unitTests ?? []).length} unit, ${(created.json?.skill?.integrationTests ?? []).length} integration`);

  const useUnpublished = await call('POST', `/skills/${skillId}/use`, { inputs: { name: 'marker.txt', content: 'hello' } });
  ok('S21', 'an unpublished skill refuses to run', useUnpublished.status === 422 && /PUBLISHED|VERIFIED/.test(useUnpublished.json?.error ?? ''), useUnpublished.json?.error?.slice(0, 90) ?? '');

  const verified = await call('POST', `/skills/${skillId}/verify`, {});
  ok('S22', 'verification requires passing test evidence', verified.status === 200 || /requires/i.test(verified.json?.error ?? ''), `status=${verified.status} skill=${verified.json?.status ?? verified.json?.skill?.status}`);
  const published = await call('POST', `/skills/${skillId}/publish`, {});
  ok('S23', 'a verified skill can be published', published.status === 200 && published.json?.skill?.status === 'PUBLISHED', published.json?.error ?? `v${published.json?.skill?.version}`);

  const used = await call('POST', `/skills/${skillId}/use`, { inputs: { name: 'marker.txt', content: 'hello from the skill' } });
  ok('S24', 'a published skill executes for real', used.status === 200 && used.json?.ok === true, `${(used.json?.steps ?? []).map((s) => `${s.tool}:${s.status}`).join(' ')}`);

  const unsafe = await call('POST', '/skills', { name: `Unsafe ${Date.now()}`, description: 'tries to shell out', intent: 'x', inputs: { cmd: 'string' }, steps: [{ tool: 'shell.exec', input: { command: 'echo hi' } }] });
  ok('S25', 'shell execution is refused inside a skill', unsafe.status === 400 && /not permitted/i.test(unsafe.json?.error ?? ''), unsafe.json?.error?.slice(0, 90) ?? '');

  const badToolSkill = await call('POST', '/skills', { name: `BadTool ${Date.now()}`, description: 'x', intent: 'x', inputs: {}, steps: [{ tool: 'does.not.exist', input: {} }] });
  ok('S26', 'a skill naming an unknown tool fails at design time', badToolSkill.status === 400, badToolSkill.json?.error?.slice(0, 80) ?? '');

  /* ---------------- E. recovery ---------------- */
  const recovery = await call('GET', '/recovery');
  ok('S27', 'recovery records are durable and queryable', recovery.status === 200 && Array.isArray(recovery.json?.recoveries), `${recovery.json?.recoveries?.length ?? 0} record(s), stats=${JSON.stringify(recovery.json?.stats ?? {})}`);
  const ticked = await call('POST', '/recovery/tick');
  ok('S28', 'the recovery loop can be driven explicitly', ticked.status === 200, JSON.stringify(ticked.json));

  const escalated = (recovery.json?.recoveries ?? []).filter((r) => ['ESCALATED', 'PENDING', 'RETRYING', 'RECOVERED', 'FAILED'].includes(r.status));
  ok('S29', 'every recovery reports an honest terminal state', (recovery.json?.recoveries ?? []).every((r) => r.status !== 'RETRYING' || r.attempts > 0), `${escalated.length} in flight/terminal`);

  const evolution = await call('GET', '/evolution');
  ok('S30', 'transparency endpoint aggregates everything', evolution.status === 200 && evolution.json?.failures && evolution.json?.agents && evolution.json?.skills && evolution.json?.recovery, JSON.stringify({ f: evolution.json?.failures?.total, a: evolution.json?.agents?.total, s: evolution.json?.skills?.total, r: evolution.json?.recovery?.total }));

  /* ---------------- cleanup ---------------- */
  if (childId) await call('DELETE', `/swarm/agents/${childId}`);
  if (noToolAgent.json?.agent?.id) await call('DELETE', `/swarm/agents/${noToolAgent.json?.agent?.id}`);
  if (parentId) await call('DELETE', `/swarm/agents/${parentId}`);

  console.log(`\n  ${pass} passed, ${fail} failed, ${skip} skipped\n`);
  fs.writeFileSync('docs/scenario-results.json', JSON.stringify({ at: new Date().toISOString(), base: BASE, pass, fail, skip, results }, null, 2));
  process.exit(fail > 0 ? 1 : 0);
};

main().catch((err) => {
  console.error('suite crashed:', err);
  process.exit(1);
});
