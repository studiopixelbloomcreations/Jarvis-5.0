/**
 * Structured logger with redaction. Every log line carries a correlation id when
 * available. Secrets are scrubbed BEFORE serialisation (SEC-005 / EVO-008).
 */
const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_GOOGLE_KEY]'],
  [/nvapi-[0-9A-Za-z\-_]{10,}/g, '[REDACTED_NVIDIA_KEY]'],
  [/sk-[0-9A-Za-z]{16,}/g, '[REDACTED_SK_KEY]'],
  [/Bearer\s+[A-Za-z0-9._\-]{12,}/gi, 'Bearer [REDACTED]'],
  [/("(?:api[_-]?key|apiKey|password|secret|token|authorization)"\s*:\s*")[^"]{4,}(")/gi, '$1[REDACTED]$2'],
  [/((?:api[_-]?key|apiKey|password|secret|token)=\s*)[^\s&"']{4,}/gi, '$1[REDACTED]']
];

export function redact(input: unknown): string {
  let text: string;
  if (typeof input === 'string') text = input;
  else {
    try {
      text = JSON.stringify(input);
    } catch {
      text = String(input);
    }
  }
  let out = text ?? '';
  for (const [re, replacement] of SECRET_PATTERNS) out = out.replace(re, replacement);
  return out;
}

export function containsSecret(input: string): boolean {
  return SECRET_PATTERNS.some(([p]) => {
    p.lastIndex = 0;
    const found = p.test(input);
    p.lastIndex = 0;
    return found;
  });
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Logger {
  debug(msg: string, meta?: Record<string, unknown>): void;
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

function emit(level: LogLevel, msg: string, bindings: Record<string, unknown>, meta?: Record<string, unknown>): void {
  const line = {
    ts: new Date().toISOString(),
    level,
    msg,
    ...bindings,
    ...(meta ?? {})
  };
  const text = redact(line);
  if (level === 'error') process.stderr.write(text + '\n');
  else process.stdout.write(text + '\n');
}

export function createLogger(bindings: Record<string, unknown> = {}): Logger {
  return {
    debug: (m, meta) => {
      if (process.env.JARVIS_LOG_LEVEL === 'debug') emit('debug', m, bindings, meta);
    },
    info: (m, meta) => emit('info', m, bindings, meta),
    warn: (m, meta) => emit('warn', m, bindings, meta),
    error: (m, meta) => emit('error', m, bindings, meta),
    child: (extra) => createLogger({ ...bindings, ...extra })
  };
}

export const logger = createLogger({ component: 'core' });
