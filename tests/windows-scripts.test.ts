import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Windows PowerShell 5.1 (the one that ships with Windows) reads .ps1 files as ANSI unless they carry
 * a UTF-8 byte-order mark. A single non-ASCII character written without the BOM turns into mojibake
 * and the whole script fails to parse:
 *
 *   throw "Missing $launcherScript — the checkout …"
 *   Unexpected token 'the' in expression or statement.
 *
 * That happened for real. These tests keep it from happening again.
 */

const ROOT = path.resolve(__dirname, '..');
const POWERSHELL = ['scripts/jarvis.ps1', 'scripts/install-jarvis-command.ps1'];

describe('Windows launcher scripts', () => {
  for (const file of POWERSHELL) {
    const full = path.join(ROOT, file);

    it(`${file} exists and parses as text`, () => {
      expect(fs.existsSync(full)).toBe(true);
      const bytes = fs.readFileSync(full);
      expect(bytes.length).toBeGreaterThan(100);
    });

    it(`${file} starts with a UTF-8 BOM so PowerShell 5.1 decodes it as UTF-8`, () => {
      const bytes = fs.readFileSync(full);
      expect(bytes.subarray(0, 3).toString('hex')).toBe('efbbbf');
    });

    it(`${file} contains no non-ASCII byte that ANSI decoding could mangle`, () => {
      const bytes = fs.readFileSync(full);
      const body = bytes.subarray(3); // past the BOM
      const offenders = [...body].map((b, i) => ({ b, i })).filter(({ b }) => b > 127);
      expect(offenders.map((o) => `byte ${o.b} at ${o.i}`)).toEqual([]);
    });

    it(`${file} carries no mojibake from a previous bad write`, () => {
      const text = fs.readFileSync(full, 'utf8');
      expect(/â€|Ã©|Ã¢|ï»¿ï»¿/.test(text)).toBe(false);
    });
  }

  it('jarvis.ps1 routes the lifecycle through the Node launcher', () => {
    const text = fs.readFileSync(path.join(ROOT, 'scripts/jarvis.ps1'), 'utf8');
    expect(text).toMatch(/Invoke-Launcher/);
    expect(text).toMatch(/scripts\\jarvis\.mjs/);
    // start / restart / stop / status / build must all delegate, never spawn the server themselves.
    expect(text).toMatch(/'restart'\s*\{\s*\[void\]\(Invoke-Launcher/);
    expect(text).toMatch(/'stop'\s*\{\s*\[void\]\(Invoke-Launcher/);
    expect(text).toMatch(/'status'\s*\{\s*\[void\]\(Invoke-Launcher/);
    expect(text).toMatch(/'build'\s*\{\s*\[void\]\(Invoke-Launcher/);
    // The old "already running -> do nothing" shortcut must be gone: it is what served stale code.
    expect(text).not.toMatch(/Already running\./);
    expect(text).not.toMatch(/npm run build/);
  });

  it('the cmd shim still points at jarvis.ps1', () => {
    const text = fs.readFileSync(path.join(ROOT, 'scripts/jarvis.cmd.template'), 'utf8');
    expect(text).toMatch(/scripts\\jarvis\.ps1/);
  });
});
