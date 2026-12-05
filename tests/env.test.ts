import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDotEnv } from '../src/server/core/env.js';

const touched = new Set<string>();

function writeEnvFile(content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-env-'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

function setVar(name: string, value: string | undefined): void {
  touched.add(name);
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

afterEach(() => {
  for (const name of touched) delete process.env[name];
  touched.clear();
});

describe('ENV — .env loading', () => {
  it('loads KEY=VALUE pairs, quoted values and export prefixes (ENV-001)', () => {
    setVar('JARVIS_TEST_ONE', undefined);
    setVar('JARVIS_TEST_TWO', undefined);
    setVar('JARVIS_TEST_THREE', undefined);
    const file = writeEnvFile('# comment\n\nexport JARVIS_TEST_ONE=alpha\nJARVIS_TEST_TWO="quoted value"\nJARVIS_TEST_THREE=bare # trailing comment\n');
    const result = loadDotEnv(file);
    expect(result.applied.sort()).toEqual(['JARVIS_TEST_ONE', 'JARVIS_TEST_THREE', 'JARVIS_TEST_TWO']);
    expect(process.env.JARVIS_TEST_ONE).toBe('alpha');
    expect(process.env.JARVIS_TEST_TWO).toBe('quoted value');
    expect(process.env.JARVIS_TEST_THREE).toBe('bare');
  });

  it('never overrides a value already present in the environment (ENV-002)', () => {
    setVar('JARVIS_TEST_WINS', 'from-environment');
    const file = writeEnvFile('JARVIS_TEST_WINS=from-file\n');
    const result = loadDotEnv(file);
    expect(process.env.JARVIS_TEST_WINS).toBe('from-environment');
    expect(result.applied).toEqual([]);
    expect(result.ignored).toEqual(['JARVIS_TEST_WINS']);
  });

  it('returns key names only and never echoes a value (ENV-003)', () => {
    setVar('JARVIS_TEST_SECRET', undefined);
    const file = writeEnvFile('JARVIS_TEST_SECRET=super-secret-value-123\n');
    const result = loadDotEnv(file);
    expect(JSON.stringify(result)).not.toContain('super-secret-value-123');
    expect(result.applied).toEqual(['JARVIS_TEST_SECRET']);
  });

  it('is a no-op for a missing file or when disabled (ENV-004)', () => {
    const missing = loadDotEnv(path.join(os.tmpdir(), 'jarvis-does-not-exist.env'));
    expect(missing.applied).toEqual([]);
    const off = loadDotEnv('off');
    expect(off.applied).toEqual([]);
  });

  it('keeps .env.example a valueless template and .env git-ignored (ENV-005)', () => {
    const root = process.cwd();
    const template = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    const assignments = template
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && l.includes('='));
    expect(assignments.length).toBeGreaterThan(3);
    // Secret-bearing keys must ship empty; harmless defaults (port, dirs) may be filled.
    for (const line of assignments) {
      const [key = '', value = ''] = line.split('=');
      if (/TOKEN|KEY|SECRET|PASSWORD/.test(key)) {
        expect(value.trim(), `secret key must be empty in the template: ${key}`).toBe('');
      }
      expect(value).not.toMatch(/^(ghp_|github_pat_|nvapi-|AIza|sk-)/);
    }
    const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
    expect(gitignore.split(/\r?\n/)).toContain('.env');
  });
});
