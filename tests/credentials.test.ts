import { describe, expect, it, afterAll } from 'vitest';
import request from 'supertest';
import { makeContext, authHeader } from './helpers.js';
import { normaliseCredentialId } from '../src/shared/contracts.js';

/**
 * Field report: storing the NVIDIA key from the Settings panel returned
 * 400 "Invalid credential payload" because the owner typed "Nvidia" and the id
 * schema demanded lowercase. These tests pin the fixed behaviour: any
 * recognisable id is accepted and mapped onto the canonical id that the model
 * profiles actually reference.
 */

const ctx = makeContext();
afterAll(() => ctx.dispose());

describe('CRED — the owner types what a human would type', () => {
  it('maps friendly names onto the canonical credential ids', () => {
    expect(normaliseCredentialId('Nvidia')).toBe('nvidia-nim-primary');
    expect(normaliseCredentialId('NVIDIA')).toBe('nvidia-nim-primary');
    expect(normaliseCredentialId('nvidia nim')).toBe('nvidia-nim-primary');
    expect(normaliseCredentialId('NVIDIA NIM')).toBe('nvidia-nim-primary');
    expect(normaliseCredentialId('Gemini')).toBe('google-gemini-primary');
    expect(normaliseCredentialId('google gemini')).toBe('google-gemini-primary');
    expect(normaliseCredentialId('Brave')).toBe('brave-search');
    expect(normaliseCredentialId('my own key')).toBe('my-own-key');
  });

  it('accepts "Nvidia" over HTTP and reports which profiles it now satisfies', async () => {
    const res = await request(ctx.app)
      .post('/api/credentials')
      .set(authHeader(ctx))
      .send({ id: 'Nvidia', label: 'NVIDIA NIM', value: 'nvapi-field-report-key' });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.id).toBe('nvidia-nim-primary');
    expect(res.body.mappedFrom).toBe('Nvidia');
    expect(res.body.affects).toContain('nim.reasoning');
    expect(res.body.detail).toMatch(/used by/);
    // The secret never travels back.
    expect(JSON.stringify(res.body)).not.toContain('nvapi-field-report-key');
  });

  it('stores the Gemini key under its canonical id too', async () => {
    const res = await request(ctx.app)
      .post('/api/credentials')
      .set(authHeader(ctx))
      .send({ id: 'Gemini', label: 'Google Gemini', value: 'AIza-field-report-key' });
    expect(res.status).toBe(200);
    expect(res.body.id).toBe('google-gemini-primary');
    expect(res.body.affects).toContain('gemini.live');
  });

  it('warns instead of silently storing an id no profile uses', async () => {
    const res = await request(ctx.app)
      .post('/api/credentials')
      .set(authHeader(ctx))
      .send({ id: 'Some Random Key', label: 'x', value: 'value-1234' });
    expect(res.status).toBe(200);
    expect(res.body.affects).toHaveLength(0);
    expect(res.body.detail).toMatch(/no model profile references/i);
  });

  it('explains a genuinely bad payload field by field', async () => {
    const res = await request(ctx.app)
      .post('/api/credentials')
      .set(authHeader(ctx))
      .send({ id: '', label: '', value: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
    expect(Array.isArray(res.body.issues)).toBe(true);
    expect(res.body.issues.length).toBeGreaterThan(0);
    expect(res.body.hint).toBeTruthy();
  });
});

describe('BRAIN API — the model id can be set from the UI, not only from .env', () => {
  it('sets the main brain model and moves every NIM profile with it', async () => {
    const before = await request(ctx.app).get('/api/orchestration').set(authHeader(ctx));
    expect(before.status).toBe(200);

    const res = await request(ctx.app)
      .post('/api/orchestration/brain')
      .set(authHeader(ctx))
      .send({ modelId: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning' });
    expect(res.status).toBe(200);
    expect(res.body.mainModel).toBe('nvidia/nemotron-3-nano-omni-30b-a3b-reasoning');
    expect(res.body.updatedProfiles.length).toBeGreaterThan(0);

    const profiles = (await request(ctx.app).get('/api/models').set(authHeader(ctx))).body.raw as Array<{ profileId: string; endpointType: string; modelId: string }>;
    for (const p of profiles.filter((x) => x.endpointType === 'NVIDIA_NIM')) {
      expect(p.modelId).toBe('nvidia/nemotron-3-nano-omni-30b-a3b-reasoning');
    }
  });

  it('rejects a placeholder or empty model id', async () => {
    for (const modelId of ['', '   ', 'SET_VALIDATED_NIM_MODEL_ID']) {
      const res = await request(ctx.app).post('/api/orchestration/brain').set(authHeader(ctx)).send({ modelId });
      expect(res.status).toBe(400);
    }
  });

  it('sets the Gemini Live model and the voice name separately', async () => {
    const res = await request(ctx.app)
      .post('/api/orchestration/voice')
      .set(authHeader(ctx))
      .send({ liveModelId: 'gemini-4-live', voiceName: 'Charon' });
    expect(res.status).toBe(200);
    expect(res.body.config.liveModelId).toBe('gemini-4-live');
    expect(res.body.config.voiceName).toBe('Charon');
    expect(res.body.voice.liveModelId).toBe('gemini-4-live');
  });
});

describe('CONFIG — a stale .env sentinel must not freeze the app', () => {
  it('treats SET_VALIDATED_… in .env as unset and applies the shipped default', async () => {
    const { resolveEnvironment } = await import('../src/server/core/config.js');
    const previous = process.env.JARVIS_NIM_MAIN_MODEL;
    process.env.JARVIS_NIM_MAIN_MODEL = 'SET_VALIDATED_NIM_MODEL_ID';
    try {
      const result = resolveEnvironment({ skipFile: true });
      const diag = result.diagnostics.find((d) => d.key === 'JARVIS_NIM_MAIN_MODEL');
      expect(diag?.status).toBe('DEFAULTED');
      expect(diag?.detail).toMatch(/ignored the placeholder/);
      expect(result.values.JARVIS_NIM_MAIN_MODEL).toBe('nvidia/nemotron-3-nano-omni-30b-a3b-reasoning');
    } finally {
      if (previous === undefined) delete process.env.JARVIS_NIM_MAIN_MODEL;
      else process.env.JARVIS_NIM_MAIN_MODEL = previous;
    }
  });
});
