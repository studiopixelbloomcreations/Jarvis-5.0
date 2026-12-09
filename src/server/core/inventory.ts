/**
 * Live capability inventory.
 *
 * The owner asked "list everything you can do" and the assistant answered from
 * indexed notes instead of its own registries. This module is the single honest
 * source for that question: every field is read from the running process at the
 * moment the task executes. Nothing here is a hardcoded list of feature names —
 * the capability catalogue is the same one the gateway enforces, and tools,
 * roles, agents, skills and MCP servers come from their live registries.
 */
import { listCapabilities, platformFacts } from './capabilities.js';
import { ROLE_CATALOGUE } from './roles.js';
import type { AgentRecord } from './agentRegistry.js';
import type { SkillRecord } from './skills.js';
import type { CapabilityInfo, McpServerInfo } from '../../shared/contracts.js';

export interface InventoryTool {
  id: string;
  capabilityId: string;
  title: string;
}

export interface InventoryRuntime {
  brainConfigured: boolean;
  brainModel: string;
  voiceState: string;
  voiceModel: string;
}

export interface InventoryDeps {
  tools: () => InventoryTool[];
  agents: () => AgentRecord[];
  skills: () => SkillRecord[];
  mcp: () => McpServerInfo[];
  runtime: () => InventoryRuntime;
  grants?: () => number;
}

export interface CapabilityInventory {
  generatedAt: string;
  platform: Record<string, unknown>;
  runtime: InventoryRuntime;
  capabilities: Array<{ id: string; title: string; tier: string; state: string; scopeKind: string; stateDetail?: string }>;
  tools: InventoryTool[];
  roles: Array<{ key: string; name: string; remit: string; allowedTools: string[]; verification: string }>;
  agents: Array<{ id: string; name: string; origin: string; status: string; role: string | null; runs: number; completed: number; failed: number }>;
  skills: Array<{ id: string; name: string; status: string; version: number; requiredTools: string[]; verification: string }>;
  mcp: Array<{ id: string; name: string; status: string; transport: string; toolCount: number; enabledTools: number }>;
  counts: {
    capabilities: number;
    capabilitiesTested: number;
    capabilitiesConfigurationRequired: number;
    tools: number;
    roles: number;
    agents: number;
    dynamicAgents: number;
    skills: number;
    publishedSkills: number;
    mcpServers: number;
    connectedMcpServers: number;
    permissionGrants: number;
  };
}

/**
 * Capabilities whose availability depends on runtime configuration are reported
 * with their live state. A configured voice/model must not be advertised as
 * "configuration required", and an unconfigured one must not look ready.
 */
function liveCapabilities(): CapabilityInfo[] {
  return listCapabilities();
}

function withRuntimeState(capabilities: CapabilityInfo[], runtime: InventoryRuntime): CapabilityInfo[] {
  return capabilities.map((c) => {
    if (c.id === 'model.nim') {
      return {
        ...c,
        state: runtime.brainConfigured ? 'IMPLEMENTED_TESTED' : 'CONFIGURATION_REQUIRED',
        stateDetail: runtime.brainConfigured
          ? `NVIDIA NIM central brain configured (${runtime.brainModel}).`
          : 'Set the NVIDIA credential and JARVIS_NIM_MAIN_MODEL.'
      };
    }
    if (c.id === 'voice.live') {
      return {
        ...c,
        state: runtime.voiceState === 'UNCONFIGURED' ? 'CONFIGURATION_REQUIRED' : 'IMPLEMENTED_TESTED',
        stateDetail: runtime.voiceState === 'UNCONFIGURED'
          ? 'Set the Google Gemini credential to enable Live voice.'
          : `Gemini Live is ${runtime.voiceState.toLowerCase()} (${runtime.voiceModel}).`
      };
    }
    if (c.id === 'mcp.manage' || c.id === 'mcp.invoke') {
      return c;
    }
    return c;
  });
}

export function collectInventory(deps: InventoryDeps): CapabilityInventory {
  const runtime = deps.runtime();
  const capabilities = withRuntimeState(liveCapabilities(), runtime);
  const tools = deps.tools();
  const agents = deps.agents();
  const skills = deps.skills();
  const mcp = deps.mcp();
  const grants = deps.grants ? deps.grants() : 0;
  const generatedAt = new Date().toISOString();

  const counts: CapabilityInventory['counts'] = {
    capabilities: capabilities.length,
    capabilitiesTested: capabilities.filter((c) => c.state === 'IMPLEMENTED_TESTED').length,
    capabilitiesConfigurationRequired: capabilities.filter((c) => c.state === 'CONFIGURATION_REQUIRED').length,
    tools: tools.length,
    roles: ROLE_CATALOGUE.length,
    agents: agents.length,
    dynamicAgents: agents.filter((a) => a.origin !== 'catalogue').length,
    skills: skills.length,
    publishedSkills: skills.filter((s) => s.status === 'PUBLISHED').length,
    mcpServers: mcp.length,
    connectedMcpServers: mcp.filter((s) => s.status === 'CONNECTED' || s.status === 'HEALTHY').length,
    permissionGrants: grants
  };

  return {
    generatedAt,
    platform: platformFacts(),
    runtime,
    capabilities: capabilities.map((c) => ({
      id: c.id,
      title: c.title,
      tier: c.tier,
      state: c.state,
      scopeKind: c.scopeKind,
      stateDetail: c.stateDetail
    })),
    tools: tools.map((t) => ({ id: t.id, capabilityId: t.capabilityId, title: t.title })),
    roles: ROLE_CATALOGUE.map((r) => ({
      key: r.key,
      name: r.name,
      remit: r.remit,
      allowedTools: [...r.allowedTools],
      verification: r.verification
    })),
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      origin: a.origin,
      status: a.status,
      role: a.role,
      runs: a.stats.runs,
      completed: a.stats.completed,
      failed: a.stats.failed
    })),
    skills: skills.map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      version: s.version,
      requiredTools: [...s.requiredTools],
      verification: s.verification ? `${s.verification.testsPassed} passed / ${s.verification.testsFailed} failed` : 'unverified'
    })),
    mcp: mcp.map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      transport: s.transport,
      toolCount: s.tools.length,
      enabledTools: s.tools.filter((t) => t.enabled).length
    })),
    counts
  };
}

const esc = (value: unknown): string => String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

/** Markdown rendering of an inventory snapshot. Deterministic; no hidden state. */
export function renderInventoryMarkdown(inv: CapabilityInventory): string {
  const lines: string[] = [];
  lines.push('# Capability inventory');
  lines.push('');
  lines.push(`Read live from the running JARVIS process at ${inv.generatedAt}. Counts below are the lengths of the registries in this process, not a coded list of promises.`);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push('| Registry | Count |');
  lines.push('| --- | ---: |');
  lines.push(`| Capabilities | ${inv.counts.capabilities} (${inv.counts.capabilitiesTested} implemented/tested, ${inv.counts.capabilitiesConfigurationRequired} configuration required) |`);
  lines.push(`| Executable tools | ${inv.counts.tools} |`);
  lines.push(`| Specialist roles | ${inv.counts.roles} |`);
  lines.push(`| Agent records | ${inv.counts.agents} (${inv.counts.dynamicAgents} dynamic/user) |`);
  lines.push(`| Skills | ${inv.counts.skills} (${inv.counts.publishedSkills} published) |`);
  lines.push(`| MCP servers | ${inv.counts.mcpServers} (${inv.counts.connectedMcpServers} connected) |`);
  lines.push(`| Active permission grants | ${inv.counts.permissionGrants} |`);
  lines.push('');
  lines.push('## Runtime');
  lines.push('');
  lines.push(`- Central brain: ${inv.runtime.brainConfigured ? `configured (${inv.runtime.brainModel})` : 'not configured'}`);
  lines.push(`- Voice: ${inv.runtime.voiceState.toLowerCase()}${inv.runtime.voiceModel ? ` (${inv.runtime.voiceModel})` : ''}`);
  lines.push(`- Platform: ${esc(inv.platform.platform)} ${esc(inv.platform.arch)}, ${esc(inv.platform.cpus)} CPUs, ${esc(inv.platform.totalMemGB)} GB RAM`);
  lines.push('');
  lines.push(`## Capabilities (${inv.capabilities.length})`);
  lines.push('');
  lines.push('| Capability | Title | Tier | State |');
  lines.push('| --- | --- | --- | --- |');
  for (const c of inv.capabilities) lines.push(`| \`${esc(c.id)}\` | ${esc(c.title)} | ${esc(c.tier)} | ${esc(c.state)} |`);
  lines.push('');
  lines.push(`## Executable tools (${inv.tools.length})`);
  lines.push('');
  lines.push('| Tool | Capability |');
  lines.push('| --- | --- |');
  for (const t of inv.tools) lines.push(`| \`${esc(t.id)}\` | \`${esc(t.capabilityId)}\` |`);
  lines.push('');
  lines.push(`## Specialist roles (${inv.roles.length})`);
  lines.push('');
  lines.push('| Role | Name | Remit | Tools | Review |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const r of inv.roles) lines.push(`| \`${esc(r.key)}\` | ${esc(r.name)} | ${esc(r.remit)} | ${r.allowedTools.length} | ${esc(r.verification)} |`);
  lines.push('');
  lines.push(`## Agent records (${inv.agents.length})`);
  lines.push('');
  lines.push('| Agent | Origin | Status | Runs | Completed | Failed |');
  lines.push('| --- | --- | --- | ---: | ---: | ---: |');
  for (const a of inv.agents) lines.push(`| ${esc(a.name)} (\`${esc(a.id)}\`) | ${esc(a.origin)} | ${esc(a.status)} | ${a.runs} | ${a.completed} | ${a.failed} |`);
  lines.push('');
  lines.push(`## Skills (${inv.skills.length})`);
  lines.push('');
  if (inv.skills.length === 0) lines.push('No skills are registered. The skill lifecycle is available from the Evolution panel.');
  else {
    lines.push('| Skill | Stage | Version | Verification | Tools |');
    lines.push('| --- | --- | ---: | --- | --- |');
    for (const s of inv.skills) lines.push(`| ${esc(s.name)} | ${esc(s.status)} | ${s.version} | ${esc(s.verification)} | ${s.requiredTools.length} |`);
  }
  lines.push('');
  lines.push(`## MCP servers (${inv.mcp.length})`);
  lines.push('');
  if (inv.mcp.length === 0) lines.push('No MCP servers are registered. Add one from the Apps panel to expose external tools.');
  else {
    lines.push('| Server | Status | Transport | Tools (enabled) |');
    lines.push('| --- | --- | --- | ---: |');
    for (const s of inv.mcp) lines.push(`| ${esc(s.name)} | ${esc(s.status)} | ${esc(s.transport)} | ${s.toolCount} (${s.enabledTools}) |`);
  }
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('Every capability listed here is enforced by the ToolGateway; a capability marked configuration-required is blocked until the named credential or setting exists.');
  return lines.join('\n');
}

export class InventoryService {
  constructor(private readonly deps: InventoryDeps) {}

  collect(): CapabilityInventory {
    return collectInventory(this.deps);
  }
}

/** One-paragraph spoken/result summary derived from the counts. */
export function renderInventorySummary(inv: CapabilityInventory): string {
  const c = inv.counts;
  return `My live registries hold ${c.capabilities} capabilities (${c.capabilitiesTested} implemented and tested, ${c.capabilitiesConfigurationRequired} configuration required), ${c.tools} executable tools, ${c.roles} specialist roles, ${c.agents} agent records and ${c.skills} skills. ${c.mcpServers} MCP servers are registered. The full tables are in the attached inventory report.`;
}
