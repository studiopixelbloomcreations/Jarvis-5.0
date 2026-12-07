#!/usr/bin/env tsx
/**
 * Configuration diagnostics — `npm run config:check`.
 *
 * Verifies the central configuration end to end and prints a status per item.
 * Secret VALUES are never printed: only a redacted band and the fact that one is
 * present. Exit code 1 means the application is not safe/able to start as configured.
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { ENV_SPECS, buildConfig, ConfigError, type AppConfig, type VarDiagnostic } from '../src/server/core/config.js';
import { loadEnv } from '../src/server/core/env.js';
import { CredentialVault } from '../src/server/core/vault.js';
import { logger } from '../src/server/core/logging.js';

logger.info = () => undefined; // keep the report clean: diagnostics must not log
logger.warn = () => undefined;

type Status = 'CONFIGURED' | 'MISSING' | 'INVALID' | 'OPTIONAL' | 'DEFAULTED' | 'SEALED' | 'CONNECTION VERIFIED' | 'CONNECTION FAILED' | 'PASS' | 'FAIL';

const rows: Array<{ item: string; status: Status; detail: string }> = [];
const add = (item: string, status: Status, detail: string) => rows.push({ item, status, detail });
const hardFailures: string[] = [];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

/* ---------------------------------------------------------------- */
/* 1. environment file                                               */
/* ---------------------------------------------------------------- */
const envFileName = process.env.JARVIS_ENV_FILE ?? '.env';
const envPath = path.resolve(envFileName);
add('.env file', fs.existsSync(envPath) ? 'PASS' : 'MISSING', fs.existsSync(envPath) ? envPath : `not found at ${envPath} (copy .env.example → .env)`);
if (!fs.existsSync(envPath)) hardFailures.push('.env is missing');

/* ---------------------------------------------------------------- */
/* 2. validate the whole inventory                                   */
/* ---------------------------------------------------------------- */
let config: AppConfig | null = null;
let diagnostics: VarDiagnostic[] = [];
try {
  config = buildConfig();
  diagnostics = config.diagnostics;
  add('configuration parses', 'PASS', `${ENV_SPECS.length} declared variables validated`);
} catch (err) {
  if (err instanceof ConfigError) {
    diagnostics = err.problems;
    add('configuration parses', 'FAIL', `${err.problems.length} invalid value(s)`);
    for (const problem of err.problems) hardFailures.push(`${problem.key}: ${problem.detail}`);
  } else {
    add('configuration parses', 'FAIL', (err as Error).message);
    hardFailures.push((err as Error).message);
  }
}

const byStatus = (s: VarDiagnostic['status']) => diagnostics.filter((d) => d.status === s);
add('variables configured', 'CONFIGURED', `${byStatus('CONFIGURED').length} provided by the environment`);
add('variables defaulted', 'DEFAULTED', `${byStatus('DEFAULTED').length} using safe defaults`);
add('variables optional', 'OPTIONAL', `${byStatus('OPTIONAL').length} unset (dependent feature reports CONFIGURATION_REQUIRED)`);
add('variables sealed', 'SEALED', `${byStatus('SEALED').length} secret(s) resolved from the vault/key file instead of the environment`);
add('variables missing', byStatus('MISSING').length ? 'MISSING' : 'PASS', `${byStatus('MISSING').length} required variable(s) missing`);
add('variables invalid', byStatus('INVALID').length ? 'INVALID' : 'PASS', `${byStatus('INVALID').length} invalid value(s)`);
if (byStatus('MISSING').length) hardFailures.push(`${byStatus('MISSING').length} required variable(s) missing`);

/* ---------------------------------------------------------------- */
/* 3. runtime config: paths, DB, vault                               */
/* ---------------------------------------------------------------- */
let env: ReturnType<typeof loadEnv> | null = null;
let vault: CredentialVault | null = null;
if (config) {
  try {
    env = loadEnv();
    vault = new CredentialVault(env);
    add('backend configuration loads', 'PASS', `port ${env.port}, host ${env.host}, mode ${env.isProd ? 'production' : 'development'}`);
    add('owner token source', env.authTokenOrigin === 'environment' ? 'CONFIGURED' : 'SEALED', env.authTokenOrigin === 'environment' ? 'JARVIS_AUTH_TOKEN (16+ chars)' : 'generated/persisted in data/token.txt');
    add('vault key source', env.vaultKeyOrigin === 'environment' ? 'CONFIGURED' : 'SEALED', env.vaultKeyOrigin === 'environment' ? 'JARVIS_VAULT_KEY (32+ chars, SHA-256 → AES-256-GCM)' : 'data/vault.key (0600)');
  } catch (err) {
    add('backend configuration loads', 'FAIL', (err as Error).message);
    hardFailures.push(`backend configuration: ${(err as Error).message}`);
  }
}

if (env) {
  try {
    fs.mkdirSync(env.dataDir, { recursive: true });
    fs.accessSync(env.dataDir, fs.constants.W_OK);
    const stats = fs.statSync(env.dataDir);
    const mode = (stats.mode & 0o777).toString(8);
    add('data directory', 'PASS', `${env.dataDir} (mode ${mode})`);
  } catch (err) {
    add('data directory', 'FAIL', (err as Error).message);
    hardFailures.push('data directory is not writable');
  }

  for (const root_ of env.allowedRoots) {
    const exists = fs.existsSync(root_);
    add(`allowed root ${path.basename(root_)}`, exists ? 'PASS' : 'MISSING', exists ? root_ : `${root_} (created on next start)`);
  }

  try {
    if (fs.existsSync(env.dbPath)) {
      const db = new Database(env.dbPath, { readonly: true });
      const version = (db.prepare('SELECT sqlite_version() AS v').get() as { v: string }).v;
      const integrity = (db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check;
      const tables = (db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table'").get() as { c: number }).c;
      const notes = db.prepare("SELECT COUNT(*) AS c FROM notes").get() as { c: number } | undefined;
      const tasks = db.prepare('SELECT COUNT(*) AS c FROM tasks').get() as { c: number } | undefined;
      db.close();
      add('database', integrity === 'ok' ? 'PASS' : 'FAIL', `SQLite ${version}, ${tables} tables, integrity ${integrity}, ${notes?.c ?? 0} notes, ${tasks?.c ?? 0} tasks`);
      if (integrity !== 'ok') hardFailures.push('database integrity check failed');
    } else {
      add('database', 'OPTIONAL', `${env.dbPath} not created yet (initialised on first start)`);
    }
  } catch (err) {
    add('database', 'FAIL', (err as Error).message);
    hardFailures.push(`database: ${(err as Error).message}`);
  }
}

/* ---------------------------------------------------------------- */
/* 4. AI providers                                                   */
/* ---------------------------------------------------------------- */
async function reachable(url: string, timeoutMs = 3000): Promise<{ ok: boolean; detail: string }> {
  const { hostname, port } = new URL(url);
  const target = port ? Number(port) : 443;
  return new Promise((resolve) => {
    const socket = net.connect({ host: hostname, port: target });
    const done = (ok: boolean, detail: string) => {
      socket.destroy();
      resolve({ ok, detail });
    };
    socket.setTimeout(timeoutMs, () => done(false, `timeout after ${timeoutMs}ms`));
    socket.once('connect', () => done(true, `TCP ${hostname}:${target} reachable`));
    socket.once('error', (e) => done(false, (e as Error).message));
  });
}

if (config && vault) {
  const providerChecks: Array<{ name: string; model: string; credentialRef: string; baseUrl: string }> = [
    { name: 'Gemini Live (voice)', model: config.voice.liveModel, credentialRef: 'google-gemini-primary', baseUrl: config.voice.baseUrl },
    { name: 'NVIDIA NIM (workers)', model: config.nvidia.models.reasoning || config.nvidia.models.fast, credentialRef: 'nvidia-nim-primary', baseUrl: config.nvidia.baseUrl }
  ];
  for (const p of providerChecks) {
    const hasModel = Boolean(p.model) && !/^SET_/.test(p.model);
    const hasCred = vault.has(p.credentialRef) || (p.name.startsWith('Gemini') ? Boolean(config.voice.apiKey) : Boolean(config.nvidia.apiKey));
    add(`${p.name} model id`, hasModel ? 'CONFIGURED' : 'OPTIONAL', hasModel ? p.model : 'not set — feature reports CONFIGURATION_REQUIRED');
    add(`${p.name} credential`, hasCred ? 'CONFIGURED' : 'OPTIONAL', hasCred ? `${p.credentialRef} present (value never displayed)` : `missing (${p.credentialRef})`);
    if (hasCred) {
      const r = await reachable(p.baseUrl);
      add(`${p.name} endpoint`, r.ok ? 'CONNECTION VERIFIED' : 'CONNECTION FAILED', `${p.baseUrl} — ${r.detail}`);
      if (!r.ok) hardFailures.push(`${p.name} endpoint unreachable`);
    } else {
      add(`${p.name} endpoint`, 'OPTIONAL', 'not contacted (no credential)');
    }
  }
  add('voice name', 'CONFIGURED', `"${config.voice.name}" (a voice name, never a model id)`);
  add('web search provider', config.search.provider === 'none' ? 'OPTIONAL' : 'CONFIGURED', config.search.provider === 'none' ? 'disabled — research steps report CREDENTIAL_MISSING' : config.search.provider);
}

/* ---------------------------------------------------------------- */
/* 5. MCP structure                                                  */
/* ---------------------------------------------------------------- */
if (config) {
  try {
    const u = new URL(config.mcp.registryUrl);
    add('MCP registry URL', u.protocol === 'https:' ? 'PASS' : 'INVALID', config.mcp.registryUrl);
  } catch {
    add('MCP registry URL', 'INVALID', 'not a valid URL');
    hardFailures.push('MCP registry URL invalid');
  }
  if (env && fs.existsSync(env.dbPath)) {
    const db = new Database(env.dbPath, { readonly: true });
    const servers = db.prepare('SELECT id, transport, status FROM mcp_servers').all() as Array<{ id: string; transport: string; status: string }>;
    const grants = (db.prepare('SELECT COUNT(*) AS c FROM mcp_tool_grants').get() as { c: number }).c;
    db.close();
    const bad = servers.filter((s) => !['stdio', 'streamable-http', 'http'].includes(s.transport));
    add('MCP servers', bad.length ? 'INVALID' : 'PASS', `${servers.length} registered, ${grants} tool grant(s)${bad.length ? `, ${bad.length} with unknown transport` : ''}`);
    if (bad.length) hardFailures.push('MCP server transport invalid');
  }
}

/* ---------------------------------------------------------------- */
/* 6. security: no secret in the browser bundle, no stray env reads   */
/* ---------------------------------------------------------------- */
{
  const secretValues: string[] = [];
  for (const spec of ENV_SPECS.filter((s) => s.secret)) {
    const v = (process.env[spec.key] ?? '').trim();
    if (v.length >= 8) secretValues.push(v);
  }
  if (vault) {
    for (const entry of vault.list()) {
      const value = vault.resolve(entry.id);
      if (value && value.length >= 8) secretValues.push(value);
    }
  }
  const assetDir = path.join(root, 'dist', 'web', 'assets');
  const assets = fs.existsSync(assetDir) ? fs.readdirSync(assetDir).filter((f) => f.endsWith('.js')) : [];
  if (assets.length === 0) {
    add('browser bundle secret scan', 'OPTIONAL', 'dist/web not built yet');
  } else {
    let leaked = 0;
    for (const file of assets) {
      const text = fs.readFileSync(path.join(assetDir, file), 'utf8');
      for (const secret of secretValues) if (text.includes(secret)) leaked += 1;
    }
    add('browser bundle secret scan', leaked === 0 ? 'PASS' : 'FAIL', leaked === 0 ? `${assets.length} asset(s) scanned, ${secretValues.length} secret(s) checked, none present` : `${leaked} secret(s) found in the bundle`);
    if (leaked > 0) hardFailures.push('secret present in browser bundle');
  }

  const walk = (dir: string): string[] =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const sourceFiles = walk(path.join(root, 'src')).filter((f) => /\.(ts|tsx)$/.test(f));
  const allowed = ['core/config.ts'];
  const stray = sourceFiles.filter((f) => {
    const rel = path.relative(root, f).split(path.sep).join('/');
    const code = fs
      .readFileSync(f, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .filter((line) => !line.trim().startsWith('//') && !line.trim().startsWith('*'))
      .join('\n');
    return code.includes('process.env.') && !allowed.some((a) => rel.endsWith(a));
  });
  add('single configuration source', stray.length === 0 ? 'PASS' : 'FAIL', stray.length === 0 ? 'every process.env read lives in core/config.ts' : `${stray.length} file(s) still read process.env: ${stray.map((f) => path.relative(root, f)).join(', ')}`);
  if (stray.length > 0) hardFailures.push('conflicting configuration sources');

  const competitors = ['.env.local', '.env.production', '.env.development', 'config.json', 'config.env'].filter((f) => fs.existsSync(path.join(root, f)));
  add('competing config files', competitors.length === 0 ? 'PASS' : 'INVALID', competitors.length === 0 ? 'none present' : `remove/merge: ${competitors.join(', ')}`);
  if (competitors.length > 0) hardFailures.push('competing configuration files present');

  const ignored = config?.envFile.ignored ?? [];
  add('precedence', 'PASS', ignored.length === 0 ? 'no variables shadowed by the shell' : `${ignored.length} shell value(s) override .env: ${ignored.join(', ')}`);
}

/* ---------------------------------------------------------------- */
/* Report                                                            */
/* ---------------------------------------------------------------- */
const width = Math.max(...rows.map((r) => r.item.length), 30);
console.log('\nJ.A.R.V.I.S. 5.0 — configuration check\n');
for (const row of rows) {
  const label = row.status.padEnd(20);
  console.log(`  ${label}${row.item.padEnd(width + 2)}${row.detail}`);
}
const secrets = diagnostics.filter((d) => d.secret);
if (secrets.length > 0) {
  console.log('\n  secrets (values never shown):');
  for (const s of secrets) console.log(`    ${s.status.padEnd(18)}${s.key.padEnd(28)}${s.display}`);
}
console.log('');
if (hardFailures.length === 0) {
  console.log('RESULT: CONFIGURED — the application can start from this configuration.');
  process.exit(0);
}
console.log('RESULT: ACTION REQUIRED');
for (const problem of hardFailures) console.log(`  - ${problem}`);
process.exit(1);
