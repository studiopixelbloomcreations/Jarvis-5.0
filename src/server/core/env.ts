import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

export interface Env {
  port: number;
  host: string;
  dataDir: string;
  dbPath: string;
  webDist: string;
  allowedRoots: string[];
  authToken: string;
  vaultKey: Buffer;
  isProd: boolean;
  appVersion: string;
  /** Which .env file was read (if any) and the keys it supplied. Names only, never values. */
  envFile?: { path: string; applied: string[]; ignored: string[] };
}

/**
 * Minimal, dependency-free `.env` loader.
 *
 * Real environment variables always win, so an exported value can never be
 * silently overridden by a file. Values are never logged, echoed or returned —
 * only the key names are reported back.
 */
export function loadDotEnv(file = process.env.JARVIS_ENV_FILE ?? '.env'): { path: string; applied: string[]; ignored: string[] } {
  const result: { path: string; applied: string[]; ignored: string[] } = { path: '', applied: [], ignored: [] };
  if (!file || file === 'off' || file === 'none') return result;
  const full = path.resolve(file);
  result.path = full;
  if (!fs.existsSync(full)) return result;
  const text = fs.readFileSync(full, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1] as string;
    let value = (m[2] ?? '').trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      const hash = value.indexOf(' #');
      if (hash >= 0) value = value.slice(0, hash).trim();
    }
    if (!value) continue;
    if (process.env[key] !== undefined) {
      result.ignored.push(key);
      continue;
    }
    process.env[key] = value;
    result.applied.push(key);
  }
  return result;
}

function ensureDir(p: string): string {
  fs.mkdirSync(p, { recursive: true, mode: 0o700 });
  return p;
}

function loadOrCreateToken(dataDir: string): string {
  const fromEnv = process.env.JARVIS_AUTH_TOKEN?.trim();
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  const tokenPath = path.join(dataDir, 'token.txt');
  if (fs.existsSync(tokenPath)) {
    const existing = fs.readFileSync(tokenPath, 'utf8').trim();
    if (existing.length >= 16) return existing;
  }
  const token = crypto.randomBytes(32).toString('base64url');
  fs.writeFileSync(tokenPath, token + '\n', { mode: 0o600 });
  return token;
}

/**
 * Vault key. In production the owner supplies JARVIS_VAULT_KEY (32+ bytes).
 * Otherwise a random key file is created with 0600 permissions inside the data dir.
 * This is documented in docs/SECURITY.md — it is file-permission protected, not
 * OS-keychain backed, because the runtime is browser-only (no Electron safeStorage).
 */
function loadOrCreateVaultKey(dataDir: string): Buffer {
  const fromEnv = process.env.JARVIS_VAULT_KEY?.trim();
  if (fromEnv && fromEnv.length >= 32) return crypto.createHash('sha256').update(fromEnv).digest();
  const keyPath = path.join(dataDir, 'vault.key');
  if (fs.existsSync(keyPath)) {
    const raw = fs.readFileSync(keyPath, 'utf8').trim();
    if (/^[0-9a-f]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyPath, key.toString('hex') + '\n', { mode: 0o600 });
  return key;
}

export function loadEnv(overrides: Partial<Env> = {}): Env {
  // Tests supply their own environment; a developer's .env must not leak into them.
  const envFile = process.env.VITEST ? { path: '.env', applied: [], ignored: [] } : loadDotEnv();
  const dataDir = ensureDir(path.resolve(overrides.dataDir ?? process.env.JARVIS_DATA_DIR ?? './data'));
  const allowedRootsRaw = process.env.JARVIS_ALLOWED_ROOTS ?? path.join(dataDir, 'workspace');
  const allowedRoots = allowedRootsRaw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => path.resolve(p));
  allowedRoots.forEach(ensureDir);

  const env: Env = {
    port: Number(overrides.port ?? process.env.JARVIS_PORT ?? 4173),
    host: process.env.JARVIS_HOST ?? '0.0.0.0',
    dataDir,
    dbPath: path.join(dataDir, 'jarvis.sqlite'),
    webDist: path.resolve(overrides.webDist ?? './dist/web'),
    allowedRoots,
    authToken: overrides.authToken ?? loadOrCreateToken(dataDir),
    vaultKey: overrides.vaultKey ?? loadOrCreateVaultKey(dataDir),
    isProd: (process.env.NODE_ENV ?? 'production') === 'production',
    appVersion: '5.0.0',
    envFile
  };
  return env;
}
