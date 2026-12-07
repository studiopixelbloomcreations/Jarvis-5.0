#!/usr/bin/env node
/**
 * End-to-end validation harness for the 55-note corpus.
 * Exercises only real HTTP routes — no direct database writes.
 *
 *   node scripts/verify-validation.mjs            # read-only checks + search matrix
 *   node scripts/verify-validation.mjs --mutate   # also runs update/move/delete/restore
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.JARVIS_BASE_URL || 'http://localhost:4173/api';
const TOKEN = process.env.JARVIS_TOKEN || fs.readFileSync(path.join(process.cwd(), 'data/token.txt'), 'utf8').trim();
const ROOT = path.join(process.cwd(), 'test-data/jarvis-validation');
const MUTATE = process.argv.includes('--mutate');

let pass = 0, fail = 0;
const ok = (label, cond, detail = '') => {
  if (cond) { pass += 1; console.log(`  PASS  ${label}${detail ? ' — ' + detail : ''}`); }
  else { fail += 1; console.log(`  FAIL  ${label}${detail ? ' — ' + detail : ''}`); }
};
const call = async (method, route, body) => {
  const res = await fetch(BASE + route, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-json */ }
  return { status: res.status, json, text };
};

const h = (t) => console.log(`\n=== ${t} ===`);

h('1. health and config');
const health = await call('GET', '/health');
ok('health endpoint', health.status === 200, `status ${health.status}`);
const cfg = await call('GET', '/config');
ok('public config endpoint', cfg.status === 200 && !!cfg.json?.appName, Object.keys(cfg.json ?? {}).join(','));
const cfgText = JSON.stringify(cfg.json ?? {});
ok('no secret material in public config', !/token|key|secret|password/i.test(cfgText), 'whitelisted keys only');

h('2. corpus on disk');
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); e.isDirectory() ? walk(f) : files.push(f); } };
walk(ROOT);
ok('exactly 55 markdown files', files.length === 55, `${files.length} files`);
const folders = fs.readdirSync(ROOT).filter((d) => fs.statSync(path.join(ROOT, d)).isDirectory());
ok('10 category folders', folders.length === 10, folders.length + ' folders');
const titles = files.map((f) => (/^title:\s*(.+)$/m.exec(fs.readFileSync(f, 'utf8')) ?? [])[1]);
ok('55 unique titles', new Set(titles).size === 55, `${new Set(titles).size} distinct`);
const ids = files.map((f) => (/^id:\s*(.+)$/m.exec(fs.readFileSync(f, 'utf8')) ?? [])[1]);
ok('55 unique ids', new Set(ids).size === 55, `${new Set(ids).size} distinct`);

h('3. import through the real path (re-import must be a no-op)');
const reimport = await call('POST', '/knowledge/index', { path: ROOT });
const rep = reimport.json?.report;
ok('re-import accepted', reimport.status === 200, JSON.stringify(rep && { scanned: rep.scanned, inserted: rep.inserted, updated: rep.updated, unchanged: rep.unchanged }));
ok('no duplicates created', rep && rep.inserted === 0 && rep.scanned === 55, `inserted ${rep?.inserted}, scanned ${rep?.scanned}`);
ok('no index errors', (rep?.errors ?? []).length === 0, (rep?.errors ?? []).join('; '));

h('4. persistence and graph');
const graph = (await call('GET', '/graph?limit=5000')).json;
const valNodes = graph.nodes.filter((n) => n.sourcePath.includes('jarvis-validation'));
ok('55 validation nodes after restart', valNodes.length === 55, `${valNodes.length} nodes`);
ok('edges present', graph.edgeCount > 0, `${graph.edgeCount} edges`);
ok('every node has tags', valNodes.every((n) => n.tags.length > 0), 'all tagged');
ok('no orphan nodes', valNodes.every((n) => n.degree > 0), 'all connected');
ok('node ids are stable hashes', valNodes.every((n) => /^note-[0-9a-f]{16}$/.test(n.id)), 'note-<sha1:16>');

h('5. search matrix');
const searches = [
  ['exact title', 'Backup and Restore Runbook', 'Backup and Restore Runbook'],
  ['partial word', 'fragment', 'Unsorted Fragments'],
  ['full-text phrase', 'tombstone set', 'CRDT Conflict Resolution Notes'],
  ['keyword', 'crdt', 'CRDT Conflict Resolution Notes'],
  ['tag-only', 'principle', 'Index Before You Organise'],
  ['multi-word', 'sqlite wal checkpoint', 'SQLite WAL Mode Tradeoffs'],
  ['ambiguous word', 'backup', 'Backup and Restore Runbook'],
  ['date', '2026-02-20', 'Deadline Tracker'],
  ['zero result', 'quantum chromodynamics lattice', null]
];
for (const [label, q, expect] of searches) {
  const r = await call('POST', '/knowledge/search', { q, limit: 6 });
  const hits = r.json?.hits ?? [];
  if (expect === null) ok(`${label} returns zero hits`, hits.length === 0, `${hits.length} hits`);
  else ok(`${label} ranks the right note first`, hits[0]?.title?.includes(expect), `${q} -> ${hits[0]?.title} (score ${hits[0]?.score})`);
}
const rel = await call('POST', '/knowledge/search', { q: 'sqlite wal', limit: 6 });
const scores = (rel.json?.hits ?? []).map((x) => x.score);
ok('scores are positive and descending', scores.every((s, i) => s > 0 && (i === 0 || s <= scores[i - 1])), scores.join(' > '));
const textLeak = JSON.stringify((await call('POST', '/knowledge/search', { q: 'token', limit: 3 })).json ?? {});
ok('search results contain no token values', !textLeak.includes(TOKEN), 'owner token absent');

h('6. note listing and filters');
const all = (await call('GET', '/notes')).json;
ok('notes listing returns the corpus', all.total >= 55, `${all.total} notes`);
const sci = (await call('GET', '/notes?category=Science')).json;
// The corpus grows with whatever the owner indexes, so the filter is checked against the server's
// own category totals instead of a count that was only correct for the 55-note dataset.
const caps = (await call('GET', '/status')).json.caps;
const scienceTotal = caps.categories.find((c) => c.name === 'Science')?.count ?? -1;
ok('category filter', sci.total === scienceTotal && sci.total > 0 && sci.total < all.total, `Science = ${sci.total} (status says ${scienceTotal}, corpus ${all.total})`);
const tagged = (await call('GET', '/notes?tag=checklist')).json;
ok('tag filter', tagged.total >= 3, `tag checklist = ${tagged.total}`);

if (MUTATE) {
  h('7. note CRUD through the API');
  const target = valNodes.find((n) => n.title === 'Index Before You Organise');
  const before = (await call('GET', `/notes/${target.id}`)).json;
  ok('read single note', before?.note?.title === target.title, before?.note?.title);
  ok('front matter tags preserved on read', (before?.note?.tags ?? []).includes('filing'), (before?.note?.tags ?? []).join(','));

  const upd = await call('PATCH', `/notes/${target.id}`, { tags: ['short', 'principle', 'filing', 'edited'], title: 'Index Before You Organise (rev A)' });
  ok('update title and tags', upd.status === 200 && upd.json.ok, JSON.stringify(upd.json && { tags: upd.json.tags, title: upd.json.title }));
  const onDisk = fs.readFileSync(path.join(ROOT, '10-Mixed-Content/index-before-you-organise.md'), 'utf8');
  ok('file on disk reflects the edit', onDisk.includes('edited') && onDisk.includes('(rev A)'), 'front matter rewritten');
  const afterEdit = (await call('POST', '/knowledge/search', { q: 'principle', limit: 3 })).json.hits;
  ok('re-indexed after edit (tag search finds it)', afterEdit[0]?.title?.includes('rev A'), afterEdit[0]?.title);

  const revert = await call('PATCH', `/notes/${target.id}`, { tags: ['short', 'principle', 'filing'], title: 'Index Before You Organise' });
  ok('revert edit', revert.status === 200, revert.json?.title);

  const moveDir = path.join(ROOT, '09-Tasks-and-Planning');
  const moved = await call('POST', `/notes/${target.id}/move`, { target: path.join(moveDir, 'index-before-you-organise.md') });
  ok('move note across folders', moved.status === 200 && moved.json.ok, moved.json?.to);
  const movedNote = (await call('GET', `/notes/${target.id}`)).json;
  // Explicit front-matter metadata wins over the folder hint; the folder only supplies a fallback.
  ok('category keeps the declared metadata after a move', movedNote?.note?.category === 'Mixed Content', movedNote?.note?.category);
  ok('note is readable from its new folder', movedNote?.note?.path?.includes('09-Tasks-and-Planning') === true, movedNote?.note?.path);
  const back = await call('POST', `/notes/${movedNote.note.id}/move`, { target: path.join(ROOT, '10-Mixed-Content', 'index-before-you-organise.md') });
  ok('move back', back.status === 200, back.json?.to);

  const del = await call('DELETE', `/notes/${target.id}`);
  ok('delete moves the note to trash', del.status === 200 && fs.existsSync(del.json.trashed), del.json?.trashed);
  const gone = (await call('GET', `/notes/${target.id}`)).json;
  ok('deleted note leaves the index', !gone.note, `status ${gone.error ?? 'ok'}`);
  const graphAfterDelete = (await call('GET', '/graph?limit=5000')).json;
  ok('graph drops the deleted node', !graphAfterDelete.nodes.some((n) => n.id === target.id), `${graphAfterDelete.nodeCount} nodes`);
  const noHits = (await call('POST', '/knowledge/search', { q: 'filing', limit: 5 })).json.hits;
  ok('deleted note is not searchable by its unique tag', !noHits.some((x) => x.title.startsWith('Index Before You Organise')), `${noHits.length} hits`);

  const restored = await call('POST', '/notes/restore', { trashedPath: del.json.trashed, targetDir: path.join(ROOT, '10-Mixed-Content') });
  ok('restore from trash', restored.status === 200 && fs.existsSync(restored.json?.restored ?? ''), restored.json?.restored ?? JSON.stringify(restored.json));
  const reFound = (await call('POST', '/knowledge/search', { q: 'filing', limit: 5 })).json.hits;
  ok('restored note is searchable again', reFound.some((x) => x.title.startsWith('Index Before You Organise')), `${reFound.length} hits`);
  const graphAfterRestore = (await call('GET', '/graph?limit=5000')).json;
  ok('corpus is whole again', graphAfterRestore.nodes.filter((n) => n.sourcePath.includes('jarvis-validation')).length === 55, `${graphAfterRestore.nodeCount} nodes`);
}

h('8. audit trail');
const audits = (await call('GET', '/audit?limit=40')).json;
const entries = audits.entries ?? audits.audit ?? [];
const actions = new Set(entries.map((e) => e.action));
if (MUTATE) {
  ok('note mutations are audited', ['NOTE_UPDATED', 'NOTE_MOVED', 'NOTE_DELETED', 'NOTE_RESTORED'].every((a) => actions.has(a)), [...actions].join(','));
} else {
  ok('audit endpoint readable', Array.isArray(entries), `${entries.length} entries`);
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
