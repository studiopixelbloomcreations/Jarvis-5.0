import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import type { ToolDefinition, ToolOutcome } from './types.js';

/* ---------------------------- calculator ---------------------------- */
export function evaluateExpression(expr: string): number {
  let i = 0;
  const s = expr.replace(/\s+/g, '');
  const peek = (): string => s[i] ?? '';
  const parseNumber = (): number => {
    const m = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (!m) throw new Error(`Unexpected token at position ${i}: "${s.slice(i, i + 8)}"`);
    i += m[0].length;
    return Number(m[0]);
  };
  const parseFactor = (): number => {
    const c = peek();
    if (c === '-') { i += 1; return -parseFactor(); }
    if (c === '+') { i += 1; return parseFactor(); }
    if (c === '(') {
      i += 1;
      const v = parseExpr();
      if (peek() !== ')') throw new Error('Unbalanced parenthesis');
      i += 1;
      return v;
    }
    return parseNumber();
  };
  const parsePower = (): number => {
    const base = parseFactor();
    if (peek() === '^') { i += 1; return Math.pow(base, parsePower()); }
    return base;
  };
  const parseTerm = (): number => {
    let v = parsePower();
    for (;;) {
      const c = peek();
      if (c === '*' ) { i += 1; v *= parsePower(); }
      else if (c === '/') { i += 1; const d = parsePower(); if (d === 0) throw new Error('Division by zero'); v /= d; }
      else if (c === '%') { i += 1; const d = parsePower(); if (d === 0) throw new Error('Division by zero'); v %= d; }
      else break;
    }
    return v;
  };
  function parseExpr(): number {
    let v = parseTerm();
    for (;;) {
      const c = peek();
      if (c === '+') { i += 1; v += parseTerm(); }
      else if (c === '-') { i += 1; v -= parseTerm(); }
      else break;
    }
    return v;
  }
  const result = parseExpr();
  if (i !== s.length) throw new Error(`Trailing input: "${s.slice(i)}"`);
  if (!Number.isFinite(result)) throw new Error('Result is not finite');
  return result;
}

export const calcEvaluate: ToolDefinition<{ expression: string }> = {
  id: 'calc.evaluate',
  capabilityId: 'calc.evaluate',
  title: 'Calculate',
  schema: z.object({ expression: z.string().min(1).max(200).regex(/^[0-9+\-*/%^().\s]+$/, 'Only digits and + - * / % ^ ( ) are allowed') }),
  scope: () => 'none',
  async run(_ctx, input) {
    try {
      const value = evaluateExpression(input.expression);
      return {
        status: 'OK',
        output: { expression: input.expression, value },
        evidence: [{ kind: 'tool_output', title: 'Arithmetic evaluation', body: { expression: input.expression, value } }],
        summary: `${input.expression} = ${value}`
      };
    } catch (err) {
      return { status: 'ERROR', summary: 'Calculation failed.', error: (err as Error).message };
    }
  }
};

/* ----------------------------- knowledge ---------------------------- */
export const knowledgeSearch: ToolDefinition<{ q: string; limit: number }> = {
  id: 'knowledge.search',
  capabilityId: 'knowledge.search',
  title: 'Search knowledge',
  schema: z.object({ q: z.string().min(1).max(200), limit: z.number().int().min(1).max(50).default(10) }).default({ q: '', limit: 10 }),
  scope: () => 'none',
  async run(ctx, input) {
    const hits = ctx.knowledge.search(input.q, input.limit);
    return {
      status: 'OK',
      output: { query: input.q, hits },
      evidence: hits.length
        ? hits.map((h) => ({ kind: 'source' as const, title: `Source: ${h.title}`, body: { noteId: h.noteId, title: h.title, path: h.path, snippet: h.snippet, category: h.category } }))
        : [{ kind: 'tool_output' as const, title: `Knowledge search: ${input.q}`, body: { query: input.q, hits: 0 } }],
      summary: hits.length ? `Found ${hits.length} matching notes.` : `No indexed note matched “${input.q}”.`
    };
  }
};

export const knowledgeIndexFolder: ToolDefinition<{ path: string; category?: string }> = {
  id: 'knowledge.index_folder',
  capabilityId: 'knowledge.index_folder',
  title: 'Index folder',
  schema: z.object({ path: z.string().min(1).max(1024), category: z.string().max(40).optional() }),
  scope: (i) => i.path,
  preview: (i) => `INDEX FOLDER\n  ${i.path}`,
  async run(ctx, input) {
    try {
      const report = ctx.knowledge.indexFolder(input.path, input.category);
      return {
        status: report.errors.length === 0 ? 'OK' : 'ERROR',
        output: report,
        error: report.errors.length ? report.errors.join('; ') : undefined,
        evidence: [{ kind: 'db_readback', title: 'Index report', body: report }],
        summary: `Indexed ${report.scanned} files: ${report.inserted} new, ${report.updated} updated, ${report.unchanged} unchanged, ${report.removed} removed, ${report.links} links.`
      } as ToolOutcome;
    } catch (err) {
      return { status: 'ERROR', summary: 'Indexing failed.', error: (err as Error).message };
    }
  }
};

export const noteCreate: ToolDefinition<{ text: string; category: string; title?: string }> = {
  id: 'note.create',
  capabilityId: 'note.create',
  title: 'Create note',
  schema: z.object({ text: z.string().min(1).max(20000), category: z.string().min(1).max(40).default('Captures'), title: z.string().min(1).max(120).optional() }),
  scope: () => 'captures',
  async run(ctx, input) {
    try {
      const created = ctx.knowledge.capture(input.text, input.category, input.title);
      const readback = ctx.db.getNote(created.noteId);
      if (!readback) return { status: 'ERROR', summary: 'Note write was not visible on read-back.', error: 'Missing note after capture.' };
      return {
        status: 'OK',
        output: { ...created, indexedAt: readback.indexedAt },
        evidence: [{ kind: 'db_readback', title: `Note persisted: ${created.title}`, body: { noteId: created.noteId, path: created.path, title: created.title } }],
        summary: created.duplicate ? `That note already exists (“${created.title}”); nothing new was written.` : `Saved and indexed the note “${created.title}”.`
      };
    } catch (err) {
      return { status: 'ERROR', summary: 'Note creation failed.', error: (err as Error).message };
    }
  }
};

export const noteRead: ToolDefinition<{ noteId: string }> = {
  id: 'note.read',
  capabilityId: 'note.read',
  title: 'Read note',
  schema: z.object({ noteId: z.string().min(3).max(80) }),
  scope: () => 'none',
  async run(ctx, input) {
    const note = ctx.knowledge.getNote(input.noteId);
    if (!note) return { status: 'ERROR', summary: 'Note not found.', error: `No note ${input.noteId}` };
    return {
      status: 'OK',
      output: note,
      evidence: [{ kind: 'db_readback', title: `Note read: ${note.title}`, body: { noteId: note.id, path: note.path } }],
      summary: `Read note “${note.title}”.`
    };
  }
};

/* ------------------------------ memory ------------------------------ */
export const memoryCapture: ToolDefinition<{ text: string; memoryClass: 'profile' | 'project' | 'episodic' | 'semantic' | 'incident' }> = {
  id: 'memory.capture',
  capabilityId: 'memory.capture',
  title: 'Capture memory',
  schema: z.object({
    text: z.string().min(1).max(2000),
    memoryClass: z.enum(['profile', 'project', 'episodic', 'semantic', 'incident']).default('profile')
  }),
  scope: () => 'owner',
  async run(ctx, input) {
    const outcome = ctx.memory.capture(input.text, input.memoryClass, 'explicit:user-request');
    if (outcome.status === 'CREATED' && outcome.memory) {
      return {
        status: 'OK',
        output: { memory: outcome.memory },
        evidence: [{ kind: 'db_readback', title: `Memory stored: ${outcome.memory.id}`, body: { id: outcome.memory.id, value: outcome.memory.value, class: outcome.memory.class } }],
        summary: `Stored memory: ${outcome.memory.value}`
      };
    }
    if (outcome.status === 'DUPLICATE') {
      return { status: 'OK', output: { duplicate: outcome.memory }, evidence: [{ kind: 'db_readback', title: 'Duplicate memory detected', body: { id: outcome.memory?.id } }], summary: 'That is already in memory; nothing new was stored.' };
    }
    if (outcome.status === 'CONTRADICTION') {
      return {
        status: 'ERROR',
        summary: 'Conflicting memory exists.',
        error: outcome.reason,
        evidence: [{ kind: 'db_readback', title: 'Memory contradiction', body: { existing: outcome.conflicting?.value, candidate: input.text } }]
      };
    }
    return { status: 'ERROR', summary: 'Memory was not stored.', error: outcome.reason ?? 'Unknown memory failure.' };
  }
};

/* ---------------------------- backup -------------------------------- */
export const backupCreate: ToolDefinition<Record<string, never>> = {
  id: 'backup.create',
  capabilityId: 'backup.create',
  title: 'Create backup',
  schema: z.object({}),
  scope: () => 'database',
  async run(ctx) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = ctx.env.config.backups.dir;
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, `jarvis-${stamp}.sqlite`);
    try {
      ctx.db.backupTo(dest);
      const keep = ctx.env.config.backups.retention;
      const existing = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.sqlite'))
        .map((f) => ({ file: f, at: fs.statSync(path.join(dir, f)).mtimeMs }))
        .sort((a, b) => b.at - a.at);
      for (const stale of existing.slice(keep)) {
        try {
          fs.rmSync(path.join(dir, stale.file));
        } catch {
          /* retention is best-effort; a locked file is retried next run */
        }
      }
      const integrity = ctx.db.integrity();
      const size = fs.statSync(dest).size;
      return {
        status: integrity.ok ? 'OK' : 'ERROR',
        output: { file: dest, size, integrity: integrity.detail },
        error: integrity.ok ? undefined : `Integrity check failed: ${integrity.detail}`,
        evidence: [{ kind: 'db_readback', title: 'Backup integrity check', body: { file: dest, size, integrity: integrity.detail } }],
        summary: `Backup written to ${dest} (${size} bytes, integrity ${integrity.detail}).`
      } as ToolOutcome;
    } catch (err) {
      return { status: 'ERROR', summary: 'Backup failed.', error: (err as Error).message };
    }
  }
};

export const backupList: ToolDefinition<Record<string, never>> = {
  id: 'backup.list',
  capabilityId: 'backup.create',
  title: 'List backups',
  schema: z.object({}),
  scope: () => 'database',
  async run(ctx) {
    const dir = ctx.env.config.backups.dir;
    const files = fs.existsSync(dir)
      ? fs.readdirSync(dir).filter((f) => f.endsWith('.sqlite')).map((f) => {
          const st = fs.statSync(path.join(dir, f));
          return { file: f, size: st.size, createdAt: st.mtime.toISOString() };
        })
      : [];
    return { status: 'OK', output: { backups: files.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) }, evidence: [], summary: `${files.length} backup(s) available.` };
  }
};

/* ---------------------------- reminders ----------------------------- */
export const reminderCreate: ToolDefinition<{ text: string; inMinutes: number }> = {
  id: 'reminder.create',
  capabilityId: 'reminder.create',
  title: 'Create reminder',
  schema: z.object({ text: z.string().min(1).max(400), inMinutes: z.number().min(0.05).max(60 * 24 * 30).default(5) }),
  scope: () => 'owner',
  async run(ctx, input) {
    const dueAt = new Date(Date.now() + input.inMinutes * 60_000).toISOString();
    const id = `rem_${crypto.randomBytes(6).toString('hex')}`;
    ctx.db.addReminder(id, input.text, dueAt);
    const stored = ctx.db.listReminders(50).find((r) => r.id === id);
    if (!stored) return { status: 'ERROR', summary: 'Reminder was not persisted.', error: 'read-back failed' };
    return {
      status: 'OK',
      output: { id, dueAt, text: input.text },
      evidence: [{ kind: 'db_readback', title: 'Reminder persisted', body: { id, dueAt } }],
      summary: `Reminder set for ${new Date(dueAt).toLocaleString()}: ${input.text}`
    };
  }
};

/* --------------------------- note management ------------------------ */
export const noteUpdate: ToolDefinition<{ noteId: string; title?: string; category?: string; tags?: string[]; content?: string }> = {
  id: 'note.update',
  capabilityId: 'note.update',
  title: 'Edit note',
  schema: z.object({
    noteId: z.string().min(3).max(120),
    title: z.string().min(1).max(200).optional(),
    category: z.string().min(1).max(40).optional(),
    tags: z.array(z.string().min(1).max(40)).max(12).optional(),
    content: z.string().max(400000).optional()
  }),
  scope: (i) => i.noteId,
  async run(ctx, input) {
    try {
      const result = ctx.knowledge.updateNote(input.noteId, input);
      return {
        status: 'OK',
        output: result,
        evidence: [{ kind: 'db_readback', title: `Note updated: ${result.title}`, body: { noteId: result.noteId, tags: result.tags, path: result.path } }],
        summary: `Updated “${result.title}” and re-indexed it.`
      };
    } catch (err) {
      return { status: 'ERROR', summary: 'Note update failed.', error: (err as Error).message };
    }
  }
};

export const noteMove: ToolDefinition<{ noteId: string; target: string }> = {
  id: 'note.move',
  capabilityId: 'note.move',
  title: 'Move note',
  schema: z.object({ noteId: z.string().min(3).max(120), target: z.string().min(1).max(500) }),
  scope: (i) => i.target,
  async run(ctx, input) {
    try {
      const result = ctx.knowledge.moveNote(input.noteId, input.target);
      return {
        status: 'OK',
        output: result,
        evidence: [{ kind: 'db_readback', title: 'Note moved', body: result }],
        summary: `Moved the note to ${result.to}.`
      };
    } catch (err) {
      return { status: 'ERROR', summary: 'Note move failed.', error: (err as Error).message };
    }
  }
};

export const noteDelete: ToolDefinition<{ noteId: string }> = {
  id: 'note.delete',
  capabilityId: 'note.delete',
  title: 'Delete note',
  schema: z.object({ noteId: z.string().min(3).max(120) }),
  scope: (i) => i.noteId,
  preview: (i) => `DELETE NOTE (recoverable)\n  ${i.noteId}\n  The file moves to data/trash and the index entry is removed.`,
  async run(ctx, input) {
    try {
      const note = ctx.db.getNote(input.noteId);
      const result = ctx.knowledge.deleteNote(input.noteId);
      return {
        status: 'OK',
        output: result,
        evidence: [{ kind: 'db_readback', title: `Note trashed: ${note?.title ?? input.noteId}`, body: result }],
        summary: `Moved “${note?.title ?? input.noteId}” to the trash; it can be restored.`
      };
    } catch (err) {
      return { status: 'ERROR', summary: 'Note delete failed.', error: (err as Error).message };
    }
  }
};

export const noteRestore: ToolDefinition<{ trashedPath: string; targetDir: string }> = {
  id: 'note.restore',
  capabilityId: 'note.restore',
  title: 'Restore note',
  schema: z.object({ trashedPath: z.string().min(3).max(500), targetDir: z.string().min(1).max(500) }),
  scope: (i) => i.targetDir,
  async run(ctx, input) {
    try {
      const result = ctx.knowledge.restoreNote(input.trashedPath, input.targetDir);
      return {
        status: 'OK',
        output: result,
        evidence: [{ kind: 'db_readback', title: 'Note restored', body: result }],
        summary: `Restored the note to ${result.restored}.`
      };
    } catch (err) {
      return { status: 'ERROR', summary: 'Note restore failed.', error: (err as Error).message };
    }
  }
};
