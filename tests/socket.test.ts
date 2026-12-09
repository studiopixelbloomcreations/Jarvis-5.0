import { describe, expect, it } from 'vitest';
import { EventSocket } from '../src/renderer/lib/ws';

/**
 * The socket must dispatch through its *current* handler. A stale closure here is what made a
 * knowledge event reset an active galaxy search filter in the running UI.
 */
describe('WS — replaceable frame handler', () => {
  it('routes frames to the latest handler after setHandler', () => {
    const seen: string[] = [];
    const socket = new EventSocket(
      (event) => seen.push(`first:${event.type}`),
      () => undefined
    );

    socket.handleFrame(JSON.stringify({ type: 'graph.updated', payload: { nodeCount: 1, edgeCount: 0 } }));
    socket.setHandler((event) => seen.push(`latest:${event.type}`));
    socket.handleFrame(JSON.stringify({ type: 'task.updated', payload: { taskId: 't1', status: 'RUNNING' } }));

    expect(seen).toEqual(['first:graph.updated', 'latest:task.updated']);
  });

  it('ignores malformed frames instead of throwing into the socket', () => {
    const seen: string[] = [];
    const socket = new EventSocket(
      (event) => seen.push(event.type),
      () => undefined
    );
    socket.handleFrame('{not json');
    socket.handleFrame('{"type":"memory.updated","payload":{}}');
    expect(seen).toEqual(['memory.updated']);
  });
});
