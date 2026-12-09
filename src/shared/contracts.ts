/**
 * J.A.R.V.I.S. 5.0 — shared contracts.
 * Imported by BOTH the Node backend and the React renderer. Contains no secrets,
 * no Node APIs and no provider calls: types + zod validators only.
 */
import { z } from 'zod';

export const APP_VERSION = '5.0.0';

/* ------------------------------------------------------------------ */
/* Task state machine                                                  */
/* ------------------------------------------------------------------ */
export const TASK_STATUSES = [
  'PLANNING',
  'RUNNING',
  // The spine the owner sees: queued -> running -> awaiting_tool -> validating -> completed.
  // PLANNING is queued, VERIFYING is validating, COMPLETE is completed; these add the two states
  // that were being papered over, plus the two deviation states that used to be silent.
  'AWAITING_TOOL',
  'RETRYING',
  'NEEDS_AUTHORIZATION',
  'WAITING_FOR_PERMISSION',
  'WAITING_FOR_CONFIGURATION',
  'VERIFYING',
  'COMPLETE',
  'PARTIAL',
  'BLOCKED',
  'FAILED',
  'CANCELLED',
  'INTERRUPTED'
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TERMINAL_TASK_STATUSES: TaskStatus[] = [
  'COMPLETE',
  'PARTIAL',
  'BLOCKED',
  'FAILED',
  'CANCELLED'
];

export const STEP_STATUSES = ['PENDING', 'RUNNING', 'DONE', 'FAILED', 'SKIPPED', 'BLOCKED', 'CANCELLED'] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export const GATE_NAMES = ['G1_REQUIREMENT_MATCH', 'G2_EXECUTION_PROOF', 'G3_INDEPENDENT_REVIEW', 'G4_REGRESSION'] as const;
export type GateName = (typeof GATE_NAMES)[number];
export type GateStatus = 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT_RUN';

export interface EvidenceRef {
  id: string;
  taskId: string;
  stepId?: string;
  kind: 'tool_output' | 'file_readback' | 'db_readback' | 'test_run' | 'source' | 'model_response' | 'security_scan' | 'invariant_check' | 'system_telemetry';
  title: string;
  body: unknown;
  createdAt: string;
}

export interface VerificationGateResult {
  gate: GateName;
  status: GateStatus;
  detail: string;
  checks: Array<{ name: string; pass: boolean; detail: string }>;
  evidenceIds: string[];
  reviewerAgentId?: string;
  at: string;
}

export interface Blocker {
  code:
    | 'CREDENTIAL_MISSING'
    | 'PROVIDER_UNREACHABLE'
    | 'PERMISSION_REQUIRED'
    | 'PERMISSION_DENIED'
    | 'PLATFORM_UNSUPPORTED'
    | 'DEPENDENCY_MISSING'
    | 'RESOURCE_LIMIT'
    | 'RATE_LIMITED'
    | 'USER_CONFIRMATION_REQUIRED'
    | 'GATE_FAILED'
    | 'INTERNAL_DEFECT';
  message: string;
  /** Exactly what the owner must do to unblock, when known. */
  requiredAction?: string;
  evidenceIds?: string[];
}

export interface ModelUseSummary {
  agentId: string;
  agentName: string;
  profileId: string;
  provider: 'NVIDIA_NIM' | 'GOOGLE_GEMINI_LIVE' | 'LOCAL_DETERMINISTIC';
  modelId: string;
  latencyMs?: number;
  tokensIn?: number;
  tokensOut?: number;
}

export interface AgentRunSummary {
  agentId: string;
  agentName: string;
  stepId: string;
  status: StepStatus;
  startedAt: string;
  finishedAt?: string;
  summary?: string;
}

/**
 * A persisted result of a Workshop task, rendered in an overlay above the Knowledge Galaxy.
 *
 * `kind` is what the renderer is allowed to do with it: nothing here is executed, and HTML is never
 * rendered as markup. Everything the overlay shows came out of the database, not out of the DOM.
 */
export interface ArtifactRef {
  id: string;
  taskId: string;
  kind: 'report' | 'markdown' | 'table' | 'json' | 'code' | 'file' | 'note' | 'memory';
  title: string;
  summary?: string;
  /** Inline content for report/markdown/json/code/table. Absent for files, which live at `path`. */
  content?: string;
  /** For kind: 'table' — structured rows, so the overlay can render and filter them safely. */
  rows?: Array<Record<string, string | number | boolean | null>>;
  columns?: string[];
  /** Language hint for kind: 'code'. */
  language?: string;
  /** Relative path inside the data directory, when the artifact was written to disk. */
  path?: string;
  bytes?: number;
  createdAt: string;
}

export interface TaskResult {
  taskId: string;
  status: TaskStatus;
  requestSummary: string;
  completedItems: string[];
  incompleteItems: string[];
  artifacts: ArtifactRef[];
  evidence: EvidenceRef[];
  agents: AgentRunSummary[];
  actualModels: ModelUseSummary[];
  verification: VerificationGateResult[];
  blockers: Blocker[];
  incidentIds: string[];
  spokenSummary: string;
  completedAt?: string;
}

/* ------------------------------------------------------------------ */
/* Graph                                                               */
/* ------------------------------------------------------------------ */
export interface GraphNode {
  id: string;
  title: string;
  category: string;
  /** Tags from the note front matter (empty array when none). */
  tags: string[];
  excerpt: string;
  sourceKind: string;
  sourcePath: string | null;
  contentHash: string;
  updatedAt: string;
  degree: number;
  provenance: string;
  /** Real processing state from the knowledge-intelligence pipeline, when one exists. */
  intelligence?: {
    status: 'VALIDATED' | 'REJECTED' | 'FAILED' | 'PENDING';
    confidence: number;
    subject?: string;
    analysedAt?: string;
  };
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
  confidence: number;
  origin: 'wikilink' | 'title_reference' | 'category_hub' | 'memory_relation' | 'capture';
}

export interface GraphSnapshot {
  nodes: GraphNode[];
  edges: GraphEdge[];
  categories: Array<{ name: string; count: number }>;
  nodeCount: number;
  edgeCount: number;
  truncated: boolean;
  generatedAt: string;
  /** Recorded contradictions between two preserved source notes. */
  contradictions?: Array<{ id: string; noteA: string; noteB: string; claimA: string; claimB: string; kind: string; confidence: number; explanation: string }>;
  /** Edges proposed by the analyser that the validator has not approved: never rendered as fact. */
  proposedEdges?: Array<{ source: string; target: string; relation: string; reason?: string }>;
}

/* ------------------------------------------------------------------ */
/* API payloads                                                        */
/* ------------------------------------------------------------------ */
export interface CapabilityInfo {
  id: string;
  title: string;
  description: string;
  tier: 'READ_ONLY' | 'SAFE_REVERSIBLE' | 'SENSITIVE' | 'HIGH_IMPACT' | 'BLOCKED';
  state: 'IMPLEMENTED_TESTED' | 'IMPLEMENTED_LIMITED' | 'CONFIGURATION_REQUIRED' | 'PERMISSION_REQUIRED' | 'HARDWARE_LIMITED' | 'UNSUPPORTED' | 'NOT_IMPLEMENTED' | 'BLOCKED';
  scopeKind: 'none' | 'path' | 'command' | 'url' | 'app' | 'account';
  stateDetail?: string;
}

export type ProviderHealth =
  | 'HEALTHY'
  | 'DEGRADED'
  | 'UNAVAILABLE'
  | 'MISCONFIGURED'
  | 'AUTHENTICATION_FAILED'
  | 'QUOTA_LIMITED'
  | 'CONFIGURATION_REQUIRED'
  | 'UNKNOWN';

export interface ProviderStatus {
  providerId: string;
  displayName: string;
  endpointType: 'NVIDIA_NIM' | 'GOOGLE_GEMINI_LIVE';
  modelId: string;
  baseUrl?: string;
  credentialRef: string;
  credentialPresent: boolean;
  enabled: boolean;
  health: ProviderHealth;
  capabilities: Record<string, boolean>;
  lastCheckedAt?: string;
  detail?: string;
}

export interface AgentInfo {
  agentId: string;
  name: string;
  role: string;
  profileId: string;
  allowedTools: string[];
  description: string;
}

export interface McpServerInfo {
  id: string;
  name: string;
  transport: 'stdio' | 'streamable-http';
  publisher: string;
  status: 'DISCOVERED' | 'REVIEW_REQUIRED' | 'AVAILABLE_TO_CONNECT' | 'CONNECTED' | 'HEALTHY' | 'DEGRADED' | 'DISCONNECTED' | 'UNSUPPORTED' | 'BLOCKED';
  tools: Array<{ name: string; description: string; enabled: boolean }>;
  lastCheckedAt?: string;
  detail?: string;
  sourceUri?: string;
}

export interface VoiceStatus {
  state: 'UNCONFIGURED' | 'IDLE' | 'CONNECTING' | 'LISTENING' | 'SPEAKING' | 'DEGRADED' | 'RECONNECTING' | 'CLOSED';
  liveModelId: string;
  voiceName: string;
  micMuted: boolean;
  detail?: string;
  lastError?: string;
}

/* ------------------------------------------------------------------ */
/* WebSocket events                                                    */
/* ------------------------------------------------------------------ */
export type ServerEvent =
  | { type: 'hello'; payload: { version: string; serverTime: string } }
  | { type: 'graph.updated'; payload: { nodeCount: number; edgeCount: number; reason: string } }
  | { type: 'task.updated'; payload: { taskId: string; status: TaskStatus } }
  | { type: 'task.event'; payload: { taskId: string; phase: string; message: string; at: string } }
  | { type: 'task.confirmationRequired'; payload: { taskId: string; confirmationId: string; capabilityId: string; preview: string } }
  | { type: 'voice.status'; payload: VoiceStatus }
  | { type: 'voice.transcript'; payload: { role: 'user' | 'assistant'; text: string; at: string } }
  | { type: 'voice.audio'; payload: { pcmBase64: string; mimeType: string } }
  | { type: 'voice.interrupted'; payload: Record<string, never> }
  | { type: 'memory.updated'; payload: { id: string; action: 'created' | 'updated' | 'deleted' } }
  | { type: 'audit.event'; payload: { action: string; capability?: string; decision?: string; at: string } }
  | { type: 'knowledge.watch'; payload: { scanned: number; enqueuedUpserts: number; enqueuedDeletes: number; renamed: number; at: string } }
  | { type: 'knowledge.intelligence'; payload: { noteId: string; status: string; confidence: number } }
  | { type: 'knowledge.contradictions'; payload: { recorded: number; adjudicated: number } }
  | { type: 'failure.recorded'; payload: { id: string; category: string; recurring: boolean; taskId: string | null } }
  | { type: 'failure.resolved'; payload: { id: string; taskId: string | null; verification: string } }
  | { type: 'agent.created'; payload: { id: string; name: string; parentId: string | null; origin: string } }
  | { type: 'agent.status'; payload: { id: string; status: string } }
  | { type: 'skill.created'; payload: { id: string; name: string; status: string } }
  | { type: 'recovery.updated'; payload: { id: string; taskId: string; status: string; attempts: number } }
  /** A completed task produced an openable result; the overlay renders `primaryId`. */
  | { type: 'artifact.created'; payload: { taskId: string; artifactIds: string[]; primaryId: string } };

/* ------------------------------------------------------------------ */
/* Validation schemas (untrusted boundaries)                           */
/* ------------------------------------------------------------------ */
export const TaskRequestSchema = z.object({
  text: z.string().min(1).max(4000),
  source: z.enum(['text', 'voice', 'api']).default('text'),
  conversationId: z.string().max(80).optional(),
  /** If the caller (Live coordinator) already extracted criteria, they are validated here. */
  acceptanceCriteria: z.array(z.string().min(1).max(400)).max(12).optional(),
  risk: z.enum(['READ_ONLY', 'SAFE_REVERSIBLE', 'SENSITIVE', 'HIGH_IMPACT']).optional()
});
export type TaskRequest = z.input<typeof TaskRequestSchema>;

export const ConfirmDecisionSchema = z.object({
  confirmationId: z.string().min(3),
  approve: z.boolean()
});

export const CaptureSchema = z.object({
  text: z.string().min(1).max(4000),
  category: z.string().min(1).max(40).default('Captures'),
  title: z.string().min(1).max(120).optional()
});

export const IndexFolderSchema = z.object({
  path: z.string().min(1).max(1024),
  category: z.string().min(1).max(40).optional()
});

/**
 * A credential id is normalised, never rejected for cosmetics: the owner may type
 * "Nvidia", "nvidia nim" or "NVIDIA NIM" and it is mapped onto the canonical id a
 * profile actually references (`nvidia-nim-primary`). Rejecting a capital letter
 * was a real defect reported from the field.
 */
export const CredentialUpsertSchema = z.object({
  id: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(80),
  value: z.string().trim().min(1).max(4000)
});

/** Canonical credential ids used by the shipped model profiles. */
export const CREDENTIAL_ALIASES: Record<string, string> = {
  nvidia: 'nvidia-nim-primary',
  'nvidia-nim': 'nvidia-nim-primary',
  'nvidia-nim-api': 'nvidia-nim-primary',
  'nvidia-api': 'nvidia-nim-primary',
  'nvidia-nim-key': 'nvidia-nim-primary',
  'nvidia key': 'nvidia-nim-primary',
  'nvidia-nim-primary': 'nvidia-nim-primary',
  nim: 'nvidia-nim-primary',
  nemotron: 'nvidia-nim-primary',
  google: 'google-gemini-primary',
  gemini: 'google-gemini-primary',
  'gemini-live': 'google-gemini-primary',
  'google-gemini': 'google-gemini-primary',
  'google-api': 'google-gemini-primary',
  'google-gemini-api': 'google-gemini-primary',
  'google-gemini-primary': 'google-gemini-primary',
  brave: 'brave-search',
  'brave-api': 'brave-search',
  'brave-search': 'brave-search'
};

/** Lowercases, trims and maps an owner-typed credential id onto its canonical form. */
export function normaliseCredentialId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._ -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (CREDENTIAL_ALIASES[cleaned]) return CREDENTIAL_ALIASES[cleaned];
  const slug = cleaned.replace(/[ .]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (CREDENTIAL_ALIASES[slug]) return CREDENTIAL_ALIASES[slug];
  return slug.slice(0, 60) || 'credential';
}

export const ModelProfileUpdateSchema = z.object({
  profileId: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,60}$/),
  displayName: z.string().min(1).max(80).optional(),
  modelId: z.string().min(1).max(200).optional(),
  baseUrl: z.string().url().max(400).optional(),
  credentialRef: z.string().min(1).max(80).optional(),
  enabled: z.boolean().optional(),
  maxConcurrency: z.number().int().min(1).max(8).optional(),
  timeoutMs: z.number().int().min(1000).max(180000).optional(),
  capabilities: z.record(z.boolean()).optional()
});

export const MemoryUpdateSchema = z.object({
  value: z.string().min(1).max(2000).optional(),
  status: z.enum(['ACTIVE', 'PAUSED', 'DELETED']).optional(),
  confidence: z.number().min(0).max(1).optional()
});

export const McpRegisterSchema = z.object({
  name: z.string().min(1).max(80),
  transport: z.enum(['stdio', 'streamable-http']),
  command: z.string().min(1).max(400).optional(),
  args: z.array(z.string().max(400)).max(20).optional(),
  url: z.string().url().max(400).optional(),
  publisher: z.string().min(1).max(160).default('user-supplied')
});

export const SearchQuerySchema = z.object({
  q: z.string().min(1).max(200),
  limit: z.number().int().min(1).max(100).optional()
});

export type PermissionTier = CapabilityInfo['tier'];
