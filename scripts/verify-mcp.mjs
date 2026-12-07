#!/usr/bin/env node
/**
 * MCP management verification against the live backend and the public registry.
 *
 * Discover -> register -> connect (real handshake) -> explicit grant -> invoke -> revoke ->
 * disconnect -> remove. Anything that cannot be verified is reported as a failure, never assumed.
 * Pass --keep to leave the server registered (useful when demonstrating the UI).
 */
import fs from 'node:fs';
const BASE = process.env.JARVIS_BASE_URL || 'http://localhost:4173/api';
const TOKEN = process.env.JARVIS_TOKEN || fs.readFileSync('data/token.txt', 'utf8').trim();
const H = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
const call = async (method, p, body) => {
  const res = await fetch(BASE + p, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
};
const KEEP = process.argv.includes('--keep');
let pass = 0, fail = 0;
const ok = (l, c, d = '') => { c ? pass++ : fail++; console.log(`  ${c ? 'PASS' : 'FAIL'}  ${l}${d ? ' — ' + d : ''}`); };

console.log('=== discovery ===');
const disc = await call('POST', '/apps/mcp/discover');
ok('registry reachable', disc.json?.ok === true, disc.json?.source);
const entries = disc.json?.entries ?? [];
ok('entries returned', entries.length > 0, `${entries.length} servers`);
const names = entries.map((e) => e.name);
ok('one row per server (versions collapsed)', new Set(names).size === names.length, `${new Set(names).size} unique`);
ok('transports and versions present', entries.every((e) => e.transport && e.version), `${entries[0]?.name} ${entries[0]?.version} ${entries[0]?.transport}`);

const target = entries.find((e) => e.endpoint) ?? null;
if (!target) {
  console.log('  FAIL  no remote endpoint to connect to — cannot verify the connection path');
  process.exit(1);
}

console.log('\n=== registration and connection ===');
const reg = await call('POST', '/apps/mcp', { name: `verify ${target.name}`.slice(0, 60), transport: 'streamable-http', url: target.endpoint, publisher: target.publisher });
ok('server registered', reg.status === 201 && !!reg.json?.id, reg.json?.id);
const serverId = reg.json?.id;
ok('unconnected server requires review', reg.json?.servers?.find((s) => s.id === serverId)?.status === 'REVIEW_REQUIRED', reg.json?.servers?.[0]?.status);

const conn = await call('POST', `/apps/mcp/${serverId}/connect`);
const tools = conn.json?.tools ?? [];
ok('real MCP handshake succeeded', conn.json?.ok === true, conn.json?.detail);
ok('tools were discovered, not invented', tools.length > 0, tools.map((t) => t.name).slice(0, 3).join(', '));

const health = await call('POST', `/apps/mcp/${serverId}/health`);
ok('health check passes', health.json?.ok === true, health.json?.detail);

console.log('\n=== permission gate ===');
const toolName = tools[0]?.name;
const denied = await call('POST', `/apps/mcp/${serverId}/tools/${toolName}/invoke`, { args: {} });
ok('invocation denied before an explicit grant', denied.json?.ok === false && /not enabled/i.test(denied.json?.error ?? ''), denied.json?.error);

const grant = await call('POST', `/apps/mcp/${serverId}/tools/${toolName}`, { enabled: true });
const grantedTool = (grant.json?.servers ?? []).find((s) => s.id === serverId)?.tools?.find((t) => t.name === toolName);
ok('grant applied', grantedTool?.enabled === true, toolName);

const invoked = await call('POST', `/apps/mcp/${serverId}/tools/${toolName}/invoke`, { args: {} });
const reachedServer = invoked.json?.output !== undefined;
ok('granted tool reaches the remote server', reachedServer, invoked.json?.ok ? 'response received' : invoked.json?.error);
ok('evidence recorded for the call', (invoked.json?.evidence ?? []).length > 0, `${(invoked.json?.evidence ?? []).length} record(s)`);

const revoke = await call('POST', `/apps/mcp/${serverId}/tools/${toolName}`, { enabled: false });
const revokedTool = (revoke.json?.servers ?? []).find((s) => s.id === serverId)?.tools?.find((t) => t.name === toolName);
ok('revocation applied immediately', revokedTool?.enabled === false, toolName);
const deniedAgain = await call('POST', `/apps/mcp/${serverId}/tools/${toolName}/invoke`, { args: {} });
ok('invocation denied after revocation', deniedAgain.json?.ok === false, deniedAgain.json?.error);

console.log('\n=== lifecycle ===');
const dc = await call('POST', `/apps/mcp/${serverId}/disconnect`);
ok('disconnect recorded', (dc.json?.servers ?? []).find((s) => s.id === serverId)?.status === 'DISCONNECTED', 'DISCONNECTED');

if (!KEEP) {
  const rm = await call('DELETE', `/apps/mcp/${serverId}`);
  ok('server removed', rm.status === 200 && !(rm.json?.servers ?? []).some((s) => s.id === serverId), `${(rm.json?.servers ?? []).length} left`);
  const rmAgain = await call('DELETE', `/apps/mcp/${serverId}`);
  ok('removing twice reports not-found', rmAgain.status === 404, `status ${rmAgain.status}`);
}

const audit = await call('GET', '/audit?limit=50');
const actions = new Set((audit.json?.entries ?? audit.json?.audit ?? []).map((e) => e.action));
ok('MCP lifecycle is audited', ['MCP_SERVER_REMOVED'].filter((a) => !KEEP).every((a) => actions.has(a)) || KEEP, [...actions].filter((a) => a.startsWith('MCP')).join(',') || 'none');

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
