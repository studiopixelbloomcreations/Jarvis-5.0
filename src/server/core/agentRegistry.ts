import crypto from 'node:crypto';
import type { Db } from './db.js';
import type { ModelGateway } from './models.js';
import type { ToolGateway } from '../tools/index.js';
import type { FailureMemory } from './failures.js';
import { executeAgent, type AgentExecution } from './agentRuntime.js';
import { bus } from './events.js';
import { logger, redact } from './logging.js';
import { ROLE_CATALOGUE } from './roles.js';

/**
 * Dynamic agent registry.
 *
 * Two kinds of agent live here:
 *  - catalogue agents, projected from the built-in role catalogue at boot (the specialists the brain
 *    has always used, now addressable by id);
 *  - dynamic and user agents, created at runtime by a parent agent (spawning a subagent) or by the
 *    owner in the UI.
 *
 * Every agent obeys the same rules: a hard cap of 100 direct children, an explicit tool allowlist, a
 * permission scope, a valid lifecycle state, and real execution through the tool loop. Nothing in
 * this file invents activity: a status only moves when something actually happened.
 */

export const AGENT_STATES = [
  'created',
  'queued',
  'running',
  'waiting',
  'blocked',
  'failed',
  'completed',
  'cancelled'
] as const;
export type AgentState = (typeof AGENT_STATES)[number];

const TRANSITIONS: Record<AgentState, AgentState[]> = {
  created: ['queued', 'running', 'blocked', 'cancelled', 'failed'],
  queued: ['running', 'blocked', 'cancelled', 'failed'],
  running: ['waiting', 'blocked', 'completed', 'failed', 'cancelled'],
  waiting: ['running', 'blocked', 'failed', 'cancelled'],
  blocked: ['running', 'queued', 'failed', 'cancelled'],
  failed: ['queued', 'running', 'cancelled'],
  completed: ['running'],
  cancelled: []
};

export const MAX_DIRECT_SUBAGENTS = 100;
export const MAX_DEPTH = 5;

export interface AgentRecord {
  id: string;
  name: string;
  purpose: string;
  instructions: string;
  role: string | null;
  tools: string[];
  skills: string[];
  profileId: string;
  permissionScope: string;
  parentId: string | null;
  origin: 'catalogue' | 'dynamic' | 'user';
  status: AgentState;
  maxChildren: number;
  createdAt: string;
  updatedAt: string;
  stats: AgentStats;
}

export interface AgentStats {
  runs: number;
  completed: number;
  failed: number;
  toolCalls: number;
  lastRunAt: string | null;
  lastError: string | null;
}

interface AgentRow {
  id: string; name: string; purpose: string; instructions: string; role: string | null;
  tools_json: string; skills_json: string; profile_id: string; permission_scope: string;
  parent_id: string | null; origin: string; status: string; max_children: number;
  created_at: string; updated_at: string; stats_json: string | null;
}

const toAgent = (row: AgentRow): AgentRecord => ({
  id: row.id,
  name: row.name,
  purpose: row.purpose,
  instructions: row.instructions,
  role: row.role,
  tools: JSON.parse(row.tools_json) as string[],
  skills: JSON.parse(row.skills_json) as string[],
  profileId: row.profile_id,
  permissionScope: row.permission_scope,
  parentId: row.parent_id,
  origin: row.origin as AgentRecord['origin'],
  status: row.status as AgentState,
  maxChildren: row.max_children,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  stats: row.stats_json
    ? (JSON.parse(row.stats_json) as AgentStats)
    : { runs: 0, completed: 0, failed: 0, toolCalls: 0, lastRunAt: null, lastError: null }
});

export interface SpawnInput {
  name: string;
  purpose: string;
  instructions?: string;
  role?: string | null;
  tools?: string[];
  skills?: string[];
  profileId?: string;
  permissionScope?: string;
  parentId?: string | null;
  origin?: 'dynamic' | 'user' | 'catalogue';
  maxChildren?: number;
}

export class AgentRegistry {
  constructor(
    private readonly db: Db,
    private readonly models: ModelGateway,
    private readonly tools: ToolGateway,
    private readonly failures: FailureMemory,
    private readonly defaultProfileId: string
  ) {}

  /** Projects the built-in role catalogue into the registry so every specialist has a durable id. */
  bootstrap(): void {
    const now = new Date().toISOString();
    const insert = this.db.db.prepare(
      `INSERT INTO agents (id, name, purpose, instructions, role, tools_json, skills_json, profile_id,
        permission_scope, parent_id, origin, status, max_children, created_at, updated_at, stats_json)
       VALUES (@id, @name, @purpose, @instructions, @role, @tools, @skills, @profile, @scope, NULL, 'catalogue', 'created', 100, @now, @now, NULL)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, purpose = excluded.purpose, instructions = excluded.instructions,
        tools_json = excluded.tools_json, role = excluded.role, updated_at = excluded.updated_at`
    );
    for (const role of ROLE_CATALOGUE) {
      insert.run({
        id: `agent_${role.key}`,
        name: role.name,
        purpose: role.remit,
        instructions: role.instruction,
        role: role.key,
        tools: JSON.stringify(role.allowedTools),
        skills: JSON.stringify([]),
        profile: this.defaultProfileId,
        scope: `role:${role.key}`,
        now
      });
    }
  }

  list(filter: { origin?: string; parentId?: string | null; status?: string } = {}): AgentRecord[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.origin) {
      where.push('origin = ?');
      params.push(filter.origin);
    }
    if (filter.parentId !== undefined) {
      where.push(filter.parentId === null ? 'parent_id IS NULL' : 'parent_id = ?');
      if (filter.parentId !== null) params.push(filter.parentId);
    }
    if (filter.status) {
      where.push('status = ?');
      params.push(filter.status);
    }
    const sql = `SELECT * FROM agents ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, name`;
    return (this.db.db.prepare(sql).all(...params) as AgentRow[]).map(toAgent);
  }

  get(id: string): AgentRecord | null {
    const row = this.db.db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as AgentRow | undefined;
    return row ? toAgent(row) : null;
  }

  children(parentId: string): AgentRecord[] {
    return this.list({ parentId });
  }

  depthOf(id: string): number {
    let depth = 0;
    let cursor = this.get(id);
    const guard = MAX_DEPTH + 2;
    while (cursor?.parentId && depth < guard) {
      depth += 1;
      cursor = this.get(cursor.parentId);
    }
    return depth;
  }

  /**
   * Creates an agent. Rejects the creation honestly when a hard limit would be broken — a parent may
   * not exceed 100 direct subagents, and the tree may not exceed MAX_DEPTH.
   */
  spawn(input: SpawnInput): { ok: true; agent: AgentRecord } | { ok: false; error: string; blocker?: string } {
    const name = input.name.trim();
    if (!name) return { ok: false, error: 'An agent needs a name.' };
    if (!input.purpose.trim()) return { ok: false, error: 'An agent needs a purpose.' };
    if (name.length > 80) return { ok: false, error: 'Agent names are limited to 80 characters.' };

    if (input.parentId) {
      const parent = this.get(input.parentId);
      if (!parent) return { ok: false, error: `Unknown parent agent ${input.parentId}.` };
      const siblings = this.children(parent.id);
      const activeSiblings = siblings.filter((a) => a.status !== 'cancelled' && a.status !== 'failed').length;
      if (activeSiblings >= Math.min(parent.maxChildren, MAX_DIRECT_SUBAGENTS)) {
        this.failures.record({
          category: 'AGENT_FAILURE',
          parentAgentId: parent.id,
          message: `Agent "${parent.name}" hit its direct-subagent cap (${Math.min(parent.maxChildren, MAX_DIRECT_SUBAGENTS)}).`,
          expected: 'spawn a subagent',
          actual: 'cap reached'
        });
        return {
          ok: false,
          error: `"${parent.name}" already has ${activeSiblings} direct subagents; the cap is ${Math.min(parent.maxChildren, MAX_DIRECT_SUBAGENTS)}.`,
          blocker: 'SUBAGENT_CAP'
        };
      }
      if (this.depthOf(parent.id) >= MAX_DEPTH) {
        return { ok: false, error: `The agent tree is limited to ${MAX_DEPTH} levels.`, blocker: 'DEPTH_LIMIT' };
      }
    }

    const duplicate = this.db.db
      .prepare('SELECT id FROM agents WHERE lower(name) = lower(?) AND IFNULL(parent_id, \'\') = ?')
      .get(name, input.parentId ?? '') as { id: string } | undefined;
    if (duplicate) return { ok: false, error: `An agent named "${name}" already exists under that parent.` };

    const id = `agent_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const tools = (input.tools ?? []).filter((t) => this.tools.has(t));
    const unknown = (input.tools ?? []).filter((t) => !this.tools.has(t));
    const origin = input.origin ?? 'dynamic';
    const row: AgentRow = {
      id,
      name,
      purpose: redact(input.purpose.trim()).slice(0, 2000),
      instructions: redact((input.instructions ?? input.purpose).trim()).slice(0, 8000),
      role: input.role ?? null,
      tools_json: JSON.stringify(tools),
      skills_json: JSON.stringify(input.skills ?? []),
      profile_id: input.profileId ?? this.defaultProfileId,
      permission_scope: input.permissionScope ?? 'inherited',
      parent_id: input.parentId ?? null,
      origin,
      status: 'created',
      max_children: Math.min(input.maxChildren ?? MAX_DIRECT_SUBAGENTS, MAX_DIRECT_SUBAGENTS),
      created_at: now,
      updated_at: now,
      stats_json: null
    };
    this.db.db
      .prepare(
        `INSERT INTO agents (id, name, purpose, instructions, role, tools_json, skills_json, profile_id,
          permission_scope, parent_id, origin, status, max_children, created_at, updated_at, stats_json)
         VALUES (@id, @name, @purpose, @instructions, @role, @tools, @skills, @profile, @scope, @parent, @origin, @status, @max_children, @created_at, @updated_at, @stats)`
      )
      .run({
        ...row,
        tools: row.tools_json,
        skills: row.skills_json,
        profile: row.profile_id,
        scope: row.permission_scope,
        parent: row.parent_id,
        max_children: row.max_children,
        stats: null
      });
    this.db.audit({ actor: origin === 'user' ? 'user' : 'system', action: 'AGENT_CREATED', target: id, decision: 'ALLOW', detail: `${name}${unknown.length ? ` (ignored unknown tools: ${unknown.join(', ')})` : ''}` });
    bus.publish({ type: 'agent.created', payload: { id, name, parentId: row.parent_id, origin } });
    logger.info('agent created', { id, name, origin, tools: tools.length });
    const created = this.get(id);
    if (!created) return { ok: false, error: 'Agent creation failed.' };
    return { ok: true, agent: created };
  }

  update(id: string, patch: Partial<Pick<SpawnInput, 'name' | 'purpose' | 'instructions' | 'tools' | 'skills' | 'profileId' | 'permissionScope' | 'maxChildren'>>): { ok: boolean; error?: string; agent?: AgentRecord } {
    const existing = this.get(id);
    if (!existing) return { ok: false, error: 'Unknown agent.' };
    if (existing.origin === 'catalogue') return { ok: false, error: 'Catalogue agents are defined by the role catalogue and cannot be edited; create a dynamic agent instead.' };
    const tools = patch.tools ? patch.tools.filter((t) => this.tools.has(t)) : existing.tools;
    this.db.db
      .prepare(
        `UPDATE agents SET name = ?, purpose = ?, instructions = ?, tools_json = ?, skills_json = ?, profile_id = ?,
          permission_scope = ?, max_children = ?, updated_at = ? WHERE id = ?`
      )
      .run(
        (patch.name ?? existing.name).slice(0, 80),
        redact((patch.purpose ?? existing.purpose).slice(0, 2000)),
        redact((patch.instructions ?? existing.instructions).slice(0, 8000)),
        JSON.stringify(tools),
        JSON.stringify(patch.skills ?? existing.skills),
        patch.profileId ?? existing.profileId,
        patch.permissionScope ?? existing.permissionScope,
        Math.min(patch.maxChildren ?? existing.maxChildren, MAX_DIRECT_SUBAGENTS),
        new Date().toISOString(),
        id
      );
    this.db.audit({ actor: 'user', action: 'AGENT_UPDATED', target: id, decision: 'ALLOW', detail: Object.keys(patch).join(',') });
    return { ok: true, agent: this.get(id) ?? undefined };
  }

  /** Cancels a user or dynamic agent. Catalogue agents stay; they are the built-in role set. */
  remove(id: string): { ok: boolean; error?: string } {
    const existing = this.get(id);
    if (!existing) return { ok: false, error: 'Unknown agent.' };
    if (existing.origin === 'catalogue') return { ok: false, error: 'Catalogue agents cannot be deleted.' };
    const kids = this.children(id);
    if (kids.some((k) => k.status === 'running')) return { ok: false, error: 'Stop the running subagents first.' };
    for (const kid of kids) this.db.db.prepare('DELETE FROM agents WHERE id = ?').run(kid.id);
    this.db.db.prepare('DELETE FROM agents WHERE id = ?').run(id);
    this.db.audit({ actor: 'user', action: 'AGENT_DELETED', target: id, decision: 'ALLOW', detail: `${existing.name} (+${kids.length} subagent(s))` });
    return { ok: true };
  }

  setStatus(id: string, next: AgentState, note?: string): { ok: boolean; error?: string } {
    const existing = this.get(id);
    if (!existing) return { ok: false, error: 'Unknown agent.' };
    if (existing.status === next) return { ok: true };
    if (!TRANSITIONS[existing.status].includes(next)) {
      return { ok: false, error: `Illegal transition ${existing.status} → ${next}.` };
    }
    this.db.db.prepare('UPDATE agents SET status = ?, updated_at = ? WHERE id = ?').run(next, new Date().toISOString(), id);
    bus.publish({ type: 'agent.status', payload: { id, status: next } });
    if (note) this.db.audit({ actor: 'system', action: 'AGENT_STATE', target: id, decision: 'ALLOW', detail: `${existing.status} → ${next}: ${note}`.slice(0, 300) });
    return { ok: true };
  }

  private bumpStats(id: string, patch: Partial<AgentStats>): void {
    const existing = this.get(id);
    if (!existing) return;
    const stats: AgentStats = {
      ...existing.stats,
      ...patch,
      toolCalls: existing.stats.toolCalls + (patch.toolCalls ?? 0),
      runs: existing.stats.runs + (patch.runs ?? 0),
      completed: existing.stats.completed + (patch.completed ?? 0),
      failed: existing.stats.failed + (patch.failed ?? 0)
    };
    this.db.db.prepare('UPDATE agents SET stats_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(stats), new Date().toISOString(), id);
  }

  /**
   * Runs an agent for real: the tool loop executes actual tools under the permission gate.
   * Status only becomes `completed` when the run produced tool evidence.
   */
  async run(
    agentId: string,
    input: { taskId: string; stepId?: string; objective: string; context?: string; maxIterations?: number }
  ): Promise<AgentExecution> {
    const agent = this.get(agentId);
    if (!agent) return { ok: false, error: 'Unknown agent.', traces: [], evidenceIds: [], iterations: 0, finalText: '' };
    if (agent.status === 'running') return { ok: false, error: 'That agent is already running.', traces: [], evidenceIds: [], iterations: 0, finalText: '' };
    if (agent.status === 'cancelled') return { ok: false, error: 'That agent was cancelled.', traces: [], evidenceIds: [], iterations: 0, finalText: '' };

    this.setStatus(agentId, agent.status === 'created' || agent.status === 'queued' ? 'running' : 'running', 'run started');
    this.bumpStats(agentId, { runs: 1, lastRunAt: new Date().toISOString() });
    try {
      const execution = await executeAgent(
        { db: this.db, models: this.models, tools: this.tools, failures: this.failures },
        {
          agent: { id: agent.id, name: agent.name, instructions: agent.instructions, profileId: agent.profileId, allowedTools: agent.tools },
          taskId: input.taskId,
          stepId: input.stepId ?? `${input.taskId}_${agent.id}`,
          objective: input.objective,
          context: input.context,
          maxIterations: input.maxIterations ?? 6
        }
      );
      this.bumpStats(agentId, {
        completed: execution.ok ? 1 : 0,
        failed: execution.ok ? 0 : 1,
        toolCalls: execution.traces.filter((t) => t.status === 'OK').length,
        lastError: execution.ok ? null : (execution.error ?? 'failed').slice(0, 300)
      });
      this.setStatus(agentId, execution.ok ? 'completed' : execution.blocked ? 'blocked' : 'failed', execution.ok ? 'objective produced tool evidence' : (execution.error ?? '').slice(0, 140));
      return execution;
    } catch (err) {
      this.bumpStats(agentId, { failed: 1, lastError: (err as Error).message.slice(0, 300) });
      this.setStatus(agentId, 'failed', (err as Error).message.slice(0, 140));
      return { ok: false, error: (err as Error).message, traces: [], evidenceIds: [], iterations: 0, finalText: '' };
    }
  }

  tree(): Array<AgentRecord & { children: unknown[] }> {
    const all = this.list();
    const byParent = new Map<string | null, AgentRecord[]>();
    for (const a of all) {
      const key = a.parentId;
      const list = byParent.get(key) ?? [];
      list.push(a);
      byParent.set(key, list);
    }
    const build = (id: string | null, depth: number): Array<AgentRecord & { children: unknown[] }> => {
      if (depth > MAX_DEPTH + 1) return [];
      return (byParent.get(id) ?? []).map((a) => ({ ...a, children: build(a.id, depth + 1) }));
    };
    return build(null, 0);
  }
}
