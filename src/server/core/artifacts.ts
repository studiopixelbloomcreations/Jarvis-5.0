/**
 * Durable task artifacts.
 *
 * A completed task used to hand the UI a list of step titles and nothing that
 * could be reopened. This service stores the real result document (and any
 * generated inventory) in SQLite, so the overlay can always show what was
 * produced — now and after a restart. File/note artifacts store only a
 * reference; their bytes stay where the owner put them.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from './db.js';
import type { Env } from './env.js';
import type { ArtifactDetail, ArtifactKind, ArtifactRef, Blocker, EvidenceRef, TaskStatus } from '../../shared/contracts.js';
import type { StepRun } from './verification.js';
import type { CapabilityInventory } from './inventory.js';
import { redact } from './logging.js';
import { resolveWithinRoots } from './paths.js';

const MAX_GENERATED_BYTES = 1024 * 1024;
const MAX_FILE_PREVIEW_BYTES = 2 * 1024 * 1024;

export function mimeForPath(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case '.md':
    case '.markdown':
      return 'text/markdown; charset=utf-8';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.ts':
    case '.tsx':
    case '.js':
    case '.mjs':
    case '.css':
    case '.html':
    case '.yml':
    case '.yaml':
      return 'text/plain; charset=utf-8';
    case '.csv':
      return 'text/csv; charset=utf-8';
    default:
      return 'text/plain; charset=utf-8';
  }
}

export interface ReportInput {
  taskId: string;
  requestText: string;
  status: TaskStatus;
  summary: string;
  runs: StepRun[];
  evidence: EvidenceRef[];
  gates: Array<{ gate: string; status: string; detail: string; checks: Array<{ name: string; pass: boolean; detail: string }> }>;
  blockers: Blocker[];
  artifacts: ArtifactRef[];
}

const oneLine = (value: unknown): string => String(value ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
const cell = (value: unknown): string => oneLine(value) || '—';

/** Deterministic Markdown report of what actually happened during a task. */
export function renderTaskReport(input: ReportInput): string {
  const lines: string[] = [];
  lines.push(`# ${input.status} — task report`);
  lines.push('');
  lines.push(`Task: \`${input.taskId}\`  `);
  lines.push(`Reported: ${new Date().toISOString()}  `);
  lines.push(`Status: **${input.status}**`);
  lines.push('');
  lines.push('## Request');
  lines.push('');
  lines.push('> ' + input.requestText.replace(/\r?\n/g, '\n> '));
  lines.push('');
  lines.push('## Outcome');
  lines.push('');
  lines.push(input.summary || 'No summary was produced.');
  lines.push('');
  lines.push('## Plan and results');
  lines.push('');
  lines.push('| Step | Agent | Kind | Status | Detail |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const run of input.runs) {
    lines.push(`| ${cell(run.title)} | \`${cell(run.agentId)}\` | ${cell(run.kind)} | ${cell(run.status)} | ${cell(run.summary ?? run.error ?? '')} |`);
  }
  lines.push('');
  lines.push('## Verification gates');
  lines.push('');
  if (input.gates.length === 0) lines.push('No gates were recorded.');
  else {
    lines.push('| Gate | Status | Detail |');
    lines.push('| --- | --- | --- |');
    for (const g of input.gates) lines.push(`| ${cell(g.gate.replace(/_/g, ' '))} | ${cell(g.status)} | ${cell(g.detail)} |`);
    for (const g of input.gates) {
      if (!g.checks.length) continue;
      lines.push('');
      lines.push(`### ${g.gate.replace(/_/g, ' ')} checks`);
      for (const c of g.checks) lines.push(`- ${c.pass ? 'PASS' : 'FAIL'} — ${c.name}: ${c.detail}`);
    }
  }
  lines.push('');
  lines.push('## Blockers');
  lines.push('');
  if (input.blockers.length === 0) lines.push('None.');
  else {
    for (const b of input.blockers) {
      lines.push(`- **${b.code}** — ${b.message}${b.requiredAction ? ` Required action: ${b.requiredAction}` : ''}`);
    }
  }
  lines.push('');
  lines.push(`## Evidence (${input.evidence.length})`);
  lines.push('');
  if (input.evidence.length === 0) lines.push('No evidence was recorded.');
  else {
    lines.push('| Kind | Title | Evidence id |');
    lines.push('| --- | --- | --- |');
    for (const e of input.evidence) lines.push(`| ${cell(e.kind)} | ${cell(e.title)} | \`${cell(e.id)}\` |`);
  }
  lines.push('');
  lines.push(`## Artifacts (${input.artifacts.length})`);
  lines.push('');
  if (input.artifacts.length === 0) lines.push('No artifacts were produced.');
  else {
    for (const a of input.artifacts) lines.push(`- **${a.title}** (${a.kind}, ${a.byteSize} bytes)${a.path ? ` — \`${a.path}\`` : ''}`);
  }
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('This report was generated from the task ledger and evidence recorded by this process. It does not contain claims that were not produced by an executed step.');
  return lines.join('\n');
}

export class ArtifactService {
  constructor(
    private readonly db: Db,
    private readonly env: Env
  ) {}

  private insert(input: {
    id: string;
    taskId: string;
    stepId?: string;
    kind: ArtifactKind;
    title: string;
    mime: string;
    content: string;
    sourcePath?: string;
  }): ArtifactRef {
    const content = redact(input.content);
    if (Buffer.byteLength(content, 'utf8') > MAX_GENERATED_BYTES) {
      throw new Error(`Artifact “${input.title}” exceeds the ${MAX_GENERATED_BYTES} byte limit.`);
    }
    return this.db.addArtifact({ ...input, content });
  }

  createReport(input: ReportInput): ArtifactRef {
    return this.insert({
      id: `art_${input.taskId}_report`,
      taskId: input.taskId,
      kind: 'markdown',
      title: 'Task report',
      mime: 'text/markdown; charset=utf-8',
      content: renderTaskReport(input)
    });
  }

  createInventory(taskId: string, inventory: CapabilityInventory, markdown: string, summary: string, stepId?: string): ArtifactRef[] {
    const md = markdown + `\n\n---\n\n_Summary: ${summary}_\n`;
    return [
      this.insert({
        id: `art_${taskId}_inventory_md`,
        taskId,
        stepId,
        kind: 'markdown',
        title: 'Capability inventory (Markdown)',
        mime: 'text/markdown; charset=utf-8',
        content: md
      }),
      this.insert({
        id: `art_${taskId}_inventory_json`,
        taskId,
        stepId,
        kind: 'json',
        title: 'Capability inventory (JSON)',
        mime: 'application/json; charset=utf-8',
        content: JSON.stringify(inventory, null, 2)
      })
    ];
  }

  /** Reference a file or note that already exists inside the allowed roots. */
  referenceFile(input: { id: string; taskId: string; stepId?: string; filePath: string; title: string; kind?: 'file' | 'note' }): ArtifactRef {
    const resolved = resolveWithinRoots(this.env, input.filePath, { mustExist: true });
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) throw new Error(`Not a file: ${resolved}`);
    const checksum = crypto.createHash('sha256').update(`${resolved}:${stat.size}:${stat.mtimeMs}`).digest('hex');
    const ref = this.db.addArtifact({
      id: input.id,
      taskId: input.taskId,
      stepId: input.stepId,
      kind: input.kind ?? 'file',
      title: input.title,
      mime: mimeForPath(resolved),
      content: '',
      sourcePath: resolved
    });
    // addArtifact derives its own checksum from empty content; replace it with the file identity.
    this.db.db.prepare('UPDATE artifacts SET checksum = ?, byte_size = ? WHERE id = ?').run(checksum, stat.size, ref.id);
    return { ...ref, byteSize: stat.size };
  }

  list(taskId: string): ArtifactRef[] {
    return this.db.listArtifacts(taskId);
  }

  recent(limit = 20): ArtifactRef[] {
    return this.db.listRecentArtifacts(limit);
  }

  detail(id: string): ArtifactDetail | null {
    const row = this.db.getArtifact(id);
    if (!row) return null;
    let content = row.content;
    if (!content && row.sourcePath) {
      const resolved = resolveWithinRoots(this.env, row.sourcePath, { mustExist: true });
      const stat = fs.statSync(resolved);
      if (stat.size > MAX_FILE_PREVIEW_BYTES) throw new Error(`File is ${stat.size} bytes; open it on disk instead.`);
      content = fs.readFileSync(resolved, 'utf8');
    }
    return {
      id: row.id,
      taskId: row.taskId,
      stepId: row.stepId ?? undefined,
      kind: row.kind,
      title: row.title,
      mime: row.mime,
      byteSize: row.byteSize,
      createdAt: row.createdAt,
      path: row.sourcePath ?? undefined,
      content,
      checksum: row.checksum
    };
  }
}
