import type { Db } from './db.js';
import type { CredentialVault } from './vault.js';
import { logger, redact } from './logging.js';
import type { ProviderStatus } from '../../shared/contracts.js';

export interface Profile {
  profileId: string;
  displayName: string;
  endpointType: string;
  modelId: string;
  baseUrl: string | null;
  credentialRef: string;
  capabilities: Record<string, boolean>;
  maxConcurrency: number;
  timeoutMs: number;
  enabled: boolean;
  health: string;
  lastCheckedAt: string | null;
}

export interface TextCallOptions {
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  maxTokens?: number;
  temperature?: number;
  json?: boolean;
  profileId: string;
  /**
   * Provider-level reasoning control (NVIDIA NIM `reasoning_effort`). Omitted
   * when the configured value is empty so the provider default applies.
   */
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high' | '';
  /** Set when the failure should not be retried automatically. */
  noRetry?: boolean;
}

export interface ToolCall {
  id: string;
  name: string;
  /** Raw JSON argument string exactly as the provider returned it. */
  arguments: string;
}

export interface ToolCallResult extends TextCallResult {
  toolCalls: ToolCall[];
}

export interface ModelListResult {
  ok: boolean;
  ids: string[];
  detail: string;
  checkedAt: string;
}

export interface TextCallResult {
  text: string;
  /** Model id reported by the provider in the response body (never assumed). */
  modelId: string;
  /** Model id that was requested. Differs from modelId if the provider ignored it. */
  requestedModelId: string;
  provider: 'NVIDIA_NIM' | 'GOOGLE_GEMINI_LIVE';
  latencyMs: number;
  tokensIn?: number;
  tokensOut?: number;
  /** Tokens the provider spent on hidden reasoning before producing `text`, when reported. */
  reasoningChars?: number;
  finishReason?: string;
}

export class ProviderUnavailableError extends Error {
  constructor(
    message: string,
    readonly blockerCode:
      | 'CREDENTIAL_MISSING'
      | 'PROVIDER_UNREACHABLE'
      | 'RATE_LIMITED'
      | 'DEPENDENCY_MISSING'
      | 'AUTHENTICATION_FAILED'
      | 'MODEL_UNAVAILABLE'
      | 'EMPTY_COMPLETION'
      | 'TRUNCATED_COMPLETION',
    readonly requiredAction?: string
  ) {
    super(message);
  }
}

const PLACEHOLDER = /^SET_/;
const LIVE_PROFILE_ID = 'gemini.live';

/** Simple per-profile concurrency guard plus a small circuit breaker. */
class Limiter {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  constructor(private readonly max: number) {}
  async acquire(): Promise<void> {
    if (this.active < this.max) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
    this.active += 1;
  }
  release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) next();
  }
}

const breakers = new Map<string, { failures: number; openedAt: number }>();

/**
 * Provider gateway. All model traffic for the whole application passes through
 * here; the renderer never sees a credential or a provider URL.
 */
export class ModelGateway {
  private readonly limiters = new Map<string, Limiter>();

  constructor(
    private readonly db: Db,
    private readonly vault: CredentialVault
  ) {}

  /** Clears every circuit breaker (owner action, also used by the test suite). */
  resetBreakers(): void {
    breakers.clear();
  }

  profiles(): Profile[] {
    return this.db.listModelProfiles().map((p) => ({ ...p, endpointType: p.endpointType }));
  }

  profile(profileId: string): Profile {
    const p = this.db.getModelProfile(profileId);
    if (!p) throw new ProviderUnavailableError(`Unknown model profile: ${profileId}`, 'DEPENDENCY_MISSING', 'Create the profile in Settings → Models.');
    return p as Profile;
  }

  private limiter(profileId: string, max: number): Limiter {
    const existing = this.limiters.get(profileId);
    if (existing) return existing;
    const created = new Limiter(max);
    this.limiters.set(profileId, created);
    return created;
  }

  credentialMissingReason(profile: Profile): string | null {
    if (PLACEHOLDER.test(profile.modelId)) return `Profile "${profile.profileId}" still has the placeholder model id (${profile.modelId}). Set the exact provider model id.`;
    if (!this.vault.has(profile.credentialRef)) return `Credential "${profile.credentialRef}" is not in the vault.`;
    return null;
  }

  status(): ProviderStatus[] {
    return this.profiles().map((p) => {
      const missing = this.credentialMissingReason(p);
      return {
        providerId: p.profileId,
        displayName: p.displayName,
        endpointType: p.endpointType as ProviderStatus['endpointType'],
        modelId: p.modelId,
        baseUrl: p.baseUrl ?? undefined,
        credentialRef: p.credentialRef,
        credentialPresent: this.vault.has(p.credentialRef),
        enabled: p.enabled,
        health: (missing ? 'CONFIGURATION_REQUIRED' : (p.health as ProviderStatus['health'])) ?? 'UNKNOWN',
        capabilities: p.capabilities,
        lastCheckedAt: p.lastCheckedAt ?? undefined,
        detail: missing ?? undefined
      };
    });
  }

  /** Metadata-only health check: reads the provider's model list, which is not billed. */
  /**
   * Gemini Live cannot be health-checked with a model catalogue: Live models are absent from
   * `/v1beta/models`. The voice service installs a real handshake probe here, and it becomes the
   * authoritative check for the Live profile.
   */
  private liveProbe: (() => Promise<{ ok: boolean; state: string; detail: string; latencyMs: number }>) | null = null;

  setLiveProbe(fn: () => Promise<{ ok: boolean; state: string; detail: string; latencyMs: number }>): void {
    this.liveProbe = fn;
  }

  async healthCheck(profileId: string): Promise<{ health: ProviderStatus['health']; detail: string; checkedAt: string }> {
    const profile = this.profile(profileId);
    const checkedAt = new Date().toISOString();
    const missing = this.credentialMissingReason(profile);
    if (missing) {
      this.db.setModelHealth(profileId, 'CONFIGURATION_REQUIRED');
      return { health: 'CONFIGURATION_REQUIRED', detail: missing, checkedAt };
    }
    const key = this.vault.resolve(profile.credentialRef)!;
    if (profileId === LIVE_PROFILE_ID && this.liveProbe) {
      const probe = await this.liveProbe();
      const health = (probe.state === 'HEALTHY' ? 'HEALTHY' : probe.state) as ProviderStatus['health'];
      this.db.setModelHealth(profileId, health);
      return { health, detail: probe.detail, checkedAt };
    }
    try {
      if (profile.endpointType === 'NVIDIA_NIM') {
        const res = await fetch(`${profile.baseUrl ?? 'https://integrate.api.nvidia.com/v1'}/models`, {
          headers: { authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(15000)
        });
        if (res.status === 401 || res.status === 403) {
          this.db.setModelHealth(profileId, 'UNAVAILABLE');
          return { health: 'UNAVAILABLE', detail: `Provider rejected the credential (HTTP ${res.status}).`, checkedAt };
        }
        if (!res.ok) {
          this.db.setModelHealth(profileId, 'DEGRADED');
          return { health: 'DEGRADED', detail: `Model list returned HTTP ${res.status}.`, checkedAt };
        }
        const json = (await res.json()) as { data?: Array<{ id: string }> };
        const ids = (json.data ?? []).map((m) => m.id);
        const listed = ids.includes(profile.modelId);
        this.db.setModelHealth(profileId, listed ? 'HEALTHY' : 'DEGRADED');
        return {
          health: listed ? 'HEALTHY' : 'DEGRADED',
          detail: listed
            ? `Endpoint reachable; model id "${profile.modelId}" is present in the account's model list.`
            : `Endpoint reachable, but "${profile.modelId}" is not in the account's list of ${ids.length} models. Catalogue presence is not the same as programmatic access.`,
          checkedAt
        };
      }
      const res = await fetch(`${profile.baseUrl ?? 'https://generativelanguage.googleapis.com'}/v1beta/models?key=${encodeURIComponent(key)}`, {
        signal: AbortSignal.timeout(15000)
      });
      if (!res.ok) {
        this.db.setModelHealth(profileId, res.status === 401 || res.status === 403 ? 'UNAVAILABLE' : 'DEGRADED');
        return { health: res.status === 401 || res.status === 403 ? 'UNAVAILABLE' : 'DEGRADED', detail: `Google model list returned HTTP ${res.status}.`, checkedAt };
      }
      const json = (await res.json()) as { models?: Array<{ name: string; supportedGenerationMethods?: string[] }> };
      const names = (json.models ?? []).map((m) => m.name.replace(/^models\//, ''));
      const wanted = profile.modelId.replace(/^models\//, '');
      const listed = names.includes(wanted);
      this.db.setModelHealth(profileId, listed ? 'HEALTHY' : 'DEGRADED');
      return {
        health: listed ? 'HEALTHY' : 'DEGRADED',
        detail: listed
          ? `Google endpoint reachable; "${wanted}" is available to this API key.`
          : `Endpoint reachable, but "${wanted}" is not available to this key (${names.length} models returned). Verify the exact Live model id.`,
        checkedAt
      };
    } catch (err) {
      this.db.setModelHealth(profileId, 'UNAVAILABLE');
      return { health: 'UNAVAILABLE', detail: redact((err as Error).message), checkedAt };
    }
  }

  /** Lightweight text completion used by specialist worker agents. */
  async complete(options: TextCallOptions): Promise<TextCallResult> {
    const profile = this.profile(options.profileId);
    if (!profile.enabled) throw new ProviderUnavailableError(`Profile ${profile.profileId} is disabled.`, 'DEPENDENCY_MISSING', 'Enable the profile in Settings.');
    const missing = this.credentialMissingReason(profile);
    if (missing) throw new ProviderUnavailableError(missing, 'CREDENTIAL_MISSING', 'Add the credential and the exact model id in Settings → Models & Credentials.');

    const breaker = breakers.get(profile.profileId);
    if (breaker && breaker.failures >= 3 && Date.now() - breaker.openedAt < 30_000) {
      throw new ProviderUnavailableError(`Circuit breaker open for ${profile.profileId} after repeated failures.`, 'PROVIDER_UNREACHABLE', 'Wait 30 seconds or check provider status.');
    }

    const limiter = this.limiter(profile.profileId, profile.maxConcurrency);
    await limiter.acquire();
    const started = Date.now();
    try {
      const key = this.vault.resolve(profile.credentialRef)!;
      if (profile.endpointType === 'NVIDIA_NIM') {
        const res = await fetch(`${profile.baseUrl ?? 'https://integrate.api.nvidia.com/v1'}/chat/completions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: profile.modelId,
            messages: [{ role: 'system', content: options.system }, ...options.messages],
            max_tokens: options.maxTokens ?? 900,
            temperature: options.temperature ?? 0.3,
            ...(options.reasoningEffort ? { reasoning_effort: options.reasoningEffort } : {}),
            ...(options.json ? { response_format: { type: 'json_object' } } : {})
          }),
          signal: AbortSignal.timeout(profile.timeoutMs)
        });
        if (res.status === 429) {
          this.recordFailure(profile.profileId);
          throw new ProviderUnavailableError('Provider rate limit reached.', 'RATE_LIMITED', 'Reduce concurrency or wait for the quota window.');
        }
        if (res.status === 401 || res.status === 403) {
          this.recordFailure(profile.profileId);
          throw new ProviderUnavailableError(`NIM rejected the credential (HTTP ${res.status}).`, 'AUTHENTICATION_FAILED', 'Replace the NVIDIA credential in Settings → Models.');
        }
        if (res.status === 404) {
          this.recordFailure(profile.profileId);
          throw new ProviderUnavailableError(`NIM does not offer "${profile.modelId}" (HTTP 404).`, 'MODEL_UNAVAILABLE', 'Set an exact model id from the provider catalogue.');
        }
        if (!res.ok) {
          this.recordFailure(profile.profileId);
          const bodyText = redact(await res.text()).slice(0, 400);
          throw new ProviderUnavailableError(`NIM returned HTTP ${res.status}: ${bodyText}`, 'PROVIDER_UNREACHABLE');
        }
        const json = (await res.json()) as {
          model?: string;
          choices?: Array<{ message?: { content?: string | null; reasoning_content?: string | null }; finish_reason?: string }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        const choice = json.choices?.[0];
        const text = choice?.message?.content ?? '';
        const reasoning = choice?.message?.reasoning_content ?? '';
        const finishReason = choice?.finish_reason;
        /**
         * A reasoning model can spend its whole budget on hidden reasoning and return
         * `content: null` with `finish_reason: "length"`. Returning "" here made an empty
         * analysis look like a successful one; it is a hard failure with an actionable cause.
         */
        if (text.trim().length === 0) {
          this.recordFailure(profile.profileId);
          throw new ProviderUnavailableError(
            `EMPTY_COMPLETION from ${profile.modelId}: finish_reason=${finishReason ?? 'unknown'}, ` +
              `${reasoning.length} chars of reasoning were produced but no answer text.`,
            'EMPTY_COMPLETION',
            `This model reasons before answering. Raise max_tokens (currently ${options.maxTokens ?? 900}) or lower the reasoning effort for this profile.`
          );
        }
        if (finishReason === 'length' && options.json) {
          /**
           * Truncated JSON is unusable: the object is incomplete. Reporting it as a truncation lets
           * the caller retry with a bigger budget instead of failing the whole task.
           */
          this.recordSuccess(profile.profileId);
          throw new ProviderUnavailableError(
            `TRUNCATED_COMPLETION from ${profile.modelId}: finish_reason=length after ${text.length} chars of JSON.`,
            'TRUNCATED_COMPLETION',
            `Raise max_tokens (currently ${options.maxTokens ?? 900}) for this call.`
          );
        }
        this.recordSuccess(profile.profileId);
        return {
          text,
          modelId: json.model ?? profile.modelId,
          requestedModelId: profile.modelId,
          provider: 'NVIDIA_NIM',
          latencyMs: Date.now() - started,
          tokensIn: json.usage?.prompt_tokens,
          tokensOut: json.usage?.completion_tokens,
          reasoningChars: reasoning.length,
          finishReason
        };
      }
      const res = await fetch(`${profile.baseUrl ?? 'https://generativelanguage.googleapis.com'}/v1beta/models/${encodeURIComponent(profile.modelId.replace(/^models\//, ''))}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: options.system }] },
          contents: options.messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          generationConfig: {
            temperature: options.temperature ?? 0.3,
            maxOutputTokens: options.maxTokens ?? 900,
            ...(options.json ? { responseMimeType: 'application/json' } : {})
          }
        }),
        signal: AbortSignal.timeout(profile.timeoutMs)
      });
      if (!res.ok) {
        this.recordFailure(profile.profileId);
        throw new ProviderUnavailableError(`Gemini returned HTTP ${res.status}: ${redact(await res.text()).slice(0, 300)}`, res.status === 429 ? 'RATE_LIMITED' : 'PROVIDER_UNREACHABLE');
      }
      const json = (await res.json()) as {
        modelVersion?: string;
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      };
      this.recordSuccess(profile.profileId);
      return {
        text: (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join(''),
        modelId: json.modelVersion ?? profile.modelId,
        requestedModelId: profile.modelId,
        provider: 'GOOGLE_GEMINI_LIVE',
        latencyMs: Date.now() - started,
        tokensIn: json.usageMetadata?.promptTokenCount,
        tokensOut: json.usageMetadata?.candidatesTokenCount
      };
    } catch (err) {
      if (err instanceof ProviderUnavailableError) throw err;
      this.recordFailure(profile.profileId);
      logger.warn('model call failed', { profileId: profile.profileId, error: redact((err as Error).message) });
      throw new ProviderUnavailableError(redact((err as Error).message), 'PROVIDER_UNREACHABLE');
    } finally {
      limiter.release();
    }
  }

  /* --------------------------- discovery ----------------------------- */

  /**
   * Reads the provider's model catalogue with the stored credential. This is
   * metadata only (not billed) and is the only way the system learns which model
   * ids the account may actually use. Never inferred, never guessed.
   */
  async listModels(profileId: string): Promise<ModelListResult> {
    const checkedAt = new Date().toISOString();
    const profile = this.profile(profileId);
    const missing = this.credentialMissingReason(profile);
    if (missing) return { ok: false, ids: [], detail: missing, checkedAt };
    const key = this.vault.resolve(profile.credentialRef);
    if (!key) return { ok: false, ids: [], detail: `Credential "${profile.credentialRef}" is not in the vault.`, checkedAt };
    try {
      if (profile.endpointType === 'NVIDIA_NIM') {
        const res = await fetch(`${profile.baseUrl ?? 'https://integrate.api.nvidia.com/v1'}/models`, {
          headers: { authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(15000)
        });
        if (!res.ok) return { ok: false, ids: [], detail: `Model catalogue returned HTTP ${res.status}.`, checkedAt };
        const json = (await res.json()) as { data?: Array<{ id: string }> };
        const ids = (json.data ?? []).map((m) => m.id).filter(Boolean);
        return { ok: true, ids, detail: `${ids.length} models visible to this credential.`, checkedAt };
      }
      const res = await fetch(`${profile.baseUrl ?? 'https://generativelanguage.googleapis.com'}/v1beta/models?key=${encodeURIComponent(key)}`, {
        signal: AbortSignal.timeout(15000)
      });
      if (!res.ok) return { ok: false, ids: [], detail: `Google model catalogue returned HTTP ${res.status}.`, checkedAt };
      const json = (await res.json()) as { models?: Array<{ name: string }> };
      const ids = (json.models ?? []).map((m) => m.name.replace(/^models\//, '')).filter(Boolean);
      return { ok: true, ids, detail: `${ids.length} models visible to this key.`, checkedAt };
    } catch (err) {
      return { ok: false, ids: [], detail: redact((err as Error).message), checkedAt };
    }
  }

  /* ---------------------------- streaming ---------------------------- */

  /** Server-sent-events streaming completion. Deltas are surfaced as they arrive. */
  async completeStream(
    options: TextCallOptions,
    onDelta: (delta: string) => void
  ): Promise<TextCallResult> {
    const profile = this.profile(options.profileId);
    const missing = this.credentialMissingReason(profile);
    if (missing) throw new ProviderUnavailableError(missing, 'CREDENTIAL_MISSING', 'Add the credential and the exact model id in Settings → Models & Credentials.');
    if (profile.endpointType !== 'NVIDIA_NIM') {
      throw new ProviderUnavailableError('Streaming is implemented for the NVIDIA NIM endpoint only.', 'DEPENDENCY_MISSING');
    }
    const key = this.vault.resolve(profile.credentialRef)!;
    const limiter = this.limiter(profile.profileId, profile.maxConcurrency);
    await limiter.acquire();
    const started = Date.now();
    let text = '';
    let modelId = profile.modelId;
    try {
      const res = await fetch(`${profile.baseUrl ?? 'https://integrate.api.nvidia.com/v1'}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify({
          model: profile.modelId,
          stream: true,
          messages: [{ role: 'system', content: options.system }, ...options.messages],
          max_tokens: options.maxTokens ?? 900,
          temperature: options.temperature ?? 0.3,
          ...(options.reasoningEffort ? { reasoning_effort: options.reasoningEffort } : {})
        }),
        signal: AbortSignal.timeout(profile.timeoutMs)
      });
      if (!res.ok || !res.body) {
        this.recordFailure(profile.profileId);
        throw new ProviderUnavailableError(`NIM stream returned HTTP ${res.status}: ${redact(await res.text()).slice(0, 300)}`, res.status === 429 ? 'RATE_LIMITED' : 'PROVIDER_UNREACHABLE');
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const chunk = JSON.parse(payload) as {
              model?: string;
              choices?: Array<{ delta?: { content?: string } }>;
            };
            if (chunk.model) modelId = chunk.model;
            const delta = chunk.choices?.[0]?.delta?.content ?? '';
            if (delta) {
              text += delta;
              onDelta(delta);
            }
          } catch {
            /* a malformed chunk is skipped, not invented into content */
          }
        }
      }
      this.recordSuccess(profile.profileId);
      return { text, modelId, requestedModelId: profile.modelId, provider: 'NVIDIA_NIM', latencyMs: Date.now() - started };
    } catch (err) {
      if (!(err instanceof ProviderUnavailableError)) {
        this.recordFailure(profile.profileId);
        throw new ProviderUnavailableError(redact((err as Error).message), 'PROVIDER_UNREACHABLE');
      }
      throw err;
    } finally {
      limiter.release();
    }
  }

  /* --------------------------- tool calling -------------------------- */

  /**
   * One completion with tool declarations. The orchestrator owns tool execution:
   * this method only reports what the provider asked for.
   */
  async completeWithTools(
    options: TextCallOptions,
    tools: Array<{ name: string; description: string; parameters: Record<string, unknown> }>
  ): Promise<ToolCallResult> {
    const profile = this.profile(options.profileId);
    const missing = this.credentialMissingReason(profile);
    if (missing) throw new ProviderUnavailableError(missing, 'CREDENTIAL_MISSING', 'Add the credential and the exact model id in Settings → Models & Credentials.');
    if (profile.endpointType !== 'NVIDIA_NIM') {
      throw new ProviderUnavailableError('Tool calling is implemented for the NVIDIA NIM endpoint only.', 'DEPENDENCY_MISSING');
    }
    const key = this.vault.resolve(profile.credentialRef)!;
    const limiter = this.limiter(profile.profileId, profile.maxConcurrency);
    await limiter.acquire();
    const started = Date.now();
    try {
      const res = await fetch(`${profile.baseUrl ?? 'https://integrate.api.nvidia.com/v1'}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: profile.modelId,
          messages: [{ role: 'system', content: options.system }, ...options.messages],
          max_tokens: options.maxTokens ?? 900,
          temperature: options.temperature ?? 0.2,
          ...(options.reasoningEffort ? { reasoning_effort: options.reasoningEffort } : {}),
          tools: tools.map((t) => ({
            type: 'function',
            function: { name: t.name, description: t.description, parameters: t.parameters }
          })),
          tool_choice: 'auto'
        }),
        signal: AbortSignal.timeout(profile.timeoutMs)
      });
      if (!res.ok) {
        this.recordFailure(profile.profileId);
        throw new ProviderUnavailableError(`NIM tool call returned HTTP ${res.status}: ${redact(await res.text()).slice(0, 300)}`, res.status === 429 ? 'RATE_LIMITED' : 'PROVIDER_UNREACHABLE');
      }
      const json = (await res.json()) as {
        model?: string;
        choices?: Array<{
          message?: {
            content?: string;
            tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
          };
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      this.recordSuccess(profile.profileId);
      const message = json.choices?.[0]?.message;
      return {
        text: message?.content ?? '',
        modelId: json.model ?? profile.modelId,
        requestedModelId: profile.modelId,
        provider: 'NVIDIA_NIM',
        latencyMs: Date.now() - started,
        tokensIn: json.usage?.prompt_tokens,
        tokensOut: json.usage?.completion_tokens,
        toolCalls: (message?.tool_calls ?? []).map((c, i) => ({
          id: c.id ?? `call_${i}`,
          name: c.function?.name ?? '',
          arguments: c.function?.arguments ?? '{}'
        }))
      };
    } catch (err) {
      if (!(err instanceof ProviderUnavailableError)) {
        this.recordFailure(profile.profileId);
        throw new ProviderUnavailableError(redact((err as Error).message), 'PROVIDER_UNREACHABLE');
      }
      throw err;
    } finally {
      limiter.release();
    }
  }

  private recordFailure(profileId: string): void {
    const b = breakers.get(profileId) ?? { failures: 0, openedAt: 0 };
    breakers.set(profileId, { failures: b.failures + 1, openedAt: Date.now() });
  }

  private recordSuccess(profileId: string): void {
    breakers.delete(profileId);
  }
}
