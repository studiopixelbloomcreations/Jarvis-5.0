import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeContext, type TestContext } from './helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));

let ctx: TestContext;
beforeAll(() => {
  ctx = makeContext();
});
afterAll(async () => {
  ctx?.services.mcp.disconnect('mcp_jarvis-test-echo').catch(() => undefined);
  ctx?.dispose();
});

describe('MCP — real protocol client behaviour', () => {
  it('registers as REVIEW_REQUIRED, never as connected (MCP-001)', () => {
    const { id } = ctx.services.mcp.register({
      name: 'jarvis-test-echo',
      transport: 'stdio',
      command: process.execPath,
      args: [path.join(here, 'fixtures/echo-mcp-server.mjs')],
      publisher: 'test-fixture'
    });
    expect(id).toBe('mcp_jarvis-test-echo');
    const server = ctx.services.mcp.list().find((s) => s.id === id);
    expect(server?.status).toBe('REVIEW_REQUIRED');
    expect(server?.tools).toEqual([]);
  });

  it('connects over stdio, initialises and enumerates tools', async () => {
    const result = await ctx.services.mcp.connect('mcp_jarvis-test-echo');
    expect(result.ok).toBe(true);
    const server = ctx.services.mcp.list().find((s) => s.id === 'mcp_jarvis-test-echo');
    expect(server?.status).toBe('CONNECTED');
    expect(server?.tools.map((t) => t.name)).toContain('echo');
    expect(server?.tools.every((t) => !t.enabled)).toBe(true); // disabled until explicitly enabled
  });

  it('refuses to invoke a tool that the owner has not enabled (MCP-003)', async () => {
    const result = await ctx.services.mcp.invoke('mcp_jarvis-test-echo', 'echo', { text: 'hello' }, 'task-test');
    expect(result.ok).toBe(false);
    expect(String(result.error)).toMatch(/not enabled/i);
  });

  it('invokes the tool after a scoped grant (MCP-004)', async () => {
    ctx.services.mcp.setToolEnabled('mcp_jarvis-test-echo', 'echo', true);
    ctx.services.permissions.grant('mcp.invoke', 'mcp_jarvis-test-echo/echo', 'ALLOW');
    const result = await ctx.services.mcp.invoke('mcp_jarvis-test-echo', 'echo', { text: 'hello' }, 'task-test');
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result.output)).toContain('echo:hello');
  });

  it('reports health and then degrades after revocation (MCP-005/006)', async () => {
    const health = await ctx.services.mcp.healthCheck('mcp_jarvis-test-echo');
    expect(health.ok).toBe(true);
    expect(ctx.services.mcp.list().find((s) => s.id === 'mcp_jarvis-test-echo')?.status).toBe('HEALTHY');
    await ctx.services.mcp.disconnect('mcp_jarvis-test-echo');
    expect(ctx.services.mcp.list().find((s) => s.id === 'mcp_jarvis-test-echo')?.status).toBe('DISCONNECTED');
    const afterDisconnect = await ctx.services.mcp.healthCheck('mcp_jarvis-test-echo');
    expect(afterDisconnect.ok).toBe(false);
  });

  it('survives a registry discovery failure without inventing entries', async () => {
    const result = await ctx.services.mcp.discover();
    if (!result.ok) {
      expect(result.entries).toEqual([]);
      expect(result.error).toBeTruthy();
    } else {
      expect(Array.isArray(result.entries)).toBe(true);
    }
  });
});
