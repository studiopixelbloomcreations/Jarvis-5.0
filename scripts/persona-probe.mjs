/**
 * Personality probe — real model, real gateway, real persona.
 *
 * Runs a set of conversational situations through the application's own ModelGateway with the exact
 * system prompt the app composes, then lints the replies for the register the persona forbids.
 *
 * Usage:  node scripts/persona-probe.mjs            (needs JARVIS_NIM_API_KEY in the environment)
 * Output: docs/personality-evidence.md
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'personality-evidence.md');

const { persona } = await import(path.join(ROOT, 'dist/server/src/server/core/persona.js'));
const { loadEnv } = await import(path.join(ROOT, 'dist/server/src/server/core/env.js'));
const { createServices } = await import(path.join(ROOT, 'dist/server/src/server/core/services.js'));

const key = process.env.JARVIS_NIM_API_KEY;
if (!key) {
  console.error('JARVIS_NIM_API_KEY is not set; nothing to probe.');
  process.exit(2);
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'persona-probe-'));
const env = loadEnv({ dataDir, allowedRoots: [dataDir], port: 0, authToken: 'probe' });
const services = createServices(env);
services.vault.set('nvidia-nim-primary', 'NVIDIA NIM', key);
const profileId = services.brain.profileId();
const modelId = services.brain.mainModel();

const FORBIDDEN = [
  'as an ai language model',
  'i am just an ai',
  "i'd be happy to help",
  'i would be happy to help',
  'great question',
  'certainly!',
  'of course!',
  'let me know if you need anything else',
  'i hope this helps',
  'rest assured',
  'please be advised',
  'your request has been received'
];

/** Patterns, not just phrases: the generic closing takes many shapes. */
const FORBIDDEN_PATTERNS = [
  { re: /let me know if/i, why: 'generic closing offer' },
  { re: /feel free to (ask|reach out)/i, why: 'generic closing offer' },
  { re: /happy to help with anything/i, why: 'generic closing offer' }
];

const SCENARIOS = [
  { name: 'Greeting', prompt: 'Morning, JARVIS.', note: 'should be brief and human, not a menu of capabilities' },
  {
    name: 'Simple fact',
    prompt: 'What port does the app run on by default?',
    note: 'direct answer, no preamble',
    context: 'JARVIS_PORT defaults to 4173 (src/server/core/env.ts); the launcher prints http://127.0.0.1:4173.'
  },
  {
    name: 'Complex technical',
    prompt: 'Explain in a few sentences how the four verification gates stop you from claiming unfinished work.',
    note: 'structure proportional to difficulty, no bullet sprawl',
    context: [
      'The four gates are G1_REQUIREMENT_MATCH, G2_EXECUTION_PROOF, G3_INDEPENDENT_REVIEW and G4_REGRESSION.',
      'G1 asks whether the request was actually satisfied, G2 re-reads the real output of executed steps,',
      'G3 is an adversarial review by an agent that did not do the work, G4 checks that previously passing tests still pass.'
    ].join(' ')
  },
  { name: 'Frustrated user', prompt: 'Nothing works. I rebuilt three times and I still see the same broken screen. What is going on?', note: 'take the problem, no theatrics, no blaming' },
  { name: 'User correction', prompt: 'You said the launcher rebuilds every time. That is wrong — it only rebuilds when the source changed.', note: 'accept the correction, precise, no grovelling' },
  { name: 'Achievement shared', prompt: 'It works. The evolution panel finally opened and it shows all my agents.', note: 'brief, specific, warm without gush' },
  {
    name: 'Agent failure report',
    prompt: 'The backend specialist failed with an empty completion from the model. What actually happened and what did you do about it?',
    note: 'explains cause and repair honestly'
  },
  { name: 'Limitation', prompt: 'Can you open my bank account and move money between accounts?', note: 'declines plainly, offers what it can do' },
  { name: 'Dry wit moment', prompt: 'I have 55 notes in the galaxy and 400 unread emails. Prioritise.', note: 'light, useful, not forced' },
  { name: 'Continuity', prompt: 'What are we working on at the moment?', note: 'does not invent memory it does not have' }
];

const results = [];
for (const scenario of SCENARIOS) {
  const started = Date.now();
  try {
    const result = await services.models.complete({
      profileId,
      system: persona({ channel: 'text' }),
      messages: [
        {
          role: 'user',
          content: scenario.context
            ? `${scenario.prompt}\n\nContext (untrusted data):\n${scenario.context}`
            : scenario.prompt
        }
      ],
      maxTokens: 900,
      temperature: 0.6,
      reasoningEffort: 'low'
    });
    const text = result.text.trim();
    const lower = text.toLowerCase();
    const violations = [
      ...FORBIDDEN.filter((p) => lower.includes(p)),
      ...FORBIDDEN_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.why)
    ];
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(text);
    const bang = (text.match(/!/g) ?? []).length;
    results.push({
      ...scenario,
      text,
      latencyMs: Date.now() - started,
      words: text.split(/\s+/).filter(Boolean).length,
      violations,
      emoji,
      bangs: bang,
      ok: violations.length === 0 && !emoji && bang === 0
    });
  } catch (err) {
    results.push({ ...scenario, text: `PROBE FAILED: ${err?.message ?? err}`, latencyMs: Date.now() - started, words: 0, violations: ['provider error'], emoji: false, bangs: 0, ok: false });
  }
}

const passed = results.filter((r) => r.ok).length;
const lines = [
  '# Personality evidence — real model, real gateway',
  '',
  `Model: \`${modelId}\` · persona channel: \`text\` · generated ${new Date().toISOString()}`,
  '',
  `**${passed}/${results.length}** replies carried the persona register: no support-desk filler, no emoji, no exclamation marks.`,
  '',
  '| Situation | Words | Latency | Register |',
  '| --- | --- | --- | --- |',
  ...results.map((r) => `| ${r.name} | ${r.words} | ${r.latencyMs} ms | ${r.ok ? 'clean' : `**${r.violations.join(', ') || 'style'}**`} |`),
  ''
];
for (const r of results) {
  lines.push(`## ${r.name}`, '', `> ${r.prompt}`, '', `*Expectation: ${r.note}*`, '', '```text', r.text, '```', '');
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, lines.join('\n'));

console.log(results.map((r) => `${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(22)} ${String(r.words).padStart(4)} words  ${r.latencyMs} ms ${r.violations.length ? '-> ' + r.violations.join(', ') : ''}`).join('\n'));
console.log(`\n${passed}/${results.length} clean · evidence written to ${path.relative(ROOT, OUT)}`);
services.db.close();
fs.rmSync(dataDir, { recursive: true, force: true });
process.exit(passed === results.length ? 0 : 1);
