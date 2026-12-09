import crypto from 'node:crypto';
import type { Db } from './db.js';
import type { ArtifactRef } from '../../shared/contracts.js';
import { listCapabilities } from './capabilities.js';
import type { AgentRegistry } from './agentRegistry.js';
import type { SkillEngine } from './skills.js';
import type { FailureMemory } from './failures.js';
import type { ToolGateway } from '../tools/index.js';
import { redact } from './logging.js';

/**
 * Task result artifacts.
 *
 * A finished Workshop task must leave something the owner can read, copy, export and reopen - not just a
 * sentence in a log. This module turns a completed task into a persisted artifact and builds the
 * inventory report the owner can ask for ("list all the available capabilities in your registry"), which
 * is answered from the live registries and never from a hardcoded list.
 *
 * Safety: `content` is stored as text and rendered as text (or as a table/JSON tree). Nothing here is
 * ever inserted as HTML, and secrets are redacted before storage.
 */

/** Refuse to inline anything absurd; a note-sized report is a few kilobytes, not a megabyte. */
export const MAX_INLINE_BYTES = 512 * 1024;

const newId = (taskId: string): string => `art_${taskId.replace(/^task_/, '')}_${crypto.randomBytes(4).toString('hex')}`;

export interface NewArtifact {
  taskId: string;
  kind: ArtifactRef['kind'];
  title: string;
  summary?: string;
  content?: string;
  rows?: Array<Record<string, string | number | boolean | null>>;
  columns?: string[];
  language?: string;
  path?: string;
}

export function persistArtifact(db: Db, input: NewArtifact): ArtifactRef {
  const content = input.content !== undefined ? redact(input.content) : undefined;
  const bytes = content ? Buffer.byteLength(content, 'utf8') : undefined;
  if (bytes !== undefined && bytes > MAX_INLINE_BYTES) {
    // Honest truncation rather than a silent failure: the overlay says so and links the full record.
    return db.addArtifact({
      ...input,
      id: newId(input.taskId),
      content: `${content!.slice(0, MAX_INLINE_BYTES)}\n\n[truncated: ${bytes} bytes in total]`,
      bytes
    });
  }
  return db.addArtifact({ ...input, id: newId(input.taskId), content, bytes });
}

export interface InventoryRow extends Record<string, string | number | boolean | null> {
  name: string;
  type: string;
  status: string;
  detail: string;
}

export interface Inventory {
  rows: InventoryRow[];
  columns: string[];
  counts: Record<string, number>;
  generatedAt: string;
}

/**
 * The live registry inventory: capabilities, tools, skills, agents, recovery and failure counters.
 * Every row comes from the running services; there is no curated sample here.
 */
/** Only what an inventory needs: the four live registries. */
export interface InventorySources {
  tools: ToolGateway;
  skills: SkillEngine;
  agents: AgentRegistry;
  failures: FailureMemory;
}

export function buildInventory(services: InventorySources): Inventory {
  const rows: InventoryRow[] = [];

  for (const cap of listCapabilities()) {
    rows.push({
      name: cap.id,
      type: 'capability',
      status: cap.state,
      detail: ('detail' in cap && typeof cap.detail === 'string' ? cap.detail : '') || ''
    });
  }

  for (const tool of services.tools.list()) {
    rows.push({ name: tool.id, type: 'tool', status: 'IMPLEMENTED', detail: tool.title });
  }

  for (const skill of services.skills.list()) {
    rows.push({
      name: `${skill.name} v${skill.version}`,
      type: 'skill',
      status: skill.verification ? 'VERIFIED' : skill.status,
      detail: skill.description
    });
  }

  for (const agent of services.agents.list()) {
    rows.push({
      name: agent.name,
      type: 'agent',
      status: agent.status,
      detail: `${agent.role ?? agent.origin} · tools: ${agent.tools.join(', ') || 'none'}`
    });
  }

  const failureStats = services.failures.stats();
  rows.push({
    name: 'failure memory',
    type: 'subsystem',
    status: `${failureStats.total} recorded`,
    detail: `${failureStats.unresolved} unresolved · ${failureStats.recurring} recurring`
  });

  const counts = rows.reduce<Record<string, number>>((acc, row) => {
    acc[row.type] = (acc[row.type] ?? 0) + 1;
    return acc;
  }, {});

  return { rows, columns: ['name', 'type', 'status', 'detail'], counts, generatedAt: new Date().toISOString() };
}

export function inventoryMarkdown(inventory: Inventory): string {
  const counts = Object.entries(inventory.counts)
    .map(([type, count]) => `${count} ${type}${count === 1 ? '' : 's'}`)
    .join(', ');
  const lines = [
    '# Registry inventory',
    '',
    `Generated ${inventory.generatedAt} from the live registries.`,
    '',
    `**${inventory.rows.length} entries** — ${counts}.`,
    '',
    '| Name | Type | Status | Detail |',
    '| --- | --- | --- | --- |',
    ...inventory.rows.map((r) => `| ${r.name} | ${r.type} | ${r.status} | ${String(r.detail ?? '').replace(/\|/g, '/')} |`)
  ];
  return lines.join('\n');
}

/**
 * Every completed task with something worth reading leaves a report artifact.
 * Returns null when the task produced nothing the owner could open.
 */
export function artifactForAnswer(db: Db, input: { taskId: string; title: string; text: string; summary?: string }): ArtifactRef | null {
  const text = input.text?.trim();
  if (!text) return null;
  return persistArtifact(db, {
    taskId: input.taskId,
    kind: 'markdown',
    title: input.title,
    summary: input.summary,
    content: text
  });
}
