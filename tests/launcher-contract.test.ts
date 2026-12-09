import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

/**
 * Regression guards for launcher bugs that only showed up on the user's Windows machine:
 *
 *  1. ROOT was derived from `new URL(import.meta.url).pathname`, which on Windows is
 *     "/C:/Users/name/Jarvis%205.0.1/..." - `path.resolve` then produced "C:\C:\Users\...%205.0.1",
 *     so every path in the launcher pointed at a directory that does not exist.
 *  2. Because of (1) the source walk found zero files and the fingerprint became sha256("") =
 *     e3b0c442..., which reads as a perfectly valid stamp.
 *  3. `/api/health` re-read `dist/build-info.json` on every request, so an OLD process advertised the
 *     NEW fingerprint after a rebuild - proving nothing.
 */

const ROOT = path.resolve(__dirname, '..');

type LauncherModule = { sourceFingerprint: () => { digest: string; files: number } };
/**
 * Loaded in a child Node process, not through Vitest's module runner: the runner turns the file URL
 * into a path and leaves "%20" encoded, so any checkout under a directory with a space (the owner's
 * "Jarvis 5.0.1") could not import the launcher at all. A subprocess exercises the same file the
 * user runs, from the same path.
 */
const loadLauncher = async (): Promise<LauncherModule> => {
  const href = pathToFileURL(path.join(ROOT, 'scripts/jarvis.mjs')).href;
  const code = `import(${JSON.stringify(href)}).then((m) => process.stdout.write(JSON.stringify(m.sourceFingerprint())))`;
  const { execFileSync } = await import('node:child_process');
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  const parsed = JSON.parse(output) as { digest: string; files: number };
  return { sourceFingerprint: () => parsed };
};
const LAUNCHER = fs.readFileSync(path.join(ROOT, 'scripts/jarvis.mjs'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'src/server/app.ts'), 'utf8');

describe('launcher path handling', () => {
  it('resolves ROOT with fileURLToPath, never url.pathname', () => {
    expect(LAUNCHER).toMatch(/fileURLToPath\(import\.meta\.url\)/);
    expect(LAUNCHER).not.toMatch(/import\.meta\.url\)\.pathname/);
  });

  it('compares data directories case- and separator-insensitively (Windows)', () => {
    expect(LAUNCHER).toMatch(/normPath/);
    expect(LAUNCHER).toMatch(/samePath\(health\.dataDir/);
    expect(LAUNCHER).not.toMatch(/path\.resolve\(health\.dataDir\) === expected/);
  });

  it('matches the netstat port exactly so :4173 cannot match :41730', () => {
    expect(LAUNCHER).toMatch(/new RegExp\(`:\$\{port\}\\\\s`\)/);
  });

  it('terminates the Windows process tree with taskkill /F', () => {
    expect(LAUNCHER).toMatch(/taskkill', \['\/PID', String\(pid\), '\/T', '\/F'\]/);
  });
});

describe('launcher fingerprint', () => {
  it('finds real source files', async () => {
    const { sourceFingerprint } = await loadLauncher();
    const result = sourceFingerprint();
    expect(result.files).toBeGreaterThan(50);
    expect(result.digest).toHaveLength(32);
  });

  it('is not the empty-input hash', async () => {
    const { sourceFingerprint } = await loadLauncher();
    const empty = crypto.createHash('sha256').update('').digest('hex').slice(0, 32);
    expect(sourceFingerprint().digest).not.toBe(empty);
  });

  it('refuses to build from a zero-file fingerprint', () => {
    expect(LAUNCHER).toMatch(/p\.current\.files === 0/);
    expect(LAUNCHER).toMatch(/no source files found under/);
  });

  it('never folds data/, notes, databases or logs into the fingerprint', () => {
    for (const marker of ['/^data\\//', 'node_modules', 'sqlite', 'log']) {
      expect(LAUNCHER).toContain(marker);
    }
  });
});

describe('dependency bootstrap', () => {
  it('installs node_modules itself instead of telling the user to', () => {
    expect(LAUNCHER).toMatch(/installDeps/);
    expect(LAUNCHER).toMatch(/'ci', '--no-audit', '--no-fund'/);
    expect(LAUNCHER).toMatch(/shell: IS_WINDOWS/);
  });

  it('offers --no-install for offline runs', () => {
    expect(LAUNCHER).toMatch(/--no-install/);
  });
});

describe('health payload identity', () => {
  it('captures the build stamp once at module load', () => {
    expect(APP).toMatch(/const STARTUP_BUILD/);
    expect(APP).toMatch(/build: STARTUP_BUILD/);
  });

  it('never reads build-info.json inside the request handler', () => {
    const handler = APP.slice(APP.indexOf("app.get('/api/health'"), APP.indexOf("app.get('/api/health'") + 1200);
    expect(handler).not.toMatch(/readFileSync/);
    expect(handler).not.toMatch(/build-info/);
  });
});

describe('console output', () => {
  it('is ASCII-only, so cp437/cp1252 consoles do not print mojibake', () => {
    const offenders = [...LAUNCHER].filter((c) => c.charCodeAt(0) > 127);
    expect(offenders).toEqual([]);
  });
});