import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bus } from './events.js';
import { logger } from './logging.js';
import type { Db } from './db.js';
import type { Env } from './env.js';
import type { KnowledgeService } from './knowledge.js';

export const NOTE_EXTENSIONS = new Set(['.md', '.markdown', '.txt', '.mdx']);

export interface WatchStatus {
  running: boolean;
  roots: Array<{ root: string; watching: boolean; lastEventAt: string | null; lastScanAt: string | null; eventsSeen: number }>;
  queue: ReturnType<Db['queueStats']>;
  debounceMs: number;
  reconcileMs: number;
  lastReconcileAt: string | null;
  lastError: string | null;
}

export interface ScanResult {
  scanned: number;
  enqueuedUpserts: number;
  enqueuedDeletes: number;
  renamed: number;
  unchanged: number;
  errors: string[];
}

/**
 * Automatic, persistent monitoring of the configured notes workspace.
 *
 * Design rules:
 *  - Only the authorized roots are watched. Nothing else on the machine is observed.
 *  - A filesystem event is a *hint*, never a fact: every event is debounced and then the file is
 *    hashed, and work is only queued when the hash differs from what the database already has.
 *  - Work is written to a SQLite queue (`note_queue`), so a crash or restart loses nothing.
 *  - A periodic reconciliation walks the tree and diffs it against the database, which covers
 *    missed events, coalesced notifications and filesystems that do not report reliably.
 */
export class WorkspaceWatcher {
  private watchers: fs.FSWatcher[] = [];
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private reconcileTimer: NodeJS.Timeout | null = null;
  private draining = false;
  private running = false;
  private lastError: string | null = null;
  private lastReconcileAt: string | null = null;
  /** True when the platform cooperates with recursive watching; otherwise we watch per folder. */
  private recursiveSupported = true;

  constructor(
    private readonly db: Db,
    private readonly env: Env,
    private readonly knowledge: KnowledgeService,
    private readonly options: { debounceMs?: number; reconcileMs?: number; onQueued?: (noteId: string | null, path: string) => void } = {}
  ) {}

  private get debounceMs(): number {
    return this.options.debounceMs ?? 600;
  }

  private get reconcileMs(): number {
    return this.options.reconcileMs ?? 60_000;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastError = null;
    for (const root of this.env.allowedRoots) {
      if (!fs.existsSync(root)) continue;
      this.watchRoot(root);
    }
    this.reconcileTimer = setInterval(() => {
      try {
        this.reconcile();
      } catch (err) {
        this.lastError = (err as Error).message;
      }
    }, this.reconcileMs);
    if (typeof this.reconcileTimer.unref === 'function') this.reconcileTimer.unref();
    // A first sweep at boot closes the gap left by any period when the process was not running.
    try {
      this.reconcile();
    } catch (err) {
      this.lastError = (err as Error).message;
    }
    logger.info('workspace watcher started', { roots: this.env.allowedRoots, debounceMs: this.debounceMs, reconcileMs: this.reconcileMs });
  }

  stop(): void {
    this.running = false;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    for (const watcher of this.watchers) {
      try {
        watcher.close();
      } catch {
        /* already closed */
      }
    }
    this.watchers = [];
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
    this.reconcileTimer = null;
    this.draining = false;
  }

  status(): WatchStatus {
    const states = new Map(this.db.listWatchState().map((s) => [s.root, s]));
    return {
      running: this.running,
      roots: this.env.allowedRoots.map((root) => ({
        root,
        watching: this.watchers.length > 0 && this.running,
        lastEventAt: states.get(root)?.lastEventAt ?? null,
        lastScanAt: states.get(root)?.lastScanAt ?? null,
        eventsSeen: states.get(root)?.eventsSeen ?? 0
      })),
      queue: this.db.queueStats(),
      debounceMs: this.debounceMs,
      reconcileMs: this.reconcileMs,
      lastReconcileAt: this.lastReconcileAt,
      lastError: this.lastError
    };
  }

  /** Full reconciliation sweep. Safe to call at any time; used by tests and by the API. */
  reconcile(): ScanResult {
    const result: ScanResult = { scanned: 0, enqueuedUpserts: 0, enqueuedDeletes: 0, renamed: 0, unchanged: 0, errors: [] };
    const seen = new Map<string, { hash: string; noteId: string | null }>();
    for (const root of this.env.allowedRoots) {
      if (!fs.existsSync(root)) continue;
      this.walk(root, (file) => {
        const hash = this.hashFile(file);
        if (!hash) return;
        result.scanned += 1;
        const existing = this.db.getNoteByPath(file);
        seen.set(file, { hash, noteId: existing?.id ?? null });
        if (existing && existing.contentHash === hash) {
          result.unchanged += 1;
          return;
        }
        if (this.db.enqueueNote({ noteId: existing?.id ?? null, path: file, op: 'UPSERT', contentHash: hash })) {
          result.enqueuedUpserts += 1;
        }
      });
      this.db.touchWatchState(root, { scan: true });
    }

    // Notes the database holds but the filesystem no longer has.
    for (const note of this.db.listNotes(20000)) {
      if (!note.path.startsWith(this.env.dataDir) && !this.env.allowedRoots.some((r) => note.path.startsWith(r + path.sep))) continue;
      if (seen.has(note.path)) continue;
      if (fs.existsSync(note.path)) continue;
      // Rename detection: the same bytes now live at another path that the database does not know.
      const twin = [...seen.entries()].find(([file, meta]) => meta.hash === note.contentHash && !meta.noteId && file !== note.path);
      if (twin) {
        const repointed = this.db.repointNotePath(note.id, twin[0]);
        if (repointed) {
          seen.set(twin[0], { hash: note.contentHash, noteId: note.id });
          result.renamed += 1;
          logger.info('note renamed', { from: note.path, to: twin[0] });
          continue;
        }
      }
      if (!note.path.startsWith(this.env.dataDir)) {
        if (this.db.enqueueNote({ noteId: note.id, path: note.path, op: 'DELETE', contentHash: note.contentHash })) {
          result.enqueuedDeletes += 1;
        }
      }
    }

    this.lastReconcileAt = new Date().toISOString();
    if (result.enqueuedUpserts + result.enqueuedDeletes > 0) {
      bus.publish({ type: 'knowledge.watch', payload: { ...result, at: this.lastReconcileAt } });
    }
    return result;
  }

  /** Queues an immediate scan (API entry point). */
  scanNow(): ScanResult {
    const result = this.reconcile();
    this.drain();
    return result;
  }

  /**
   * Processes queued items by re-indexing the containing folder. `indexFolder` remains the single
   * writer for notes and edges, so a watcher-driven update and a manual LEARN cannot diverge.
   */
  drain(): { processed: number; failed: number } {
    if (this.draining) return { processed: 0, failed: 0 };
    this.draining = true;
    let processed = 0;
    let failed = 0;
    try {
      for (;;) {
        const item = this.db.claimNextQueueItem();
        if (!item) break;
        try {
          if (item.op === 'DELETE') {
            const dir = path.dirname(item.path);
            if (fs.existsSync(dir)) this.knowledge.indexFolder(dir);
            else if (item.noteId) this.db.deleteNote(item.noteId);
            if (item.noteId) this.db.deleteIntelligence(item.noteId);
          } else {
            const dir = path.dirname(item.path);
            if (!fs.existsSync(item.path)) {
              // Vanished between queueing and processing: treat as a delete, never as success.
              this.db.finishQueueItem(item.id, 'DONE', 'file disappeared before processing');
              processed += 1;
              continue;
            }
            this.knowledge.indexFolder(dir);
            const note = this.db.getNoteByPath(item.path);
            if (note) this.options.onQueued?.(note.id, note.path);
          }
          this.db.finishQueueItem(item.id, 'DONE');
          processed += 1;
        } catch (err) {
          failed += 1;
          const message = (err as Error).message;
          this.lastError = message;
          const state = item.attempts >= 3 ? 'FAILED' : 'PENDING';
          this.db.finishQueueItem(item.id, state, message.slice(0, 400));
          logger.warn('queue item failed', { path: item.path, op: item.op, attempts: item.attempts, error: message });
        }
      }
    } finally {
      this.draining = false;
    }
    return { processed, failed };
  }

  /* ------------------------------------------------------------------ */

  private watchRoot(root: string): void {
    try {
      const watcher = fs.watch(root, { recursive: true, persistent: false }, (_event, filename) => {
        if (!filename) return;
        const target = path.join(root, String(filename));
        this.onEvent(root, target);
      });
      watcher.on('error', (err) => {
        this.lastError = (err as Error).message;
        logger.warn('watcher error', { root, error: this.lastError });
      });
      this.watchers.push(watcher);
    } catch (err) {
      // Recursive watching is not available on every platform/filesystem: fall back to per-folder
      // watchers, which is more expensive but correct.
      this.recursiveSupported = false;
      this.lastError = `recursive watch unavailable (${(err as Error).message}); falling back to per-folder watchers`;
      logger.warn('recursive watch unavailable, falling back', { root });
      this.watchEachFolder(root);
    }
  }

  private watchEachFolder(root: string): void {
    const stack = [root];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      try {
        const watcher = fs.watch(dir, { persistent: false }, (_event, filename) => {
          if (!filename) return;
          this.onEvent(root, path.join(dir, String(filename)));
          // A new subfolder appears as a rename inside `dir`: pick it up.
          const candidate = path.join(dir, String(filename));
          if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) this.watchEachFolder(candidate);
        });
        watcher.on('error', () => this.watchers.splice(this.watchers.indexOf(watcher), 1));
        this.watchers.push(watcher);
      } catch {
        /* the folder disappeared between listing and watching */
      }
      for (const entry of this.safeReaddir(dir)) {
        if (entry.isDirectory()) stack.push(path.join(dir, entry.name));
      }
    }
  }

  private onEvent(root: string, target: string): void {
    const base = path.basename(target);
    if (base.startsWith('.')) return;
    if (base.endsWith('.tmp') || base.endsWith('.swp') || base.endsWith('~')) return;
    if (!this.withinAllowed(target)) return;
    this.db.touchWatchState(root, { event: true, events: 1 });
    const existing = this.timers.get(target);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.timers.delete(target);
      try {
        this.processPath(target);
      } catch (err) {
        this.lastError = (err as Error).message;
      }
    }, this.debounceMs);
    if (typeof timer.unref === 'function') timer.unref();
    this.timers.set(target, timer);
  }

  /** One debounced path: hash it, compare with the database, queue only real changes. */
  private processPath(target: string): void {
    const ext = path.extname(target).toLowerCase();
    const exists = fs.existsSync(target);
    if (exists) {
      let stat: fs.Stats;
      try {
        stat = fs.statSync(target);
      } catch {
        return;
      }
      if (stat.isDirectory()) {
        // A new folder: scan it so its files are queued individually.
        if (this.recursiveSupported) this.reconcile();
        else this.watchEachFolder(target);
        return;
      }
      if (!NOTE_EXTENSIONS.has(ext)) return;
      if (stat.size > this.env.config.knowledge.indexMaxFileBytes) return;
      const hash = this.hashFile(target);
      if (!hash) return;
      const note = this.db.getNoteByPath(target);
      if (note && note.contentHash === hash) return; // unchanged: no work, no AI call
      this.db.enqueueNote({ noteId: note?.id ?? null, path: target, op: 'UPSERT', contentHash: hash });
      this.drain();
      return;
    }

    // Gone from disk.
    const note = this.db.getNoteByPath(target);
    if (!note) return;
    if (NOTE_EXTENSIONS.has(ext)) {
      this.db.enqueueNote({ noteId: note.id, path: target, op: 'DELETE', contentHash: note.contentHash });
      this.drain();
    }
  }

  private hashFile(file: string): string | null {
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size === 0) return null;
      if (stat.size > this.env.config.knowledge.indexMaxFileBytes) return null;
      return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
    } catch {
      return null;
    }
  }

  private walk(root: string, visit: (file: string) => void): void {
    const stack = [root];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      for (const entry of this.safeReaddir(dir)) {
        const full = path.join(dir, entry.name);
        if (entry.name.startsWith('.')) continue;
        if (entry.isDirectory()) stack.push(full);
        else if (entry.isFile() && NOTE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) visit(full);
      }
    }
  }

  private safeReaddir(dir: string): fs.Dirent[] {
    try {
      return fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
  }

  private withinAllowed(target: string): boolean {
    const resolved = path.resolve(target);
    return this.env.allowedRoots.some((root) => resolved === root || resolved.startsWith(root + path.sep));
  }
}
