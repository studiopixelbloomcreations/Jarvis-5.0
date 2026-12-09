import type {
  ArtifactDetail,
  ArtifactRef,
  CapabilityInfo,
  EvidenceRef,
  GraphSnapshot,
  GraphNode,
  GraphEdge,
  ModelUseSummary,
  ProviderStatus,
  TaskResult,
  TaskStatus,
  VerificationGateResult,
  VoiceStatus,
  McpServerInfo,
  AgentInfo
} from '../../shared/contracts';

export interface StatusResponse {
  version: string;
  platform: Record<string, unknown>;
  caps: { nodeCount: number; edgeCount: number; categories: Array<{ name: string; count: number }> };
  providers: ProviderStatus[];
  voice: VoiceStatus;
  capabilities: CapabilityInfo[];
  agents: number;
  emergencyStop: boolean;
  counts: { tasks: number; memories: number; incidents: number; mcpServers: number; notes: number };
  allowedRoots: string[];
}

export interface TaskSummary {
  id: string;
  status: TaskStatus;
  summary: string;
  intent: string;
  risk: string;
  source: string;
  createdAt: string;
  completedAt: string | null;
}

export interface TaskDetail {
  task: {
    id: string;
    status: TaskStatus;
    requestText: string;
    intent: string;
    risk: string;
    createdAt: string;
    completedAt: string | null;
    criteria: string[];
  };
  plan: { steps: Array<{ key: string; agentId: string; title: string; status: string; dependsOn: string[]; executor: string; profileId: string; modelId: string | null; error: string | null }> };
  gates: VerificationGateResult[];
  evidence: EvidenceRef[];
  result: TaskResult | null;
  /** Persisted lifecycle: every state the task actually held, in order. */
  transitions?: Array<{ from: TaskStatus | null; to: TaskStatus; reason: string | null; at: string }>;
}

export type {
  ArtifactDetail,
  ArtifactRef,
  CapabilityInfo,
  EvidenceRef,
  GraphSnapshot,
  GraphNode,
  GraphEdge,
  ModelUseSummary,
  ProviderStatus,
  TaskResult,
  TaskStatus,
  VerificationGateResult,
  VoiceStatus,
  McpServerInfo,
  AgentInfo
};

export type {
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
} from '../../shared/insights';
