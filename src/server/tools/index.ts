import type { ToolContext, ToolDefinition, ToolOutcome } from './types.js';
import { fsList, fsRead, fsWrite, fsMkdir, fsMove, fsDelete } from './fsTools.js';
import { systemTelemetry, processList, shellExec } from './systemTools.js';
import { desktopLaunchApp, clipboardRead, clipboardWrite, screenshot } from './desktopTools.js';
import { webFetch, webSearch } from './webTools.js';
import {
  calcEvaluate,
  knowledgeSearch,
  knowledgeIndexFolder,
  noteCreate,
  noteUpdate,
  noteMove,
  noteDelete,
  noteRestore,
  noteRead,
  memoryCapture,
  backupCreate,
  backupList,
  reminderCreate
} from './miscTools.js';
import { redact } from '../core/logging.js';
import type { Blocker } from '../../shared/contracts.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const TOOLS: ToolDefinition<any>[] = [
  knowledgeSearch,
  knowledgeIndexFolder,
  noteCreate,
  noteRead,
  memoryCapture,
  fsList,
  fsRead,
  fsWrite,
  fsMkdir,
  fsMove,
  fsDelete,
  systemTelemetry,
  processList,
  shellExec,
  desktopLaunchApp,
  clipboardRead,
  clipboardWrite,
  screenshot,
  webFetch,
  webSearch,
  calcEvaluate,
  backupCreate,
  backupList,
  reminderCreate
];

const BY_ID = new Map(TOOLS.map((t) => [t.id, t]));

export interface InvokeParams {
  toolId: string;
  input: unknown;
  taskId: string;
  stepId?: string;
  confirmed?: boolean;
  actor?: string;
}

export interface InvokeResult {
  status: 'OK' | 'ERROR' | 'CONFIRM_REQUIRED' | 'DENIED' | 'BLOCKED';
  summary: string;
  error?: string;
  output?: unknown;
  evidence?: Array<{ kind: string; title: string; body: unknown }>;
  blocker?: Blocker;
  preview?: string;
  capabilityId?: string;
  scope?: string;
}

/**
 * The only path from an agent/plan step to a real effect. Validates the input,
 * consults the authoritative permission service, audits the decision and only
 * then executes the tool.
 */
export class ToolGateway {
  constructor(private readonly ctx: ToolContext) {}

  list(): Array<{ id: string; capabilityId: string; title: string }> {
    return TOOLS.map((t) => ({ id: t.id, capabilityId: t.capabilityId, title: t.title }));
  }

  has(toolId: string): boolean {
    return BY_ID.has(toolId);
  }

  get(toolId: string): ToolDefinition | undefined {
    return BY_ID.get(toolId);
  }

  async invoke(params: InvokeParams): Promise<InvokeResult> {
    const tool = BY_ID.get(params.toolId);
    if (!tool) {
      return { status: 'DENIED', summary: 'Unknown tool.', error: `No tool with id ${params.toolId}` };
    }
    const parsed = tool.schema.safeParse(params.input ?? {});
    if (!parsed.success) {
      this.ctx.db.audit({ actor: params.actor ?? 'agent', action: 'TOOL_INPUT_REJECTED', capability: tool.capabilityId, target: params.toolId, decision: 'DENY', detail: parsed.error.issues.map((i) => i.message).join('; ') });
      return { status: 'ERROR', summary: 'Invalid tool input.', error: `Schema validation failed: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}` };
    }
    const input = parsed.data as never;
    if (tool.precondition) {
      const blocked = tool.precondition(this.ctx);
      if (blocked) {
        this.ctx.db.audit({ actor: params.actor ?? 'agent', action: 'TOOL_PRECONDITION_FAILED', capability: tool.capabilityId, target: params.toolId, decision: 'BLOCKED', detail: blocked.summary });
        return { status: 'BLOCKED', summary: blocked.summary, error: blocked.error, blocker: blocked.blocker, capabilityId: tool.capabilityId };
      }
    }
    const scope = tool.scope(input);
    const decision = this.ctx.permissions.check(tool.capabilityId, scope);
    this.ctx.db.audit({
      actor: params.actor ?? 'agent',
      action: 'TOOL_PERMISSION_CHECK',
      capability: tool.capabilityId,
      target: redact(scope).slice(0, 300),
      decision: decision.decision,
      detail: decision.reason
    });

    if (decision.decision === 'DENY') {
      return {
        status: 'DENIED',
        capabilityId: tool.capabilityId,
        scope,
        summary: `Denied: ${decision.reason}`,
        error: decision.reason,
        blocker: { code: 'PERMISSION_DENIED', message: decision.reason, requiredAction: decision.capability.stateDetail }
      };
    }
    if (decision.decision === 'CONFIRM' && !params.confirmed) {
      return {
        status: 'CONFIRM_REQUIRED',
        capabilityId: tool.capabilityId,
        scope,
        summary: `Confirmation required for ${tool.title}.`,
        preview: tool.preview ? tool.preview(input) : `${tool.title}\n  scope: ${scope}`
      };
    }

    try {
      const outcome = await tool.run(this.ctx, input);
      this.ctx.db.audit({
        actor: params.actor ?? 'agent',
        action: 'TOOL_EXECUTED',
        capability: tool.capabilityId,
        target: redact(scope).slice(0, 300),
        decision: outcome.status,
        detail: redact(outcome.summary).slice(0, 500)
      });
      if (outcome.status === 'OK') {
        return { status: 'OK', summary: outcome.summary, capabilityId: tool.capabilityId, scope, output: outcome.output, evidence: outcome.evidence as never };
      }
      this.ctx.db.audit({
        actor: params.actor ?? 'agent',
        action: 'TOOL_FAILED',
        capability: tool.capabilityId,
        target: redact(scope).slice(0, 300),
        decision: outcome.status,
        detail: redact(outcome.error ?? outcome.summary).slice(0, 500)
      });
      return {
        status: outcome.status === 'CONFIRM_REQUIRED' ? 'CONFIRM_REQUIRED' : outcome.status === 'DENIED' ? 'DENIED' : outcome.status === 'BLOCKED' ? 'BLOCKED' : 'ERROR',
        summary: outcome.summary,
        capabilityId: tool.capabilityId,
        scope,
        error: 'error' in outcome ? outcome.error : undefined,
        blocker: 'blocker' in outcome ? outcome.blocker : undefined
      };
    } catch (err) {
      const message = redact((err as Error).message ?? String(err));
      this.ctx.db.audit({ actor: params.actor ?? 'agent', action: 'TOOL_EXCEPTION', capability: tool.capabilityId, target: redact(scope).slice(0, 300), decision: 'ERROR', detail: message.slice(0, 500) });
      return {
        status: 'ERROR',
        summary: 'Tool raised an exception.',
        error: message,
        capabilityId: tool.capabilityId,
        scope,
        blocker: { code: 'INTERNAL_DEFECT', message }
      };
    }
  }
}

export type { ToolContext, ToolDefinition };
export { TOOLS };
