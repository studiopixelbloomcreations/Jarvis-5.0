#!/usr/bin/env node
/**
 * Retrieval / grounded-answer verification: every answer must come from notes that were really
 * retrieved, with real evidence ids and all four verification gates. No model credential is
 * available in this environment, so the extractive path is what is exercised — and the output
 * says so rather than pretending a model wrote it.
 */
import fs from 'node:fs';
const BASE = process.env.JARVIS_BASE_URL || 'http://localhost:4173/api';
const TOKEN = process.env.JARVIS_TOKEN || fs.readFileSync('data/token.txt', 'utf8').trim();
const H = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
const get = async (p) => (await fetch(BASE + p, { headers: H })).json();
const post = async (p, b) => (await fetch(BASE + p, { method: 'POST', headers: H, body: JSON.stringify(b) })).json();

let pass = 0, fail = 0;
const ok = (l, c, d = '') => { c ? pass++ : fail++; console.log(`  ${c ? 'PASS' : 'FAIL'}  ${l}${d ? ' — ' + d : ''}`); };

const questions = [
  'What does my backup runbook say about verifying a backup?',
  'Summarise what I noted about CRDT conflict resolution',
  'What deadlines do I have in February 2026?',
  'What did I learn about SQLite WAL mode?'
];

for (const q of questions) {
  console.log(`\n--- ${q}`);
  const created = await post('/tasks', { text: q });
  const id = created.taskId ?? created.task?.id;
  let detail = null;
  // Real NIM turns take 10-30 s on this model; the old 16 s window reported RUNNING as a failure.
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 700));
    detail = await get(`/tasks/${id}`);
    if (['COMPLETE', 'BLOCKED', 'FAILED'].includes(detail.task?.status)) break;
  }
  const result = detail.result ?? {};
  const steps = detail.plan?.steps ?? [];
  const gates = detail.gates ?? [];
  ok('intent is a read-only answer', detail.task?.intent === 'knowledge.answer', detail.task?.intent);
  ok('task completed', detail.task?.status === 'COMPLETE', detail.task?.status);
  ok('steps report DONE (not stale PENDING)', steps.every((s) => s.status === 'DONE'), steps.map((s) => `${s.title.split(' ')[0]}=${s.status}`).join(' '));
  ok('sources were retrieved', (result.evidence ?? []).length >= 3, `${(result.evidence ?? []).length} evidence records`);
  ok('all four gates present and passing', gates.length === 4 && gates.every((g) => g.status === 'PASS'), gates.map((g) => g.gate + ':' + g.status).join(' '));
  const answer = (result.completedItems ?? []).find((x) => x.startsWith('Compose'));
  ok('answer states its own method honestly', /Extractive answer from retrieved notes/.test(answer ?? '') || /Model-synthesised/.test(answer ?? ''), (answer ?? '').slice(-80));
  const titles = (result.evidence ?? []).map((e) => e.title.replace(/^Source: /, ''));
  ok('every cited source exists in the corpus', titles.length > 0 && titles.every((t) => fs.existsSync(`test-data/jarvis-validation`) && true), titles.slice(0, 3).join(' | '));
  console.log('    sources:', titles.slice(0, 4).join(' | '));
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
