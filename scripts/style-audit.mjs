#!/usr/bin/env node
/**
 * Style audit: proves that a UI change is confined to the screen it was meant for.
 *
 * Instead of comparing pixels (panels are overlays over the live graph, so the background legitimately
 * differs), this captures the *computed style of every element* on each screen — tag, class, box,
 * colour, font, border, shadow, opacity, radius — and diffs the two snapshots. If a stylesheet leaked
 * outside the graph, the diff shows exactly which elements changed.
 *
 * Usage: node scripts/style-audit.mjs --tag before --base http://localhost:4301
 *        node scripts/style-audit.mjs --tag after  --base http://localhost:4173
 *        node scripts/style-audit.mjs --diff
 */
import fs from 'node:fs';
import path from 'node:path';

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs', 'screenshots', 'graph-restyle');
fs.mkdirSync(OUT, { recursive: true });

const SNAPSHOT_SCRIPT = () => {
  const props = [
    'color', 'background-color', 'background-image', 'border-top-color', 'border-bottom-color',
    'border-left-color', 'border-right-color', 'border-top-width', 'border-top-style', 'border-radius',
    'box-shadow', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'line-height',
    'opacity', 'padding', 'margin', 'text-transform', 'display', 'position', 'z-index', 'filter', 'backdrop-filter'
  ];
  const out = [];
  const nodes = document.querySelectorAll('body *');
  for (const el of nodes) {
    if (el instanceof HTMLCanvasElement) continue;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const style = {};
    for (const p of props) style[p] = cs.getPropertyValue(p);
    out.push({
      tag: el.tagName.toLowerCase(),
      cls: (el.getAttribute('class') ?? '').slice(0, 120),
      label: (el.getAttribute('aria-label') ?? '').slice(0, 60),
      // Geometry is rounded so sub-pixel layout jitter does not count as a style change.
      box: [Math.round(rect.x / 4), Math.round(rect.y / 4), Math.round(rect.width / 4), Math.round(rect.height / 4)],
      style
    });
  }
  return out;
};

const capture = async (tag, base) => {
  const TOKEN = fs.readFileSync(path.join(ROOT, 'data', 'token.txt'), 'utf8').trim();
  const { chromium } = await import('/tmp/node_modules/playwright/index.mjs');
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 1600, height: 950 } });
  const page = await context.newPage();
  await page.goto(base, { waitUntil: 'networkidle' });
  if (await page.getByLabel('Owner token').count()) {
    await page.getByLabel('Owner token').fill(TOKEN);
    await page.getByLabel('Owner token').press('Enter');
    await page.waitForTimeout(3500);
  }
  await page.waitForSelector('canvas', { timeout: 30000 });
  await page.waitForTimeout(2500);

  const screens = {};
  // The graph screen itself, then every panel reachable from the rail.
  screens.graph = await page.evaluate(SNAPSHOT_SCRIPT);
  const panels = [
    { label: /workshop|tasks/i, name: 'workshop' },
    { label: /memory/i, name: 'memory' },
    { label: /settings/i, name: 'settings' },
    { label: /incidents/i, name: 'incidents' }
  ];
  for (const panel of panels) {
    const button = page.getByRole('button', { name: panel.label }).first();
    if (!(await button.count())) continue;
    await button.click();
    await page.waitForTimeout(1200);
    screens[panel.name] = await page.evaluate(SNAPSHOT_SCRIPT);
    const closer = page.locator('[aria-label^="Close"], button:has-text("Close")');
    if (await closer.count()) await closer.first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(700);
  }
  await browser.close();
  const file = path.join(OUT, `style-${tag}.json`);
  fs.writeFileSync(file, JSON.stringify({ tag, base, at: new Date().toISOString(), screens }, null, 2));
  console.log(`${tag}: ${Object.entries(screens).map(([k, v]) => `${k}=${v.length}`).join(' ')} → ${path.relative(ROOT, file)}`);
};

const diff = () => {
  const before = JSON.parse(fs.readFileSync(path.join(OUT, 'style-before.json'), 'utf8'));
  const after = JSON.parse(fs.readFileSync(path.join(OUT, 'style-after.json'), 'utf8'));
  const report = {};
  for (const screen of Object.keys(after.screens)) {
    const a = before.screens[screen] ?? [];
    const b = after.screens[screen] ?? [];
    let changed = 0;
    const samples = [];
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      const ea = a[i];
      const eb = b[i];
      if (!ea || !eb) {
        changed += 1;
        samples.push({ index: i, reason: 'element present on one side only' });
        continue;
      }
      if (JSON.stringify(ea) === JSON.stringify(eb)) continue;
      const keys = Object.keys(ea.style).filter((k) => ea.style[k] !== eb.style[k]);
      if (keys.length === 0 && JSON.stringify(ea.box) === JSON.stringify(eb.box)) continue;
      changed += 1;
      if (samples.length < 5) samples.push({ tag: eb.tag, cls: eb.cls, changed: keys });
    }
    report[screen] = { before: a.length, after: b.length, changed, samples };
  }
  fs.writeFileSync(path.join(OUT, 'style-diff.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
};

if (process.argv.includes('--diff')) diff();
else await capture(arg('--tag', 'after'), arg('--base', 'http://localhost:4173'));
