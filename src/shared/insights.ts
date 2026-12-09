/**
 * Shapes for JARVIS's intelligence and observability layer.
 *
 * Every field here is computed from persisted records on demand — there is no
 * simulated telemetry and no browser-side guessing. The same types are imported by the
 * server routes and by the renderer, so a UI panel cannot drift from what the backend sends.
 */

/* ------------------------------- search ------------------------------- */

export interface SearchNoteHit {
  id: string;
  title: string;
  category: string;
  snippet: string;
  score: number;
}

export interface SearchTaskHit {
  id: string;
  status: string;
  intent: string;
  summary: string;
  createdAt: string;
}

export interface SearchAgentHit {
  id: string;
  name: string;
  purpose: string;
  status: string;
  origin: string;
}

export interface SearchSkillHit {
  id: string;
  name: string;
  status: string;
  description: string;
}

export interface SearchArtifactHit {
  id: string;
  taskId: string;
  title: string;
  kind: string;
  byteSize: number;
}

export interface SearchResponse {
  query: string;
  tookMs: number;
  total: number;
  groups: {
    notes: SearchNoteHit[];
    tasks: SearchTaskHit[];
    agents: SearchAgentHit[];
    skills: SearchSkillHit[];
    artifacts: SearchArtifactHit[];
  };
}

/* --------------------------- graph analytics -------------------------- */

export interface GraphCommunity {
  id: number;
  /** Most common category inside the community, used as a readable name. */
  label: string;
  size: number;
  /** Node ids, capped to keep the payload bounded; `truncated` says so. */
  members: string[];
  truncated: boolean;
  hue: number;
}

export interface GraphHub {
  id: string;
  title: string;
  category: string;
  degree: number;
}

export interface GraphBridge extends GraphHub {
  /** Number of distinct communities this node and its neighbours span. */
  communities: number;
}

export interface GraphAnalytics {
  nodeCount: number;
  edgeCount: number;
  density: number;
  avgDegree: number;
  components: number;
  largestComponent: number;
  communities: GraphCommunity[];
  hubs: GraphHub[];
  bridges: GraphBridge[];
  orphans: GraphHub[];
  relations: Array<{ relation: string; count: number }>;
}

/* --------------------------- knowledge health ------------------------- */

export interface DuplicateGroup {
  contentHash: string;
  noteIds: string[];
  titles: string[];
}

export interface KnowledgeHealth {
  generatedAt: string;
  totals: {
    notes: number;
    links: number;
    orphans: number;
    duplicates: number;
    brokenLinks: number;
    stale: number;
    empty: number;
  };
  duplicateGroups: DuplicateGroup[];
  orphans: Array<{ id: string; title: string; category: string }>;
  brokenLinks: Array<{ fromId: string; toId: string; relation: string }>;
  stale: Array<{ id: string; title: string; updatedAt: string; ageDays: number }>;
  empty: Array<{ id: string; title: string }>;
  categories: Array<{ name: string; count: number }>;
}

/* --------------------------- agent performance ------------------------ */

export interface AgentPerformanceRow {
  agentId: string;
  name: string;
  role: string | null;
  steps: number;
  done: number;
  failed: number;
  successRate: number;
  avgDurationMs: number | null;
  toolCalls: number;
  lastActivity: string | null;
}

export interface AgentPerformance {
  rows: AgentPerformanceRow[];
  totals: { agents: number; steps: number; done: number; failed: number };
}

/* ------------------------------- playbooks ---------------------------- */

export interface Playbook {
  signature: string;
  category: string;
  occurrences: number;
  verified: boolean;
  recurring: boolean;
  rootCause: string | null;
  repair: string | null;
  verification: string | null;
  lastSeen: string;
  failureIds: string[];
}

export interface PlaybookReport {
  playbooks: Playbook[];
  totals: { signatures: number; verified: number; unresolved: number };
}

/* ------------------------------ observability ------------------------- */

export interface GateAggregate {
  gate: string;
  pass: number;
  fail: number;
  blocked: number;
  total: number;
  passRate: number;
}

export interface Observability {
  generatedAt: string;
  process: {
    uptimeSec: number;
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    externalMb: number;
    nodeVersion: string;
    platform: string;
    pid: number;
  };
  db: { path: string; sizeMb: number; walMb: number; sizeBytes: number; walBytes: number };
  tasks: { total: number; byStatus: Record<string, number>; avgDurationMs: number | null; p95DurationMs: number | null; last24h: number };
  gates: GateAggregate[];
  models: {
    runs: number;
    ok: number;
    failed: number;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
    byStage: Array<{ stage: string; count: number; ok: number; p50: number | null; p95: number | null }>;
  };
  queue: { pending: number; running: number; done: number; failed: number; oldestPendingAt: string | null };
  failures: { total: number; unresolved: number; recurring: number };
  incidents: { total: number; open: number };
  knowledge: { notes: number; edges: number };
}

/* -------------------------------- timeline ---------------------------- */

export type TimelineEventType = 'task' | 'step' | 'evidence' | 'gate' | 'artifact' | 'result';

export interface TimelineEvent {
  at: string;
  type: TimelineEventType;
  title: string;
  detail: string;
  status: string;
  agentId?: string;
  stepKey?: string;
  durationMs?: number;
}

export interface TaskTimeline {
  taskId: string;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  totalMs: number | null;
  events: TimelineEvent[];
}
