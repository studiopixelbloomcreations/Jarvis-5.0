import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Env } from './env.js';
import type {
  AgentRunSummary,
  ArtifactKind,
  ArtifactRef,
  EvidenceRef,
  GateName,
  GateStatus,
  GraphEdge,
  GraphNode,
  ModelUseSummary,
  StepStatus,
  TaskResult,
  TaskStatus,
  VerificationGateResult } from '../../shared/contracts.js';

export interface TaskRow {
  id: string;
  status: TaskStatus;
  requestText: string;
  source: string;
  intent: string;
  risk: string;
  summary: string;
  conversationId: string | null;
  criteriaJson: string;
  resultJson: string | null;
  cancelRequested: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface StepRow {
  id: string;
  taskId: string;
  ord: number;
  agentId: string;
  title: string;
  status: StepStatus;
  dependsOn: string;
  executor: string;
  profileId: string;
  actualModelId: string | null;
  outputJson: string | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface QueueRow {
  id: string;
  noteId: string | null;
  path: string;
  op: 'UPSERT' | 'DELETE';
  contentHash: string | null;
  state: 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED';
  attempts: number;
  lastError: string | null;
  enqueuedAt: string;
  updatedAt: string;
  claimedAt: string | null;
}

export interface IntelligenceRow {
  noteId: string;
  contentHash: string;
  modelId: string;
  subject: string;
  summary: string;
  concepts: string[];
  entities: Array<{ name: string; type: string }>;
  dates: string[];
  topics: string[];
  tags: string[];
  facts: string[];
  decisions: string[];
  tasks: string[];
  relationships: Array<{ title: string; relation: string; reason?: string }>;
  contradictionCandidates: Array<{ noteTitle: string; claim: string; otherClaim?: string }>;
  confidence: number;
  sourceRefs: string[];
  validation: Record<string, unknown>;
  status: 'VALIDATED' | 'REJECTED' | 'FAILED' | 'PENDING';
  analysedAt: string;
  validatedAt: string | null;
  validatorModel: string | null;
}

export interface ContradictionRow {
  id: string;
  kind: string;
  noteA: string;
  noteB: string;
  claimA: string;
  claimB: string;
  context: string;
  explanation: string;
  confidence: number;
  status: string;
  modelId: string | null;
  detectedAt: string;
}

export interface NoteRow {
  id: string;
  path: string;
  title: string;
  category: string;
  content: string;
  contentHash: string;
  excerpt: string;
  sourceKind: string;
  /** Comma-separated tags from front matter ('' when none). */
  tags: string;
  mtime: number;
  size: number;
  createdAt: string;
  updatedAt: string;
  indexedAt: string;
}

export interface ArtifactRow {
  id: string;
  taskId: string;
  stepId: string | null;
  kind: ArtifactKind;
  title: string;
  mime: string;
  content: string;
  byteSize: number;
  checksum: string;
  sourcePath: string | null;
  createdAt: string;
}

export interface MemoryRow {
  id: string;
  class: string;
  key: string;
  value: string;
  confidence: number;
  provenance: string;
  status: string;
  sensitivity: string;
  createdAt: string;
  updatedAt: string;
}

export interface IncidentRow {
  id: string;
  createdAt: string;
  status: string;
  component: string;
  taskId: string | null;
  expected: string;
  observed: string;
  sanitizedError: string;
  reproductionJson: string;
  impact: string;
  rootCause: string;
  attemptsJson: string;
  fixReference: string | null;
  testsJson: string;
  evidenceJson: string;
  regressionTestId: string | null;
  relatedJson: string;
  knownLimitsJson: string;
}

const MIGRATIONS: Array<{ id: string; sql: string }> = [
  {
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, status TEXT NOT NULL, request_text TEXT NOT NULL, source TEXT NOT NULL,
  intent TEXT NOT NULL DEFAULT 'unknown', risk TEXT NOT NULL DEFAULT 'READ_ONLY', summary TEXT NOT NULL DEFAULT '',
  conversation_id TEXT, criteria_json TEXT NOT NULL DEFAULT '[]', result_json TEXT,
  cancel_requested INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_tasks_created ON tasks(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);

CREATE TABLE IF NOT EXISTS task_steps (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, ord INTEGER NOT NULL,
  agent_id TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, depends_on TEXT NOT NULL DEFAULT '[]',
  executor TEXT NOT NULL, profile_id TEXT NOT NULL, actual_model_id TEXT, output_json TEXT, error TEXT,
  started_at TEXT, finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_steps_task ON task_steps(task_id, ord);

CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, step_id TEXT,
  kind TEXT NOT NULL, title TEXT NOT NULL, body_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_evidence_task ON evidence(task_id);

CREATE TABLE IF NOT EXISTS verification_gates (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, gate TEXT NOT NULL,
  status TEXT NOT NULL, detail TEXT NOT NULL, checks_json TEXT NOT NULL, evidence_json TEXT NOT NULL,
  reviewer_agent_id TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gates_task ON verification_gates(task_id);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, title TEXT NOT NULL, category TEXT NOT NULL,
  content TEXT NOT NULL, content_hash TEXT NOT NULL, excerpt TEXT NOT NULL, source_kind TEXT NOT NULL,
  mtime INTEGER NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, indexed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_category ON notes(category);
CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(note_id UNINDEXED, title, body, tokenize='porter');

CREATE TABLE IF NOT EXISTS note_links (
  id TEXT PRIMARY KEY, from_id TEXT NOT NULL, to_id TEXT NOT NULL, relation TEXT NOT NULL,
  confidence REAL NOT NULL, origin TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_links_from ON note_links(from_id);
CREATE INDEX IF NOT EXISTS idx_links_to ON note_links(to_id);

CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY, class TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, confidence REAL NOT NULL,
  provenance TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ACTIVE', sensitivity TEXT NOT NULL DEFAULT 'normal',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_memories_class ON memories(class, status);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY, created_at TEXT NOT NULL, status TEXT NOT NULL, component TEXT NOT NULL, task_id TEXT,
  expected TEXT NOT NULL, observed TEXT NOT NULL, sanitized_error TEXT NOT NULL, reproduction_json TEXT NOT NULL DEFAULT '[]',
  impact TEXT NOT NULL, root_cause TEXT NOT NULL, attempts_json TEXT NOT NULL DEFAULT '[]', fix_reference TEXT,
  tests_json TEXT NOT NULL DEFAULT '[]', evidence_json TEXT NOT NULL DEFAULT '[]', regression_test_id TEXT,
  related_json TEXT NOT NULL DEFAULT '[]', known_limits_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_incidents_component ON incidents(component);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY, ts TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, capability TEXT,
  target TEXT, decision TEXT, detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(ts DESC);

CREATE TABLE IF NOT EXISTS permission_grants (
  id TEXT PRIMARY KEY, capability_id TEXT NOT NULL, scope TEXT NOT NULL, decision TEXT NOT NULL,
  granted_at TEXT NOT NULL, expires_at TEXT, note TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_grant_unique ON permission_grants(capability_id, scope);

CREATE TABLE IF NOT EXISTS confirmations (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, step_id TEXT, capability_id TEXT NOT NULL, args_json TEXT NOT NULL,
  preview TEXT NOT NULL, status TEXT NOT NULL, requested_at TEXT NOT NULL, decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_confirm_task ON confirmations(task_id, status);

CREATE TABLE IF NOT EXISTS mcp_servers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, transport TEXT NOT NULL, command TEXT, args_json TEXT NOT NULL DEFAULT '[]',
  url TEXT, publisher TEXT NOT NULL, version TEXT, status TEXT NOT NULL, tools_json TEXT NOT NULL DEFAULT '[]',
  risk_note TEXT, source_uri TEXT, last_checked_at TEXT, created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mcp_tool_grants (server_id TEXT NOT NULL, tool_name TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0, granted_at TEXT, PRIMARY KEY (server_id, tool_name));

CREATE TABLE IF NOT EXISTS model_profiles (
  profile_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, endpoint_type TEXT NOT NULL, model_id TEXT NOT NULL,
  base_url TEXT, credential_ref TEXT NOT NULL, capabilities_json TEXT NOT NULL, max_concurrency INTEGER NOT NULL DEFAULT 2,
  timeout_ms INTEGER NOT NULL DEFAULT 60000, enabled INTEGER NOT NULL DEFAULT 1, health TEXT NOT NULL DEFAULT 'UNKNOWN',
  last_checked_at TEXT, updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS index_sources (
  id TEXT PRIMARY KEY, root_path TEXT NOT NULL, kind TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
  last_scan_at TEXT, created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, ts TEXT NOT NULL, meta_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, ts);

CREATE TABLE IF NOT EXISTS updates (
  id TEXT PRIMARY KEY, version TEXT NOT NULL, status TEXT NOT NULL, staging_path TEXT, backup_path TEXT,
  evidence_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, finished_at TEXT
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY, text TEXT NOT NULL, due_at TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, fired_at TEXT
);
`
  }
  ,  {
    id: '002_note_tags',
    sql: `
ALTER TABLE notes ADD COLUMN tags TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_notes_category ON notes(category);
`
  },
  {
    /* Knowledge intelligence: a persistent queue, AI interpretations kept separate from the
       note source, contradiction records, and a run ledger so every claim of progress can be
       traced to a provider call. */
    id: '003_intelligence',
    sql: `
CREATE TABLE IF NOT EXISTS note_queue (
  id TEXT PRIMARY KEY,
  note_id TEXT,
  path TEXT NOT NULL,
  op TEXT NOT NULL,
  content_hash TEXT,
  state TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  enqueued_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  claimed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_note_queue_state ON note_queue(state, enqueued_at);

CREATE TABLE IF NOT EXISTS note_intelligence (
  note_id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  model_id TEXT NOT NULL,
  subject TEXT,
  summary TEXT,
  concepts_json TEXT NOT NULL DEFAULT '[]',
  entities_json TEXT NOT NULL DEFAULT '[]',
  dates_json TEXT NOT NULL DEFAULT '[]',
  topics_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  facts_json TEXT NOT NULL DEFAULT '[]',
  decisions_json TEXT NOT NULL DEFAULT '[]',
  tasks_json TEXT NOT NULL DEFAULT '[]',
  relationships_json TEXT NOT NULL DEFAULT '[]',
  contradictions_json TEXT NOT NULL DEFAULT '[]',
  confidence REAL NOT NULL DEFAULT 0,
  source_refs_json TEXT NOT NULL DEFAULT '[]',
  validation_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL,
  analysed_at TEXT NOT NULL,
  validated_at TEXT,
  validator_model TEXT
);
CREATE INDEX IF NOT EXISTS idx_note_intelligence_status ON note_intelligence(status);

CREATE TABLE IF NOT EXISTS contradictions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  note_a TEXT NOT NULL,
  note_b TEXT NOT NULL,
  claim_a TEXT NOT NULL,
  claim_b TEXT NOT NULL,
  context TEXT,
  explanation TEXT,
  confidence REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  model_id TEXT,
  detected_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contradictions_status ON contradictions(status);

CREATE TABLE IF NOT EXISTS ai_runs (
  id TEXT PRIMARY KEY,
  note_id TEXT,
  stage TEXT NOT NULL,
  model_id TEXT,
  status TEXT NOT NULL,
  latency_ms INTEGER,
  tokens_in INTEGER,
  tokens_out INTEGER,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_runs_created ON ai_runs(created_at);

CREATE TABLE IF NOT EXISTS watch_state (
  root TEXT PRIMARY KEY,
  last_event_at TEXT,
  last_scan_at TEXT,
  events_seen INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
`
  },
  {
    id: '006_task_transitions',
    sql: `
      CREATE TABLE IF NOT EXISTS task_transitions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id TEXT NOT NULL,
        from_status TEXT,
        to_status TEXT NOT NULL,
        reason TEXT,
        at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_transitions_task ON task_transitions(task_id, id);
    `
  },
  {
    id: '004_self_evolution',
    sql: `
CREATE TABLE IF NOT EXISTS failures (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  parent_agent_id TEXT,
  subagent_id TEXT,
  tool_or_skill TEXT,
  category TEXT NOT NULL,
  message TEXT NOT NULL,
  context_json TEXT,
  expected TEXT,
  actual TEXT,
  root_cause TEXT,
  repair_attempt TEXT,
  repair_result TEXT,
  verification TEXT,
  resolved INTEGER NOT NULL DEFAULT 0,
  recurring INTEGER NOT NULL DEFAULT 0,
  previous_failure_id TEXT,
  signature TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_failures_signature ON failures(signature);
CREATE INDEX IF NOT EXISTS idx_failures_task ON failures(task_id);
CREATE INDEX IF NOT EXISTS idx_failures_resolved ON failures(resolved);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  purpose TEXT NOT NULL,
  instructions TEXT NOT NULL,
  role TEXT,
  tools_json TEXT NOT NULL,
  skills_json TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  permission_scope TEXT NOT NULL,
  parent_id TEXT,
  origin TEXT NOT NULL,
  status TEXT NOT NULL,
  max_children INTEGER NOT NULL DEFAULT 100,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  stats_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_agents_parent ON agents(parent_id);
CREATE INDEX IF NOT EXISTS idx_agents_origin ON agents(origin);

CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  intent TEXT NOT NULL,
  input_schema TEXT NOT NULL,
  output_schema TEXT NOT NULL,
  required_tools TEXT NOT NULL,
  permission_tier TEXT NOT NULL,
  implementation TEXT NOT NULL,
  documentation TEXT NOT NULL,
  unit_tests TEXT NOT NULL,
  integration_tests TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL,
  verification_json TEXT,
  failure_history_json TEXT,
  signature TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skills_status ON skills(status);
CREATE INDEX IF NOT EXISTS idx_skills_signature ON skills(signature);

CREATE TABLE IF NOT EXISTS recoveries (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  step_key TEXT,
  failure_id TEXT,
  strategy TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recoveries_status ON recoveries(status);

CREATE TABLE IF NOT EXISTS evolutions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
  summary TEXT NOT NULL,
  evidence TEXT,
  rollback TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`
  },
  {
    id: '005_artifacts',
    sql: `
CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  step_id TEXT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  mime TEXT NOT NULL,
  content TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  checksum TEXT NOT NULL,
  source_path TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_artifacts_task ON artifacts(task_id, created_at);
CREATE INDEX IF NOT EXISTS idx_artifacts_created ON artifacts(created_at DESC);
`
  }
];

const DEFAULT_PROFILES = [
  {
    profileId: 'nim.fast',
    displayName: 'NIM · fast instruct',
    endpointType: 'NVIDIA_NIM',
    modelId: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    credentialRef: 'nvidia-nim-primary',
    capabilities: { textInput: true, toolCalling: false, structuredOutput: true, vision: false },
    maxConcurrency: 2
  },
  {
    profileId: 'nim.reasoning',
    displayName: 'NIM · reasoning',
    endpointType: 'NVIDIA_NIM',
    modelId: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    credentialRef: 'nvidia-nim-primary',
    capabilities: { textInput: true, toolCalling: false, structuredOutput: true, vision: false },
    maxConcurrency: 2
  },
  {
    profileId: 'nim.coding',
    displayName: 'NIM · coding',
    endpointType: 'NVIDIA_NIM',
    modelId: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    credentialRef: 'nvidia-nim-primary',
    capabilities: { textInput: true, toolCalling: true, structuredOutput: true, vision: false },
    maxConcurrency: 1
  },
  {
    profileId: 'nim.tooluse',
    displayName: 'NIM · tool use',
    endpointType: 'NVIDIA_NIM',
    modelId: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    credentialRef: 'nvidia-nim-primary',
    capabilities: { textInput: true, toolCalling: true, structuredOutput: true, vision: false },
    maxConcurrency: 1
  },
  {
    profileId: 'nim.vision',
    displayName: 'NIM · vision',
    endpointType: 'NVIDIA_NIM',
    modelId: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    credentialRef: 'nvidia-nim-primary',
    capabilities: { textInput: true, toolCalling: false, structuredOutput: false, vision: true },
    maxConcurrency: 1
  },
  {
    profileId: 'gemini.live',
    displayName: 'Gemini Live · coordinator',
    endpointType: 'GOOGLE_GEMINI_LIVE',
    modelId: 'gemini-3.8-live',
    baseUrl: 'https://generativelanguage.googleapis.com',
    credentialRef: 'google-gemini-primary',
    capabilities: { audioInput: true, audioOutput: true, textInput: true, toolCalling: true },
    maxConcurrency: 1
  }
];


/* ------------------------------------------------------------------ */
/* Row mappers: SQLite columns are snake_case; the domain layer is not. */
/* ------------------------------------------------------------------ */
/* eslint-disable @typescript-eslint/no-explicit-any */
const mapTask = (r: any): TaskRow => ({
  id: r.id, status: r.status, requestText: r.request_text, source: r.source, intent: r.intent, risk: r.risk,
  summary: r.summary, conversationId: r.conversation_id, criteriaJson: r.criteria_json, resultJson: r.result_json,
  cancelRequested: r.cancel_requested, createdAt: r.created_at, updatedAt: r.updated_at, completedAt: r.completed_at
});

const mapStep = (r: any): StepRow => ({
  id: r.id, taskId: r.task_id, ord: r.ord, agentId: r.agent_id, title: r.title, status: r.status, dependsOn: r.depends_on,
  executor: r.executor, profileId: r.profile_id, actualModelId: r.actual_model_id, outputJson: r.output_json,
  error: r.error, startedAt: r.started_at, finishedAt: r.finished_at
});

const mapNote = (r: any): NoteRow => ({
  id: r.id, path: r.path, title: r.title, category: r.category, content: r.content, contentHash: r.content_hash,
  excerpt: r.excerpt, sourceKind: r.source_kind, tags: String(r.tags ?? ''), mtime: r.mtime, size: r.size, createdAt: r.created_at,
  updatedAt: r.updated_at, indexedAt: r.indexed_at
});

const mapArtifact = (r: any): ArtifactRow => ({
  id: r.id, taskId: r.task_id, stepId: r.step_id ?? null, kind: r.kind, title: r.title, mime: r.mime,
  content: r.content, byteSize: r.byte_size, checksum: r.checksum, sourcePath: r.source_path ?? null, createdAt: r.created_at
});

const mapMemory = (r: any): MemoryRow => ({
  id: r.id, class: r.class, key: r.key, value: r.value, confidence: r.confidence, provenance: r.provenance,
  status: r.status, sensitivity: r.sensitivity, createdAt: r.created_at, updatedAt: r.updated_at
});

const mapIncident = (r: any): IncidentRow => ({
  id: r.id, createdAt: r.created_at, status: r.status, component: r.component, taskId: r.task_id, expected: r.expected,
  observed: r.observed, sanitizedError: r.sanitized_error, reproductionJson: r.reproduction_json, impact: r.impact,
  rootCause: r.root_cause, attemptsJson: r.attempts_json, fixReference: r.fix_reference, testsJson: r.tests_json,
  evidenceJson: r.evidence_json, regressionTestId: r.regression_test_id, relatedJson: r.related_json,
  knownLimitsJson: r.known_limits_json
});

export class Db {
  readonly db: Database.Database;

  constructor(private readonly env: Env) {
    this.db = new Database(env.dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    this.migrate();
    this.seed();
  }

  private migrate(): void {
    this.db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
    for (const m of MIGRATIONS) {
      const applied = this.db.prepare('SELECT id FROM schema_migrations WHERE id = ?').get(m.id);
      if (applied) continue;
      const run = this.db.transaction(() => {
        this.db.exec(m.sql);
        this.db.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)').run(m.id, new Date().toISOString());
      });
      run();
    }
    this.reconcileSchema();
  }

  /**
   * Column-level reconciliation for tables that two development branches created independently.
   * SQLite has no "ADD COLUMN IF NOT EXISTS", so the current shape is read first and only the
   * genuinely missing columns are added. Rows are preserved; nothing is dropped.
   */
  private reconcileSchema(): void {
    const addMissing = (table: string, columns: Record<string, string>): void => {
      const rows = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      if (rows.length === 0) return;
      const have = new Set(rows.map((r) => r.name));
      for (const [name, type] of Object.entries(columns)) {
        if (have.has(name)) continue;
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
      }
    };
    addMissing('artifacts', {
      step_id: 'TEXT',
      mime: "TEXT DEFAULT 'text/markdown'",
      checksum: 'TEXT',
      byte_size: 'INTEGER',
      source_path: 'TEXT'
    });
    addMissing('task_steps', { });
  }

  private seed(): void {
    const insert = this.db.prepare(
      `INSERT INTO model_profiles (profile_id, display_name, endpoint_type, model_id, base_url, credential_ref, capabilities_json, max_concurrency, timeout_ms, enabled, health, updated_at)
       VALUES (@profileId, @displayName, @endpointType, @modelId, @baseUrl, @credentialRef, @capabilities, @maxConcurrency, 60000, 1, 'UNKNOWN', @now)
       ON CONFLICT(profile_id) DO NOTHING`
    );
    const now = new Date().toISOString();
    for (const p of DEFAULT_PROFILES) {
      insert.run({ ...p, capabilities: JSON.stringify(p.capabilities), now });
    }
  }

  close(): void {
    this.db.close();
  }

  integrity(): { ok: boolean; detail: string } {
    const row = this.db.prepare('PRAGMA integrity_check').get() as { integrity_check: string } | undefined;
    const value = row?.integrity_check ?? 'unknown';
    return { ok: value === 'ok', detail: value };
  }

  /* ------------------------------ tasks ------------------------------ */
  createTask(t: { id: string; requestText: string; source: string; intent: string; risk: string; criteria: string[]; conversationId?: string | null }): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO tasks (id, status, request_text, source, intent, risk, summary, conversation_id, criteria_json, created_at, updated_at)
         VALUES (?, 'PLANNING', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(t.id, t.requestText, t.source, t.intent, t.risk, t.requestText.slice(0, 200), t.conversationId ?? null, JSON.stringify(t.criteria), now, now);
  }

  setTaskStatus(id: string, status: TaskStatus, opts: { result?: TaskResult; completed?: boolean } = {}): void {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE tasks SET status = ?, updated_at = ?, completed_at = COALESCE(?, completed_at), result_json = COALESCE(?, result_json) WHERE id = ?')
      .run(status, now, opts.completed ? now : null, opts.result ? JSON.stringify(opts.result) : null, id);
  }

  getTask(id: string): TaskRow | undefined {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    return row ? mapTask(row) : undefined;
  }

  listTasks(limit = 50): TaskRow[] {
    return (this.db.prepare('SELECT * FROM tasks ORDER BY created_at DESC LIMIT ?').all(limit) as unknown[]).map(mapTask);
  }

  /* ---------------------------- artifacts ---------------------------- */
  addArtifact(a: { id: string; taskId: string; stepId?: string | null; kind: ArtifactKind; title: string; mime: string; content: string; sourcePath?: string | null }): ArtifactRef {
    const createdAt = new Date().toISOString();
    const byteSize = Buffer.byteLength(a.content, 'utf8');
    const checksum = crypto.createHash('sha256').update(a.content).digest('hex');
    this.db
      .prepare('INSERT OR REPLACE INTO artifacts (id, task_id, step_id, kind, title, mime, content, byte_size, checksum, source_path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(a.id, a.taskId, a.stepId ?? null, a.kind, a.title, a.mime, a.content, byteSize, checksum, a.sourcePath ?? null, createdAt);
    return { id: a.id, taskId: a.taskId, stepId: a.stepId ?? undefined, kind: a.kind, title: a.title, mime: a.mime, byteSize, createdAt, path: a.sourcePath ?? undefined };
  }

  listArtifacts(taskId: string): ArtifactRef[] {
    const rows = this.db.prepare('SELECT * FROM artifacts WHERE task_id = ? ORDER BY created_at').all(taskId) as unknown[];
    return rows.map(mapArtifact).map((r) => ({
      id: r.id, taskId: r.taskId, stepId: r.stepId ?? undefined, kind: r.kind, title: r.title, mime: r.mime,
      byteSize: r.byteSize, createdAt: r.createdAt, path: r.sourcePath ?? undefined
    }));
  }

  getArtifact(id: string): ArtifactRow | undefined {
    const row = this.db.prepare('SELECT * FROM artifacts WHERE id = ?').get(id);
    return row ? mapArtifact(row) : undefined;
  }

  listRecentArtifacts(limit = 20): ArtifactRef[] {
    const rows = this.db.prepare('SELECT * FROM artifacts ORDER BY created_at DESC LIMIT ?').all(limit) as unknown[];
    return rows.map(mapArtifact).map((r) => ({
      id: r.id, taskId: r.taskId, stepId: r.stepId ?? undefined, kind: r.kind, title: r.title, mime: r.mime,
      byteSize: r.byteSize, createdAt: r.createdAt, path: r.sourcePath ?? undefined
    }));
  }

  cancelRequested(id: string): boolean {
    const row = this.db.prepare('SELECT cancel_requested FROM tasks WHERE id = ?').get(id) as { cancel_requested: number } | undefined;
    return row?.cancel_requested === 1;
  }

  requestCancel(id: string): void {
    this.db.prepare('UPDATE tasks SET cancel_requested = 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  }

  recoverInterruptedTasks(): number {
    const rows = this.db.prepare("SELECT id FROM tasks WHERE status NOT IN ('COMPLETE','PARTIAL','BLOCKED','FAILED','CANCELLED')").all() as Array<{ id: string }>;
    const now = new Date().toISOString();
    const stmt = this.db.prepare("UPDATE tasks SET status = 'INTERRUPTED', updated_at = ? WHERE id = ? AND status NOT IN ('COMPLETE','PARTIAL','BLOCKED','FAILED','CANCELLED')");
    for (const r of rows) stmt.run(now, r.id);
    return rows.length;
  }

  /* ------------------------------ steps ------------------------------ */
  createStep(s: { id: string; taskId: string; ord: number; agentId: string; title: string; dependsOn: string[]; executor: string; profileId: string }): void {
    this.db
      .prepare(
        `INSERT INTO task_steps (id, task_id, ord, agent_id, title, status, depends_on, executor, profile_id)
         VALUES (?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)`
      )
      .run(s.id, s.taskId, s.ord, s.agentId, s.title, JSON.stringify(s.dependsOn), s.executor, s.profileId);
  }

  updateStep(id: string, patch: Partial<{ status: StepStatus; output: unknown; error: string | null; actualModelId: string; startedAt: string; finishedAt: string }>): void {
    const sets: string[] = [];
    const values: unknown[] = [];
    if (patch.status) { sets.push('status = ?'); values.push(patch.status); }
    if (patch.output !== undefined) { sets.push('output_json = ?'); values.push(JSON.stringify(patch.output)); }
    if (patch.error !== undefined) { sets.push('error = ?'); values.push(patch.error); }
    if (patch.actualModelId) { sets.push('actual_model_id = ?'); values.push(patch.actualModelId); }
    if (patch.startedAt) { sets.push('started_at = ?'); values.push(patch.startedAt); }
    if (patch.finishedAt) { sets.push('finished_at = ?'); values.push(patch.finishedAt); }
    if (!sets.length) return;
    values.push(id);
    this.db.prepare(`UPDATE task_steps SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  }

  listSteps(taskId: string): StepRow[] {
    return (this.db.prepare('SELECT * FROM task_steps WHERE task_id = ? ORDER BY ord').all(taskId) as unknown[]).map(mapStep);
  }

  /* ---------------------------- evidence ----------------------------- */
  addEvidence(e: { id: string; taskId: string; stepId?: string; kind: EvidenceRef['kind']; title: string; body: unknown }): EvidenceRef {
    const createdAt = new Date().toISOString();
    this.db
      .prepare('INSERT INTO evidence (id, task_id, step_id, kind, title, body_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(e.id, e.taskId, e.stepId ?? null, e.kind, e.title, JSON.stringify(e.body), createdAt);
    return { id: e.id, taskId: e.taskId, stepId: e.stepId, kind: e.kind, title: e.title, body: e.body, createdAt };
  }

  recordTaskTransition(t: { taskId: string; from: TaskStatus | null; to: TaskStatus; reason?: string; at?: string }): void {
    this.db
      .prepare('INSERT INTO task_transitions (task_id, from_status, to_status, reason, at) VALUES (?, ?, ?, ?, ?)')
      .run(t.taskId, t.from ?? null, t.to, t.reason ?? null, t.at ?? new Date().toISOString());
  }

  /** The persisted lifecycle of one task: what actually happened, in order. */
  listTaskTransitions(taskId: string): Array<{ from: TaskStatus | null; to: TaskStatus; reason: string | null; at: string }> {
    const rows = this.db.prepare('SELECT from_status, to_status, reason, at FROM task_transitions WHERE task_id = ? ORDER BY id').all(taskId) as Array<{
      from_status: TaskStatus | null; to_status: TaskStatus; reason: string | null; at: string;
    }>;
    return rows.map((r) => ({ from: r.from_status, to: r.to_status, reason: r.reason, at: r.at }));
  }

  listEvidence(taskId: string): EvidenceRef[] {
    const rows = this.db.prepare('SELECT * FROM evidence WHERE task_id = ? ORDER BY created_at').all(taskId) as Array<{
      id: string; task_id: string; step_id: string | null; kind: EvidenceRef['kind']; title: string; body_json: string; created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      taskId: r.task_id,
      stepId: r.step_id ?? undefined,
      kind: r.kind,
      title: r.title,
      body: JSON.parse(r.body_json),
      createdAt: r.created_at
    }));
  }

  /* ------------------------------ gates ------------------------------ */
  addGate(taskId: string, g: VerificationGateResult): void {
    this.db
      .prepare('INSERT INTO verification_gates (id, task_id, gate, status, detail, checks_json, evidence_json, reviewer_agent_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(`gate_${taskId}_${g.gate}_${Date.now()}`, taskId, g.gate, g.status, g.detail, JSON.stringify(g.checks), JSON.stringify(g.evidenceIds), g.reviewerAgentId ?? null, g.at);
  }

  listGates(taskId: string): VerificationGateResult[] {
    const rows = this.db.prepare('SELECT * FROM verification_gates WHERE task_id = ? ORDER BY created_at').all(taskId) as Array<{
      gate: GateName; status: GateStatus; detail: string; checks_json: string; evidence_json: string; reviewer_agent_id: string | null; created_at: string;
    }>;
    const seen = new Map<GateName, VerificationGateResult>();
    for (const r of rows) {
      seen.set(r.gate, {
        gate: r.gate,
        status: r.status,
        detail: r.detail,
        checks: JSON.parse(r.checks_json),
        evidenceIds: JSON.parse(r.evidence_json),
        reviewerAgentId: r.reviewer_agent_id ?? undefined,
        at: r.created_at
      });
    }
    return [...seen.values()];
  }

  /* ------------------------------ notes ------------------------------ */
  /**
   * Inserts or updates a note. The id passed in is authoritative: if the row currently stored for
   * this path has a different id (e.g. the file gained a front-matter id), the old row and its
   * links are removed and the note is re-created under the new, stable id.
   */
  upsertNote(n: Omit<NoteRow, 'createdAt' | 'updatedAt' | 'indexedAt'>): { inserted: boolean; reidentified?: string } {
    const now = new Date().toISOString();
    let existing = this.db.prepare('SELECT id FROM notes WHERE path = ?').get(n.path) as { id: string } | undefined;
    let reidentified: string | undefined;
    if (existing && existing.id !== n.id) {
      reidentified = existing.id;
      this.deleteNote(existing.id);
      existing = undefined;
    }
    const id = n.id;
    if (existing) {
      this.db
        .prepare('UPDATE notes SET title=?, category=?, content=?, content_hash=?, excerpt=?, source_kind=?, tags=?, mtime=?, size=?, updated_at=?, indexed_at=? WHERE id=?')
        .run(n.title, n.category, n.content, n.contentHash, n.excerpt, n.sourceKind, n.tags, n.mtime, n.size, now, now, id);
      this.db.prepare('DELETE FROM notes_fts WHERE note_id = ?').run(id);
    } else {
      this.db
        .prepare('INSERT INTO notes (id, path, title, category, content, content_hash, excerpt, source_kind, tags, mtime, size, created_at, updated_at, indexed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(id, n.path, n.title, n.category, n.content, n.contentHash, n.excerpt, n.sourceKind, n.tags, n.mtime, n.size, now, now, now);
    }
    this.db.prepare('INSERT INTO notes_fts (note_id, title, body) VALUES (?, ?, ?)').run(id, n.title, n.content);
    return { inserted: !existing, reidentified };
  }

  deleteNote(id: string): void {
    this.db.prepare('DELETE FROM notes WHERE id = ?').run(id);
    this.db.prepare('DELETE FROM notes_fts WHERE note_id = ?').run(id);
    this.db.prepare('DELETE FROM note_links WHERE from_id = ? OR to_id = ?').run(id, id);
  }

  getNote(id: string): NoteRow | undefined {
    const row = this.db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
    return row ? mapNote(row) : undefined;
  }

  listNotes(limit = 2000): NoteRow[] {
    return (this.db.prepare('SELECT * FROM notes ORDER BY updated_at DESC LIMIT ?').all(limit) as unknown[]).map(mapNote);
  }

  searchNotes(q: string, limit = 12): Array<NoteRow & { snippet: string; rank: number }> {
    const safe = q.replace(/["']/g, ' ').trim();
    if (!safe) return [];
    const ftsQuery = safe
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => `"${t}"*`)
      .join(' OR ');
    /** Notes whose tag list contains the term exactly (tags are a retrieval hint, not FTS text). */
    const tagHits = (term: string): Array<NoteRow & { snippet: string; rank: number }> => {
      const needle = term.toLowerCase().replace(/[^a-z0-9-]/g, '');
      if (!needle) return [];
      try {
        const rows = this.db
          .prepare(
            `SELECT *, substr(content,1,160) AS snippet, -50.0 AS rank FROM notes
             WHERE (',' || lower(replace(tags, ' ', '')) || ',') LIKE ? LIMIT ?`
          )
          .all(`%,${needle},%`, limit) as Array<Record<string, unknown>>;
        return rows.map((r) => ({ ...mapNote(r), snippet: String(r.snippet ?? ''), rank: Number(r.rank ?? -50) }));
      } catch {
        return [];
      }
    };
    /**
     * Exact tag matches are boosted rather than appended: a note that matches both the text and
     * a tag keeps one entry with the better (more negative) rank. Duplicates are never returned.
     */
    const merge = (primary: Array<NoteRow & { snippet: string; rank: number }>, extra: Array<NoteRow & { snippet: string; rank: number }>) => {
      const byId = new Map<string, NoteRow & { snippet: string; rank: number }>();
      for (const row of primary) byId.set(row.id, row);
      for (const row of extra) {
        const existing = byId.get(row.id);
        byId.set(row.id, existing ? { ...existing, rank: Math.min(existing.rank, row.rank) } : row);
      }
      return [...byId.values()].sort((a, b) => a.rank - b.rank).slice(0, limit);
    };
    const singleTerm = safe.split(/\s+/).length === 1;
    try {
      const rows = this.db
        .prepare(
          `SELECT n.*, snippet(notes_fts, 2, '', '', '…', 12) AS snippet, bm25(notes_fts) AS rank
           FROM notes_fts JOIN notes n ON n.id = notes_fts.note_id
           WHERE notes_fts MATCH ? ORDER BY rank LIMIT ?`
        )
        .all(ftsQuery, limit) as Array<Record<string, unknown>>;
      const mapped = rows.map((r) => ({ ...mapNote(r), snippet: String(r.snippet ?? ''), rank: Number(r.rank ?? 0) }));
      return singleTerm ? merge(mapped, tagHits(safe)) : mapped;
    } catch {
      const like = `%${safe}%`;
      const rows = (this.db
        .prepare('SELECT *, substr(content,1,160) AS snippet, 0 AS rank FROM notes WHERE title LIKE ? OR content LIKE ? OR tags LIKE ? LIMIT ?')
        .all(like, like, like, limit) as Array<Record<string, unknown>>).map((r) => ({ ...mapNote(r), snippet: String(r.snippet ?? ''), rank: 0 }));
      return singleTerm ? merge(rows, tagHits(safe)) : rows;
    }
  }

  replaceLinksForNote(fromId: string, links: Array<{ id: string; toId: string; relation: string; confidence: number; origin: GraphEdge['origin'] }>): void {
    const now = new Date().toISOString();
    this.db.prepare('DELETE FROM note_links WHERE from_id = ?').run(fromId);
    const stmt = this.db.prepare('INSERT INTO note_links (id, from_id, to_id, relation, confidence, origin, created_at) VALUES (?,?,?,?,?,?,?)');
    for (const l of links) stmt.run(l.id, fromId, l.toId, l.relation, l.confidence, l.origin, now);
  }

  /** Finds a note whose body matches the given text (ignoring front matter). */
  findNoteByBody(text: string): { id: string; path: string; title: string } | null {
    const wanted = normaliseBody(text);
    const rows = this.db.prepare('SELECT id, path, title, content FROM notes').all() as Array<{ id: string; path: string; title: string; content: string }>;
    for (const row of rows) {
      if (normaliseBody(stripFrontMatter(row.content)) === wanted) return { id: row.id, path: row.path, title: row.title };
    }
    return null;
  }

  counts(): { notes: number; edges: number } {
    const notes = (this.db.prepare('SELECT COUNT(*) AS c FROM notes').get() as { c: number }).c;
    const edges = (this.db.prepare('SELECT COUNT(*) AS c FROM note_links').get() as { c: number }).c;
    return { notes, edges };
  }

  listLinks(): GraphEdge[] {
    const rows = this.db.prepare('SELECT * FROM note_links').all() as Array<{ id: string; from_id: string; to_id: string; relation: string; confidence: number; origin: GraphEdge['origin'] }>;
    return rows.map((r) => ({ id: r.id, source: r.from_id, target: r.to_id, relation: r.relation, confidence: r.confidence, origin: r.origin }));
  }

  graphNodeRows(): Array<NoteRow & { degree: number }> {
    // One aggregation over the link table instead of a correlated subquery per note. The old
    // `from_id = n.id OR to_id = n.id` form could not use an index well and dominated
    // /api/graph once a vault had a few thousand links.
    const raw = this.db
      .prepare(
        `WITH endpoints AS (
           SELECT from_id AS note_id, id AS link_id FROM note_links
           UNION ALL
           SELECT to_id AS note_id, id AS link_id FROM note_links
         ),
         degree AS (
           SELECT note_id, COUNT(DISTINCT link_id) AS c FROM endpoints GROUP BY note_id
         )
         SELECT n.*, COALESCE(degree.c, 0) AS degree
         FROM notes n LEFT JOIN degree ON degree.note_id = n.id
         ORDER BY n.updated_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
    return raw.map((r) => ({ ...mapNote(r), degree: Number(r.degree ?? 0) }));
  }

  categoryCounts(): Array<{ name: string; count: number }> {
    return this.db.prepare('SELECT category AS name, COUNT(*) AS count FROM notes GROUP BY category ORDER BY count DESC').all() as Array<{ name: string; count: number }>;
  }

  /* ----------------------------- memories ---------------------------- */
  createMemory(m: { id: string; class: string; key: string; value: string; confidence: number; provenance: string; sensitivity?: string }): void {
    const now = new Date().toISOString();
    this.db
      .prepare('INSERT INTO memories (id, class, key, value, confidence, provenance, status, sensitivity, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(m.id, m.class, m.key, m.value, m.confidence, m.provenance, 'ACTIVE', m.sensitivity ?? 'normal', now, now);
  }

  listMemories(limit = 300): MemoryRow[] {
    return (this.db.prepare("SELECT * FROM memories WHERE status != 'DELETED' ORDER BY updated_at DESC LIMIT ?").all(limit) as unknown[]).map(mapMemory);
  }

  findMemoryByValue(value: string): MemoryRow | undefined {
    const row = this.db.prepare("SELECT * FROM memories WHERE lower(value) = lower(?) AND status = 'ACTIVE'").get(value.trim());
    return row ? mapMemory(row) : undefined;
  }

  findMemoryByKey(key: string): MemoryRow[] {
    return (this.db.prepare("SELECT * FROM memories WHERE lower(key) = lower(?) AND status = 'ACTIVE'").all(key.trim()) as unknown[]).map(mapMemory);
  }

  updateMemory(id: string, patch: { value?: string; status?: string; confidence?: number }): boolean {
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (patch.value !== undefined) { sets.push('value = ?'); vals.push(patch.value); }
    if (patch.status !== undefined) { sets.push('status = ?'); vals.push(patch.status); }
    if (patch.confidence !== undefined) { sets.push('confidence = ?'); vals.push(patch.confidence); }
    if (!sets.length) return false;
    sets.push('updated_at = ?');
    vals.push(new Date().toISOString(), id);
    const res = this.db.prepare(`UPDATE memories SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
    return res.changes > 0;
  }

  /* ---------------------------- incidents ---------------------------- */
  createIncident(i: Omit<IncidentRow, 'createdAt' | 'reproductionJson' | 'attemptsJson' | 'testsJson' | 'evidenceJson' | 'relatedJson' | 'knownLimitsJson'> & { reproduction?: string[]; attempts?: unknown[] }): string {
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO incidents (id, created_at, status, component, task_id, expected, observed, sanitized_error, reproduction_json, impact, root_cause, attempts_json)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(i.id, createdAt, i.status, i.component, i.taskId, i.expected, i.observed, i.sanitizedError, JSON.stringify(i.reproduction ?? []), i.impact, i.rootCause, JSON.stringify(i.attempts ?? []));
    return i.id;
  }

  updateIncident(id: string, patch: Partial<{ status: string; rootCause: string; fixReference: string | null; regressionTestId: string | null; tests: unknown[]; evidence: unknown[]; attempts: unknown[] }>): void {
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (patch.status) { sets.push('status = ?'); vals.push(patch.status); }
    if (patch.rootCause) { sets.push('root_cause = ?'); vals.push(patch.rootCause); }
    if (patch.fixReference !== undefined) { sets.push('fix_reference = ?'); vals.push(patch.fixReference); }
    if (patch.regressionTestId !== undefined) { sets.push('regression_test_id = ?'); vals.push(patch.regressionTestId); }
    if (patch.tests) { sets.push('tests_json = ?'); vals.push(JSON.stringify(patch.tests)); }
    if (patch.evidence) { sets.push('evidence_json = ?'); vals.push(JSON.stringify(patch.evidence)); }
    if (patch.attempts) { sets.push('attempts_json = ?'); vals.push(JSON.stringify(patch.attempts)); }
    if (!sets.length) return;
    vals.push(id);
    this.db.prepare(`UPDATE incidents SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  }

  getIncident(id: string): IncidentRow | undefined {
    const row = this.db.prepare('SELECT * FROM incidents WHERE id = ?').get(id);
    return row ? mapIncident(row) : undefined;
  }

  listIncidents(limit = 100): IncidentRow[] {
    return (this.db.prepare('SELECT * FROM incidents ORDER BY created_at DESC LIMIT ?').all(limit) as unknown[]).map(mapIncident);
  }

  /* ------------------------------ audit ------------------------------ */
  audit(a: { actor: string; action: string; capability?: string; target?: string; decision?: string; detail?: string }): void {
    this.db
      .prepare('INSERT INTO audit_log (id, ts, actor, action, capability, target, decision, detail) VALUES (?,?,?,?,?,?,?,?)')
      .run(`aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, new Date().toISOString(), a.actor, a.action, a.capability ?? null, a.target ?? null, a.decision ?? null, a.detail ?? null);
  }

  listAudit(limit = 200): Array<{ ts: string; actor: string; action: string; capability: string | null; target: string | null; decision: string | null; detail: string | null }> {
    return this.db.prepare('SELECT ts, actor, action, capability, target, decision, detail FROM audit_log ORDER BY ts DESC LIMIT ?').all(limit) as never;
  }

  /* --------------------------- permissions --------------------------- */
  upsertGrant(capabilityId: string, scope: string, decision: 'ALLOW' | 'DENY', note?: string): void {
    this.db
      .prepare(
        `INSERT INTO permission_grants (id, capability_id, scope, decision, granted_at, note) VALUES (?,?,?,?,?,?)
         ON CONFLICT(capability_id, scope) DO UPDATE SET decision = excluded.decision, granted_at = excluded.granted_at, note = excluded.note`
      )
      .run(`perm_${capabilityId}_${scope}`, capabilityId, scope, decision, new Date().toISOString(), note ?? null);
  }

  getGrant(capabilityId: string, scope: string): 'ALLOW' | 'DENY' | undefined {
    const row = this.db.prepare('SELECT decision FROM permission_grants WHERE capability_id = ? AND scope = ?').get(capabilityId, scope) as { decision: 'ALLOW' | 'DENY' } | undefined;
    return row?.decision;
  }

  listGrants(): Array<{ capabilityId: string; scope: string; decision: string; grantedAt: string }> {
    const rows = this.db.prepare('SELECT * FROM permission_grants ORDER BY granted_at DESC').all() as Array<{ capability_id: string; scope: string; decision: string; granted_at: string }>;
    return rows.map((r) => ({ capabilityId: r.capability_id, scope: r.scope, decision: r.decision, grantedAt: r.granted_at }));
  }

  /* -------------------------- confirmations -------------------------- */
  createConfirmation(c: { id: string; taskId: string; stepId?: string; capabilityId: string; args: unknown; preview: string }): void {
    this.db
      .prepare('INSERT INTO confirmations (id, task_id, step_id, capability_id, args_json, preview, status, requested_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(c.id, c.taskId, c.stepId ?? null, c.capabilityId, JSON.stringify(c.args), c.preview, 'PENDING', new Date().toISOString());
  }

  getConfirmation(id: string): { id: string; task_id: string; capability_id: string; args_json: string; status: string } | undefined {
    return this.db.prepare('SELECT id, task_id, capability_id, args_json, status FROM confirmations WHERE id = ?').get(id) as never;
  }

  decideConfirmation(id: string, approve: boolean): void {
    this.db.prepare('UPDATE confirmations SET status = ?, decided_at = ? WHERE id = ?').run(approve ? 'APPROVED' : 'DENIED', new Date().toISOString(), id);
  }

  /* ------------------------------- MCP ------------------------------- */
  upsertMcpServer(s: { id: string; name: string; transport: string; command?: string | null; args: string[]; url?: string | null; publisher: string; status: string; riskNote?: string | null; sourceUri?: string | null; version?: string | null }): void {
    this.db
      .prepare(
        `INSERT INTO mcp_servers (id, name, transport, command, args_json, url, publisher, version, status, risk_note, source_uri, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, transport=excluded.transport, command=excluded.command,
           args_json=excluded.args_json, url=excluded.url, publisher=excluded.publisher, status=excluded.status,
           risk_note=excluded.risk_note, source_uri=excluded.source_uri`
      )
      .run(s.id, s.name, s.transport, s.command ?? null, JSON.stringify(s.args), s.url ?? null, s.publisher, s.version ?? null, s.status, s.riskNote ?? null, s.sourceUri ?? null, new Date().toISOString());
  }

  /**
   * Removes a registered MCP server and every tool row that belongs to it. Used by the owner's
   * "remove" action; connecting again requires an explicit re-registration.
   */
  removeMcpServer(id: string): boolean {
    const existing = this.db.prepare('SELECT id FROM mcp_servers WHERE id = ?').get(id);
    if (!existing) return false;
    this.db.prepare('DELETE FROM mcp_tool_grants WHERE server_id = ?').run(id);
    this.db.prepare('DELETE FROM mcp_servers WHERE id = ?').run(id);
    return true;
  }

  listMcpServers(): Array<{ id: string; name: string; transport: string; command: string | null; args: string[]; url: string | null; publisher: string; version: string | null; status: string; risk_note: string | null; source_uri: string | null; last_checked_at: string | null }> {
    const rows = this.db.prepare('SELECT * FROM mcp_servers ORDER BY name').all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: r.id as string,
      name: r.name as string,
      transport: r.transport as string,
      command: (r.command as string) ?? null,
      args: JSON.parse((r.args_json as string) ?? '[]'),
      url: (r.url as string) ?? null,
      publisher: r.publisher as string,
      version: (r.version as string) ?? null,
      status: r.status as string,
      risk_note: (r.risk_note as string) ?? null,
      source_uri: (r.source_uri as string) ?? null,
      last_checked_at: (r.last_checked_at as string) ?? null
    }));
  }

  setMcpStatus(id: string, status: string, detail?: string): void {
    this.db.prepare('UPDATE mcp_servers SET status = ?, last_checked_at = ?, risk_note = COALESCE(?, risk_note) WHERE id = ?').run(status, new Date().toISOString(), detail ?? null, id);
  }

  replaceMcpTools(serverId: string, tools: Array<{ name: string; description: string }>): void {
    const existing = this.db.prepare('SELECT tool_name FROM mcp_tool_grants WHERE server_id = ?').all(serverId) as Array<{ tool_name: string }>;
    const keep = new Set(existing.map((e) => e.tool_name));
    this.db.prepare('DELETE FROM mcp_tool_grants WHERE server_id = ?').run(serverId);
    const stmt = this.db.prepare('INSERT INTO mcp_tool_grants (server_id, tool_name, enabled, granted_at) VALUES (?,?,?,?)');
    for (const t of tools) stmt.run(serverId, t.name, keep.has(t.name) ? 1 : 0, null);
    this.db.prepare('UPDATE mcp_servers SET tools_json = ? WHERE id = ?').run(JSON.stringify(tools), serverId);
  }

  listMcpTools(serverId: string): Array<{ name: string; description: string; enabled: boolean }> {
    const row = this.db.prepare('SELECT tools_json FROM mcp_servers WHERE id = ?').get(serverId) as { tools_json: string } | undefined;
    const defs = JSON.parse(row?.tools_json ?? '[]') as Array<{ name: string; description: string }>;
    const grants = this.db.prepare('SELECT tool_name, enabled FROM mcp_tool_grants WHERE server_id = ?').all(serverId) as Array<{ tool_name: string; enabled: number }>;
    const enabledMap = new Map(grants.map((g) => [g.tool_name, g.enabled === 1]));
    return defs.map((d) => ({ ...d, enabled: enabledMap.get(d.name) ?? false }));
  }

  setMcpToolEnabled(serverId: string, toolName: string, enabled: boolean): void {
    this.db
      .prepare('INSERT INTO mcp_tool_grants (server_id, tool_name, enabled, granted_at) VALUES (?,?,?,?) ON CONFLICT(server_id, tool_name) DO UPDATE SET enabled = excluded.enabled, granted_at = excluded.granted_at')
      .run(serverId, toolName, enabled ? 1 : 0, new Date().toISOString());
  }

  /* -------------------------- model profiles ------------------------- */
  listModelProfiles(): Array<{ profileId: string; displayName: string; endpointType: string; modelId: string; baseUrl: string | null; credentialRef: string; capabilities: Record<string, boolean>; maxConcurrency: number; timeoutMs: number; enabled: boolean; health: string; lastCheckedAt: string | null }> {
    const rows = this.db.prepare('SELECT * FROM model_profiles ORDER BY profile_id').all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      profileId: r.profile_id as string,
      displayName: r.display_name as string,
      endpointType: r.endpoint_type as string,
      modelId: r.model_id as string,
      baseUrl: (r.base_url as string) ?? null,
      credentialRef: r.credential_ref as string,
      capabilities: JSON.parse(r.capabilities_json as string),
      maxConcurrency: r.max_concurrency as number,
      timeoutMs: r.timeout_ms as number,
      enabled: (r.enabled as number) === 1,
      health: r.health as string,
      lastCheckedAt: (r.last_checked_at as string) ?? null
    }));
  }

  getModelProfile(profileId: string): ReturnType<Db['listModelProfiles']>[number] | undefined {
    return this.listModelProfiles().find((p) => p.profileId === profileId);
  }

  updateModelProfile(profileId: string, patch: Partial<{ displayName: string; modelId: string; baseUrl: string; credentialRef: string; enabled: boolean; maxConcurrency: number; timeoutMs: number; capabilities: Record<string, boolean> }>): void {
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (patch.displayName) { sets.push('display_name = ?'); vals.push(patch.displayName); }
    if (patch.modelId) { sets.push('model_id = ?'); vals.push(patch.modelId); }
    if (patch.baseUrl) { sets.push('base_url = ?'); vals.push(patch.baseUrl); }
    if (patch.credentialRef) { sets.push('credential_ref = ?'); vals.push(patch.credentialRef); }
    if (patch.enabled !== undefined) { sets.push('enabled = ?'); vals.push(patch.enabled ? 1 : 0); }
    if (patch.maxConcurrency) { sets.push('max_concurrency = ?'); vals.push(patch.maxConcurrency); }
    if (patch.timeoutMs) { sets.push('timeout_ms = ?'); vals.push(patch.timeoutMs); }
    if (patch.capabilities) { sets.push('capabilities_json = ?'); vals.push(JSON.stringify(patch.capabilities)); }
    if (!sets.length) return;
    sets.push('updated_at = ?');
    vals.push(new Date().toISOString(), profileId);
    this.db.prepare(`UPDATE model_profiles SET ${sets.join(', ')} WHERE profile_id = ?`).run(...vals);
  }

  setModelHealth(profileId: string, health: string): void {
    this.db.prepare('UPDATE model_profiles SET health = ?, last_checked_at = ? WHERE profile_id = ?').run(health, new Date().toISOString(), profileId);
  }

  /* --------------------------- index sources ------------------------- */
  addIndexSource(id: string, rootPath: string, kind = 'markdown'): void {
    this.db
      .prepare('INSERT INTO index_sources (id, root_path, kind, enabled, created_at) VALUES (?,?,?,1,?) ON CONFLICT(id) DO UPDATE SET last_scan_at = last_scan_at')
      .run(id, rootPath, kind, new Date().toISOString());
  }

  listIndexSources(): Array<{ id: string; rootPath: string; kind: string; enabled: boolean; lastScanAt: string | null }> {
    const rows = this.db.prepare('SELECT * FROM index_sources').all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({ id: r.id as string, rootPath: r.root_path as string, kind: r.kind as string, enabled: (r.enabled as number) === 1, lastScanAt: (r.last_scan_at as string) ?? null }));
  }

  touchIndexSource(id: string): void {
    this.db.prepare('UPDATE index_sources SET last_scan_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  }

  /* --------------------------- conversations ------------------------- */
  addMessage(conversationId: string, role: 'user' | 'assistant' | 'system', content: string, meta?: unknown): void {
    const now = new Date().toISOString();
    this.db.prepare('INSERT INTO conversations (id, title, created_at) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING').run(conversationId, content.slice(0, 60), now);
    this.db.prepare('INSERT INTO messages (id, conversation_id, role, content, ts, meta_json) VALUES (?,?,?,?,?,?)').run(`msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, conversationId, role, content, now, meta ? JSON.stringify(meta) : null);
  }

  listMessages(conversationId: string, limit = 100): Array<{ role: string; content: string; ts: string }> {
    return this.db.prepare('SELECT role, content, ts FROM messages WHERE conversation_id = ? ORDER BY ts DESC LIMIT ?').all(conversationId, limit) as never;
  }

  /* ----------------------------- reminders --------------------------- */
  addReminder(id: string, text: string, dueAt: string): void {
    this.db.prepare('INSERT INTO reminders (id, text, due_at, status, created_at) VALUES (?,?,?,?,?)').run(id, text, dueAt, 'PENDING', new Date().toISOString());
  }

  dueReminders(nowIso: string): Array<{ id: string; text: string; due_at: string }> {
    return this.db.prepare("SELECT id, text, due_at FROM reminders WHERE status = 'PENDING' AND due_at <= ? ORDER BY due_at").all(nowIso) as never;
  }

  markReminderFired(id: string): void {
    this.db.prepare("UPDATE reminders SET status = 'FIRED', fired_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  }

  listReminders(limit = 50): Array<{ id: string; text: string; due_at: string; status: string }> {
    return this.db.prepare('SELECT id, text, due_at, status FROM reminders ORDER BY due_at DESC LIMIT ?').all(limit) as never;
  }

  /* ------------------------------ settings --------------------------- */
  getNoteByPath(file: string): NoteRow | null {
    const r = this.db.prepare('SELECT * FROM notes WHERE path = ?').get(file) as Record<string, unknown> | undefined;
    return r ? mapNote(r) : null;
  }

  /** Keeps a note's identity (and its intelligence) when the file is moved or renamed. */
  repointNotePath(noteId: string, newPath: string): boolean {
    try {
      this.db.prepare('UPDATE notes SET path = ?, updated_at = ? WHERE id = ?').run(newPath, new Date().toISOString(), noteId);
      return true;
    } catch {
      // A UNIQUE(path) collision means the new path is already a known note; leave both alone.
      return false;
    }
  }

  deleteIntelligence(noteId: string): void {
    this.db.prepare('DELETE FROM note_intelligence WHERE note_id = ?').run(noteId);
  }

  /* ------------------------------------------------------------------ */
  /* Knowledge intelligence: persistent queue                            */
  /* ------------------------------------------------------------------ */

  /**
   * Enqueues one unit of knowledge work. Enqueueing the same (path, op, hash) while an earlier
   * copy is still pending is a no-op, so a burst of filesystem events cannot duplicate work.
   */
  enqueueNote(input: { noteId: string | null; path: string; op: 'UPSERT' | 'DELETE'; contentHash: string | null }): boolean {
    const now = new Date().toISOString();
    const existing = this.db
      .prepare(
        `SELECT id FROM note_queue
          WHERE path = @path AND op = @op AND IFNULL(content_hash, '') = IFNULL(@hash, '')
            AND state IN ('PENDING', 'RUNNING')`
      )
      .get({ path: input.path, op: input.op, hash: input.contentHash });
    if (existing) return false;
    const id = 'q-' + crypto.createHash('sha1').update(`${input.path}|${input.op}|${input.contentHash ?? ''}|${now}`).digest('hex').slice(0, 16);
    this.db
      .prepare(
        `INSERT INTO note_queue (id, note_id, path, op, content_hash, state, attempts, enqueued_at, updated_at)
         VALUES (@id, @noteId, @path, @op, @hash, 'PENDING', 0, @now, @now)`
      )
      .run({ id, noteId: input.noteId, path: input.path, op: input.op, hash: input.contentHash, now });
    return true;
  }

  claimNextQueueItem(): QueueRow | null {
    const now = new Date().toISOString();
    const row = this.db
      .prepare(`SELECT * FROM note_queue WHERE state = 'PENDING' ORDER BY enqueued_at ASC LIMIT 1`)
      .get() as Record<string, unknown> | undefined;
    if (!row) return null;
    this.db.prepare(`UPDATE note_queue SET state = 'RUNNING', claimed_at = ?, updated_at = ?, attempts = attempts + 1 WHERE id = ?`).run(now, now, String(row.id));
    return this.mapQueue({ ...row, state: 'RUNNING', claimed_at: now, attempts: Number(row.attempts) + 1 });
  }

  finishQueueItem(id: string, state: 'DONE' | 'FAILED' | 'PENDING', error?: string): void {
    this.db
      .prepare(`UPDATE note_queue SET state = ?, last_error = ?, updated_at = ? WHERE id = ?`)
      .run(state, error ?? null, new Date().toISOString(), id);
  }

  /** Restart recovery: work that was running when the process died goes back to pending. */
  requeueRunning(): number {
    return this.db
      .prepare(`UPDATE note_queue SET state = 'PENDING', updated_at = ? WHERE state = 'RUNNING'`)
      .run(new Date().toISOString()).changes as number;
  }

  queueStats(): { pending: number; running: number; done: number; failed: number; oldestPendingAt: string | null } {
    const counts = this.db.prepare(`SELECT state, COUNT(*) AS n FROM note_queue GROUP BY state`).all() as Array<{ state: string; n: number }>;
    const get = (state: string) => counts.find((c) => c.state === state)?.n ?? 0;
    const oldest = this.db.prepare(`SELECT MIN(enqueued_at) AS at FROM note_queue WHERE state = 'PENDING'`).get() as { at: string | null };
    return { pending: get('PENDING'), running: get('RUNNING'), done: get('DONE'), failed: get('FAILED'), oldestPendingAt: oldest?.at ?? null };
  }

  listQueue(state: string | null, limit = 50): QueueRow[] {
    const rows = state
      ? (this.db.prepare(`SELECT * FROM note_queue WHERE state = ? ORDER BY enqueued_at DESC LIMIT ?`).all(state, limit) as Array<Record<string, unknown>>)
      : (this.db.prepare(`SELECT * FROM note_queue ORDER BY enqueued_at DESC LIMIT ?`).all(limit) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapQueue(r));
  }

  private mapQueue(r: Record<string, unknown>): QueueRow {
    return {
      id: String(r.id),
      noteId: (r.note_id as string | null) ?? null,
      path: String(r.path),
      op: String(r.op) as 'UPSERT' | 'DELETE',
      contentHash: (r.content_hash as string | null) ?? null,
      state: String(r.state) as QueueRow['state'],
      attempts: Number(r.attempts ?? 0),
      lastError: (r.last_error as string | null) ?? null,
      enqueuedAt: String(r.enqueued_at),
      updatedAt: String(r.updated_at),
      claimedAt: (r.claimed_at as string | null) ?? null
    };
  }

  /* ------------------------------------------------------------------ */
  /* Knowledge intelligence: AI interpretations (never the note source)  */
  /* ------------------------------------------------------------------ */

  saveIntelligence(row: IntelligenceRow): void {
    this.db
      .prepare(
        `INSERT INTO note_intelligence (note_id, content_hash, model_id, subject, summary, concepts_json,
           entities_json, dates_json, topics_json, tags_json, facts_json, decisions_json, tasks_json,
           relationships_json, contradictions_json, confidence, source_refs_json, validation_json,
           status, analysed_at, validated_at, validator_model)
         VALUES (@noteId, @contentHash, @modelId, @subject, @summary, @concepts, @entities, @dates, @topics,
           @tags, @facts, @decisions, @tasks, @relationships, @contradictions, @confidence, @sourceRefs,
           @validation, @status, @analysedAt, @validatedAt, @validatorModel)
         ON CONFLICT(note_id) DO UPDATE SET
           content_hash = excluded.content_hash, model_id = excluded.model_id, subject = excluded.subject,
           summary = excluded.summary, concepts_json = excluded.concepts_json, entities_json = excluded.entities_json,
           dates_json = excluded.dates_json, topics_json = excluded.topics_json, tags_json = excluded.tags_json,
           facts_json = excluded.facts_json, decisions_json = excluded.decisions_json, tasks_json = excluded.tasks_json,
           relationships_json = excluded.relationships_json, contradictions_json = excluded.contradictions_json,
           confidence = excluded.confidence, source_refs_json = excluded.source_refs_json,
           validation_json = excluded.validation_json, status = excluded.status, analysed_at = excluded.analysed_at,
           validated_at = excluded.validated_at, validator_model = excluded.validator_model`
      )
      .run({
        noteId: row.noteId,
        contentHash: row.contentHash,
        modelId: row.modelId,
        subject: row.subject,
        summary: row.summary,
        concepts: JSON.stringify(row.concepts),
        entities: JSON.stringify(row.entities),
        dates: JSON.stringify(row.dates),
        topics: JSON.stringify(row.topics),
        tags: JSON.stringify(row.tags),
        facts: JSON.stringify(row.facts),
        decisions: JSON.stringify(row.decisions),
        tasks: JSON.stringify(row.tasks),
        relationships: JSON.stringify(row.relationships),
        contradictions: JSON.stringify(row.contradictionCandidates),
        confidence: row.confidence,
        sourceRefs: JSON.stringify(row.sourceRefs),
        validation: JSON.stringify(row.validation),
        status: row.status,
        analysedAt: row.analysedAt,
        validatedAt: row.validatedAt,
        validatorModel: row.validatorModel
      });
  }

  getIntelligence(noteId: string): IntelligenceRow | null {
    const r = this.db.prepare(`SELECT * FROM note_intelligence WHERE note_id = ?`).get(noteId) as Record<string, unknown> | undefined;
    return r ? this.mapIntelligence(r) : null;
  }

  listIntelligence(limit = 200, status?: string): IntelligenceRow[] {
    const rows = status
      ? (this.db.prepare(`SELECT * FROM note_intelligence WHERE status = ? ORDER BY analysed_at DESC LIMIT ?`).all(status, limit) as Array<Record<string, unknown>>)
      : (this.db.prepare(`SELECT * FROM note_intelligence ORDER BY analysed_at DESC LIMIT ?`).all(limit) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapIntelligence(r));
  }

  private mapIntelligence(r: Record<string, unknown>): IntelligenceRow {
    const parse = <T>(value: unknown, fallback: T): T => {
      try {
        return JSON.parse(String(value)) as T;
      } catch {
        return fallback;
      }
    };
    return {
      noteId: String(r.note_id),
      contentHash: String(r.content_hash),
      modelId: String(r.model_id),
      subject: (r.subject as string) ?? '',
      summary: (r.summary as string) ?? '',
      concepts: parse<string[]>(r.concepts_json, []),
      entities: parse<Array<{ name: string; type: string }>>(r.entities_json, []),
      dates: parse<string[]>(r.dates_json, []),
      topics: parse<string[]>(r.topics_json, []),
      tags: parse<string[]>(r.tags_json, []),
      facts: parse<string[]>(r.facts_json, []),
      decisions: parse<string[]>(r.decisions_json, []),
      tasks: parse<string[]>(r.tasks_json, []),
      relationships: parse<Array<{ title: string; relation: string; reason?: string }>>(r.relationships_json, []),
      contradictionCandidates: parse<Array<{ noteTitle: string; claim: string; otherClaim?: string }>>(r.contradictions_json, []),
      confidence: Number(r.confidence ?? 0),
      sourceRefs: parse<string[]>(r.source_refs_json, []),
      validation: parse<Record<string, unknown>>(r.validation_json, {}),
      status: String(r.status) as IntelligenceRow['status'],
      analysedAt: String(r.analysed_at),
      validatedAt: (r.validated_at as string | null) ?? null,
      validatorModel: (r.validator_model as string | null) ?? null
    };
  }

  saveContradiction(row: ContradictionRow): void {
    this.db
      .prepare(
        `INSERT INTO contradictions (id, kind, note_a, note_b, claim_a, claim_b, context, explanation, confidence, status, model_id, detected_at)
         VALUES (@id, @kind, @noteA, @noteB, @claimA, @claimB, @context, @explanation, @confidence, @status, @modelId, @detectedAt)
         ON CONFLICT(id) DO UPDATE SET
           claim_a = excluded.claim_a, claim_b = excluded.claim_b, context = excluded.context,
           explanation = excluded.explanation, confidence = excluded.confidence, status = excluded.status,
           model_id = excluded.model_id, detected_at = excluded.detected_at`
      )
      .run(row);
  }

  listContradictions(limit = 100, status?: string): ContradictionRow[] {
    const rows = status
      ? (this.db.prepare(`SELECT * FROM contradictions WHERE status = ? ORDER BY detected_at DESC LIMIT ?`).all(status, limit))
      : (this.db.prepare(`SELECT * FROM contradictions ORDER BY detected_at DESC LIMIT ?`).all(limit));
    return (rows as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      kind: String(r.kind),
      noteA: String(r.note_a),
      noteB: String(r.note_b),
      claimA: String(r.claim_a),
      claimB: String(r.claim_b),
      context: (r.context as string) ?? '',
      explanation: (r.explanation as string) ?? '',
      confidence: Number(r.confidence ?? 0),
      status: String(r.status),
      modelId: (r.model_id as string | null) ?? null,
      detectedAt: String(r.detected_at)
    }));
  }

  recordAiRun(row: { id: string; noteId: string | null; stage: string; modelId: string | null; status: string; latencyMs?: number; tokensIn?: number; tokensOut?: number; detail?: string }): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO ai_runs (id, note_id, stage, model_id, status, latency_ms, tokens_in, tokens_out, detail, created_at)
         VALUES (@id, @noteId, @stage, @modelId, @status, @latencyMs, @tokensIn, @tokensOut, @detail, @now)`
      )
      .run({
        id: row.id,
        noteId: row.noteId,
        stage: row.stage,
        modelId: row.modelId,
        status: row.status,
        latencyMs: row.latencyMs ?? null,
        tokensIn: row.tokensIn ?? null,
        tokensOut: row.tokensOut ?? null,
        detail: row.detail ? row.detail.slice(0, 500) : null,
        now: new Date().toISOString()
      });
  }

  listAiRuns(limit = 50): Array<{ id: string; noteId: string | null; stage: string; modelId: string | null; status: string; latencyMs: number | null; tokensIn: number | null; tokensOut: number | null; detail: string | null; createdAt: string }> {
    const rows = this.db.prepare(`SELECT * FROM ai_runs ORDER BY created_at DESC LIMIT ?`).all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      noteId: (r.note_id as string | null) ?? null,
      stage: String(r.stage),
      modelId: (r.model_id as string | null) ?? null,
      status: String(r.status),
      latencyMs: r.latency_ms === null ? null : Number(r.latency_ms),
      tokensIn: r.tokens_in === null ? null : Number(r.tokens_in),
      tokensOut: r.tokens_out === null ? null : Number(r.tokens_out),
      detail: (r.detail as string | null) ?? null,
      createdAt: String(r.created_at)
    }));
  }

  touchWatchState(root: string, patch: { event?: boolean; scan?: boolean; events?: number }): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO watch_state (root, last_event_at, last_scan_at, events_seen, updated_at)
         VALUES (@root, @lastEvent, @lastScan, @events, @now)
         ON CONFLICT(root) DO UPDATE SET
           last_event_at = COALESCE(@lastEvent, watch_state.last_event_at),
           last_scan_at = COALESCE(@lastScan, watch_state.last_scan_at),
           events_seen = watch_state.events_seen + @events,
           updated_at = @now`
      )
      .run({ root, lastEvent: patch.event ? now : null, lastScan: patch.scan ? now : null, events: patch.events ?? 0, now });
  }

  listWatchState(): Array<{ root: string; lastEventAt: string | null; lastScanAt: string | null; eventsSeen: number }> {
    const rows = this.db.prepare(`SELECT * FROM watch_state`).all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      root: String(r.root),
      lastEventAt: (r.last_event_at as string | null) ?? null,
      lastScanAt: (r.last_scan_at as string | null) ?? null,
      eventsSeen: Number(r.events_seen ?? 0)
    }));
  }

  getSetting(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  /* ------------------------------- backup ---------------------------- */
  backupTo(destPath: string): void {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    this.db.exec(`VACUUM INTO '${destPath.replace(/'/g, "''")}'`);
  }
}

export function summariseSteps(steps: StepRow[]): AgentRunSummary[] {
  return steps.map((s) => ({
    agentId: s.agentId,
    agentName: s.agentId,
    stepId: s.id,
    status: s.status,
    startedAt: s.startedAt ?? '',
    finishedAt: s.finishedAt ?? undefined
  }));
}

export function modelUseFromStep(s: StepRow): ModelUseSummary | null {
  if (!s.actualModelId) return null;
  return {
    agentId: s.agentId,
    agentName: s.agentId,
    profileId: s.profileId,
    provider: s.executor === 'nim' ? 'NVIDIA_NIM' : s.executor === 'gemini' ? 'GOOGLE_GEMINI_LIVE' : 'LOCAL_DETERMINISTIC',
    modelId: s.actualModelId
  };
}

export type { GraphNode, GraphEdge };

function stripFrontMatter(content: string): string {
  if (!content.startsWith('---')) return content;
  const end = content.indexOf('\n---', 3);
  return end === -1 ? content : content.slice(end + 4);
}

function normaliseBody(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
