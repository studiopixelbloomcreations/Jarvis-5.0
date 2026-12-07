#!/usr/bin/env tsx
/**
 * Generates `.env.example` from the single configuration inventory in
 * src/server/core/config.ts, so the template can never drift from the code.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ENV_SPECS, type ConfigGroup } from '../src/server/core/config.js';

const ORDER: ConfigGroup[] = [
  'runtime', 'security', 'database', 'knowledge', 'orchestration', 'voice',
  'nvidia', 'search', 'web', 'mcp', 'desktop', 'backup', 'frontend', 'logging'
];

const HEADER = `# J.A.R.V.I.S. 5.0 — environment template (GENERATED, do not edit by hand)
#
# Copy to ".env" and fill in what you need:      Copy-Item .env.example .env
# .env is git-ignored and is the single authoritative configuration source.
# A real environment variable always wins over a value in the file.
#
# Credentials: production stores them in the encrypted vault
# (app → Settings → Models & Credentials). The *_API_KEY variables below are a
# documented development bootstrap only — leave them empty and use the vault.
#
# Regenerate this file with:  npm run config:template
`;

const out: string[] = [HEADER];
for (const group of ORDER) {
  const specs = ENV_SPECS.filter((s) => s.group === group);
  if (specs.length === 0) continue;
  out.push(`\n# ── ${group} ${'─'.repeat(Math.max(0, 66 - group.length))}`);
  for (const spec of specs) {
    const flags = [spec.secret ? 'SECRET' : null, spec.required ? 'REQUIRED' : null].filter(Boolean).join(', ');
    out.push(`# ${spec.description}`);
    out.push(`# consumer: ${spec.consumer}${flags ? ` · ${flags}` : ''}${spec.example ? ` · example: ${spec.example}` : ''}`);
    const value = spec.secret ? '' : (spec.default ?? '');
    out.push(`${spec.key}=${value}`);
    out.push('');
  }
}
const target = path.resolve('.env.example');
fs.writeFileSync(target, out.join('\n'), 'utf8');
console.log(`wrote ${target} (${ENV_SPECS.length} variables, ${ORDER.length} groups)`);
