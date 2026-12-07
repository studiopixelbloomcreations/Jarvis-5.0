import path from 'node:path';
import fs from 'node:fs';
import { buildConfig, isTestEnvironment, loadDotEnv, loadOrCreateToken, loadOrCreateVaultKey, type AppConfig } from './config.js';
import { configureLogging } from './logging.js';

export interface Env {
  port: number;
  host: string;
  dataDir: string;
  dbPath: string;
  webDist: string;
  allowedRoots: string[];
  authToken: string;
  authTokenOrigin: 'environment' | 'file';
  vaultKey: Buffer;
  vaultKeyOrigin: 'environment' | 'file';
  isProd: boolean;
  appVersion: string;
  /** Validated configuration for every subsystem (single source of truth). */
  config: AppConfig;
  /** Convenience copy of the .env load result. */
  envFile: AppConfig['envFile'];
}

export { loadDotEnv };

function ensureDir(p: string): string {
  fs.mkdirSync(p, { recursive: true, mode: 0o700 });
  return p;
}

/**
 * Builds the process-wide configuration from the central `.env` file and the
 * real environment. Every module receives this object; no other module reads
 * `process.env` (enforced by `npm run config:check`).
 */
export function loadEnv(overrides: Partial<Env> = {}): Env {
  // Tests supply their own isolated environment; a developer's .env must not leak in.
  const skipFile = isTestEnvironment();
  const config = overrides.config ?? buildConfig({ skipFile });
  const dataDir = ensureDir(overrides.dataDir ?? config.dataDir);
  const allowedRoots = overrides.allowedRoots ?? config.security.allowedRoots;
  allowedRoots.forEach(ensureDir);

  const dbPath = overrides.dbPath ?? (overrides.dataDir ? path.join(dataDir, 'jarvis.sqlite') : config.dbPath);
  // Derived paths follow the effective data directory, so overrides and tests stay coherent.
  config.dataDir = dataDir;
  config.dbPath = dbPath;
  if (!config.backups.dirFromEnv) config.backups.dir = path.join(dataDir, 'backups');
  if (!config.desktop.screenshotDirFromEnv) config.desktop.screenshotDir = path.join(dataDir, 'screenshots');
  const token = overrides.authToken
    ? { token: overrides.authToken, origin: 'environment' as const }
    : loadOrCreateToken(dataDir, config.security.authToken);
  const vault = overrides.vaultKey
    ? { key: overrides.vaultKey, origin: 'environment' as const }
    : loadOrCreateVaultKey(dataDir, config.security.vaultKey);

  configureLogging({ level: skipFile ? 'warn' : config.logLevel, file: skipFile ? null : config.logFile });

  return {
    port: overrides.port ?? config.port,
    host: overrides.host ?? config.host,
    dataDir,
    dbPath,
    webDist: overrides.webDist ?? config.webDist,
    allowedRoots,
    authToken: token.token,
    authTokenOrigin: token.origin,
    vaultKey: vault.key,
    vaultKeyOrigin: vault.origin,
    isProd: config.nodeEnv === 'production',
    appVersion: config.publicConfig.version,
    config,
    envFile: config.envFile
  };
}
