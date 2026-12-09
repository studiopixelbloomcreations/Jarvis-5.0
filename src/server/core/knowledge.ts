import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Db } from './db.js';
import type { Env } from './env.js';
import type { GraphEdge, GraphNode, GraphSnapshot } from '../../shared/contracts.js';
import { resolveWithinRoots } from './paths.js';
import { logger, redact } from './logging.js';

const TEXT_EXTENSIONS = new Set(['.md', '.markdown', '.txt', '.mdx']);


export interface IndexReport {
  rootPath: string;
  scanned: number;
  inserted: number;
  updated: number;
  unchanged: number;
  removed: number;
  skipped: string[];
  links: number;
  errors: string[];
}

export interface SearchHit {
  noteId: string;
  title: string;
  category: string;
  tags: string[];
  path: string;
  snippet: string;
  score: number;
  updatedAt: string;
}

const splitTags = (raw: string | undefined): string[] =>
  (raw ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

const normalizeTitle = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Node identity is the canonical absolute file path — independent of which
 * indexed root it was discovered from, and independent of array position.
 */
export function stableNoteId(filePath: string): string {
  const canonical = path.resolve(filePath).split(path.sep).join('/');
  return 'note-' + crypto.createHash('sha1').update(canonical).digest('hex').slice(0, 16);
}

/**
 * Resolves a note id from a front-matter `id` field so that identity survives moves, renames and
 * restarts. A full `note-<16 hex>` value is used verbatim; any other well-formed token is hashed
 * with an `fm:` prefix so it cannot collide with a path-derived id. Returns null when unusable.
 */
export function frontMatterNoteId(fmId: string | null | undefined): string | null {
  if (!fmId) return null;
  const trimmed = fmId.trim();
  if (/^note-[0-9a-f]{16}$/.test(trimmed)) return trimmed;
  if (/^[A-Za-z0-9._-]{1,64}$/.test(trimmed)) {
    return 'note-' + crypto.createHash('sha1').update(`fm:${trimmed}`).digest('hex').slice(0, 16);
  }
  return null;
}

/**
 * Knowledge service — sole writer of the notes/links tables and the source of
 * every graph node the UI renders. Node ids are content-addressed from the
 * relative path, never from array position.
 */
export class KnowledgeService {
  constructor(
    private readonly db: Db,
    private readonly env: Env
  ) {}

  listSourceFolders(): Array<{ id: string; rootPath: string; kind: string; enabled: boolean; lastScanAt: string | null }> {
    return this.db.listIndexSources();
  }

  indexFolder(inputPath: string, categoryHint?: string): IndexReport {
    const root = resolveWithinRoots(this.env, inputPath, { mustExist: true });
    if (!fs.statSync(root).isDirectory()) throw new Error(`Not a directory: ${root}`);
    const sourceId = 'src-' + crypto.createHash('sha1').update(root).digest('hex').slice(0, 12);
    this.db.addIndexSource(sourceId, root, 'markdown');

    const report: IndexReport = { rootPath: root, scanned: 0, inserted: 0, updated: 0, unchanged: 0, removed: 0, skipped: [], links: 0, errors: [] };
    const seenIds = new Set<string>();
    const files: string[] = [];
    const walk = (dir: string): void => {
      if (files.length >= this.env.config.knowledge.indexMaxFiles) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch (err) {
        report.errors.push(`Unreadable directory ${dir}: ${(err as Error).message}`);
        return;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push(full);
        if (files.length >= this.env.config.knowledge.indexMaxFiles) return;
      }
    };
    walk(root);

    for (const file of files) {
      report.scanned += 1;
      try {
        const stat = fs.statSync(file);
        if (stat.size > this.env.config.knowledge.indexMaxFileBytes) {
          report.skipped.push(`${file} (exceeds ${this.env.config.knowledge.indexMaxFileBytes} bytes)`);
          continue;
        }
        // Strip a UTF-8 BOM before anything else. Windows editors (Notepad, PowerShell
        // `Out-File`, many generators) write one, and a leading BOM stops front matter and
        // `# Heading` detection: the title silently fell back to the file name and every
        // `[[wikilink]]` to that note failed to resolve. Normalising here fixes title,
        // category, content hash and link resolution in one place.
        const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
        if (raw.includes('\u0000')) {
          report.skipped.push(`${file} (binary content)`);
          continue;
        }
        const rel = path.relative(root, file);
        const realPath = fs.realpathSync(file);
        const rawMetaEarly = parseFrontMatter(raw);
        const declaredId = frontMatterNoteId(rawMetaEarly.id);
        if (declaredId && seenIds.has(declaredId)) {
          report.errors.push(`Duplicate front-matter id "${rawMetaEarly.id}" in ${rel} — indexed by path instead.`);
        }
        const id = declaredId && !seenIds.has(declaredId) ? declaredId : stableNoteId(realPath);
        seenIds.add(id);
        const contentHash = crypto.createHash('sha1').update(raw).digest('hex');
        const existing = this.db.getNote(id);
        if (existing && existing.contentHash === contentHash) {
          report.unchanged += 1;
          continue;
        }
        const meta = rawMetaEarly;
        const body = meta.body;
        const title = meta.title ?? firstHeading(body) ?? path.basename(file, path.extname(file));
        const category = meta.category ?? categoryHint ?? deriveCategory(rel);
        const excerpt = redact(body.replace(/[#>*_`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320));
        this.db.upsertNote({
          id,
          path: file,
          title: title.slice(0, 200),
          category: category.slice(0, 40),
          content: body,
          contentHash,
          excerpt,
          sourceKind: 'file',
          tags: (meta.tags ?? []).join(','),
          mtime: Math.floor(stat.mtimeMs),
          size: stat.size
        });
        if (existing) report.updated += 1;
        else report.inserted += 1;
      } catch (err) {
        report.errors.push(`Failed to index ${file}: ${(err as Error).message}`);
      }
    }

    // Remove notes from this root that the scan did not produce (deleted file, or identity moved
    // to a front-matter id). Nothing outside the scanned root is touched.
    for (const note of this.db.listNotes(5000)) {
      if (!note.path.startsWith(root + path.sep)) continue;
      if (!seenIds.has(note.id)) {
        this.db.deleteNote(note.id);
        report.removed += 1;
      }
    }

    report.links = this.rebuildLinks();
    this.db.touchIndexSource(sourceId);
    return report;
  }

  /** Recompute wikilink/title-reference edges for every indexed note. */
  /** Serialises a note back to disk, preserving front matter (used by edit/move). */
  private writeNoteFile(
    file: string,
    meta: { title: string; category: string; tags: string[]; created?: string; noteId?: string },
    body: string
  ): void {
    const lines = ['---'];
    if (meta.noteId) lines.push(`id: ${meta.noteId}`);
    lines.push(`title: ${meta.title}`, `category: ${meta.category}`);
    if (meta.tags.length > 0) lines.push(`tags: ${meta.tags.join(', ')}`);
    if (meta.created) lines.push(`created: ${meta.created}`);
    lines.push('---', '', body.replace(/\s+$/, '') + '\n');
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, lines.join('\n'), 'utf8');
    fs.renameSync(tmp, file);
  }

  /** Edits a note's body and/or metadata, then re-indexes it. */
  updateNote(
    id: string,
    patch: { title?: string; category?: string; tags?: string[]; content?: string }
  ): { noteId: string; title: string; tags: string[]; path: string } {
    const note = this.db.getNote(id);
    if (!note) throw new Error(`Unknown note: ${id}`);
    resolveWithinRoots(this.env, note.path, { mustExist: true });
    const meta = parseFrontMatter(fs.readFileSync(note.path, 'utf8'));
    const title = (patch.title ?? note.title).slice(0, 200);
    const category = (patch.category ?? note.category).slice(0, 40);
    const tags = patch.tags ?? splitTags(note.tags);
    const body = patch.content ?? meta.body;
    // Keep the declared identity (or adopt the current id) so the note survives the rewrite.
    this.writeNoteFile(note.path, { title, category, tags, created: meta.created, noteId: meta.id ?? id }, body);
    this.indexFolder(this.noteRoot(note.path), category);
    const updated = this.db.getNote(id) ?? this.db.listNotes(5000).find((n) => n.path === note.path);
    this.db.audit({ actor: 'user', action: 'NOTE_UPDATED', target: id, decision: 'ALLOW', detail: title });
    return { noteId: updated?.id ?? id, title: updated?.title ?? title, tags: splitTags(updated?.tags), path: note.path };
  }

  /** Moves or renames a note inside the allowed roots and re-indexes both sides. */
  moveNote(id: string, target: string): { from: string; to: string; noteId: string } {
    const note = this.db.getNote(id);
    if (!note) throw new Error(`Unknown note: ${id}`);
    const source = resolveWithinRoots(this.env, note.path, { mustExist: true });
    const wantsDir = target.endsWith(path.sep) || target.endsWith('/');
    const resolved = resolveWithinRoots(this.env, target, { mustExist: false });
    const destination = wantsDir ? path.join(resolved, path.basename(source)) : resolved;
    if (fs.existsSync(destination)) throw new Error(`Destination already exists: ${destination}`);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.renameSync(source, destination);
    this.db.deleteNote(id);
    this.repairFts();
    this.indexFolder(this.noteRoot(destination));
    const moved = this.db.listNotes(5000).find((n) => n.path === destination);
    this.db.audit({ actor: 'user', action: 'NOTE_MOVED', target: `${source} → ${destination}`, decision: 'ALLOW' });
    return { from: source, to: destination, noteId: moved?.id ?? '' };
  }

  /** Soft-deletes a note: the file moves to <data dir>/trash and can be restored. */
  deleteNote(id: string): { trashed: string; noteId: string } {
    const note = this.db.getNote(id);
    if (!note) throw new Error(`Unknown note: ${id}`);
    const source = resolveWithinRoots(this.env, note.path, { mustExist: true });
    const trashDir = path.join(this.env.dataDir, 'trash');
    fs.mkdirSync(trashDir, { recursive: true });
    const stamped = path.join(trashDir, `${Date.now()}-${path.basename(source)}`);
    fs.renameSync(source, stamped);
    this.db.deleteNote(id);
    this.repairFts();
    this.rebuildLinks();
    this.db.audit({ actor: 'user', action: 'NOTE_DELETED', target: id, decision: 'ALLOW', detail: `trash: ${stamped}` });
    return { trashed: stamped, noteId: id };
  }

  /** Restores a previously trashed file to its original folder and re-indexes it. */
  restoreNote(trashedPath: string, targetDir: string): { restored: string; noteId: string } {
    // The trash lives outside the owner's allowed roots on purpose (deleted files must not be
    // readable as normal notes), so restoring validates the trash directory explicitly.
    const trashRoot = path.join(this.env.dataDir, 'trash');
    const candidate = path.isAbsolute(trashedPath)
      ? path.resolve(trashedPath)
      : path.resolve(this.env.dataDir, trashedPath);
    const rootReal = fs.existsSync(trashRoot) ? fs.realpathSync(trashRoot) : trashRoot;
    const candidateReal = fs.existsSync(candidate) ? fs.realpathSync(candidate) : candidate;
    if (!candidateReal.startsWith(rootReal + path.sep)) throw new Error('Only files inside the trash can be restored.');
    if (!fs.existsSync(candidateReal) || !fs.statSync(candidateReal).isFile()) throw new Error('Trashed note not found.');
    const source = candidateReal;
    const dir = resolveWithinRoots(this.env, targetDir, { mustExist: false });
    fs.mkdirSync(dir, { recursive: true });
    const base = path.basename(source).replace(/^\d+-/, '');
    let destination = path.join(dir, base);
    if (fs.existsSync(destination)) destination = path.join(dir, `${Date.now()}-${base}`);
    fs.copyFileSync(source, destination);
    fs.rmSync(source);
    this.indexFolder(this.noteRoot(destination));
    const restored = this.db.listNotes(5000).find((n) => n.path === destination);
    this.db.audit({ actor: 'user', action: 'NOTE_RESTORED', target: destination, decision: 'ALLOW' });
    return { restored: destination, noteId: restored?.id ?? '' };
  }

  /** Notes matching a tag (case-insensitive), optionally filtered by category. */
  byTag(tag: string, category?: string): Array<{ id: string; title: string; category: string; tags: string[]; path: string }> {
    const needle = tag.toLowerCase();
    return this.db
      .listNotes(5000)
      .filter((n) => splitTags(n.tags).some((t) => t.toLowerCase() === needle))
      .filter((n) => (category ? n.category === category : true))
      .map((n) => ({ id: n.id, title: n.title, category: n.category, tags: splitTags(n.tags), path: n.path }));
  }

  /** The indexed root a note belongs to (used to scope re-indexing after an edit). */
  private noteRoot(file: string): string {
    const sources: Array<{ rootPath: string }> = this.listSourceFolders();
    const candidates = sources.filter((s) => file.startsWith(s.rootPath + path.sep));
    if (candidates.length === 0) return path.dirname(file);
    return candidates.sort((a, b) => b.rootPath.length - a.rootPath.length)[0]!.rootPath;
  }

  /** Removes links that point at notes which no longer exist, then rebuilds. */
  repairLinks(): { removed: number } {
    const removed = this.db.db
      .prepare('DELETE FROM note_links WHERE from_id NOT IN (SELECT id FROM notes) OR to_id NOT IN (SELECT id FROM notes)')
      .run().changes as number;
    this.rebuildLinks();
    return { removed };
  }

  rebuildLinks(): number {
    const notes = this.db.listNotes(5000);
    const byTitle = new Map<string, typeof notes>();
    for (const n of notes) {
      const key = normalizeTitle(n.title);
      const bucket = byTitle.get(key) ?? [];
      bucket.push(n);
      byTitle.set(key, bucket);
    }
    let total = 0;
    for (const note of notes) {
      const links: Array<{ id: string; toId: string; relation: string; confidence: number; origin: GraphEdge['origin'] }> = [];
      const seen = new Set<string>();
      const wiki = [...note.content.matchAll(/\[\[([^\]|#]{2,120})(?:\|[^\]]*)?\]\]/g)];
      for (const m of wiki) {
        const target = byTitle.get(normalizeTitle(m[1] ?? ''));
        for (const t of target ?? []) {
          if (t.id === note.id || seen.has(t.id)) continue;
          seen.add(t.id);
          links.push({ id: `edge-${note.id}-${t.id}-wiki`, toId: t.id, relation: 'wikilink', confidence: 0.95, origin: 'wikilink' });
        }
      }
      const lower = note.content.toLowerCase();
      for (const other of notes) {
        if (other.id === note.id || seen.has(other.id)) continue;
        const title = other.title.trim();
        if (title.length < 6) continue;
        if (lower.includes(title.toLowerCase())) {
          seen.add(other.id);
          links.push({ id: `edge-${note.id}-${other.id}-ref`, toId: other.id, relation: 'mentions', confidence: 0.6, origin: 'title_reference' });
        }
      }
      this.db.replaceLinksForNote(note.id, links);
      total += links.length;
    }
    return total;
  }

  search(q: string, limit = 12): SearchHit[] {
    return this.db.searchNotes(q, limit).map((r) => ({
      noteId: r.id,
      title: r.title,
      category: r.category,
      tags: splitTags(r.tags),
      path: r.path,
      snippet: redact(r.snippet ?? r.excerpt),
      // bm25 in SQLite returns negative values (more negative = better); expose a positive score.
      score: Number.isFinite(r.rank) ? Number(Math.abs(r.rank).toFixed(4)) : 0,
      updatedAt: r.updatedAt
    }));
  }

  capture(text: string, category: string, title?: string): { noteId: string; path: string; title: string; duplicate?: boolean } {
    // Idempotent capture: an identical body must never create a second file.
    const existing = this.db.findNoteByBody(text);
    if (existing) return { noteId: existing.id, path: existing.path, title: existing.title, duplicate: true };
    const dir = path.join(this.env.allowedRoots[0] ?? this.env.dataDir, 'captures');
    fs.mkdirSync(dir, { recursive: true });
    const safeTitle = (title ?? text.split('\n')[0] ?? 'Capture').slice(0, 80).replace(/[^\w\s\-.,:;!?'()]/g, '').trim() || 'Capture';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `${stamp} ${safeTitle}.md`;
    const filePath = path.join(dir, fileName);
    const body = `---\ntitle: ${safeTitle}\ncategory: ${category}\ncaptured: ${new Date().toISOString()}\n---\n\n${text}\n`;
    fs.writeFileSync(filePath, body, { encoding: 'utf8', flag: 'wx' });
    this.indexFolder(dir, category);
    const noteId = stableNoteId(fs.realpathSync(filePath));
    const stored = this.db.getNote(noteId);
    return { noteId, path: filePath, title: stored?.title ?? safeTitle };
  }

  snapshot(opts: { limitNodes?: number; category?: string | null; query?: string | null } = {}): GraphSnapshot {
    const limit = Math.min(Math.max(opts.limitNodes ?? 1500, 1), 5000);
    let rows = this.db.graphNodeRows();
    if (opts.category) rows = rows.filter((r) => r.category === opts.category);
    if (opts.query) {
      // The filter is the same relevance engine as search: full-text hits first, then a token
      // match over title/category/tags so that "backup runbook" still finds
      // "Backup and Restore Runbook". Literal substring matching hid real notes.
      const tokens = opts.query.toLowerCase().split(/\s+/).filter(Boolean);
      const ranks = new Map<string, number>();
      for (const [i, hit] of this.db.searchNotes(opts.query, 1000).entries()) ranks.set(hit.id, i);
      rows = rows.filter((r) => {
        if (ranks.has(r.id)) return true;
        const hay = `${r.title} ${r.category} ${r.tags} ${r.excerpt}`.toLowerCase();
        return tokens.length > 0 && tokens.every((t) => hay.includes(t));
      });
      rows.sort((a, b) => (ranks.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (ranks.get(b.id) ?? Number.MAX_SAFE_INTEGER));
    }
    const truncated = rows.length > limit;
    rows = rows.slice(0, limit);
    const idSet = new Set(rows.map((r) => r.id));
    const edges = this.db.listLinks().filter((e) => idSet.has(e.source) && idSet.has(e.target));
    const nodes: GraphNode[] = rows.map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      tags: splitTags(r.tags),
      excerpt: r.excerpt,
      sourceKind: r.sourceKind,
      sourcePath: r.path,
      contentHash: r.contentHash,
      updatedAt: r.updatedAt,
      degree: r.degree,
      provenance: `file:${r.path}`
    }));
    return {
      nodes,
      edges,
      categories: this.db.categoryCounts(),
      nodeCount: rows.length,
      edgeCount: edges.length,
      truncated,
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Drops note rows whose file no longer exists. Cheap (one stat per note) and
   * safe: only rows that point at a missing path inside an allowed root go.
   */
  reconcileMissing(): { removed: number } {
    let removed = 0;
    for (const note of this.db.listNotes(5000)) {
      const inside = this.env.allowedRoots.some((root) => note.path.startsWith(root));
      if (!inside) continue;
      if (fs.existsSync(note.path)) continue;
      this.db.deleteNote(note.id);
      removed += 1;
    }
    if (removed > 0) {
      this.repairFts();
      this.repairLinks();
      logger.info('knowledge reconciled with the filesystem', { removed });
    }
    return { removed };
  }

  /** Cheap totals for the status payload (never bounded by a render limit). */
  totals(): { notes: number; edges: number; categories: Array<{ name: string; count: number }> } {
    const c = this.db.counts();
    return { notes: c.notes, edges: c.edges, categories: this.db.categoryCounts() };
  }

  getNote(id: string): { id: string; title: string; category: string; content: string; path: string; updatedAt: string; contentHash: string } | null {
    const n = this.db.getNote(id);
    if (!n) return null;
    return { id: n.id, title: n.title, category: n.category, content: redact(n.content.slice(0, 8000)), path: n.path, updatedAt: n.updatedAt, contentHash: n.contentHash };
  }

  neighbours(id: string): { nodes: GraphNode[]; edges: GraphEdge[] } {
    const all = this.snapshot({ limitNodes: 5000 });
    const edges = all.edges.filter((e) => e.source === id || e.target === id);
    const ids = new Set(edges.flatMap((e) => [e.source, e.target]));
    ids.add(id);
    return { nodes: all.nodes.filter((n) => ids.has(n.id)), edges };
  }

  /** Repair the FTS index so it matches the notes table exactly. */
  repairFts(): { removed: number; added: number } {
    const orphans = this.db.db.prepare('SELECT note_id FROM notes_fts WHERE note_id NOT IN (SELECT id FROM notes)').all() as Array<{ note_id: string }>;
    for (const row of orphans) this.db.db.prepare('DELETE FROM notes_fts WHERE note_id = ?').run(row.note_id);
    const missing = this.db.db
      .prepare('SELECT id, title, content FROM notes WHERE id NOT IN (SELECT note_id FROM notes_fts)')
      .all() as Array<{ id: string; title: string; content: string }>;
    for (const row of missing) this.db.db.prepare('INSERT INTO notes_fts (note_id, title, body) VALUES (?,?,?)').run(row.id, row.title, row.content);
    return { removed: orphans.length, added: missing.length };
  }

  /** Invariants used by Gate 4 and by the health endpoint. */
  invariants(): { ok: boolean; checks: Array<{ name: string; pass: boolean; detail: string }> } {
    const checks: Array<{ name: string; pass: boolean; detail: string }> = [];
    const notes = this.db.listNotes(5000);
    const ids = notes.map((n) => n.id);
    checks.push({ name: 'unique_node_ids', pass: new Set(ids).size === ids.length, detail: `${ids.length} nodes` });
    const badId = notes.find((n) => !/^note-[0-9a-f]{16}$/.test(n.id));
    checks.push({ name: 'id_format', pass: !badId, detail: badId ? `malformed: ${badId.id}` : 'all ids content-addressed' });
    const dupPath = new Set(notes.map((n) => n.path)).size === notes.length;
    checks.push({ name: 'unique_paths', pass: dupPath, detail: `${new Set(notes.map((n) => n.path)).size}/${notes.length} distinct paths` });
    const noteIds = new Set(ids);
    const edges = this.db.listLinks();
    const orphans = edges.filter((e) => !noteIds.has(e.source) || !noteIds.has(e.target));
    checks.push({ name: 'edges_reference_existing_nodes', pass: orphans.length === 0, detail: `${orphans.length} dangling edges` });
    const ftsCount = (this.db.db.prepare('SELECT COUNT(*) AS c FROM notes_fts').get() as { c: number }).c;
    checks.push({ name: 'fts_in_sync', pass: ftsCount === notes.length, detail: `fts=${ftsCount} notes=${notes.length}` });
    return { ok: checks.every((c) => c.pass), checks };
  }
}

type FrontMatter = { id?: string; title?: string; category?: string; tags?: string[]; created?: string; body: string };

function parseFrontMatter(raw: string): FrontMatter {
  if (!raw.startsWith('---')) return { body: raw };
  const end = raw.indexOf('\n---', 3);
  if (end === -1) return { body: raw };
  const header = raw.slice(3, end);
  const body = raw.slice(end + 4).replace(/^\s*\n/, '');
  const out: FrontMatter = { body };
  for (const line of header.split('\n')) {
    const m = /^(\w+)\s*:\s*(.+)$/.exec(line.trim());
    if (!m) continue;
    const key = (m[1] ?? '').toLowerCase();
    const value = (m[2] ?? '').replace(/^["']|["']$/g, '').trim();
    if (key === 'id') out.id = value;
    if (key === 'title') out.title = value;
    if (key === 'category') out.category = value;
    if (key === 'created' || key === 'date') out.created = value;
    if (key === 'tags') {
      out.tags = value
        .replace(/^\[|\]$/g, '')
        .split(/[,\s]+/)
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean)
        .slice(0, 12);
    }
  }
  return out;
}

function firstHeading(body: string): string | undefined {
  const m = /^#\s+(.+)$/m.exec(body);
  return m?.[1]?.trim().slice(0, 120);
}

function deriveCategory(rel: string): string {
  const parts = rel.split(path.sep);
  if (parts.length <= 1) return 'General';
  // "01-Personal" → "Personal"; "08-Meeting-Notes" → "Meeting Notes".
  const raw = (parts[0] ?? 'General').replace(/^\d+[-_.\s]*/, '').replace(/[_-]+/g, ' ').trim();
  return (raw || 'General').replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 40);
}
