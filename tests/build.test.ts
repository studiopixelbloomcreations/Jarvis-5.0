import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

describe('BUILD — production bundle hygiene', () => {
  it('has an installable manifest with the required scripts', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    for (const script of ['build', 'build:server', 'build:web', 'test', 'typecheck', 'start']) {
      expect(pkg.scripts[script], `missing script ${script}`).toBeTruthy();
    }
  });

  it('does not ship Electron or Tauri (browser-only runtime is mandated)', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    expect(pkg.dependencies.electron).toBeUndefined();
    expect(pkg.dependencies['@tauri-apps/api']).toBeUndefined();
  });

  it('committed configuration contains no real credentials', () => {
    const files = ['.env.example', 'docs/spec/MODEL_REGISTRY_TEMPLATE.json'];
    const patterns = [/AIza[0-9A-Za-z\-_]{20,}/, /nvapi-[0-9A-Za-z\-_]{10,}/, /sk-[0-9A-Za-z]{20,}/];
    for (const file of files) {
      const full = path.join(root, file);
      if (!fs.existsSync(full)) continue;
      const text = fs.readFileSync(full, 'utf8');
      for (const pattern of patterns) expect(pattern.test(text)).toBe(false);
    }
  });

  it('ships a built web bundle that references only same-origin endpoints', () => {
    const dist = path.join(root, 'dist/web');
    if (!fs.existsSync(dist)) {
      expect(fs.existsSync(path.join(root, 'src/renderer/index.html'))).toBe(true);
      return; // bundle not built in this run: source must still exist
    }
    const js = fs.readdirSync(path.join(dist, 'assets')).filter((f) => f.endsWith('.js'));
    expect(js.length).toBeGreaterThan(0);
    const bundle = fs.readFileSync(path.join(dist, 'assets', js[0]!), 'utf8');
    expect(bundle).not.toContain('localhost:4173');
    expect(bundle).not.toContain('generativelanguage.googleapis.com');
    expect(bundle).not.toContain('integrate.api.nvidia.com');
    expect(bundle).not.toMatch(/AIza[0-9A-Za-z\-_]{20,}/);
  });
});

describe('BUILD — installability on supported runtimes', () => {
  it('declares a supported Node range and pins a better-sqlite3 with Node 20–26 prebuilds', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      engines?: { node?: string };
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    expect(pkg.engines?.node).toBe('>=20 <27');
    expect(pkg.scripts?.doctor).toBeTruthy();
    expect(pkg.scripts?.prestart).toContain('doctor');

    const installed = JSON.parse(
      fs.readFileSync(path.join(root, 'node_modules', 'better-sqlite3', 'package.json'), 'utf8')
    ) as { version: string; engines?: { node?: string } };
    const major = Number(installed.version.split('.')[0]);
    // 11.x has no prebuilt binary for Node 26, which forces a C++ toolchain on Windows.
    expect(major).toBeGreaterThanOrEqual(12);
    expect(installed.engines?.node ?? '').toMatch(/26/);
  });

  it('ships troubleshooting and Windows setup docs referenced by the preflight script', () => {
    for (const doc of ['docs/WINDOWS_SETUP.md', 'docs/TROUBLESHOOTING.md', 'docs/GITHUB_SYNC.md']) {
      expect(fs.existsSync(path.join(root, doc)), doc).toBe(true);
    }
    const doctor = fs.readFileSync(path.join(root, 'scripts/doctor.mjs'), 'utf8');
    expect(doctor).toContain('docs/TROUBLESHOOTING.md');
  });
});
