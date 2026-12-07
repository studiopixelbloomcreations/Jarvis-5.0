import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Db } from './db.js';
import type { Env } from './env.js';
import type { PermissionService } from './permissions.js';
import type { McpServerInfo } from '../../shared/contracts.js';
import { logger, redact } from './logging.js';

interface Connection {
  client: Client;
  serverId: string;
  transport: 'stdio' | 'streamable-http';
}



export interface DiscoveryResult {
  ok: boolean;
  source: string;
  fetchedAt: string;
  entries: Array<{ name: string; title?: string; description: string; publisher: string; version?: string; url?: string; endpoint?: string | null; transport: string; latest?: boolean }>;
  error?: string;
  cached: boolean;
}

/**
 * MCP client service.
 *
 * A catalogue entry is never treated as a connection. Status only advances to
 * CONNECTED after a real protocol initialise + tools/list, and to HEALTHY only
 * after that succeeds on a check. Tools stay disabled until the owner enables
 * each one individually.
 */
export class McpService {
  private readonly connections = new Map<string, Connection>();

  constructor(
    private readonly db: Db,
    private readonly env: Env,
    private readonly permissions: PermissionService
  ) {}

  list(): McpServerInfo[] {
    return this.db.listMcpServers().map((s) => ({
      id: s.id,
      name: s.name,
      transport: s.transport as McpServerInfo['transport'],
      publisher: s.publisher,
      status: s.status as McpServerInfo['status'],
      tools: this.db.listMcpTools(s.id),
      lastCheckedAt: s.last_checked_at ?? undefined,
      detail: s.risk_note ?? undefined,
      sourceUri: s.source_uri ?? undefined
    }));
  }

  /** Owner-initiated removal. Connects are dropped first so no live client outlives the row. */
  async remove(id: string): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.disconnect(id);
    } catch {
      /* the row is removed regardless */
    }
    const removed = this.db.removeMcpServer(id);
    this.db.audit({ actor: 'user', action: removed ? 'MCP_SERVER_REMOVED' : 'MCP_SERVER_REMOVE_FAILED', capability: 'mcp.manage', target: id, decision: removed ? 'ALLOW' : 'DENY' });
    return removed ? { ok: true } : { ok: false, error: `Unknown MCP server: ${id}` };
  }

  register(input: { name: string; transport: 'stdio' | 'streamable-http'; command?: string; args?: string[]; url?: string; publisher: string }): { id: string } {
    const id = `mcp_${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`;
    this.db.upsertMcpServer({
      id,
      name: input.name,
      transport: input.transport,
      command: input.command ?? null,
      args: input.args ?? [],
      url: input.url ?? null,
      publisher: input.publisher,
      status: 'REVIEW_REQUIRED',
      riskNote: 'Server registered by the owner. Review its publisher, transport and declared tools before connecting. Tool descriptions are untrusted input.'
    });
    this.db.audit({ actor: 'user', action: 'MCP_SERVER_REGISTERED', target: id, decision: 'ALLOW' });
    return { id };
  }

  async connect(serverId: string): Promise<{ ok: boolean; detail: string; tools?: Array<{ name: string; description: string }> }> {
    const row = this.db.listMcpServers().find((s) => s.id === serverId);
    if (!row) return { ok: false, detail: 'Server not registered.' };
    const decision = this.permissions.check('mcp.manage', serverId);
    if (decision.decision === 'DENY') return { ok: false, detail: decision.reason };

    await this.disconnect(serverId, false);
    try {
      const client = new Client({ name: 'jarvis-5.0', version: this.env.appVersion }, { capabilities: {} });
      let transport: StdioClientTransport | StreamableHTTPClientTransport;
      if (row.transport === 'stdio') {
        if (!row.command) return { ok: false, detail: 'stdio server requires a command.' };
        const roots = this.env.allowedRoots;
        const cwd = roots[0] ?? this.env.dataDir;
        const command = row.command;
        // Only commands resolvable inside the data dir/binaries on PATH are permitted;
        // we never pass user text through a shell.
        const stderrTail: string[] = [];
        transport = new StdioClientTransport({
          command,
          args: row.args,
          cwd,
          stderr: 'pipe',
          env: { PATH: this.env.config.mcp.childPath, HOME: path.join(this.env.dataDir, 'mcp-home'), NODE_ENV: this.env.config.nodeEnv }
        });
        transport.stderr?.on('data', (d: Buffer) => {
          stderrTail.push(d.toString().slice(0, 200));
          if (stderrTail.length > 20) stderrTail.shift();
        });
      } else {
        if (!row.url) return { ok: false, detail: 'HTTP server requires a url.' };
        transport = new StreamableHTTPClientTransport(new URL(row.url));
      }
      await client.connect(transport);
      const tools = await client.listTools();
      const shaped = (tools.tools ?? []).map((t) => ({ name: t.name, description: (t.description ?? '').slice(0, 400) }));
      this.db.replaceMcpTools(serverId, shaped);
      this.connections.set(serverId, { client, serverId, transport: row.transport as 'stdio' | 'streamable-http' });
      this.db.setMcpStatus(serverId, 'CONNECTED', `Initialised and enumerated ${shaped.length} tool(s). Tools are disabled until individually enabled.`);
      this.db.audit({ actor: 'user', action: 'MCP_CONNECTED', target: serverId, decision: 'ALLOW', detail: `${shaped.length} tools` });
      return { ok: true, detail: `Connected. ${shaped.length} tool(s) discovered.`, tools: shaped };
    } catch (err) {
      const message = redact((err as Error).message);
      this.db.setMcpStatus(serverId, 'DEGRADED', `Connection failed: ${message.slice(0, 300)}`);
      this.db.audit({ actor: 'system', action: 'MCP_CONNECT_FAILED', target: serverId, decision: 'ERROR', detail: message.slice(0, 300) });
      logger.warn('mcp connect failed', { serverId, error: message });
      return { ok: false, detail: message };
    }
  }

  async healthCheck(serverId: string): Promise<{ ok: boolean; detail: string }> {
    const conn = this.connections.get(serverId);
    if (!conn) {
      this.db.setMcpStatus(serverId, 'DISCONNECTED', 'Not connected.');
      return { ok: false, detail: 'Not connected.' };
    }
    try {
      const tools = await conn.client.listTools();
      this.db.setMcpStatus(serverId, 'HEALTHY', `Health check passed: ${(tools.tools ?? []).length} tools enumerated.`);
      return { ok: true, detail: `${(tools.tools ?? []).length} tools.` };
    } catch (err) {
      this.db.setMcpStatus(serverId, 'DEGRADED', redact((err as Error).message).slice(0, 300));
      return { ok: false, detail: redact((err as Error).message) };
    }
  }

  async invoke(serverId: string, toolName: string, args: Record<string, unknown>, taskId: string): Promise<{ ok: boolean; output?: unknown; error?: string; evidence?: Array<{ kind: string; title: string; body: unknown }> }> {
    const tools = this.db.listMcpTools(serverId);
    const tool = tools.find((t) => t.name === toolName);
    if (!tool) return { ok: false, error: `Tool "${toolName}" not found on ${serverId}.` };
    if (!tool.enabled) {
      this.db.audit({ actor: 'user', action: 'MCP_TOOL_INVOKE_BLOCKED', target: `${serverId}/${toolName}`, decision: 'DENY', detail: 'tool not enabled' });
      return { ok: false, error: 'That MCP tool is not enabled. Enable it explicitly in Apps → MCP before use.' };
    }
    const decision = this.permissions.check('mcp.invoke', `${serverId}/${toolName}`);
    if (decision.decision === 'DENY') return { ok: false, error: decision.reason };
    const conn = this.connections.get(serverId);
    if (!conn) return { ok: false, error: 'Server is not connected.' };
    try {
      const res = await conn.client.callTool({ name: toolName, arguments: args }, undefined, { timeout: this.env.config.mcp.timeoutMs });
      this.db.audit({ actor: 'agent', action: 'MCP_TOOL_INVOKED', target: `${serverId}/${toolName}`, decision: 'ALLOW' });
      return {
        ok: true,
        output: res,
        evidence: [{ kind: 'tool_output' as const, title: `MCP ${serverId}/${toolName}`, body: { taskId, args, result: JSON.parse(JSON.stringify(res)) } }]
      };
    } catch (err) {
      const message = redact((err as Error).message);
      this.db.audit({ actor: 'agent', action: 'MCP_TOOL_FAILED', target: `${serverId}/${toolName}`, decision: 'ERROR', detail: message.slice(0, 300) });
      return { ok: false, error: message };
    }
  }

  setToolEnabled(serverId: string, toolName: string, enabled: boolean): void {
    this.db.setMcpToolEnabled(serverId, toolName, enabled);
    this.db.audit({ actor: 'user', action: enabled ? 'MCP_TOOL_ENABLED' : 'MCP_TOOL_DISABLED', target: `${serverId}/${toolName}`, decision: 'ALLOW' });
  }

  async disconnect(serverId: string, audit = true): Promise<void> {
    const conn = this.connections.get(serverId);
    if (conn) {
      try {
        await conn.client.close();
      } catch {
        /* ignore */
      }
      this.connections.delete(serverId);
    }
    if (audit) {
      this.db.setMcpStatus(serverId, 'DISCONNECTED', 'Disconnected by the owner.');
      this.db.audit({ actor: 'user', action: 'MCP_DISCONNECTED', target: serverId, decision: 'ALLOW' });
    }
  }

  async discover(): Promise<DiscoveryResult> {
    const cached = this.db.getSetting('mcp.discoveryCache');
    const cachedAt = this.db.getSetting('mcp.discoveryFetchedAt');
    try {
      const res = await fetch(this.env.config.mcp.registryUrl, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(this.env.config.search.fetchTimeoutMs) });
      if (!res.ok) throw new Error(`Registry returned HTTP ${res.status}`);
      const json = (await res.json()) as {
        servers?: Array<{
          server?: { name?: string; title?: string; description?: string; version?: string; packages?: unknown[]; remotes?: Array<{ type?: string; url?: string }> };
          _meta?: Record<string, { isLatest?: boolean; status?: string } | undefined>;
        }>;
      };
      const byName = new Map<string, DiscoveryResult['entries'][number]>();
      for (const entry of json.servers ?? []) {
        const server = entry.server ?? {};
        const name = String(server.name ?? '').trim();
        if (!name) continue;
        const official = entry._meta?.['io.modelcontextprotocol.registry/official'];
        if (official?.status && official.status !== 'active') continue;
        const remotes = Array.isArray(server.remotes) ? server.remotes : [];
        const packages = Array.isArray(server.packages) ? server.packages : [];
        const candidate = {
          name,
          title: String(server.title ?? '').slice(0, 200),
          description: String(server.description ?? '').slice(0, 300),
          publisher: name.split('/')[0] ?? 'unknown',
          version: String(server.version ?? ''),
          transport: remotes.length > 0 ? (remotes[0]?.type === 'sse' ? 'sse' : 'streamable-http') : packages.length > 0 ? 'stdio' : 'unknown',
          endpoint: remotes[0]?.url ?? null,
          latest: official?.isLatest === true
        };
        // The registry lists every published version; keep one row per server, preferring isLatest.
        const existing = byName.get(name);
        if (!existing || (candidate.latest && !existing.latest)) byName.set(name, candidate);
      }
      const entries = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
      const result: DiscoveryResult = { ok: true, source: this.env.config.mcp.registryUrl, fetchedAt: new Date().toISOString(), entries, cached: false };
      this.db.setSetting('mcp.discoveryCache', JSON.stringify(result));
      this.db.setSetting('mcp.discoveryFetchedAt', result.fetchedAt);
      return result;
    } catch (err) {
      const message = redact((err as Error).message);
      if (cached) {
        try {
          const parsed = JSON.parse(cached) as DiscoveryResult;
          return { ...parsed, cached: true, error: `Live registry unreachable (${message}); showing cached results from ${cachedAt ?? 'unknown'}.`, ok: true };
        } catch {
          /* fall through */
        }
      }
      return { ok: false, source: this.env.config.mcp.registryUrl, fetchedAt: new Date().toISOString(), entries: [], cached: false, error: message };
    }
  }
}
