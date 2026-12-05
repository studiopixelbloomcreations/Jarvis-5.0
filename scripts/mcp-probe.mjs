#!/usr/bin/env node
// Connect to a registered MCP server, initialise, and print the tools it exposes.
// Read-only probe: it never enables or invokes a tool.
import { loadEnv } from '../dist/server/src/server/core/env.js';
import { createServices } from '../dist/server/src/server/core/services.js';

const serverId = process.argv[2];
const env = loadEnv();
const services = createServices(env);
try {
  const servers = services.db.listMcpServers();
  if (!servers.length) {
    console.log('No MCP servers registered. Add one in the app under Apps → MCP.');
    process.exit(0);
  }
  const target = serverId ?? servers[0].id;
  const health = await services.mcp.health(target);
  const tools = services.db.listMcpTools(target).map((t) => ({ name: t.toolName, enabled: t.enabled }));
  console.log(JSON.stringify({ server: target, health, tools }, null, 2));
} finally {
  services.db.close();
}
