#!/usr/bin/env node
/**
 * Visual audit for the Knowledge Graph restyle.
 *
 * Captures the same screens against two servers (before/after) so the claim "only the graph changed"
 * can be checked by eye and by pixel diff. Screens: galaxy (graph), tasks/workshop, settings, memory.
 *
 * Usage: node scripts/visual-audit.mjs --tag before --base http://localhost:4301
 *        node scripts/visual-audit.mjs --tag after  --base http://localhost:4173
 */
import fs from 'node:fs';
import path from 'node:path';

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const TAG = arg('--tag', 'after');
const BASE = arg('--base', 'http://localhost:4173');
const ROOT = process.cwd();
const TOKEN = process.env.JARVIS_TOKEN || fs.readFileSync(path.join(ROOT, 'data/token.txt'), 'utf8').trim();
const OUT = path.join(ROOT, 'docs', 'screenshots', 'graph-restyle');
fs.mkdirSync(OUT, { recursive: true });

const { chromium } = await import('/tmp/node_modules/playwright/index.mjs');
const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
});
const context = await browser.newContext({ viewport: { width: 1600, height: 950 }, permissions: ['microphone'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});

await page.goto(BASE, { waitUntil: 'networkidle' });
if (await page.getByLabel('Owner token').count()) {
  await page.getByLabel('Owner token').fill(TOKEN);
  await page.getByLabel('Owner token').press('Enter');
  await page.waitForTimeout(3500);
}
await page.waitForSelector('canvas', { timeout: 30000 });
await page.waitForTimeout(5000);

const shots = [];
const shot = async (name) => {
  const file = path.join(OUT, `${TAG}-${name}.png`);
  await page.screenshot({ path: file });
  shots.push(file);
  return file;
};

await shot('galaxy');

// Open each panel through the existing UI and capture it.
const panels = [
  { label: /workshop|tasks/i, name: 'workshop' },
  { label: /memory/i, name: 'memory' },
  { label: /settings/i, name: 'settings' },
  { label: /incidents/i, name: 'incidents' }
];
for (const panel of panels) {
  const button = page.getByRole('button', { name: panel.label }).first();
  if (await button.count()) {
    await button.click();
    await page.waitForTimeout(1800);
    await shot(panel.name);
    // Close whatever dialog opened, using its own close control (Escape is not bound).
    const closers = page.locator('[aria-label^="Close"], button:has-text("Close")');
    if (await closers.count()) {
      await closers.first().click({ timeout: 5000 }).catch(() => {});
    }
    await page.waitForTimeout(900);
  } else {
    console.log(`  panel not found: ${panel.name}`);
  }
}

await browser.close();
fs.writeFileSync(path.join(OUT, `${TAG}-report.json`), JSON.stringify({ tag: TAG, base: BASE, at: new Date().toISOString(), shots, errors }, null, 2));
console.log(`${TAG}: ${shots.length} screenshot(s) in ${path.relative(ROOT, OUT)}, console errors: ${errors.length}`);
for (const e of errors.slice(0, 5)) console.log('  -', e);
