import fs from 'node:fs';
import type { Db } from './db.js';
import type { GraphEdge, GraphNode } from '../../shared/contracts.js';
import type {
  AgentPerformance,
  AgentPerformanceRow,
  DuplicateGroup,
  GateAggregate,
  GraphAnalytics,
  GraphBridge,
  GraphCommunity,
  GraphHub,
  KnowledgeHealth,
  Observability,
  Playbook,
  PlaybookReport,
  SearchResponse,
  TaskTimeline,
  TimelineEvent
} from '../../shared/insights.js';

/* ------------------------------------------------------------------ */
/* Small pure helpers                                                  */
/* ------------------------------------------------------------------ */

/** Nearest-rank percentile over a numeric sample. Returns null for an empty sample. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  const value = sorted[index];
  return value === undefined ? null : Math.round(value);
}

export function round(value: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/** Strip LIKE wildcards so a user query cannot turn into a table scan pattern. */
function likeSafe(query: string): string {
  return `%${query.replace(/[%_\\]/g, ' ').trim()}%`;
}

function parseTime(value: string | null): number | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

/* ------------------------------------------------------------------ */
/* Graph analytics — deterministic, no model, no randomness            */
/* ------------------------------------------------------------------ */

export function analyseGraph(nodes: GraphNode[], edges: GraphEdge[]): GraphAnalytics {
  const adjacency = new Map<string, Set<string>>();
  const degree = new Map<string, number>();
  const byId = new Map<string, GraphNode>();
  for (const node of nodes) {
    adjacency.set(node.id, new Set());
    degree.set(node.id, 0);
    byId.set(node.id, node);
  }

  let undirectedEdges = 0;
  const relationCounts = new Map<string, number>();
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    const a = adjacency.get(edge.source);
    const b = adjacency.get(edge.target);
    if (!a || !b) continue;
    relationCounts.set(edge.relation, (relationCounts.get(edge.relation) ?? 0) + 1);
    if (a.has(edge.target)) continue;
    a.add(edge.target);
    b.add(edge.source);
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
    undirectedEdges += 1;
  }

  const n = nodes.length;
  const density = n > 1 ? (2 * undirectedEdges) / (n * (n - 1)) : 0;
  const avgDegree = n > 0 ? (2 * undirectedEdges) / n : 0;

  // Connected components (undirected).
  const componentOf = new Map<string, number>();
  let components = 0;
  let largest = 0;
  const ids = [...byId.keys()].sort();
  for (const start of ids) {
    if (componentOf.has(start)) continue;
    const stack = [start];
    let size = 0;
    componentOf.set(start, components);
    while (stack.length > 0) {
      const current = stack.pop()!;
      size += 1;
      for (const next of adjacency.get(current) ?? []) {
        if (componentOf.has(next)) continue;
        componentOf.set(next, components);
        stack.push(next);
      }
    }
    largest = Math.max(largest, size);
    components += 1;
  }

  // Deterministic label propagation for communities.
  const label = new Map<string, string>();
  for (const id of ids) label.set(id, id);
  for (let iteration = 0; iteration < 12; iteration += 1) {
    let changed = false;
    for (const id of ids) {
      const counts = new Map<string, number>();
      for (const neighbour of adjacency.get(id) ?? []) {
        const neighbourLabel = label.get(neighbour);
        if (neighbourLabel) counts.set(neighbourLabel, (counts.get(neighbourLabel) ?? 0) + 1);
      }
      if (counts.size === 0) continue;
      let bestLabel: string | null = null;
      let bestCount = -1;
      for (const [candidate, count] of counts) {
        if (count > bestCount || (count === bestCount && bestLabel !== null && candidate < bestLabel)) {
          bestLabel = candidate;
          bestCount = count;
        }
      }
      if (bestLabel && label.get(id) !== bestLabel) {
        label.set(id, bestLabel);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const key = label.get(id) ?? id;
    const bucket = groups.get(key);
    if (bucket) bucket.push(id);
    else groups.set(key, [id]);
  }

  const categoryOf = (communityMembers: string[]): string => {
    const counts = new Map<string, number>();
    for (const memberId of communityMembers) {
      const node = byId.get(memberId);
      if (node) counts.set(node.category, (counts.get(node.category) ?? 0) + 1);
    }
    let best = 'Uncategorised';
    let bestCount = 0;
    for (const [category, count] of counts) {
      if (count > bestCount) {
        best = category;
        bestCount = count;
      }
    }
    return best;
  };

  const orderedGroups = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const communityIndex = new Map<string, number>();
  const communities: GraphCommunity[] = orderedGroups.map(([key, members], index) => {
    communityIndex.set(key, index);
    const sortedMembers = [...members].sort();
    return {
      id: index,
      label: categoryOf(sortedMembers),
      size: sortedMembers.length,
      members: sortedMembers.slice(0, 500),
      truncated: sortedMembers.length > 500,
      hue: Math.round((index * 137.508) % 360)
    };
  });

  const communityOf = (id: string): number => communityIndex.get(label.get(id) ?? id) ?? 0;

  const hubs: GraphHub[] = ids
    .map((id) => {
      const node = byId.get(id)!;
      return { id, title: node.title, category: node.category, degree: degree.get(id) ?? 0 };
    })
    .filter((hub) => hub.degree > 0)
    .sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title))
    .slice(0, 12);

  const bridges: GraphBridge[] = [];
  for (const id of ids) {
    const own = communityOf(id);
    const spans = new Set<number>([own]);
    for (const neighbour of adjacency.get(id) ?? []) spans.add(communityOf(neighbour));
    if (spans.size > 1 && (degree.get(id) ?? 0) >= 2) {
      const node = byId.get(id)!;
      bridges.push({ id, title: node.title, category: node.category, degree: degree.get(id) ?? 0, communities: spans.size });
    }
  }
  bridges.sort((a, b) => b.communities - a.communities || b.degree - a.degree || a.title.localeCompare(b.title));

  const orphans: GraphHub[] = ids
    .filter((id) => (degree.get(id) ?? 0) === 0)
    .map((id) => {
      const node = byId.get(id)!;
      return { id, title: node.title, category: node.category, degree: 0 };
    });

  const relations = [...relationCounts.entries()]
    .map(([relation, count]) => ({ relation, count }))
    .sort((a, b) => b.count - a.count || a.relation.localeCompare(b.relation));

  return {
    nodeCount: n,
    edgeCount: undirectedEdges,
    density: round(density, 4),
    avgDegree: round(avgDegree, 2),
    components,
    largestComponent: largest,
    communities,
    hubs,
    bridges: bridges.slice(0, 12),
    orphans: orphans.slice(0, 200),
    relations
  };
}

/* ------------------------------------------------------------------ */
/* Service                                                             */
/* ------------------------------------------------------------------ */

export class InsightService {
  constructor(private readonly db: Db) {}

  /** Aggregate search across the persisted brain: notes, tasks, agents, skills, artifacts. */
  search(rawQuery: string, limit = 8): SearchResponse {
    const started = Date.now();
    const query = rawQuery.trim();
    const empty: SearchResponse = {
      query,
      tookMs: 0,
      total: 0,
      groups: { notes: [], tasks: [], agents: [], skills: [], artifacts: [] }
    };
    if (query.length < 2) return empty;

    const db = this.db.db;
    const like = likeSafe(query);

    let notes: SearchResponse['groups']['notes'] = [];
    if (query.length >= 2) {
      try {
        notes = this.db.searchNotes(query, limit).map((row) => ({
          id: row.id,
          title: row.title,
          category: row.category,
          snippet: row.snippet.replace(/\s+/g, ' ').slice(0, 180),
          score: round(row.rank, 2)
        }));
      } catch {
        notes = [];
      }
    }

    const tasks = (
      db
        .prepare(
          `SELECT id, status, intent, summary, created_at AS createdAt FROM tasks
           WHERE request_text LIKE ? OR summary LIKE ? OR intent LIKE ?
           ORDER BY created_at DESC LIMIT ?`
        )
        .all(like, like, like, limit) as Array<{ id: string; status: string; intent: string; summary: string; createdAt: string }>
    ).map((row) => ({ ...row, summary: (row.summary || '').slice(0, 160) }));

    const agents = (
      db
        .prepare(`SELECT id, name, purpose, status, origin FROM agents WHERE name LIKE ? OR purpose LIKE ? ORDER BY name LIMIT ?`)
        .all(like, like, limit) as Array<{ id: string; name: string; purpose: string; status: string; origin: string }>
    ).map((row) => ({ ...row, purpose: row.purpose.slice(0, 160) }));

    const skills = (
      db
        .prepare(`SELECT id, name, status, description FROM skills WHERE name LIKE ? OR description LIKE ? ORDER BY name LIMIT ?`)
        .all(like, like, limit) as Array<{ id: string; name: string; status: string; description: string }>
    ).map((row) => ({ ...row, description: row.description.slice(0, 160) }));

    const artifacts = (
      db
        .prepare(
          `SELECT id, task_id AS taskId, title, kind, byte_size AS byteSize FROM artifacts
           WHERE title LIKE ? ORDER BY created_at DESC LIMIT ?`
        )
        .all(like, limit) as Array<{ id: string; taskId: string; title: string; kind: string; byteSize: number }>
    );

    const total = notes.length + tasks.length + agents.length + skills.length + artifacts.length;
    return { query, tookMs: Date.now() - started, total, groups: { notes, tasks, agents, skills, artifacts } };
  }

  /** Whole-brain structure: communities, hubs, bridges, orphans, density. */
  graphAnalytics(): GraphAnalytics {
    const nodes: GraphNode[] = this.db.graphNodeRows().map((row) => ({
      id: row.id,
      title: row.title,
      category: row.category,
      tags: row.tags ? row.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
      excerpt: row.excerpt,
      sourceKind: row.sourceKind,
      sourcePath: row.path,
      contentHash: row.contentHash,
      updatedAt: row.updatedAt,
      degree: row.degree,
      provenance: `file:${row.path}`
    }));
    return analyseGraph(nodes, this.db.listLinks());
  }

  /** Actionable knowledge hygiene: duplicates, orphans, broken links, stale and empty notes. */
  knowledgeHealth(options: { staleDays?: number } = {}): KnowledgeHealth {
    const staleDays = options.staleDays ?? 30;
    const notes = this.db.listNotes(5000);
    const links = this.db.listLinks();
    const noteIds = new Set(notes.map((note) => note.id));

    const byHash = new Map<string, DuplicateGroup>();
    for (const note of notes) {
      if (!note.contentHash) continue;
      if (note.content.replace(/\s+/g, '').length < 24) continue;
      const group = byHash.get(note.contentHash);
      if (group) {
        group.noteIds.push(note.id);
        group.titles.push(note.title);
      } else {
        byHash.set(note.contentHash, { contentHash: note.contentHash, noteIds: [note.id], titles: [note.title] });
      }
    }
    const duplicateGroups = [...byHash.values()].filter((group) => group.noteIds.length > 1).slice(0, 100);

    const degree = new Map<string, number>();
    const brokenLinks: KnowledgeHealth['brokenLinks'] = [];
    for (const link of links) {
      if (!noteIds.has(link.target)) {
        brokenLinks.push({ fromId: link.source, toId: link.target, relation: link.relation });
        continue;
      }
      if (!noteIds.has(link.source)) continue;
      degree.set(link.source, (degree.get(link.source) ?? 0) + 1);
      degree.set(link.target, (degree.get(link.target) ?? 0) + 1);
    }

    const orphans = notes
      .filter((note) => (degree.get(note.id) ?? 0) === 0)
      .map((note) => ({ id: note.id, title: note.title, category: note.category }))
      .slice(0, 200);

    const now = Date.now();
    const stale = notes
      .map((note) => {
        const updated = parseTime(note.updatedAt);
        return { note, ageDays: updated === null ? 0 : Math.floor((now - updated) / 86_400_000) };
      })
      .filter((entry) => entry.ageDays >= staleDays)
      .map((entry) => ({ id: entry.note.id, title: entry.note.title, updatedAt: entry.note.updatedAt, ageDays: entry.ageDays }))
      .sort((a, b) => b.ageDays - a.ageDays)
      .slice(0, 200);

    const empty = notes
      .filter((note) => note.content.replace(/[\s#>*_`-]/g, '').length === 0)
      .map((note) => ({ id: note.id, title: note.title }))
      .slice(0, 200);

    return {
      generatedAt: new Date().toISOString(),
      totals: {
        notes: notes.length,
        links: links.length,
        orphans: orphans.length,
        duplicates: duplicateGroups.reduce((sum, group) => sum + group.noteIds.length, 0),
        brokenLinks: brokenLinks.length,
        stale: stale.length,
        empty: empty.length
      },
      duplicateGroups,
      orphans,
      brokenLinks: brokenLinks.slice(0, 200),
      stale,
      empty,
      categories: this.db.categoryCounts()
    };
  }

  /** Per-agent execution performance derived from the durable step ledger. */
  agentPerformance(): AgentPerformance {
    const db = this.db.db;
    const rows = db
      .prepare(
        `SELECT s.agent_id AS agentId,
                COALESCE(a.name, s.agent_id) AS name,
                a.role AS role,
                COUNT(*) AS steps,
                SUM(CASE WHEN s.status = 'DONE' THEN 1 ELSE 0 END) AS done,
                SUM(CASE WHEN s.status IN ('FAILED','BLOCKED') THEN 1 ELSE 0 END) AS failed,
                MAX(COALESCE(s.finished_at, s.started_at)) AS lastActivity
         FROM task_steps s LEFT JOIN agents a ON a.id = s.agent_id
         GROUP BY s.agent_id
         ORDER BY steps DESC, name`
      )
      .all() as Array<{ agentId: string; name: string; role: string | null; steps: number; done: number; failed: number; lastActivity: string | null }>;

    const durations = db
      .prepare(`SELECT agent_id AS agentId, started_at AS startedAt, finished_at AS finishedAt FROM task_steps`)
      .all() as Array<{ agentId: string; startedAt: string | null; finishedAt: string | null }>;
    const durationSamples = new Map<string, number[]>();
    for (const row of durations) {
      const start = parseTime(row.startedAt);
      const end = parseTime(row.finishedAt);
      if (start === null || end === null || end < start) continue;
      const bucket = durationSamples.get(row.agentId);
      if (bucket) bucket.push(end - start);
      else durationSamples.set(row.agentId, [end - start]);
    }

    const toolCalls = new Map<string, number>();
    const calls = db
      .prepare(
        `SELECT s.agent_id AS agentId, COUNT(*) AS n FROM evidence e
         JOIN task_steps s ON s.id = e.step_id GROUP BY s.agent_id`
      )
      .all() as Array<{ agentId: string; n: number }>;
    for (const row of calls) toolCalls.set(row.agentId, row.n);

    const mapped: AgentPerformanceRow[] = rows.map((row) => {
      const samples = durationSamples.get(row.agentId) ?? [];
      const avg = samples.length > 0 ? samples.reduce((a, b) => a + b, 0) / samples.length : null;
      const settled = row.done + row.failed;
      return {
        agentId: row.agentId,
        name: row.name,
        role: row.role,
        steps: row.steps,
        done: row.done,
        failed: row.failed,
        successRate: settled > 0 ? round(row.done / settled, 3) : 0,
        avgDurationMs: avg === null ? null : Math.round(avg),
        toolCalls: toolCalls.get(row.agentId) ?? 0,
        lastActivity: row.lastActivity
      };
    });

    return {
      rows: mapped,
      totals: {
        agents: mapped.length,
        steps: mapped.reduce((sum, row) => sum + row.steps, 0),
        done: mapped.reduce((sum, row) => sum + row.done, 0),
        failed: mapped.reduce((sum, row) => sum + row.failed, 0)
      }
    };
  }

  /**
   * Learned repair playbooks: verified failures grouped by signature. A playbook is only
   * marked `verified` when a row actually carries a verification or a resolved flag.
   */
  playbooks(limit = 50): PlaybookReport {
    const rows = this.db.db
      .prepare(
        `SELECT signature, category,
                COUNT(*) AS occurrences,
                MAX(CASE WHEN resolved = 1 OR repair_result LIKE '%VERIF%' OR verification IS NOT NULL THEN 1 ELSE 0 END) AS verified,
                MAX(recurring) AS recurring,
                MAX(root_cause) AS rootCause,
                MAX(repair_result) AS repair,
                MAX(verification) AS verification,
                MAX(updated_at) AS lastSeen,
                GROUP_CONCAT(id) AS ids
         FROM failures GROUP BY signature ORDER BY occurrences DESC, lastSeen DESC LIMIT ?`
      )
      .all(limit) as Array<{
      signature: string;
      category: string;
      occurrences: number;
      verified: number;
      recurring: number;
      rootCause: string | null;
      repair: string | null;
      verification: string | null;
      lastSeen: string;
      ids: string | null;
    }>;

    const playbooks: Playbook[] = rows.map((row) => ({
      signature: row.signature,
      category: row.category,
      occurrences: row.occurrences,
      verified: row.verified === 1,
      recurring: row.recurring === 1,
      rootCause: row.rootCause,
      repair: row.repair,
      verification: row.verification,
      lastSeen: row.lastSeen,
      failureIds: (row.ids ?? '').split(',').filter(Boolean).slice(0, 50)
    }));

    return {
      playbooks,
      totals: {
        signatures: playbooks.length,
        verified: playbooks.filter((playbook) => playbook.verified).length,
        unresolved: playbooks.filter((playbook) => !playbook.verified).length
      }
    };
  }

  /** Real runtime and ledger metrics. Nothing here is estimated. */
  observability(): Observability {
    const db = this.db.db;
    const memory = process.memoryUsage();
    const dbPath = db.name;
    const sizeOf = (candidate: string): number => {
      try {
        return fs.statSync(candidate).size;
      } catch {
        return 0;
      }
    };

    const taskRows = db.prepare('SELECT status, created_at AS createdAt, completed_at AS completedAt FROM tasks').all() as Array<{
      status: string;
      createdAt: string;
      completedAt: string | null;
    }>;
    const byStatus: Record<string, number> = {};
    const durations: number[] = [];
    let last24h = 0;
    const dayAgo = Date.now() - 86_400_000;
    for (const row of taskRows) {
      byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
      const created = parseTime(row.createdAt);
      const completed = parseTime(row.completedAt);
      if (created !== null && completed !== null && completed >= created) durations.push(completed - created);
      if (created !== null && created >= dayAgo) last24h += 1;
    }

    const gateRows = db
      .prepare(
        `SELECT gate, status FROM (
           SELECT gate, status, ROW_NUMBER() OVER (PARTITION BY task_id, gate ORDER BY created_at DESC) AS rn
           FROM verification_gates
         ) WHERE rn = 1`
      )
      .all() as Array<{ gate: string; status: string }>;
    const gateMap = new Map<string, GateAggregate>();
    for (const row of gateRows) {
      const aggregate = gateMap.get(row.gate) ?? { gate: row.gate, pass: 0, fail: 0, blocked: 0, total: 0, passRate: 0 };
      aggregate.total += 1;
      if (row.status === 'PASS') aggregate.pass += 1;
      else if (row.status === 'FAIL') aggregate.fail += 1;
      else if (row.status === 'BLOCKED') aggregate.blocked += 1;
      gateMap.set(row.gate, aggregate);
    }
    const gates = [...gateMap.values()]
      .map((aggregate) => ({ ...aggregate, passRate: aggregate.total > 0 ? round(aggregate.pass / aggregate.total, 3) : 0 }))
      .sort((a, b) => a.gate.localeCompare(b.gate));

    const runs = db
      .prepare(`SELECT stage, status, latency_ms AS latencyMs FROM ai_runs`)
      .all() as Array<{ stage: string; status: string; latencyMs: number | null }>;
    const latencies: number[] = [];
    const stageMap = new Map<string, { stage: string; count: number; ok: number; latencies: number[] }>();
    let modelOk = 0;
    let modelFailed = 0;
    for (const run of runs) {
      if (run.status === 'OK') modelOk += 1;
      else modelFailed += 1;
      if (run.latencyMs !== null) latencies.push(run.latencyMs);
      const bucket = stageMap.get(run.stage) ?? { stage: run.stage, count: 0, ok: 0, latencies: [] };
      bucket.count += 1;
      if (run.status === 'OK') bucket.ok += 1;
      if (run.latencyMs !== null) bucket.latencies.push(run.latencyMs);
      stageMap.set(run.stage, bucket);
    }

    const failureStats = this.db.db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN resolved = 0 THEN 1 ELSE 0 END) AS unresolved,
                SUM(CASE WHEN recurring = 1 THEN 1 ELSE 0 END) AS recurring
         FROM failures`
      )
      .get() as { total: number; unresolved: number | null; recurring: number | null };

    const incidentStats = db
      .prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN status NOT IN ('RESOLVED','CLOSED') THEN 1 ELSE 0 END) AS open FROM incidents`)
      .get() as { total: number; open: number | null };

    const knowledge = this.db.counts();

    return {
      generatedAt: new Date().toISOString(),
      process: {
        uptimeSec: Math.round(process.uptime()),
        rssMb: round(memory.rss / 1024 / 1024, 1),
        heapUsedMb: round(memory.heapUsed / 1024 / 1024, 1),
        heapTotalMb: round(memory.heapTotal / 1024 / 1024, 1),
        externalMb: round(memory.external / 1024 / 1024, 1),
        nodeVersion: process.version,
        platform: `${process.platform}/${process.arch}`,
        pid: process.pid
      },
      db: {
        path: dbPath,
        sizeMb: round(sizeOf(dbPath) / 1024 / 1024, 3),
        walMb: round(sizeOf(`${dbPath}-wal`) / 1024 / 1024, 3),
        sizeBytes: sizeOf(dbPath),
        walBytes: sizeOf(`${dbPath}-wal`)
      },
      tasks: {
        total: taskRows.length,
        byStatus,
        avgDurationMs: durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
        p95DurationMs: percentile(durations, 95),
        last24h
      },
      gates,
      models: {
        runs: runs.length,
        ok: modelOk,
        failed: modelFailed,
        p50LatencyMs: percentile(latencies, 50),
        p95LatencyMs: percentile(latencies, 95),
        byStage: [...stageMap.values()]
          .map((bucket) => ({
            stage: bucket.stage,
            count: bucket.count,
            ok: bucket.ok,
            p50: percentile(bucket.latencies, 50),
            p95: percentile(bucket.latencies, 95)
          }))
          .sort((a, b) => b.count - a.count)
      },
      queue: this.db.queueStats(),
      failures: {
        total: Number(failureStats.total ?? 0),
        unresolved: Number(failureStats.unresolved ?? 0),
        recurring: Number(failureStats.recurring ?? 0)
      },
      incidents: { total: Number(incidentStats.total ?? 0), open: Number(incidentStats.open ?? 0) },
      knowledge: { notes: knowledge.notes, edges: knowledge.edges }
    };
  }

  /** A real flight recorder for one task: every timestamped ledger row in one ordered list. */
  taskTimeline(taskId: string): TaskTimeline | null {
    const task = this.db.getTask(taskId);
    if (!task) return null;
    const steps = this.db.listSteps(taskId);
    const evidence = this.db.listEvidence(taskId);
    const gates = this.db.listGates(taskId);
    const artifacts = this.db.listArtifacts(taskId);

    return buildTimeline({
      task: { id: task.id, status: task.status, createdAt: task.createdAt, completedAt: task.completedAt, intent: task.intent, risk: task.risk },
      steps,
      evidence,
      gates,
      artifacts
    });
  }
}

/** Pure timeline builder, exported so ordering and durations are unit-testable. */
export function buildTimeline(input: {
  task: { id: string; status: string; createdAt: string; completedAt: string | null; intent: string; risk: string };
  steps: Array<{ id: string; ord: number; agentId: string; title: string; status: string; startedAt: string | null; finishedAt: string | null; error: string | null }>;
  evidence: Array<{ id: string; kind: string; title: string; createdAt: string; stepId?: string | null }>;
  gates: Array<{ gate: string; status: string; detail: string; at: string }>;
  artifacts: Array<{ id: string; title: string; kind: string; createdAt: string }>;
}): TaskTimeline {
  const events: TimelineEvent[] = [];
  const started = parseTime(input.task.createdAt);

  events.push({
    at: input.task.createdAt,
    type: 'task',
    title: 'Task submitted',
    detail: `intent ${input.task.intent} · risk ${input.task.risk}`,
    status: 'PLANNING'
  });

  for (const step of input.steps) {
    const start = parseTime(step.startedAt);
    const end = parseTime(step.finishedAt);
    events.push({
      at: step.finishedAt ?? step.startedAt ?? input.task.createdAt,
      type: 'step',
      title: step.title,
      detail: step.error ?? `step ${step.ord + 1} · ${step.status.toLowerCase()}`,
      status: step.status,
      agentId: step.agentId,
      stepKey: step.id,
      durationMs: start !== null && end !== null && end >= start ? end - start : undefined
    });
  }

  for (const item of input.evidence) {
    events.push({ at: item.createdAt, type: 'evidence', title: item.title, detail: item.kind, status: 'RECORDED', stepKey: item.stepId ?? undefined });
  }

  for (const gate of input.gates) {
    events.push({ at: gate.at, type: 'gate', title: gate.gate.replace(/_/g, ' '), detail: gate.detail, status: gate.status });
  }

  for (const artifact of input.artifacts) {
    events.push({ at: artifact.createdAt, type: 'artifact', title: artifact.title, detail: artifact.kind, status: 'STORED' });
  }

  if (input.task.completedAt) {
    events.push({
      at: input.task.completedAt,
      type: 'result',
      title: 'Task finished',
      detail: `terminal state ${input.task.status}`,
      status: input.task.status
    });
  }

  const ordered = events
    .map((event, index) => ({ event, index, time: parseTime(event.at) ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.time - b.time || a.index - b.index)
    .map((entry) => entry.event);

  const completed = parseTime(input.task.completedAt);
  return {
    taskId: input.task.id,
    status: input.task.status,
    startedAt: input.task.createdAt,
    completedAt: input.task.completedAt,
    totalMs: started !== null && completed !== null && completed >= started ? completed - started : null,
    events: ordered
  };
}
