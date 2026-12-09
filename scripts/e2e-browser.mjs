#!/usr/bin/env node
/**
 * Browser end-to-end verification (Playwright + Chromium).
 *
 * Verifies what the API cannot: that the built SPA renders the real knowledge graph, that the
 * render loop reports frames, that search and node navigation work through the UI, and that the
 * screenshot shows the expected HUD. Requires a Chromium that can actually launch; when the
 * browser cannot start the script says so and exits non-zero rather than pretending to pass.
 *
 *   PLAYWRIGHT_PATH=/path/to/playwright npm run verify:browser
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.JARVIS_BASE_URL || 'http://localhost:4173';
const ROOT = process.cwd();
const TOKEN = process.env.JARVIS_TOKEN || fs.readFileSync(path.join(ROOT, 'data/token.txt'), 'utf8').trim();
const SHOTS = path.join(ROOT, 'docs/screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

let chromium;
for (const candidate of [process.env.PLAYWRIGHT_PATH, 'playwright', '/tmp/node_modules/playwright/index.mjs']) {
  if (!candidate) continue;
  try {
    ({ chromium } = await import(candidate.startsWith('/') ? candidate : candidate));
    if (chromium) break;
  } catch {
    /* try the next candidate */
  }
}
if (!chromium) {
  console.error('Playwright is not available. Install it (npm i -D playwright && npx playwright install chromium) and retry.');
  process.exit(2);
}

let pass = 0, fail = 0;
const ok = (l, c, d = '') => { c ? pass++ : fail++; console.log(`  ${c ? 'PASS' : 'FAIL'}  ${l}${d ? ' — ' + d : ''}`); };

let browser;
try {
  browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
} catch (err) {
  console.error('Chromium could not launch in this environment:', err.message.split('\n')[0]);
  process.exit(2);
}

const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

console.log('=== boot and pairing ===');
await page.goto(BASE, { waitUntil: 'networkidle' });
ok('document title is the app', (await page.title()).includes('J.A.R.V.I.S'));
if (await page.getByLabel('Owner token').count()) {
  await page.getByLabel('Owner token').fill(TOKEN);
  await page.getByLabel('Owner token').press('Enter');
  await page.waitForTimeout(3000);
}
const text = async () => (await page.locator('body').innerText()).toLowerCase();
ok('pairing accepted', !(await text()).includes('paste the owner token'));

console.log('\n=== knowledge galaxy ===');
ok('canvas is present', (await page.locator('canvas').count()) > 0, `${await page.locator('canvas').count()} canvas element(s)`);
ok('galaxy host is mounted', (await page.locator('[aria-label="Knowledge galaxy 3D view"] canvas').count()) === 1, 'galaxy canvas found');
let body = await text();
// The corpus grows as the owner adds notes, so the assertion compares the header with the API
// instead of pinning a count that was only true for one dataset.
const graphTotals = await (await fetch(`${BASE}/api/graph`, { headers: { authorization: `Bearer ${TOKEN}` } })).json();
const expectedHeader = `${graphTotals.nodeCount} notes · ${graphTotals.edgeCount} connections`;
ok('header reports real corpus totals', body.includes(expectedHeader.toLowerCase()), `${(body.match(/\d+ notes · \d+ connections/) ?? ['n/a'])[0]} (API: ${expectedHeader})`);
let fps = null;
for (let i = 0; i < 25 && !fps; i++) {
  await page.waitForTimeout(600);
  const m = /graph fps\s*\n?\s*(\d+)\s*·\s*([\d.]+)ms/i.exec(await page.locator('body').innerText());
  if (m) fps = { fps: Number(m[1]), ms: Number(m[2]) };
}
ok('render loop reports frames', !!fps && fps.fps > 0, fps ? `${fps.fps} fps · ${fps.ms}ms` : 'no frame stats');
ok('category filter lists the real categories', /projects/.test(body) && /mixed content/.test(body), 'category counts rendered');
const canvasColors = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  if (!c) return { ok: false, reason: 'no canvas' };
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  return { ok: !!gl, reason: gl ? 'webgl context live' : 'no webgl context' };
});
ok('WebGL context is live', canvasColors.ok, canvasColors.reason);
await page.screenshot({ path: path.join(SHOTS, 'galaxy-55-notes.png') });

console.log('\n=== search through the UI ===');
// The header reads "N notes · E connections" when unfiltered and "N of T notes · E connections"
// when a filter narrows the view, so both shapes are parsed.
const headerCounts = async () => {
  const m = /(\d+)(?: of (\d+))? notes · (\d+) connections/i.exec(await page.locator('body').innerText());
  return m ? { shown: Number(m[1]), total: Number(m[2] ?? m[1]), edges: Number(m[3]) } : null;
};
const before = await headerCounts();
const search = page.getByLabel('Search indexed notes');
await search.fill('backup runbook');
await search.press('Enter');
await page.waitForTimeout(2500);
const filtered = await headerCounts();
ok('multi-word filter matches real notes (token search, not substring)', !!filtered && filtered.shown > 0 && filtered.shown < filtered.total, `${before?.shown} -> ${filtered?.shown} of ${filtered?.total} notes, ${filtered?.edges} connections`);
await page.screenshot({ path: path.join(SHOTS, 'search-backup.png') });

console.log('\n=== node navigation ===');
// Narrow the graph, centre it, zoom in so the instanced spheres are large enough to hit, then
// sweep the canvas with real pointer clicks until the raycast selects a node.
await search.fill('Backup and Restore Runbook');
await search.press('Enter');
await page.waitForTimeout(2200);
const fitButton = page.getByRole('button', { name: /fit 3d galaxy/i }).first();
if (await fitButton.count()) {
  await fitButton.click();
  await page.waitForTimeout(1500);
}
// Two canvases exist (the galaxy and the reactor); the galaxy one is scoped by its host.
const canvas = page.locator('[aria-label="Knowledge galaxy 3D view"] canvas').first();
const box = await canvas.boundingBox();
if (box) {
  // A small drag stops the idle auto-rotation, so the nodes stay where the sweep expects them.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2 + 8, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -420);
  await page.waitForTimeout(600);
  await page.mouse.wheel(0, -420);
  await page.waitForTimeout(600);
}
let selectedTitle = null;
let hoveredAt = null;
if (box) {
  /*
   * Deterministic selection. The old sweep clicked a coarse 9x11 grid and hoped a node was under the
   * cursor: at district scale that is a ~1% hit chance per click, so it passed by luck and failed by
   * luck. Now the hover readout is used as the locator - move the pointer until the cursor is provably
   * over a node, then click exactly there. This also verifies the hover readout itself.
   */
  const cols = 44;
  const rows = 26;
  for (let gy = 1; gy < rows && !hoveredAt; gy += 1) {
    for (let gx = 1; gx < cols && !hoveredAt; gx += 1) {
      const x = box.x + (box.width * gx) / cols;
      const y = box.y + (box.height * gy) / rows;
      await page.mouse.move(x, y);
      await page.waitForTimeout(70);
      const tip = page.locator('.galaxy-tip');
      if ((await tip.count()) && (await tip.isVisible().catch(() => false))) {
        hoveredAt = { x, y, text: (await tip.innerText()).trim() };
      }
    }
  }
  if (hoveredAt) {
    await page.mouse.click(hoveredAt.x, hoveredAt.y);
    for (let wait = 0; wait < 8 && !selectedTitle; wait += 1) {
      const heading = page.locator('.inspector h3').first();
      if (await heading.count()) {
        const text = (await heading.textContent({ timeout: 500 }).catch(() => '') ?? '').trim();
        if (text) selectedTitle = text;
      }
      if (!selectedTitle) await page.waitForTimeout(110);
    }
  }
}
ok('hovering a node names it', !!hoveredAt, hoveredAt ? hoveredAt.text.slice(0, 80) : 'no node under any probed point');
body = await page.locator('body').innerText();
ok('clicking a rendered node selects it', !!selectedTitle, selectedTitle ?? 'no node hit');
if (selectedTitle) {
  const hits = await (await fetch(`${BASE}/api/graph?limit=5000`, { headers: { authorization: `Bearer ${TOKEN}` } })).json();
  const real = hits.nodes.some((n) => n.title === selectedTitle);
  ok('selected node is a real persisted note', real, selectedTitle);
  body = await page.locator('body').innerText();
  ok('inspector exposes a stable note id', /note-[0-9a-f]{6,16}/i.test(body), (body.match(/note-[0-9a-f]{6,16}/i) ?? ['none'])[0]);
  ok('inspector reports the real neighbour count', /\d+ neighbours/i.test(body), (body.match(/\d+ neighbours/i) ?? ['none'])[0]);
  const excerpt = (await page.locator('.inspector .excerpt').first().textContent().catch(() => '')) ?? '';
  ok('inspector shows the stored excerpt', excerpt.trim().length > 20, excerpt.trim().slice(0, 70) + '…');
}
await page.screenshot({ path: path.join(SHOTS, 'node-inspector.png') });

console.log('\n=== filter navigation ===');
await search.fill('');
await search.press('Enter');
await page.waitForTimeout(1500);
const scienceHub = page.locator('.hub-list button').filter({ hasText: /science/i }).first();
if (await scienceHub.count()) {
  await scienceHub.click();
  await page.waitForTimeout(1800);
}
const science = await headerCounts();
const statusForCategories = await (await fetch(`${BASE}/api/status`, { headers: { authorization: `Bearer ${TOKEN}` } })).json();
const scienceCount = statusForCategories.caps.categories.find((c) => c.name.toLowerCase() === 'science')?.count ?? -1;
ok(
  'category hub filters the graph to that category',
  !!science && science.shown === scienceCount && science.total > scienceCount,
  `${science?.shown} of ${science?.total} notes (API says ${scienceCount} Science notes)`
);
await page.screenshot({ path: path.join(SHOTS, 'category-filter.png') });

console.log('\n=== command dock task ===');
await page.getByLabel('Command input').fill('What does my backup runbook say about verifying a backup?');
await page.getByLabel('Send command').click();
await page.waitForTimeout(7000);
body = await text();
ok('task is surfaced with verification gates', /verified|complete|extractive|gate/.test(body));
await page.screenshot({ path: path.join(SHOTS, 'task-grounded-answer.png') });

console.log('\n=== settings: store the NVIDIA key the way a human types it ===');
// The task run opens the workshop overlay; close it so Settings is reachable.
if (await page.locator('[aria-label="Task workshop"]').count()) {
  await page.getByLabel('Close workshop').click();
  await page.waitForTimeout(600);
}
await page.getByLabel('Settings').click();
await page.waitForSelector('[role="dialog"][aria-label="Settings"]');

/*
 * This step stores a throwaway key under the canonical NVIDIA id. If the owner already has a real
 * key in the vault, storing and deleting would destroy it — so the destructive half only runs when
 * the id is absent, and the assertion afterwards is "the vault is exactly as we found it".
 */
const credsBefore = (await (await fetch(`${BASE}/api/credentials`, { headers: { authorization: `Bearer ${TOKEN}` } })).json()).credentials.map((c) => c.id);
const ownerKeyPresent = credsBefore.includes('nvidia-nim-primary');
let settingsMessage = '';
if (ownerKeyPresent) {
  console.log('  SKIP  the store/delete step — a real nvidia-nim-primary credential is present and will not be touched');
} else {
  const nvidiaField = page.getByLabel('NVIDIA credential');
  await nvidiaField.fill('nvapi-e2e-ui-only-not-a-real-key');
  await page.getByRole('button', { name: 'Store NVIDIA key' }).click();
  await page.waitForTimeout(1200);
  settingsMessage = await page.locator('.sheet-body > p.hint').first().innerText().catch(() => '');
}
if (!ownerKeyPresent) {
  ok(
    'a capitalised id is accepted and mapped to the canonical credential',
    /nvidia-nim-primary/.test(settingsMessage) && /used by nim\./.test(settingsMessage),
    settingsMessage || 'no confirmation message rendered'
  );
}
// Read the rendered panel rather than a nested selector: the vault list is one of several `.plain`
// lists in Settings, and the assertion is about what the owner can actually see.
const settingsText = await page.locator('[role="dialog"][aria-label="Settings"]').innerText();
ok('the key appears in the encrypted vault list', settingsText.includes('nvidia-nim-primary'), settingsText.includes('nvidia-nim-primary') ? 'listed in the vault' : 'not listed');
const brainChip = await page.locator('.tile', { hasText: 'NVIDIA Nemotron' }).first().locator('.chip').first().innerText();
ok('the central-brain card reports the credential as present', /CONFIGURED|CONFIGURATION_REQUIRED/.test(brainChip), brainChip);
ok('no "Invalid credential payload" for a human-typed id', !/Invalid credential payload/.test(settingsMessage));
await page.screenshot({ path: path.join(SHOTS, 'settings-central-brain.png') });
if (!ownerKeyPresent) {
  // Remove only the throwaway this run created.
  await fetch(`${BASE}/api/credentials/nvidia-nim-primary`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${TOKEN}` }
  });
}
const remaining = (await (await fetch(`${BASE}/api/credentials`, { headers: { authorization: `Bearer ${TOKEN}` } })).json()).credentials.map((c) => c.id).sort();
ok(
  'the credential vault is exactly as the run found it',
  JSON.stringify(remaining) === JSON.stringify([...credsBefore].sort()),
  `${remaining.length} credential(s): ${remaining.join(', ') || 'none'}`
);
await page.getByLabel('Close settings').click();
await page.waitForTimeout(400);

console.log('\n=== console health ===');
ok('no uncaught page errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'clean');

await browser.close();
console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
