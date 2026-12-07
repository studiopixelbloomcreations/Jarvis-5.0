#!/usr/bin/env node
/**
 * Reproduce exactly what the browser shows: pairing, graph totals, the LEARN/index button and the
 * Live voice start. Prints every console error, every non-2xx response and the response bodies so
 * the cause is observed rather than guessed.
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.JARVIS_BASE_URL || 'http://localhost:4173';
const ROOT = process.cwd();
const TOKEN = process.env.JARVIS_TOKEN || fs.readFileSync(path.join(ROOT, 'data/token.txt'), 'utf8').trim();

const { chromium } = await import('/tmp/node_modules/playwright/index.mjs');
const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
});
const context = await browser.newContext({ viewport: { width: 1600, height: 950 }, permissions: ['microphone'] });
const page = await context.newPage();

const consoleErrors = [];
const failures = [];
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`console: ${m.text()}`); });
page.on('response', async (r) => {
  const url = r.url();
  if (!url.includes('/api/')) return;
  if (r.status() >= 400) {
    let body = '';
    try { body = (await r.text()).slice(0, 400); } catch { /* ignore */ }
    failures.push(`${r.status()} ${r.request().method()} ${url.replace(BASE, '')} :: ${body}`);
  }
});

await page.goto(BASE, { waitUntil: 'networkidle' });
if (await page.getByLabel('Owner token').count()) {
  await page.getByLabel('Owner token').fill(TOKEN);
  await page.getByLabel('Owner token').press('Enter');
  await page.waitForTimeout(3500);
}
const header = async () => {
  const t = await page.locator('body').innerText();
  const m = /(\d+)(?: of (\d+))? notes · (\d+) connections/i.exec(t);
  return m ? `${m[1]}${m[2] ? ' of ' + m[2] : ''} notes · ${m[3]} connections` : 'header not found';
};
console.log('header after pairing:', await header());
console.log('voice footer:', (/voice [^\n]*/i.exec(await page.locator('body').innerText()) ?? ['n/a'])[0]);

/* ---- LEARN / index ---- */
const learn = page.getByRole('button', { name: /learn/i }).first();
if (await learn.count()) {
  const resp = page.waitForResponse((r) => r.url().includes('/api/knowledge/index'), { timeout: 20000 }).catch(() => null);
  await learn.click();
  const r = await resp;
  if (r) {
    console.log('LEARN ->', r.status(), (await r.text()).slice(0, 300));
  } else {
    console.log('LEARN -> no request observed');
  }
  await page.waitForTimeout(2500);
  console.log('header after LEARN:', await header());
  const toast = await page.locator('text=/Indexed|error|failed/i').first().textContent().catch(() => null);
  console.log('toast:', toast);
}

/* ---- Live voice ---- */
console.log('\n--- live voice ---');
const voiceResp = page.waitForResponse((r) => r.url().includes('/api/voice/start'), { timeout: 20000 }).catch(() => null);
const mic = page.getByRole('button', { name: /toggle microphone/i }).first();
if (await mic.count()) {
  await mic.click();
  const r = await voiceResp;
  if (r) console.log('voice/start ->', r.status(), (await r.text()).slice(0, 600));
  else console.log('voice/start -> no request observed');
} else {
  console.log('no voice button matched; buttons:', (await page.getByRole('button').allTextContents()).slice(0, 20));
}
await page.waitForTimeout(6000);
console.log('voice footer after start:', (/voice [^\n]*/i.exec(await page.locator('body').innerText()) ?? ['n/a'])[0]);
const orb = page.getByRole('button', { name: /voice status/i }).first();
if (await orb.count()) console.log('orb title:', await orb.getAttribute('title'));
const keys = await page.evaluate(() => Object.keys(localStorage));
console.log('localStorage keys:', keys.join(', '));
const modal = await page.locator('[role="dialog"]').first().textContent().catch(() => null);
if (modal) console.log('dialog:', modal.slice(0, 400));

console.log('\n--- console errors ---');
console.log(consoleErrors.length ? consoleErrors.join('\n') : 'none');
console.log('\n--- failed API calls ---');
console.log(failures.length ? failures.join('\n') : 'none');

await page.screenshot({ path: path.join(ROOT, 'docs/screenshots/repro-ui.png') });
await browser.close();
