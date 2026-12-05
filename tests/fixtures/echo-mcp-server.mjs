#!/usr/bin/env node
/**
 * Minimal real MCP server over stdio, used by the MCP integration test.
 * Implements the protocol through the official SDK server package.
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const server = new Server({ name: 'jarvis-test-echo', version: '1.0.0' }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'echo',
      description: 'Echo back the provided text. Untrusted test tool.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
    }
  ]
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name !== 'echo') throw new Error(`Unknown tool: ${request.params.name}`);
  const text = String(request.params.arguments?.text ?? '');
  return { content: [{ type: 'text', text: `echo:${text}` }] };
});

await server.connect(new StdioServerTransport());
