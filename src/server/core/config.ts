import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

/**
 * Central configuration system.
 *
 * This module is the ONLY place that reads `process.env`. Everything else in the
 * application consumes the validated `AppConfig` produced here, so there is a
 * single authoritative source: the `.env` file at the project root (or the real
 * environment, which always wins over the file).
 *
 * Rules enforced here:
 *  - every variable is declared once, with a type, a group and a consumer;
 *  - invalid values are reported, never silently replaced;
 *  - secrets are never echoed in diagnostics (status only, plus a length band);
 *  - credentials belong in the encrypted vault; env vars are a documented
 *    development bootstrap and are reported as such.
 */

export type VarType = 'string' | 'int' | 'port' | 'bool' | 'path' | 'url' | 'list' | 'enum' | 'csv';

export interface VarSpec {
  key: string;
  group: ConfigGroup;
  type: VarType;
  description: string;
  /** Which module consumes the value. Kept accurate; it is part of the audit. */
  consumer: string;
  secret?: boolean;
  required?: boolean;
  default?: string;
  min?: number;
  max?: number;
  minLength?: number;
  enumValues?: string[];
  example?: string;
}

export type ConfigGroup =
  | 'runtime'
  | 'security'
  | 'database'
  | 'knowledge'
  | 'orchestration'
  | 'voice'
  | 'nvidia'
  | 'search'
  | 'mcp'
  | 'web'
  | 'desktop'
  | 'backup'
  | 'frontend'
  | 'logging';

export type VarStatus =
  | 'CONFIGURED'
  | 'DEFAULTED'
  | 'MISSING'
  | 'INVALID'
  | 'OPTIONAL'
  | 'SEALED';

export interface VarDiagnostic {
  key: string;
  group: ConfigGroup;
  status: VarStatus;
  secret: boolean;
  /** Human explanation. Never contains a secret value. */
  detail: string;
  /** Non-secret rendered value, or a redaction band for secrets. */
  display: string;
}

export class ConfigError extends Error {
  constructor(readonly problems: VarDiagnostic[]) {
    super(`Invalid configuration: ${problems.map((p) => `${p.key} (${p.status})`).join(', ')}`);
  }
}

const ENV_FILE_DEFAULT = '.env';

/* ------------------------------------------------------------------ */
/* Inventory                                                           */
/* ------------------------------------------------------------------ */

export const ENV_SPECS: VarSpec[] = [
  /* runtime */
  { key: 'NODE_ENV', group: 'runtime', type: 'enum', enumValues: ['production', 'development', 'test'], default: 'production', description: 'Runtime mode; development enables verbose logging.', consumer: 'core/env.ts', example: 'production' },
  { key: 'JARVIS_ENV_FILE', group: 'runtime', type: 'path', default: ENV_FILE_DEFAULT, description: 'Configuration file to load. Set to "off" to disable file loading.', consumer: 'core/env.ts', example: '.env' },
  { key: 'JARVIS_HOST', group: 'runtime', type: 'string', default: '0.0.0.0', description: 'Interface the HTTP/WebSocket server binds to.', consumer: 'core/env.ts', example: '0.0.0.0' },
  { key: 'JARVIS_PORT', group: 'runtime', type: 'port', default: '4173', description: 'Single port serving the SPA, REST API and WebSocket.', consumer: 'core/env.ts', min: 1, max: 65535, example: '4173' },
  { key: 'JARVIS_WEB_DIST', group: 'runtime', type: 'path', default: './dist/web', description: 'Built browser bundle served by the backend.', consumer: 'core/env.ts', example: './dist/web' },

  /* security */
  { key: 'JARVIS_AUTH_TOKEN', group: 'security', type: 'string', secret: true, minLength: 16, description: 'Owner token required by the API and WebSocket. Empty = generated into data/token.txt.', consumer: 'core/env.ts', example: '<16+ character token>' },
  { key: 'JARVIS_VAULT_KEY', group: 'security', type: 'string', secret: true, minLength: 32, description: 'Vault master passphrase (SHA-256 → AES-256-GCM). Empty = generated data/vault.key.', consumer: 'core/vault.ts', example: '<32+ character passphrase>' },
  { key: 'JARVIS_ALLOWED_ROOTS', group: 'security', type: 'list', default: './data/workspace', description: 'Comma-separated filesystem roots every file tool is confined to.', consumer: 'core/paths.ts', example: './data/workspace,./test-data' },
  { key: 'JARVIS_CORS_ORIGINS', group: 'security', type: 'list', default: '', description: 'Extra allowed origins. Same-host origins are always allowed.', consumer: 'server/app.ts', example: 'http://localhost:5173' },
  { key: 'JARVIS_MAX_BODY_KB', group: 'security', type: 'int', default: '1024', min: 64, max: 32768, description: 'Maximum JSON/API request body size in kilobytes.', consumer: 'server/app.ts', example: '1024' },
  { key: 'JARVIS_LOGIN_MAX_ATTEMPTS', group: 'security', type: 'int', default: '8', min: 1, max: 100, description: 'Failed pairing attempts per window before the IP is throttled.', consumer: 'server/app.ts', example: '8' },

  /* database */
  { key: 'JARVIS_DATA_DIR', group: 'database', type: 'path', default: './data', description: 'Directory holding the database, vault, token, backups and workspaces.', consumer: 'core/env.ts', example: './data' },
  { key: 'JARVIS_DB_PATH', group: 'database', type: 'path', default: '', description: 'SQLite file path. Empty = <data dir>/jarvis.sqlite.', consumer: 'core/env.ts', example: './data/jarvis.sqlite' },

  /* knowledge */
  { key: 'JARVIS_INDEX_MAX_FILES', group: 'knowledge', type: 'int', default: '5000', min: 1, max: 200000, description: 'Upper bound of files indexed per folder scan.', consumer: 'core/knowledge.ts', example: '5000' },
  { key: 'JARVIS_INDEX_MAX_FILE_BYTES', group: 'knowledge', type: 'int', default: '2000000', min: 1024, description: 'Largest file the indexer will read (larger files are reported as skipped).', consumer: 'core/knowledge.ts', example: '2000000' },
  { key: 'JARVIS_WATCH_DEBOUNCE_MS', group: 'knowledge', type: 'int', default: '600', min: 50, max: 10000, description: 'Quiet period after a filesystem event before the file is hashed and queued. Absorbs editor save bursts.', consumer: 'core/watcher.ts', example: '600' },
  { key: 'JARVIS_WATCH_RECONCILE_MS', group: 'knowledge', type: 'int', default: '60000', min: 5000, max: 3600000, description: 'Interval of the full reconcile sweep that catches filesystem events the OS never delivered.', consumer: 'core/watcher.ts', example: '60000' },
  { key: 'JARVIS_INTELLIGENCE_ENABLED', group: 'knowledge', type: 'bool', default: 'true', description: 'Run the Nemotron knowledge-analysis and validation pipeline for queued notes.', consumer: 'core/intelligence.ts', example: 'true' },

  /* orchestration */
  { key: 'JARVIS_MAX_WORKERS', group: 'orchestration', type: 'int', default: '3', min: 1, max: 8, description: 'Parallel step workers. Keep low on shared/weak hardware.', consumer: 'core/orchestrator.ts', example: '3' },
  { key: 'JARVIS_GATE_REPAIR_CYCLES', group: 'orchestration', type: 'int', default: '2', min: 0, max: 5, description: 'Bounded verification repair cycles before a task is reported as failed.', consumer: 'core/orchestrator.ts', example: '2' },
  { key: 'JARVIS_CONFIRM_TIMEOUT_MS', group: 'orchestration', type: 'int', default: '300000', min: 5000, description: 'How long a task waits for the owner to answer a permission prompt.', consumer: 'core/orchestrator.ts', example: '300000' },
  { key: 'JARVIS_AGENT_MAX_SPECIALISTS', group: 'orchestration', type: 'int', default: '4', min: 1, max: 8, description: 'Ceiling on the number of dynamic specialist agents the central brain may run for one task.', consumer: 'core/brain.ts', example: '4' },
  { key: 'JARVIS_AGENT_CONCURRENCY', group: 'orchestration', type: 'int', default: '3', min: 1, max: 8, description: 'How many specialist agents may run in parallel inside one orchestrated task.', consumer: 'core/orchestrator.ts', example: '3' },
  { key: 'JARVIS_AGENT_TIMEOUT_MS', group: 'orchestration', type: 'int', default: '120000', min: 5000, max: 900000, description: 'Wall-clock ceiling for one orchestrator-owned agent run before it is failed and its dependants are skipped.', consumer: 'core/orchestrator.ts', example: '120000' },
  { key: 'JARVIS_AGENT_MAX_RETRIES', group: 'orchestration', type: 'int', default: '1', min: 0, max: 3, description: 'Retries for a transient provider failure (unreachable or rate limited) before the agent is reported failed.', consumer: 'core/brain.ts', example: '1' },
  { key: 'JARVIS_ORCHESTRATOR_REVIEW', group: 'orchestration', type: 'bool', default: 'true', description: 'Require the central brain to review agent output before a task may be reported complete.', consumer: 'core/orchestrator.ts', example: 'true' },

  /* voice (Gemini Live) */
  { key: 'JARVIS_VOICE_NAME', group: 'voice', type: 'string', default: 'Charon', description: 'Prebuilt voice name. This is a voice, never a model id.', consumer: 'core/voice.ts', example: 'Charon' },
  { key: 'JARVIS_GEMINI_LIVE_MODEL', group: 'voice', type: 'string', default: 'gemini-3.8-live', description: 'Exact Gemini Live model id. gemini-3.8-live is the documented Live model id; a Live model is only usable once a real handshake with the key succeeds; the id is verified against the API key\'s model list at session start.', consumer: 'core/bootstrap.ts', example: 'gemini-3.8-live' },
  { key: 'JARVIS_VOICE_THINKING_LEVEL', group: 'voice', type: 'enum', enumValues: ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'], default: 'MINIMAL', description: 'Live thinking level. MINIMAL/omitted is the fast conversational path; LOW-MEDIUM-HIGH add background reasoning but require non-blocking function calls.', consumer: 'core/voice.ts', example: 'MINIMAL' },
  { key: 'JARVIS_GEMINI_BASE_URL', group: 'voice', type: 'url', default: 'https://generativelanguage.googleapis.com', description: 'Gemini API base URL (metadata health check and Live session).', consumer: 'core/models.ts', example: 'https://generativelanguage.googleapis.com' },
  { key: 'JARVIS_GEMINI_API_KEY', group: 'voice', type: 'string', secret: true, default: '', description: 'Development bootstrap only. Production: store the key in the vault (id google-gemini-primary).', consumer: 'core/vault.ts', example: '<google api key>' },
  { key: 'JARVIS_VOICE_RECONNECT_ATTEMPTS', group: 'voice', type: 'int', default: '5', min: 0, max: 20, description: 'Reconnect attempts before the Live session is marked DEGRADED.', consumer: 'core/voice.ts', example: '5' },

  /* NVIDIA NIM */
  { key: 'JARVIS_NIM_BASE_URL', group: 'nvidia', type: 'url', default: 'https://integrate.api.nvidia.com/v1', description: 'NVIDIA NIM endpoint base URL.', consumer: 'core/models.ts', example: 'https://integrate.api.nvidia.com/v1' },
  { key: 'JARVIS_NIM_API_KEY', group: 'nvidia', type: 'string', secret: true, default: '', description: 'Development bootstrap only. Production: store the key in the vault (id nvidia-nim-primary).', consumer: 'core/vault.ts', example: '<nvapi-key>' },
  { key: 'JARVIS_NIM_MAX_CONCURRENCY', group: 'nvidia', type: 'int', default: '2', min: 1, max: 8, description: 'Per-profile concurrency ceiling for NIM calls.', consumer: 'core/bootstrap.ts', example: '2' },
  { key: 'JARVIS_NIM_TIMEOUT_MS', group: 'nvidia', type: 'int', default: '60000', min: 5000, description: 'Per-request timeout for NIM calls.', consumer: 'core/bootstrap.ts', example: '60000' },
  { key: 'JARVIS_NIM_MAIN_MODEL', group: 'nvidia', type: 'string', default: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', description: 'The single central brain model. Every agent role runs on this model through the one NVIDIA credential; there is no per-agent model setting.', consumer: 'core/bootstrap.ts', example: 'nvidia/nemotron-3-ultra-550b-a55b' },
  { key: 'JARVIS_NIM_REASONING_EFFORT', group: 'nvidia', type: 'enum', enumValues: ['none', 'medium', 'high'], default: 'high', description: 'Provider reasoning effort for the main brain (planning and review use it as-is; specialist writing steps one level down).', consumer: 'core/models.ts', example: 'high' },
  { key: 'JARVIS_NIM_MODEL_FAST', group: 'nvidia', type: 'string', default: '', description: 'Optional override for the nim.fast profile only. Empty means it uses JARVIS_NIM_MAIN_MODEL.', consumer: 'core/bootstrap.ts', example: '' },
  { key: 'JARVIS_NIM_MODEL_REASONING', group: 'nvidia', type: 'string', default: '', description: 'Optional override for the nim.reasoning profile, which is the central brain. Empty means JARVIS_NIM_MAIN_MODEL.', consumer: 'core/bootstrap.ts', example: '' },
  { key: 'JARVIS_NIM_MODEL_CODING', group: 'nvidia', type: 'string', default: '', description: 'Optional override for the nim.coding profile only. Empty means JARVIS_NIM_MAIN_MODEL.', consumer: 'core/bootstrap.ts', example: '' },
  { key: 'JARVIS_NIM_MODEL_TOOLUSE', group: 'nvidia', type: 'string', default: '', description: 'Optional override for the nim.tooluse profile only. Empty means JARVIS_NIM_MAIN_MODEL.', consumer: 'core/bootstrap.ts', example: '' },
  { key: 'JARVIS_NIM_MODEL_VISION', group: 'nvidia', type: 'string', default: '', description: 'Optional override for the nim.vision profile only. Empty means JARVIS_NIM_MAIN_MODEL.', consumer: 'core/bootstrap.ts', example: '' },

  /* web search */
  { key: 'JARVIS_SEARCH_PROVIDER', group: 'search', type: 'enum', enumValues: ['brave', 'none'], default: 'none', description: 'Web search provider used by research steps.', consumer: 'core/bootstrap.ts', example: 'brave' },
  { key: 'JARVIS_BRAVE_API_KEY', group: 'search', type: 'string', secret: true, default: '', description: 'Development bootstrap only. Production: store it in the vault (id brave-search).', consumer: 'core/bootstrap.ts', example: '<brave search key>' },
  { key: 'JARVIS_FETCH_TIMEOUT_MS', group: 'web', type: 'int', default: '15000', min: 1000, description: 'Timeout for outbound page fetches and provider health checks.', consumer: 'tools/webTools.ts', example: '15000' },
  { key: 'JARVIS_FETCH_MAX_BYTES', group: 'web', type: 'int', default: '2000000', min: 1024, description: 'Largest response body the fetcher will read.', consumer: 'tools/webTools.ts', example: '2000000' },

  /* MCP */
  { key: 'JARVIS_MCP_TIMEOUT_MS', group: 'mcp', type: 'int', default: '30000', min: 1000, description: 'Timeout for one MCP tool call.', consumer: 'core/mcp.ts', example: '30000' },
  { key: 'JARVIS_MCP_CHILD_PATH', group: 'mcp', type: 'string', default: '', description: 'PATH handed to stdio MCP child processes. Empty = inherit the platform default.', consumer: 'core/mcp.ts', example: '/usr/local/bin:/usr/bin:/bin' },
  { key: 'JARVIS_MCP_REGISTRY_URL', group: 'mcp', type: 'url', default: 'https://registry.modelcontextprotocol.io/v0/servers', description: 'Registry used by discovery. Failure is reported, never invented.', consumer: 'core/mcp.ts', example: 'https://registry.modelcontextprotocol.io/v0/servers' },

  /* desktop (Windows) */
  { key: 'JARVIS_APPS_ALLOWLIST', group: 'desktop', type: 'list', default: 'notepad,calculator,paint,explorer,task-manager,control-panel,cmd', description: 'Applications desktop.launch_app may start (Windows only).', consumer: 'tools/desktopTools.ts', example: 'notepad,calculator' },
  { key: 'JARVIS_SCREENSHOT_DIR', group: 'desktop', type: 'path', default: '', description: 'Where screenshots are stored. Empty = <data dir>/screenshots.', consumer: 'tools/desktopTools.ts', example: './data/screenshots' },

  /* backup */
  { key: 'JARVIS_BACKUP_DIR', group: 'backup', type: 'path', default: '', description: 'Backup directory. Empty = <data dir>/backups.', consumer: 'tools/miscTools.ts', example: './data/backups' },
  { key: 'JARVIS_BACKUP_RETENTION', group: 'backup', type: 'int', default: '20', min: 1, max: 500, description: 'Number of automatic backups kept (oldest removed first).', consumer: 'tools/miscTools.ts', example: '20' },

  /* frontend (explicitly public, never secret) */
  { key: 'JARVIS_PUBLIC_APP_NAME', group: 'frontend', type: 'string', default: 'J.A.R.V.I.S. 5.0', description: 'Product name shown in the HUD (public setting).', consumer: 'server/app.ts → renderer', example: 'J.A.R.V.I.S. 5.0' },
  { key: 'JARVIS_PUBLIC_LOW_POWER', group: 'frontend', type: 'bool', default: 'false', description: 'Start the galaxy in low-power mode (public setting).', consumer: 'server/app.ts → renderer', example: 'false' },
  { key: 'JARVIS_PUBLIC_MAX_GALAXY_NODES', group: 'frontend', type: 'int', default: '1500', min: 50, max: 5000, description: 'Galaxy render cap; totals are always reported separately (public setting).', consumer: 'server/app.ts → renderer', example: '1500' },

  /* logging */
  { key: 'JARVIS_LOG_LEVEL', group: 'logging', type: 'enum', enumValues: ['debug', 'info', 'warn', 'error'], default: 'info', description: 'Minimum log level. Secrets are redacted at every level.', consumer: 'core/logging.ts', example: 'info' },
  { key: 'JARVIS_LOG_FILE', group: 'logging', type: 'path', default: '', description: 'Optional JSONL log file. Empty = stdout only.', consumer: 'core/logging.ts', example: './data/jarvis.log' }
];

const SPEC_BY_KEY = new Map(ENV_SPECS.map((s) => [s.key, s]));

/* ------------------------------------------------------------------ */
/* .env loading                                                        */
/* ------------------------------------------------------------------ */

/**
 * Minimal, dependency-free `.env` loader. Real environment variables always win,
 * so an exported value can never be silently overridden by a file. Only key names
 * are reported back — values are never returned or logged.
 */
export function loadDotEnv(file = process.env.JARVIS_ENV_FILE ?? ENV_FILE_DEFAULT): {
  path: string;
  applied: string[];
  ignored: string[];
  present: boolean;
} {
  const result = { path: '', applied: [] as string[], ignored: [] as string[], present: false };
  if (!file || file === 'off' || file === 'none') return result;
  const full = path.resolve(file);
  result.path = full;
  if (!fs.existsSync(full)) return result;
  result.present = true;
  for (const rawLine of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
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
    if (process.env[key] !== undefined && process.env[key] !== '') {
      result.ignored.push(key);
      continue;
    }
    process.env[key] = value;
    result.applied.push(key);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

function redactBand(value: string): string {
  if (!value) return '(empty)';
  return `•••••• (${value.length} chars)`;
}

function validate(spec: VarSpec, raw: string | undefined): { value: string; problem?: string } {
  const provided = raw !== undefined && raw !== '';
  const value = provided ? raw : (spec.default ?? '');
  if (!provided && spec.required) return { value: '', problem: `${spec.key} is required and has no default.` };
  if (!provided && !spec.default) return { value: '', problem: undefined }; // optional, empty
  if (value === '') return { value: '', problem: undefined };

  const fail = (msg: string) => ({ value, problem: msg });
  switch (spec.type) {
    case 'int':
    case 'port': {
      if (!/^-?\d+$/.test(value)) return fail(`${spec.key} must be an integer, got "${value}".`);
      const n = Number(value);
      if (spec.min !== undefined && n < spec.min) return fail(`${spec.key} must be >= ${spec.min}.`);
      if (spec.max !== undefined && n > spec.max) return fail(`${spec.key} must be <= ${spec.max}.`);
      return { value };
    }
    case 'bool': {
      if (!/^(true|false)$/i.test(value)) return fail(`${spec.key} must be true or false.`);
      return { value: value.toLowerCase() };
    }
    case 'enum': {
      if (spec.enumValues && !spec.enumValues.includes(value)) return fail(`${spec.key} must be one of ${spec.enumValues.join(', ')}.`);
      return { value };
    }
    case 'url': {
      try {
        const u = new URL(value);
        if (!/^https?:$/.test(u.protocol)) return fail(`${spec.key} must be an http(s) URL.`);
      } catch {
        return fail(`${spec.key} is not a valid URL.`);
      }
      return { value };
    }
    case 'path': {
      if (value.includes('\u0000')) return fail(`${spec.key} contains a NUL byte.`);
      return { value };
    }
    case 'string': {
      if (spec.minLength && value.length < spec.minLength) return fail(`${spec.key} must be at least ${spec.minLength} characters (got ${value.length}).`);
      return { value };
    }
    default:
      return { value };
  }
}

export interface ResolveResult {
  values: Record<string, string>;
  diagnostics: VarDiagnostic[];
  envFile: { path: string; applied: string[]; ignored: string[]; present: boolean };
}

/** Loads the file, validates every declared variable and returns diagnostics. */
export function resolveEnvironment(options: { skipFile?: boolean } = {}): ResolveResult {
  const envFile = options.skipFile
    ? { path: '', applied: [], ignored: [], present: false }
    : loadDotEnv();
  const values: Record<string, string> = {};
  const diagnostics: VarDiagnostic[] = [];

  for (const spec of ENV_SPECS) {
    const original = process.env[spec.key];
    /**
     * An `.env` copied from an older release carries `SET_VALIDATED_…` sentinels.
     * They are not values: treating them as "provided" is what left every model
     * profile stuck on CONFIGURATION_REQUIRED in the field. A sentinel now means
     * "unset", so the shipped default applies and the app configures itself.
     */
    const sentinel = typeof original === 'string' && /^SET_/.test(original.trim());
    const raw = sentinel ? undefined : original;
    const provided = raw !== undefined && raw !== '';
    const { value, problem } = validate(spec, raw);
    values[spec.key] = value;

    let status: VarStatus;
    let detail: string;
    if (problem) {
      status = 'INVALID';
      detail = problem;
    } else if (sentinel) {
      status = spec.default ? 'DEFAULTED' : 'MISSING';
      detail = spec.default
        ? `ignored the placeholder "${String(original).trim()}" from .env and used the default "${spec.default}"`
        : `ignored the placeholder "${String(original).trim()}" from .env — set a real value`;
    } else if (provided && spec.secret) {
      status = 'CONFIGURED';
      detail = 'provided by the environment (development bootstrap; the vault is the production store)';
    } else if (provided) {
      status = 'CONFIGURED';
      detail = 'provided by the environment';
    } else if (spec.default) {
      status = 'DEFAULTED';
      detail = `using default "${spec.default}"`;
    } else if (spec.secret) {
      status = 'SEALED';
      detail = 'not in the environment — resolved from the encrypted vault or generated key file';
    } else if (spec.required) {
      status = 'MISSING';
      detail = 'required value is missing';
    } else {
      status = 'OPTIONAL';
      detail = 'not set — the dependent feature reports CONFIGURATION_REQUIRED until provided';
    }

    diagnostics.push({
      key: spec.key,
      group: spec.group,
      status,
      secret: Boolean(spec.secret),
      detail,
      display: spec.secret ? redactBand(value) : value || '(empty)'
    });
  }
  return { values, diagnostics, envFile };
}

/* ------------------------------------------------------------------ */
/* Typed configuration                                                 */
/* ------------------------------------------------------------------ */

export interface AppConfig {
  nodeEnv: 'production' | 'development' | 'test';
  host: string;
  port: number;
  webDist: string;
  dataDir: string;
  dbPath: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  logFile: string;
  security: {
    /** Raw configured secrets; resolved into an owner token / vault key by env.ts. */
    authToken: string;
    vaultKey: string;
    allowedRoots: string[];
    corsOrigins: string[];
    maxBodyKb: number;
    loginMaxAttempts: number;
  };
  knowledge: { indexMaxFiles: number; indexMaxFileBytes: number; watchDebounceMs: number; watchReconcileMs: number; intelligenceEnabled: boolean };
  orchestration: {
    maxWorkers: number;
    repairCycles: number;
    confirmTimeoutMs: number;
    agentMaxSpecialists: number;
    agentConcurrency: number;
    agentTimeoutMs: number;
    agentMaxRetries: number;
    orchestratorReview: boolean;
  };
  voice: {
    name: string;
    liveModel: string;
    thinkingLevel: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
    baseUrl: string;
    apiKey: string;
    apiKeyOrigin: 'environment' | 'vault' | 'absent';
    reconnectAttempts: number;
  };
  nvidia: {
    baseUrl: string;
    apiKey: string;
    apiKeyOrigin: 'environment' | 'vault' | 'absent';
    maxConcurrency: number;
    timeoutMs: number;
    mainModel: string;
    reasoningEffort: 'none' | 'medium' | 'high' | '';
    models: { fast: string; reasoning: string; coding: string; tooluse: string; vision: string };
  };
  search: { provider: 'brave' | 'none'; apiKey: string; apiKeyOrigin: 'environment' | 'vault' | 'absent'; fetchTimeoutMs: number; fetchMaxBytes: number };
  mcp: { timeoutMs: number; registryUrl: string; childPath: string };
  desktop: { appsAllowlist: string[]; screenshotDir: string; screenshotDirFromEnv: boolean };
  backups: { dir: string; retention: number; dirFromEnv: boolean };
  publicConfig: { appName: string; lowPower: boolean; maxGalaxyNodes: number; voiceName: string; version: string };
  envFile: { path: string; applied: string[]; ignored: string[]; present: boolean };
  diagnostics: VarDiagnostic[];
}

const splitList = (raw: string): string[] =>
  raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function buildConfig(options: { skipFile?: boolean } = {}): AppConfig {
  const { values, diagnostics, envFile } = resolveEnvironment(options);
  const invalid = diagnostics.filter((d) => d.status === 'INVALID');
  if (invalid.length > 0) throw new ConfigError(invalid);

  const resolvePath = (v: string) => path.resolve(v);
  const dataDir = resolvePath(values.JARVIS_DATA_DIR || './data');
  const dbPath = values.JARVIS_DB_PATH ? resolvePath(values.JARVIS_DB_PATH) : path.join(dataDir, 'jarvis.sqlite');
  const allowedRoots = splitList(values.JARVIS_ALLOWED_ROOTS || './data/workspace').map(resolvePath);
  const screenshotDir = values.JARVIS_SCREENSHOT_DIR ? resolvePath(values.JARVIS_SCREENSHOT_DIR) : path.join(dataDir, 'screenshots');
  const backupDir = values.JARVIS_BACKUP_DIR ? resolvePath(values.JARVIS_BACKUP_DIR) : path.join(dataDir, 'backups');

  return {
    nodeEnv: (values.NODE_ENV || 'production') as AppConfig['nodeEnv'],
    host: values.JARVIS_HOST || '0.0.0.0',
    port: Number(values.JARVIS_PORT || 4173),
    webDist: resolvePath(values.JARVIS_WEB_DIST || './dist/web'),
    dataDir,
    dbPath,
    logLevel: (values.JARVIS_LOG_LEVEL || 'info') as AppConfig['logLevel'],
    logFile: values.JARVIS_LOG_FILE ? resolvePath(values.JARVIS_LOG_FILE) : '',
    security: {
      authToken: values.JARVIS_AUTH_TOKEN || '',
      vaultKey: values.JARVIS_VAULT_KEY || '',
      allowedRoots,
      corsOrigins: splitList(values.JARVIS_CORS_ORIGINS || ''),
      maxBodyKb: Number(values.JARVIS_MAX_BODY_KB || 1024),
      loginMaxAttempts: Number(values.JARVIS_LOGIN_MAX_ATTEMPTS || 8)
    },
    knowledge: {
      indexMaxFiles: Number(values.JARVIS_INDEX_MAX_FILES || 5000),
      indexMaxFileBytes: Number(values.JARVIS_INDEX_MAX_FILE_BYTES || 2000000),
      watchDebounceMs: Number(values.JARVIS_WATCH_DEBOUNCE_MS || 600),
      watchReconcileMs: Number(values.JARVIS_WATCH_RECONCILE_MS || 60000),
      intelligenceEnabled: (values.JARVIS_INTELLIGENCE_ENABLED ?? 'true') !== 'false'
    },
    orchestration: {
      maxWorkers: Number(values.JARVIS_MAX_WORKERS || 3),
      repairCycles: Number(values.JARVIS_GATE_REPAIR_CYCLES ?? 2),
      confirmTimeoutMs: Number(values.JARVIS_CONFIRM_TIMEOUT_MS || 300000),
      agentMaxSpecialists: Number(values.JARVIS_AGENT_MAX_SPECIALISTS || 4),
      agentConcurrency: Number(values.JARVIS_AGENT_CONCURRENCY || 3),
      agentTimeoutMs: Number(values.JARVIS_AGENT_TIMEOUT_MS || 120000),
      agentMaxRetries: Number(values.JARVIS_AGENT_MAX_RETRIES ?? 1),
      orchestratorReview: (values.JARVIS_ORCHESTRATOR_REVIEW ?? 'true').toLowerCase() !== 'false'
    },
    voice: {
      name: values.JARVIS_VOICE_NAME || 'Charon',
      liveModel: values.JARVIS_GEMINI_LIVE_MODEL || 'gemini-3.8-live',
      thinkingLevel: (values.JARVIS_VOICE_THINKING_LEVEL || 'MINIMAL') as AppConfig['voice']['thinkingLevel'],
      baseUrl: values.JARVIS_GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com',
      apiKey: values.JARVIS_GEMINI_API_KEY || '',
      apiKeyOrigin: values.JARVIS_GEMINI_API_KEY ? 'environment' : 'absent',
      reconnectAttempts: Number(values.JARVIS_VOICE_RECONNECT_ATTEMPTS ?? 5)
    },
    nvidia: {
      baseUrl: values.JARVIS_NIM_BASE_URL || 'https://integrate.api.nvidia.com/v1',
      apiKey: values.JARVIS_NIM_API_KEY || '',
      apiKeyOrigin: values.JARVIS_NIM_API_KEY ? 'environment' : 'absent',
      maxConcurrency: Number(values.JARVIS_NIM_MAX_CONCURRENCY || 2),
      timeoutMs: Number(values.JARVIS_NIM_TIMEOUT_MS || 60000),
      mainModel: values.JARVIS_NIM_MAIN_MODEL || 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
      reasoningEffort: (values.JARVIS_NIM_REASONING_EFFORT || 'high') as 'none' | 'medium' | 'high' | '',
      models: {
        fast: values.JARVIS_NIM_MODEL_FAST || '',
        reasoning: values.JARVIS_NIM_MODEL_REASONING || '',
        coding: values.JARVIS_NIM_MODEL_CODING || '',
        tooluse: values.JARVIS_NIM_MODEL_TOOLUSE || '',
        vision: values.JARVIS_NIM_MODEL_VISION || ''
      }
    },
    search: {
      provider: (values.JARVIS_SEARCH_PROVIDER || 'none') as 'brave' | 'none',
      apiKey: values.JARVIS_BRAVE_API_KEY || '',
      apiKeyOrigin: values.JARVIS_BRAVE_API_KEY ? 'environment' : 'absent',
      fetchTimeoutMs: Number(values.JARVIS_FETCH_TIMEOUT_MS || 15000),
      fetchMaxBytes: Number(values.JARVIS_FETCH_MAX_BYTES || 2000000)
    },
    mcp: {
      timeoutMs: Number(values.JARVIS_MCP_TIMEOUT_MS || 30000),
      registryUrl: values.JARVIS_MCP_REGISTRY_URL || 'https://registry.modelcontextprotocol.io/v0/servers',
      childPath: values.JARVIS_MCP_CHILD_PATH || '/usr/local/bin:/usr/bin:/bin'
    },
    desktop: {
      appsAllowlist: splitList(values.JARVIS_APPS_ALLOWLIST || ''),
      screenshotDir,
      screenshotDirFromEnv: Boolean(values.JARVIS_SCREENSHOT_DIR)
    },
    backups: { dir: backupDir, retention: Number(values.JARVIS_BACKUP_RETENTION || 20), dirFromEnv: Boolean(values.JARVIS_BACKUP_DIR) },
    publicConfig: {
      appName: values.JARVIS_PUBLIC_APP_NAME || 'J.A.R.V.I.S. 5.0',
      lowPower: (values.JARVIS_PUBLIC_LOW_POWER || 'false') === 'true',
      maxGalaxyNodes: Number(values.JARVIS_PUBLIC_MAX_GALAXY_NODES || 1500),
      voiceName: values.JARVIS_VOICE_NAME || 'Charon',
      version: '5.0.0'
    },
    envFile,
    diagnostics
  };
}

/* ------------------------------------------------------------------ */
/* Secrets that must not live in the environment file                  */
/* ------------------------------------------------------------------ */

export function loadOrCreateToken(dataDir: string, configured?: string): { token: string; origin: 'environment' | 'file' } {
  if (configured && configured.trim().length >= 16) return { token: configured.trim(), origin: 'environment' };
  const tokenPath = path.join(dataDir, 'token.txt');
  if (fs.existsSync(tokenPath)) {
    const existing = fs.readFileSync(tokenPath, 'utf8').trim();
    if (existing.length >= 16) return { token: existing, origin: 'file' };
  }
  const token = crypto.randomBytes(32).toString('base64url');
  fs.writeFileSync(tokenPath, token + '\n', { mode: 0o600 });
  return { token, origin: 'file' };
}

export function loadOrCreateVaultKey(dataDir: string, configured?: string): { key: Buffer; origin: 'environment' | 'file' } {
  if (configured && configured.trim().length >= 32) {
    return { key: crypto.createHash('sha256').update(configured.trim()).digest(), origin: 'environment' };
  }
  const keyPath = path.join(dataDir, 'vault.key');
  if (fs.existsSync(keyPath)) {
    const raw = fs.readFileSync(keyPath, 'utf8').trim();
    if (/^[0-9a-f]{64}$/.test(raw)) return { key: Buffer.from(raw, 'hex'), origin: 'file' };
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyPath, key.toString('hex') + '\n', { mode: 0o600 });
  return { key, origin: 'file' };
}

/** True when running under the test runner (keeps a developer's .env out of tests). */
export function isTestEnvironment(): boolean {
  return Boolean(process.env.VITEST);
}

export function specFor(key: string): VarSpec | undefined {
  return SPEC_BY_KEY.get(key);
}

/** The only settings the browser is allowed to receive. Never add a secret here. */
export const PUBLIC_CONFIG_KEYS = [
  'JARVIS_PUBLIC_APP_NAME',
  'JARVIS_PUBLIC_LOW_POWER',
  'JARVIS_PUBLIC_MAX_GALAXY_NODES',
  'JARVIS_VOICE_NAME'
] as const;
