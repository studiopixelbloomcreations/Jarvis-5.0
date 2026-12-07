import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { makeContext, type TestContext } from './helpers.js';

/**
 * Provider health checks are exercised against a local stub endpoint so the
 * *client* logic is verifiable without a paid key. The stub is a test double for
 * the remote provider, not a mock inside the product.
 */
type Stub = { server: http.Server; url: string; requests: Array<{ url: string; auth?: string; body?: string }> };

async function startStub(handler: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void): Promise<Stub> {
  const requests: Stub['requests'] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      requests.push({ url: req.url ?? '', auth: req.headers.authorization, body });
      handler(req, res, body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}`, requests };
}

const json = (res: http.ServerResponse, code: number, payload: unknown): void => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
};

let ctx: TestContext;
let stub: Stub | null = null;

beforeAll(() => {
  ctx = makeContext();
});

afterEach(async () => {
  ctx.services.models.resetBreakers();
  if (stub) {
    await new Promise<void>((resolve) => stub!.server.close(() => resolve()));
    stub = null;
  }
});

afterAll(() => {
  ctx.dispose();
});

function seedProfile(patch: { modelId: string; baseUrl?: string; endpointType?: 'NVIDIA_NIM' | 'GOOGLE_GEMINI_LIVE'; profileId?: string }): string {
  const profileId = patch.profileId ?? 'nim.reasoning';
  ctx.services.db.updateModelProfile(profileId, {
    modelId: patch.modelId,
    ...(patch.baseUrl ? { baseUrl: patch.baseUrl } : {})
  });
  ctx.services.vault.set('nvidia-nim-primary', 'NVIDIA NIM', 'nvapi-test-secret-value');
  return profileId;
}

describe('MODELS — provider health, credential handling and bounded calls', () => {
  it('reports CONFIGURATION_REQUIRED when the credential is absent, without touching the network (NIM-001)', async () => {
    // Every NIM profile now defaults to the configured main brain model, so the
    // first missing ingredient on a fresh install is the credential.
    const profileId = 'nim.fast';
    const result = await ctx.services.models.healthCheck(profileId);
    expect(result.health).toBe('CONFIGURATION_REQUIRED');
    expect(result.detail).toMatch(/credential|placeholder/i);
    expect(result.detail).not.toMatch(/nvapi-/);
  });

  it('still reports the placeholder when the profile model id is left unset (NIM-001)', async () => {
    ctx.services.db.updateModelProfile('nim.vision', { modelId: 'SET_VALIDATED_NIM_MODEL_ID' });
    ctx.services.vault.set('nvidia-nim-primary', 'NVIDIA NIM', 'nvapi-test-secret-value');
    const result = await ctx.services.models.healthCheck('nim.vision');
    expect(result.health).toBe('CONFIGURATION_REQUIRED');
    expect(result.detail).toMatch(/placeholder/i);
  });

  it('reports HEALTHY only when the exact model id is present in the account list (NIM-001/NIM-002)', async () => {
    stub = await startStub((_req, res) => json(res, 200, { data: [{ id: 'meta/llama-3.3-70b-instruct' }] }));
    const profileId = seedProfile({ modelId: 'meta/llama-3.3-70b-instruct', baseUrl: stub.url });
    const ok = await ctx.services.models.healthCheck(profileId);
    expect(ok.health).toBe('HEALTHY');
    expect(ok.detail).toContain('meta/llama-3.3-70b-instruct');
    expect(stub.requests[0]?.auth).toBe('Bearer nvapi-test-secret-value');
    expect(ctx.services.models.status().find((p) => p.providerId === profileId)?.health).toBe('HEALTHY');

    ctx.services.db.updateModelProfile(profileId, { modelId: 'vendor/model-that-is-not-in-the-account' });
    const degraded = await ctx.services.models.healthCheck(profileId);
    expect(degraded.health).toBe('DEGRADED');
    expect(degraded.detail).toMatch(/not in the account/i);
  });

  it('marks the profile UNAVAILABLE on a rejected key and never retries forever (NIM-003)', async () => {
    stub = await startStub((_req, res) => json(res, 401, { error: 'invalid key' }));
    const profileId = seedProfile({ modelId: 'meta/llama-3.3-70b-instruct', baseUrl: stub.url });
    const result = await ctx.services.models.healthCheck(profileId);
    expect(result.health).toBe('UNAVAILABLE');
    expect(result.detail).not.toContain('nvapi-test-secret-value');
  });

  it('health-checks the Live profile with a real handshake, never with the model catalogue (VOI-002/003)', async () => {
    // The shipped defect: the generic catalogue lists no Live models for this key, so a healthy
    // session was reported as broken. The catalogue must now be irrelevant to the verdict.
    stub = await startStub((_req, res) => json(res, 200, { models: [] }));
    ctx.services.vault.set('google-gemini-primary', 'Google', 'google-test-key');
    ctx.services.db.updateModelProfile('gemini.live', { modelId: 'gemini-3.8-live', baseUrl: stub.url });

    ctx.services.models.setLiveProbe(async () => ({ ok: true, state: 'HEALTHY', detail: 'Live session established.', latencyMs: 42 }));
    const ok = await ctx.services.models.healthCheck('gemini.live');
    expect(ok.health).toBe('HEALTHY');
    expect(ok.detail).toContain('Live session established');

    ctx.services.models.setLiveProbe(async () => ({ ok: false, state: 'AUTHENTICATION_FAILED', detail: 'API key not valid.', latencyMs: 12 }));
    const bad = await ctx.services.models.healthCheck('gemini.live');
    expect(bad.health).toBe('AUTHENTICATION_FAILED');
    expect(bad.detail).toContain('API key not valid');

    ctx.services.models.setLiveProbe(async () => ({ ok: false, state: 'QUOTA_LIMITED', detail: 'quota exceeded', latencyMs: 9 }));
    const quota = await ctx.services.models.healthCheck('gemini.live');
    expect(quota.health).toBe('QUOTA_LIMITED');

    // The voice name is a separate setting and is untouched by model health.
    expect(ctx.services.db.getSetting('voice.voiceName') ?? 'Charon').toBe('Charon');
  });

  it('never reports HEALTHY for an empty reasoning completion (EMPTY_COMPLETION)', async () => {
    stub = await startStub((_req, res) =>
      json(res, 200, {
        model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
        choices: [{ message: { content: null, reasoning_content: 'thinking...' }, finish_reason: 'length' }]
      })
    );
    ctx.services.vault.set('nvidia-nim-primary', 'NVIDIA', 'nvapi-test-secret-value');
    const profileId = seedProfile({ modelId: 'nvidia/nemotron-3.5-lightning-30b-a3b', baseUrl: stub.url });
    await expect(ctx.services.models.complete({ profileId, system: 's', messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject({
      blockerCode: 'EMPTY_COMPLETION'
    });
  });

  it('refuses a completion when the credential is missing, with the exact remediation', async () => {
    ctx.services.vault.remove('nvidia-nim-primary');
    const profileId = 'nim.fast';
    ctx.services.db.updateModelProfile(profileId, { modelId: 'meta/llama-3.3-70b-instruct' });
    await expect(ctx.services.models.complete({ profileId, system: 's', messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject({
      blockerCode: 'CREDENTIAL_MISSING'
    });
  });

  it('maps a rate limit to RATE_LIMITED and opens the breaker instead of fanning out (NIM-007)', async () => {
    stub = await startStub((_req, res) => json(res, 429, { error: 'quota' }));
    const profileId = seedProfile({ modelId: 'meta/llama-3.3-70b-instruct', baseUrl: stub.url });
    const call = () => ctx.services.models.complete({ profileId, system: 's', messages: [{ role: 'user', content: 'hi' }] });
    await expect(call()).rejects.toMatchObject({ blockerCode: 'RATE_LIMITED' });
    await expect(call()).rejects.toMatchObject({ blockerCode: 'RATE_LIMITED' });
    await expect(call()).rejects.toMatchObject({ blockerCode: 'RATE_LIMITED' });
    const before = stubble();
    await expect(call()).rejects.toMatchObject({ blockerCode: 'PROVIDER_UNREACHABLE' });
    expect(stubble()).toBe(before); // breaker short-circuits before any network call
  });

  it('returns the model id that actually served the request (NIM-005)', async () => {
    stub = await startStub((_req, res) => json(res, 200, { model: 'meta/llama-3.3-70b-instruct', choices: [{ message: { content: 'answer' } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }));
    const profileId = seedProfile({ modelId: 'meta/llama-3.3-70b-instruct', baseUrl: stub.url });
    const result = await ctx.services.models.complete({ profileId, system: 's', messages: [{ role: 'user', content: 'hi' }] });
    expect(result.text).toBe('answer');
    expect(result.modelId).toBe('meta/llama-3.3-70b-instruct');
    expect(result.provider).toBe('NVIDIA_NIM');
    expect(result.tokensOut).toBe(2);
  });

  it('keeps credentials out of the exposed status payload', () => {
    const payload = JSON.stringify(ctx.services.models.status());
    expect(payload).not.toContain('nvapi-test-secret-value');
    expect(payload).not.toContain('google-test-key');
  });
});

function stubble(): number {
  return stub ? stub.requests.length : 0;
}
