import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { ToolDefinition, ToolContext, ToolOutcome } from './types.js';
import { resolveWithinRoots } from '../core/paths.js';
import { redact } from '../core/logging.js';

const MAX_READ = 400_000;

function fail(summary: string, error: string): ToolOutcome {
  return { status: 'ERROR', summary, error: redact(error) };
}

export const fsList: ToolDefinition<{ path: string }> = {
  id: 'fs.list',
  capabilityId: 'fs.list',
  title: 'List folder',
  schema: z.object({ path: z.string().min(1).max(1024) }),
  scope: (i) => i.path,
  async run(ctx: ToolContext, input) {
    try {
      const dir = resolveWithinRoots(ctx.env, input.path, { mustExist: true });
      const entries = fs.readdirSync(dir, { withFileTypes: true }).slice(0, 500).map((e) => {
        const p = path.join(dir, e.name);
        let size = 0;
        try { size = fs.statSync(p).size; } catch { size = 0; }
        return { name: e.name, kind: e.isDirectory() ? 'dir' : 'file', size };
      });
      return {
        status: 'OK',
        output: { dir, entries, count: entries.length },
        evidence: [{ kind: 'tool_output', title: `Directory listing: ${dir}`, body: { dir, count: entries.length, sample: entries.slice(0, 20) } }],
        summary: `Listed ${entries.length} entries in ${dir}.`
      };
    } catch (err) {
      return fail('Folder listing failed.', (err as Error).message);
    }
  }
};

export const fsRead: ToolDefinition<{ path: string }> = {
  id: 'fs.read',
  capabilityId: 'fs.read',
  title: 'Read file',
  schema: z.object({ path: z.string().min(1).max(1024) }),
  scope: (i) => i.path,
  async run(ctx, input) {
    try {
      const file = resolveWithinRoots(ctx.env, input.path, { mustExist: true });
      const stat = fs.statSync(file);
      if (stat.size > MAX_READ) return fail('File too large to read.', `${stat.size} bytes exceeds ${MAX_READ}`);
      const content = fs.readFileSync(file, 'utf8');
      return {
        status: 'OK',
        output: { path: file, size: stat.size, content: redact(content.slice(0, 20000)) },
        evidence: [{ kind: 'file_readback', title: `Read ${file}`, body: { path: file, size: stat.size, sha1Note: 'content hash recorded in notes table' } }],
        summary: `Read ${stat.size} bytes from ${file}.`
      };
    } catch (err) {
      return fail('File read failed.', (err as Error).message);
    }
  }
};

export const fsWrite: ToolDefinition<{ path: string; content: string }> = {
  id: 'fs.write',
  capabilityId: 'fs.write',
  title: 'Write file',
  schema: z.object({ path: z.string().min(1).max(1024), content: z.string().max(400_000) }),
  scope: (i) => i.path,
  async run(ctx, input) {
    try {
      const file = resolveWithinRoots(ctx.env, input.path);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      let backup: string | null = null;
      if (fs.existsSync(file)) {
        backup = `${file}.bak-${Date.now()}`;
        fs.copyFileSync(file, backup);
      }
      fs.writeFileSync(file, input.content, 'utf8');
      const stat = fs.statSync(file);
      return {
        status: 'OK',
        output: { path: file, size: stat.size, backup },
        evidence: [
          { kind: 'file_readback', title: `Write verified: ${file}`, body: { path: file, size: stat.size, backup, readbackBytes: fs.readFileSync(file, 'utf8').length } }
        ],
        summary: `Wrote ${stat.size} bytes to ${file}${backup ? ' (previous version backed up)' : ''}.`
      };
    } catch (err) {
      return fail('File write failed.', (err as Error).message);
    }
  }
};

export const fsMkdir: ToolDefinition<{ path: string }> = {
  id: 'fs.mkdir',
  capabilityId: 'fs.mkdir',
  title: 'Create folder',
  schema: z.object({ path: z.string().min(1).max(1024) }),
  scope: (i) => i.path,
  async run(ctx, input) {
    try {
      const dir = resolveWithinRoots(ctx.env, input.path);
      fs.mkdirSync(dir, { recursive: true });
      return {
        status: 'OK',
        output: { dir, exists: fs.existsSync(dir) },
        evidence: [{ kind: 'file_readback', title: `Directory created: ${dir}`, body: { dir, isDirectory: fs.statSync(dir).isDirectory() } }],
        summary: `Created ${dir}.`
      };
    } catch (err) {
      return fail('Folder creation failed.', (err as Error).message);
    }
  }
};

export const fsMove: ToolDefinition<{ from: string; to: string }> = {
  id: 'fs.move',
  capabilityId: 'fs.move',
  title: 'Move or rename',
  schema: z.object({ from: z.string().min(1).max(1024), to: z.string().min(1).max(1024) }),
  scope: (i) => `${i.from}->${i.to}`,
  preview: (i) => `Move\n  from: ${i.from}\n  to:   ${i.to}`,
  async run(ctx, input) {
    try {
      const from = resolveWithinRoots(ctx.env, input.from, { mustExist: true });
      const to = resolveWithinRoots(ctx.env, input.to);
      if (fs.existsSync(to)) return fail('Destination already exists.', `Refusing to overwrite ${to}`);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      return {
        status: 'OK',
        output: { from, to, undo: { from: to, to: from } },
        evidence: [{ kind: 'file_readback', title: `Move verified: ${from} -> ${to}`, body: { fromExists: fs.existsSync(from), toExists: fs.existsSync(to) } }],
        summary: `Moved ${path.basename(from)} to ${to}.`
      };
    } catch (err) {
      return fail('Move failed.', (err as Error).message);
    }
  }
};

export const fsDelete: ToolDefinition<{ path: string }> = {
  id: 'fs.delete',
  capabilityId: 'fs.delete',
  title: 'Delete file',
  schema: z.object({ path: z.string().min(1).max(1024) }),
  scope: (i) => i.path,
  preview: (i) => `PERMANENT DELETE\n  ${i.path}`,
  async run(ctx, input) {
    try {
      const file = resolveWithinRoots(ctx.env, input.path, { mustExist: true });
      const stat = fs.statSync(file);
      if (stat.isDirectory()) return fail('Refusing to delete a directory.', 'Directory deletion is not supported by this capability.');
      const content = fs.readFileSync(file);
      const quarantineDir = path.join(ctx.env.dataDir, 'deleted');
      fs.mkdirSync(quarantineDir, { recursive: true });
      const quarantine = path.join(quarantineDir, `${Date.now()}-${path.basename(file)}`);
      fs.writeFileSync(quarantine, content);
      fs.unlinkSync(file);
      return {
        status: 'OK',
        output: { deleted: file, quarantine },
        evidence: [{ kind: 'file_readback', title: `Delete verified: ${file}`, body: { existsAfter: fs.existsSync(file), quarantine, bytesRecovered: content.length } }],
        summary: `Deleted ${file} (quarantined copy retained at ${quarantine}).`
      };
    } catch (err) {
      return fail('Delete failed.', (err as Error).message);
    }
  }
};
