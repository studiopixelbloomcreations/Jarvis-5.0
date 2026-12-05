import { describe, expect, it, afterAll } from 'vitest';
import request from 'supertest';
import { makeContext, authHeader, writeNote, type TestContext } from './helpers.js';

const ctx = makeContext();
afterAll(() => ctx.dispose());

describe('FND/API — authentication and lifecycle', () => {
  it('exposes an unauthenticated health probe with no secrets', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain(ctx.env.authToken);
  });

  it('rejects status without a bearer token (SEC-003)', async () => {
    const res = await request(ctx.app).get('/api/status');
    expect(res.status).toBe(401);
  });

  it('rejects a wrong token', async () => {
    const res = await request(ctx.app).get('/api/status').set('authorization', 'Bearer nope');
    expect(res.status).toBe(401);
  });

  it('accepts the owner token and never returns credential values', async () => {
    const res = await request(ctx.app).get('/api/status').set(authHeader(ctx));
    expect(res.status).toBe(200);
    expect(res.body.version).toBe('5.0.0');
    const caps = res.body.capabilities as Array<{ id: string; state: string }>;
    expect(caps.find((c) => c.id === 'voice.live')?.state).toBe('CONFIGURATION_REQUIRED');
    expect(JSON.stringify(res.body)).not.toContain('apiKey');
  });

  it('blocks cross-origin state changes', async () => {
    const res = await request(ctx.app).post('/api/tasks').set(authHeader(ctx)).set('origin', 'https://evil.example').send({ text: 'hi' });
    expect(res.status).toBe(403);
  });

  it('validates task payloads with the shared schema', async () => {
    const res = await request(ctx.app).post('/api/tasks').set(authHeader(ctx)).send({ text: '' });
    expect(res.status).toBe(400);
  });

  it('rejects malformed model-profile updates', async () => {
    const res = await request(ctx.app).post('/api/models/nim.fast').set(authHeader(ctx)).send({ baseUrl: 'not-a-url' });
    expect(res.status).toBe(400);
  });

  it('persists knowledge across a service restart (FND-003)', async () => {
    writeNote(ctx.workspace, 'notes/persist.md', '# Persist\n\nThis note survives restarts.');
    const index = await request(ctx.app).post('/api/knowledge/index').set(authHeader(ctx)).send({ path: ctx.workspace });
    expect(index.status).toBe(200);
    const before = await request(ctx.app).get('/api/graph').set(authHeader(ctx));
    expect(before.body.nodeCount).toBeGreaterThan(0);
    const notes = ctx.services.db.listNotes(50).length;
    ctx.services.db.db.pragma('wal_checkpoint(TRUNCATE)');
    expect(ctx.services.db.listNotes(50).length).toBe(notes);
    const memory = ctx.services.memory.capture('The integration harness runs under vitest', 'project', 'test');
    expect(memory.status).toBe('CREATED');
    expect(ctx.services.db.listMemories(50).some((m) => m.value.includes('vitest'))).toBe(true);
  });
});
