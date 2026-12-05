import type { z } from 'zod';
import type { Db } from '../core/db.js';
import type { Env } from '../core/env.js';
import type { PermissionService } from '../core/permissions.js';
import type { KnowledgeService } from '../core/knowledge.js';
import type { MemoryService } from '../core/memory.js';
import type { IncidentService } from '../core/incidents.js';
import type { EvidenceRef, Blocker } from '../../shared/contracts.js';

export interface ToolContext {
  /** Resolve a vault credential reference server-side only. Never exposed to the renderer. */
  resolveCredential: (ref: string) => string | null;
  db: Db;
  env: Env;
  permissions: PermissionService;
  knowledge: KnowledgeService;
  memory: MemoryService;
  incidents: IncidentService;
}

export interface ToolSuccess {
  status: 'OK';
  output: unknown;
  evidence: Array<Pick<EvidenceRef, 'kind' | 'title' | 'body'>>;
  summary: string;
}

export interface ToolFailure {
  status: 'ERROR' | 'CONFIRM_REQUIRED' | 'DENIED' | 'BLOCKED';
  error?: string;
  blocker?: Blocker;
  preview?: string;
  summary: string;
}

export type ToolOutcome = ToolSuccess | ToolFailure;

export interface ToolDefinition<I = unknown> {
  id: string;
  capabilityId: string;
  title: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  schema: z.ZodType<I, z.ZodTypeDef, any>;
  /** Scope string used for permission grants and audit records. */
  scope: (input: I) => string;
  /** Human-readable preview shown in the confirmation dialog. */
  preview?: (input: I) => string;
  /**
   * Configuration precondition. Returns a blocker when the capability cannot
   * run at all, so the user is never asked to approve something that would then
   * fail for lack of configuration.
   */
  precondition?: (ctx: ToolContext) => ToolFailure | null;
  run: (ctx: ToolContext, input: I) => Promise<ToolOutcome>;
}
