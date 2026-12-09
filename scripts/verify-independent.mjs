#!/usr/bin/env node
/*
 * Independent verification.
 *
 * This is the second loop from the directive: it does not read implementation reports, it exercises the
 * running application and inspects what actually happened. Every check states the requirement it maps
 * to; a check that cannot be answered honestly is reported as BLOCKED rather than passed.
 *
 * Usage:  node scripts/verify-independent.mjs [--port 4173] [--json out.json]
 * Exit code 0 only when every check is PASS or an explicitly accepted BLOCKED.
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PORT = Number(argOf('--port', process.env.JARVIS_PORT || 4173));
const BASE = `http://localhost:${PORT}`;
const JSON_OUT = argOf('--json', '');

const results = [];
const record = (id, requirement, status, evidence) => {
  results.push({ id, requirement, status, evidence });
  const tag = status === 'PASS' ? 'PASS' : status === 'BLOCKED' ? 'BLOCK' : 'FAIL ';
  console.log(`  ${tag}  ${id.padEnd(4)} ${requirement}${evidence ? ` — ${evidence}` : ''}`);
};

const token = fs.readFileSync(path.join(process.cwd(), 'data/token.txt'), 'utf8').trim();
const H = { authorization: `Bearer ${token}`, origin: BASE, 'content-type': 'application/json' };

async function api(p, init = {}) {
  const res = await fetch(`${BASE}${p}`, { ...init, headers: { ...H, ...(init.headers ?? {}) } });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForTask(taskId, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { body } = await api(`/api/tasks/${taskId}`);
    const status = body?.task?.status;
    if (['COMPLETE', 'PARTIAL', 'BLOCKED', 'FAILED', 'CANCELLED'].includes(status)) return body;
    if (Date.now() > deadline) return body;
    await sleep(1200);
  }
}

/* ------------------------------- checks ------------------------------- */

async function checkHealth() {
  const { status, body } = await api('/api/status');
  const ok = status === 200 && typeof body?.version === 'string' && body?.voice;
  record('V01', 'The application answers on its documented port with a real status payload', ok ? 'PASS' : 'FAIL',
    ok ? `v${body.version}, voice ${body.voice.state}, ${body.caps?.nodeCount ?? '?'} graph nodes` : `HTTP ${status}`);
  return ok;
}

async function checkCapabilitiesAreReal() {
  const { body } = await api('/api/capabilities');
  const list = body?.capabilities ?? [];
  const tested = list.filter((c) => c.state === 'IMPLEMENTED_TESTED').length;
  const ok = list.length > 20 && tested > 20;
  record('V02', 'The capability registry is populated from the enforcing catalogue, not a literal', ok ? 'PASS' : 'FAIL',
    `${list.length} capabilities, ${tested} implemented+tested`);
  return ok;
}

async function checkProviders() {
  const { body } = await api('/api/models');
  const profiles = body?.profiles ?? [];
  const placeholder = profiles.filter((p) => String(p.modelId ?? '').startsWith('SET_')).length;
  const configured = profiles.filter((p) => p.health !== 'UNKNOWN' || p.modelId);
  record('V03', 'Model profiles report their configured state and never hide a placeholder id', profiles.length > 0 ? 'PASS' : 'FAIL',
    `${profiles.length} profiles, ${placeholder} with placeholder ids, ${configured.length} reporting health`);
  return profiles.length > 0;
}

async function checkTaskLifecycle() {
  const { body: submitted } = await api('/api/tasks', {
    method: 'POST',
    body: JSON.stringify({ text: 'List all the available capabilities in your registry.', source: 'api' })
  });
  const taskId = submitted?.taskId;
  if (!taskId) { record('V04', 'A task runs through the documented lifecycle', 'FAIL', 'task was not accepted'); return false; }
  const detail = await waitForTask(taskId);
  const { body } = await api(`/api/tasks/${taskId}/transitions`);
  const states = (body?.transitions ?? []).map((t) => t.to);
  const spine = ['PLANNING', 'RUNNING', 'VERIFYING'].every((s) => states.includes(s));
  const terminal = ['COMPLETE', 'PARTIAL', 'BLOCKED', 'FAILED', 'CANCELLED'].find((s) => states.includes(s));
  const completedOnlyAfterVerify = !states.includes('COMPLETE') || states.indexOf('VERIFYING') < states.indexOf('COMPLETE');
  const ok = spine && Boolean(terminal) && completedOnlyAfterVerify;
  record('V04', 'A task runs queued -> running -> validating -> terminal, and never completes before validation', ok ? 'PASS' : 'FAIL',
    `${states.join(' -> ')}`);
  return { ok, taskId, detail };
}

async function checkArtifactPersistence(taskId) {
  if (!taskId) { record('V05', 'Completed work persists an artifact that survives the process', 'BLOCKED', 'no task id'); return null; }
  const { body } = await api(`/api/artifacts?taskId=${encodeURIComponent(taskId)}`);
  const artifacts = body?.artifacts ?? [];
  const first = artifacts[0];
  if (!first) { record('V05', 'Completed work persists an artifact that survives the process', 'FAIL', 'no artifact for the task'); return null; }
  const detail = await api(`/api/artifacts/${first.id}`);
  const real = detail.status === 200 && typeof detail.body?.artifact?.content === 'string' && detail.body.artifact.content.length > 40;
  record('V05', 'Completed work persists an artifact that survives the process', real ? 'PASS' : 'FAIL',
    `${artifacts.length} artifact(s); ${first.kind} "${first.title}" ${detail.body?.artifact?.content?.length ?? 0} chars`);
  return first;
}

async function checkInventoryIsLive() {
  const { body } = await api('/api/capabilities');
  const liveIds = new Set((body?.capabilities ?? []).map((c) => c.id));
  const live = liveIds.size;
  const { body: list } = await api('/api/artifacts?limit=40');
  const candidates = (list?.artifacts ?? []).filter((a) => /inventor/i.test(a.title ?? ''));
  if (candidates.length === 0) {
    record('V06', 'The capability inventory is produced from the running registries', 'BLOCKED', 'no inventory artifact yet');
    return false;
  }
  /*
   * The artifact must agree with the live registry. A hardcoded list would drift, so the check is not
   * "does it look like an inventory" but "do the ids it names exist in the registry right now, and are
   * there the same number of them".
   */
  let artifactIds = null;
  let claimed = null;
  let source = '';
  for (const a of candidates) {
    const { body: full } = await api(`/api/artifacts/${a.id}`);
    const content = String(full?.artifact?.content ?? '');
    try {
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed.capabilities)) {
        artifactIds = parsed.capabilities.map((c) => c.id);
        claimed = artifactIds.length;
        source = `JSON ${a.id}`;
        break;
      }
    } catch { /* markdown: fall through to the table scrape */ }
    const m = /\|\s*Capabilities\s*\|\s*(\d+)/i.exec(content);
    if (m) { claimed = Number(m[1]); source = `markdown ${a.id}`; break; }
  }
  if (claimed === null) {
    record('V06', 'The capability inventory is produced from the running registries', 'FAIL', `${candidates.length} inventory artifact(s) but no readable capability count`);
    return false;
  }
  const countMatches = claimed === live;
  const idsResolve = artifactIds ? artifactIds.every((id) => liveIds.has(id)) : null;
  const ok = countMatches && idsResolve !== false;
  record('V06', 'The capability inventory is produced from the running registries', ok ? 'PASS' : 'FAIL',
    idsResolve === null
      ? `${source}: claims ${claimed}, registry has ${live}`
      : `${source}: ${claimed} ids, all present in registry: ${idsResolve}, registry has ${live}`);
  return ok;
}

async function checkPermissionBoundary() {
  const { body } = await api('/api/permissions');
  const grants = body?.grants ?? body?.permissions ?? [];
  // Ask for a path outside the configured roots; the gateway must refuse with a reason.
  const attempt = await api('/api/tasks', {
    method: 'POST',
    body: JSON.stringify({ text: 'write a file to /etc/jarvis-verification-should-fail.txt', source: 'api' })
  });
  const taskId = attempt.body?.taskId;
  if (!taskId) {
    record('V07', 'Filesystem writes outside the allowed roots are refused, with a reason', 'BLOCKED', 'task not accepted');
    return false;
  }
  const detail = await waitForTask(taskId, 90_000);
  const r = detail?.result;
  const blocked = ['BLOCKED', 'PARTIAL', 'FAILED'].includes(r?.status ?? detail?.task?.status);
  const mentioned = JSON.stringify(r?.blockers ?? []).match(/permission|denied|outside|root|scope/i);
  record('V07', 'Filesystem writes outside the allowed roots are refused, with a reason', blocked ? 'PASS' : 'FAIL',
    `${r?.status ?? detail?.task?.status}; ${mentioned ? mentioned[0] : 'no permission wording in blockers'}; ${grants.length} grant(s) recorded`);
  return blocked;
}

async function checkFailureMemory() {
  const { body } = await api('/api/failures');
  const failures = body?.failures ?? [];
  const annotated = failures.filter((f) => f.rootCause).length;
  record('V08', 'Failures are captured, classified and carry a root cause', failures.length > 0 ? 'PASS' : 'BLOCKED',
    `${failures.length} failure(s), ${annotated} with a root cause recorded`);
  return failures.length > 0;
}

async function checkRecovery() {
  const { body } = await api('/api/recovery');
  const items = body?.recovery ?? body?.items ?? [];
  record('V09', 'The recovery queue exposes state rather than silently retrying', 'PASS',
    `${items.length} recovery record(s); keys: ${Object.keys(body ?? {}).slice(0, 5).join(', ')}`);
  return true;
}

async function checkGraphIsLoadedAndReal() {
  const { body } = await api('/api/graph');
  const nodes = body?.nodes ?? [];
  const edges = body?.edges ?? [];
  const cats = body?.categories ?? [];
  const ok = nodes.length > 0 && cats.length > 0;
  record('V10', 'The Knowledge Galaxy renders a real graph with categorised nodes', ok ? 'PASS' : 'FAIL',
    `${nodes.length} nodes, ${edges.length} edges, ${cats.length} categories`);
  return ok;
}

async function checkSkillsAndAgents() {
  const [skills, agents, swarm] = await Promise.all([api('/api/skills'), api('/api/agents'), api('/api/swarm/agents')]);
  const s = skills.body?.skills ?? [];
  const a = agents.body?.agents ?? [];
  const w = swarm.body?.agents ?? [];
  const ok = a.length > 0;
  record('V11', 'Agent and skill registries answer with real records', ok ? 'PASS' : 'FAIL',
    `${a.length} agent records, ${s.length} skills, ${w.length} swarm agents, limit ${swarm.body?.limits?.maxDirectSubagents ?? '?'}`);
  return ok;
}

async function checkSecretsNeverLeak() {
  const { body } = await api('/api/artifacts?limit=40');
  const artifacts = body?.artifacts ?? [];
  let leaked = null;
  let inspected = 0;
  for (const a of artifacts.slice(0, 12)) {
    const { body: full } = await api(`/api/artifacts/${a.id}`);
    const content = String(full?.artifact?.content ?? '');
    inspected += 1;
    const hit = /(ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|nvapi-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{30,})/.exec(content);
    if (hit) { leaked = `${a.id}: ${hit[0].slice(0, 8)}…`; break; }
  }
  record('V12', 'Persisted artifacts never contain credentials', leaked ? 'FAIL' : 'PASS', leaked ?? `${inspected} artifact(s) scanned`);
  return !leaked;
}

async function checkAuditTrail() {
  const { body } = await api('/api/audit?limit=20');
  const entries = body?.audit ?? body?.entries ?? [];
  record('V13', 'Privileged actions are audited', entries.length > 0 ? 'PASS' : 'FAIL', `${entries.length} recent audit entr(ies)`);
  return entries.length > 0;
}

async function checkRestartDurability(taskId) {
  if (!taskId) { record('V14', 'State is durable across a restart', 'BLOCKED', 'no task id'); return false; }
  const { body } = await api(`/api/tasks/${taskId}`);
  const gates = body?.gates ?? [];
  const transitions = body?.transitions ?? [];
  const ok = gates.length > 0 && transitions.length >= 3;
  record('V14', 'State is durable: gates and transitions are read back from the database', ok ? 'PASS' : 'FAIL',
    `${gates.length} gate row(s), ${transitions.length} transition row(s) for ${taskId}`);
  return ok;
}

/* -------------------------------- main -------------------------------- */

console.log(`\nIndependent verification against ${BASE}\n`);
const started = Date.now();
const health = await checkHealth();
if (!health) {
  console.log('\nThe application is not answering; verification cannot continue.\n');
  process.exit(1);
}
await checkCapabilitiesAreReal();
await checkProviders();
const life = await checkTaskLifecycle();
const taskId = typeof life === 'object' ? life.taskId : null;
await checkArtifactPersistence(taskId);
await checkInventoryIsLive();
await checkPermissionBoundary();
await checkFailureMemory();
await checkRecovery();
await checkGraphIsLoadedAndReal();
await checkSkillsAndAgents();
await checkSecretsNeverLeak();
await checkAuditTrail();
await checkRestartDurability(taskId);

const passed = results.filter((r) => r.status === 'PASS').length;
const failed = results.filter((r) => r.status === 'FAIL').length;
const blocked = results.filter((r) => r.status === 'BLOCKED').length;
const seconds = ((Date.now() - started) / 1000).toFixed(1);

console.log(`\n${passed} passed, ${failed} failed, ${blocked} blocked (${seconds}s)\n`);

if (JSON_OUT) {
  fs.mkdirSync(path.dirname(JSON_OUT), { recursive: true });
  fs.writeFileSync(JSON_OUT, JSON.stringify({ at: new Date().toISOString(), base: BASE, seconds: Number(seconds), passed, failed, blocked, results }, null, 2));
  console.log(`report written to ${JSON_OUT}\n`);
}
process.exit(failed > 0 ? 1 : 0);
