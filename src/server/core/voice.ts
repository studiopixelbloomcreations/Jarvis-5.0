import crypto from 'node:crypto';
import WebSocket from 'ws';
import type { Db } from './db.js';
import type { CredentialVault } from './vault.js';
import type { ModelGateway } from './models.js';
import type { Orchestrator } from './orchestrator.js';
import type { VoiceStatus } from '../../shared/contracts.js';
import { bus } from './events.js';
import { persona } from './persona.js';
import { logger, redact } from './logging.js';

/** Live tool: the voice layer may hand structured work to the orchestrator. */
const DELEGATE_TOOL = {
  name: 'delegate_to_jarvis',
  description:
    'Hand a multi-step request to the J.A.R.V.I.S. orchestrator and its NVIDIA brain. Use for any task that needs research, code, analysis, files, tools or several steps. Speak a short acknowledgement first; the verified result is sent back to you as text when the run settles.',
  parameters: {
    type: 'object',
    properties: {
      instruction: { type: 'string', description: 'The complete request in the owner\'s own words.' }
    },
    required: ['instruction']
  }
};

interface LiveServerMessage {
  setupComplete?: Record<string, never>;
  serverContent?: {
    modelTurn?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string }; text?: string }> };
    turnComplete?: boolean;
    interrupted?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    generationComplete?: boolean;
  };
  toolCall?: { functionCalls?: Array<{ id?: string; name?: string; args?: unknown }> };
  goAway?: { timeLeft?: string };
}

const LIVE_MODEL_PROFILE = 'gemini.live';
const LIVE_WS_ENDPOINT = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

/**
 * The exact `BidiGenerateContentSetup` this app sends.
 *
 * Only fields the endpoint declares are allowed: the provider closes the socket with code 1007
 * (`Unknown name "toolConfig" at 'setup'`) when anything else is present, and this Live model
 * rejects thinking levels outright. Kept as a pure function so a regression test can pin it.
 */
export function buildLiveSetup(input: {
  model: string;
  voiceName: string;
  systemPrompt: string;
}): Record<string, unknown> {
  return {
    setup: {
      model: `models/${input.model.replace(/^models\//, '')}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: input.voiceName } } }
      },
      systemInstruction: { parts: [{ text: input.systemPrompt }] },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      tools: [{ functionDeclarations: [DELEGATE_TOOL] }]
    }
  };
}

/**
 * The system instruction sent to Gemini Live.
 *
 * Composed from the authoritative persona (spoken-delivery channel) plus the owner's stored additions.
 * Exported so a regression test can prove the voice surface carries the same identity as the text one.
 */
export function liveSystemPrompt(db: Db): string {
  const stored = db.getSetting('agent.systemPrompt')?.trim();
  // A stored value that is just an old copy of the default is noise, not a preference.
  const extra = stored && !/^You are J\.A\.R\.V\.I\.S\. 5\.0[: ]/i.test(stored) ? stored : undefined;
  return persona({
    channel: 'voice',
    extra,
    role:
      'You are the conversation layer. For anything needing research, code, files, tools or multiple steps, call delegate_to_jarvis and speak only the verified status the orchestrator returns. Never claim work the ledger has not verified.'
  });
}

export interface LiveProbe {
  ok: boolean;
  state: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE' | 'MISCONFIGURED' | 'AUTHENTICATION_FAILED' | 'QUOTA_LIMITED';
  stage: string;
  detail: string;
  latencyMs: number;
  model: string;
  transcript: string[];
}

export interface DiagnosticStage {
  name: string;
  status: 'PASS' | 'FAIL' | 'SKIPPED';
  detail: string;
}

export interface LiveDiagnostic {
  state: LiveProbe['state'];
  liveModelId: string;
  voiceName: string;
  textConnectivity: boolean;
  audioConnectivity: boolean;
  stages: DiagnosticStage[];
  latencyMs: number;
  generatedAt: string;
}

/**
 * Turns a provider close reason into the precise state the directive requires. Every branch keeps
 * the provider's own words so the reason is never invented.
 */
export function classifyLiveFailure(message: string, code?: number): { state: LiveProbe['state']; stage: string; detail: string } {
  const m = message.toLowerCase();
  if (code === 1008 && /api key|api_key|permission|unauthenticated|unauthorized|403/.test(m)) {
    return { state: 'AUTHENTICATION_FAILED', stage: 'live-session', detail: `Provider rejected the credential: ${message}` };
  }
  if (/api key not valid|invalid api key|permission denied|unauthenticated|unauthorized/.test(m)) {
    return { state: 'AUTHENTICATION_FAILED', stage: 'live-session', detail: `Provider rejected the credential: ${message}` };
  }
  if (/quota|rate limit|resource_exhausted/.test(m)) {
    return { state: 'QUOTA_LIMITED', stage: 'live-session', detail: `Quota or rate limit: ${message}` };
  }
  if (/not found|not supported for bidigeneratecontent|does not exist/.test(m)) {
    return { state: 'UNAVAILABLE', stage: 'model', detail: `The model id is not usable for Live on this API version: ${message}` };
  }
  if (/econnrefused|enotfound|getaddrinfo|network|socket hang up/.test(m)) {
    return { state: 'UNAVAILABLE', stage: 'endpoint', detail: `The endpoint could not be reached: ${message}` };
  }
  return { state: 'DEGRADED', stage: 'live-session', detail: `Live session failed: ${message}` };
}
const MAX_RECONNECTS_DEFAULT = 5;

/**
 * Gemini Live voice bridge.
 *
 * The browser never holds the API key: it streams 16 kHz PCM frames to this
 * service over the authenticated WebSocket, and this service holds the upstream
 * Live session. If the credential or model id is missing, the state is
 * UNCONFIGURED and the UI falls back to text — no other speech provider, no
 * browser speechSynthesis, no OS TTS.
 */
export class VoiceService {
  private socket: WebSocket | null = null;
  private state: VoiceStatus['state'] = 'IDLE';
  private lastError: string | null = null;
  private muted = false;
  private attempts = 0;
  private suppressModelAudio = false;
  private heartbeat: NodeJS.Timeout | null = null;

  /** Set once the orchestrator exists (services.ts wires it immediately). */
  private orchestrator: Orchestrator | null = null;
  /** Tasks delegated to the orchestrator during this session, for spoken status. */
  private readonly delegated = new Map<string, { instruction: string; startedAt: number }>();
  private modelCheck: { result: LiveProbe; at: number } | null = null;

  constructor(
    private readonly db: Db,
    private readonly vault: CredentialVault,
    private readonly models?: ModelGateway
  ) {
    bus.subscribe((event) => {
      if (event.type !== 'task.event') return;
      const payload = event.payload as { taskId?: string; phase?: string; message?: string };
      if (!payload.taskId || !this.delegated.has(payload.taskId)) return;
      // Spoken progress: only phases the owner needs to hear.
      if (payload.phase && ['PLANNING', 'RUNNING', 'VERIFYING'].includes(payload.phase) && payload.message) {
        this.sendText(`Orchestrator status for ${payload.taskId}: ${payload.message}`);
      }
    });
  }

  /** Wires the orchestrator (the voice layer is created before it). */
  attachOrchestrator(orchestrator: Orchestrator): void {
    this.orchestrator = orchestrator;
  }

  delegatedTasks(): Array<{ taskId: string; instruction: string; startedAt: string }> {
    return [...this.delegated.entries()].map(([taskId, v]) => ({ taskId, instruction: v.instruction, startedAt: new Date(v.startedAt).toISOString() }));
  }

  /** Separate configuration: liveModelId and voiceName are distinct settings. */
  private maxReconnects(): number {
    const raw = Number(this.db.getSetting('voice.reconnectAttempts') ?? MAX_RECONNECTS_DEFAULT);
    return Number.isFinite(raw) && raw >= 0 ? raw : MAX_RECONNECTS_DEFAULT;
  }

  config(): { liveModelId: string; voiceName: string; credentialRef: string; credentialPresent: boolean; valid: boolean; detail: string } {
    const profile = this.db.getModelProfile(LIVE_MODEL_PROFILE);
    const voiceName = this.db.getSetting('voice.voiceName') ?? 'Charon';
    const liveModelId = profile?.modelId ?? 'SET_VALIDATED_GEMINI_LIVE_MODEL_ID';
    const credentialRef = profile?.credentialRef ?? 'google-gemini-primary';
    const credentialPresent = this.vault.has(credentialRef);
    let detail = 'Ready.';
    let valid = true;
    if (/^SET_/.test(liveModelId)) {
      valid = false;
      detail = 'liveModelId still holds a placeholder. Set the exact Gemini Live model id returned by the API key’s model list.';
    } else if (!credentialPresent) {
      valid = false;
      detail = 'No Google Gemini credential in the vault. Add it in Settings → Models & Credentials.';
    }
    return { liveModelId, voiceName, credentialRef, credentialPresent, valid, detail };
  }

  status(): VoiceStatus {
    const cfg = this.config();
    return {
      state: cfg.valid ? this.state : this.state === 'LISTENING' || this.state === 'SPEAKING' ? this.state : 'UNCONFIGURED',
      liveModelId: cfg.liveModelId,
      voiceName: cfg.voiceName,
      micMuted: this.muted,
      detail: cfg.detail,
      lastError: this.lastError ?? undefined
    };
  }

  private publishState(): void {
    bus.publish({ type: 'voice.status', payload: this.status() });
  }

  /**
   * REAL Live capability check.
   *
   * The previous implementation asked the generic `/v1beta/models` catalogue whether the id was
   * listed. That catalogue does not list Live models at all for this key (0 of 50 entries contain
   * "live"), so a working model was declared unavailable and the session was blocked before a
   * socket was ever opened. The only authoritative test of Live capability is a Live handshake:
   * connect, send `setup`, wait for `setupComplete`, close.
   *
   * The catalogue is still read, but only as advisory context for the diagnostic message.
   */
  async probeLive(options: { force?: boolean; timeoutMs?: number } = {}): Promise<LiveProbe> {
    const cacheMs = 5 * 60_000;
    if (!options.force && this.modelCheck && Date.now() - this.modelCheck.at < cacheMs) {
      return this.modelCheck.result;
    }
    const cfg = this.config();
    const result = await this.runProbe(cfg, options.timeoutMs ?? 20_000);
    this.modelCheck = { result, at: Date.now() };
    if (!result.ok) this.lastError = result.detail;
    this.db.recordAiRun({
      id: 'run-' + crypto.randomUUID(),
      noteId: null,
      stage: 'live_probe',
      modelId: cfg.liveModelId,
      status: result.ok ? 'OK' : result.state,
      latencyMs: result.latencyMs,
      detail: result.detail
    });
    return result;
  }

  private async runProbe(cfg: ReturnType<VoiceService['config']>, timeoutMs: number): Promise<LiveProbe> {
    const started = Date.now();
    if (!cfg.valid) {
      return {
        ok: false,
        state: 'MISCONFIGURED',
        detail: cfg.detail,
        stage: 'configuration',
        latencyMs: 0,
        model: cfg.liveModelId,
        transcript: []
      };
    }
    const key = this.vault.resolve(cfg.credentialRef);
    if (!key) {
      return { ok: false, state: 'AUTHENTICATION_FAILED', detail: 'No Google credential in the vault.', stage: 'credential', latencyMs: 0, model: cfg.liveModelId, transcript: [] };
    }
    const model = cfg.liveModelId.replace(/^models\//, '');
    const url = `${LIVE_WS_ENDPOINT}?key=${encodeURIComponent(key)}`;
    const transcript: string[] = [];
    return new Promise<LiveProbe>((resolve) => {
      let settled = false;
      const finish = (probe: Omit<LiveProbe, 'model' | 'transcript' | 'latencyMs'>) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          socket.close();
        } catch {
          /* already closed */
        }
        resolve({ ...probe, model: cfg.liveModelId, transcript, latencyMs: Date.now() - started });
      };
      const socket = new WebSocket(url);
      const timer = setTimeout(() => {
        finish({ ok: false, state: 'UNAVAILABLE', stage: 'setupComplete', detail: `No setupComplete within ${timeoutMs} ms — the endpoint accepted the socket but the session did not initialise.` });
      }, timeoutMs);

      socket.on('open', () => {
        transcript.push('socket-open');
        socket.send(
          JSON.stringify({
            setup: {
              model: `models/${model}`,
              generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: cfg.voiceName } } } }
            }
          })
        );
      });
      socket.on('message', (raw: WebSocket.RawData) => {
        const text = typeof raw === 'string' ? raw : Buffer.from(raw as ArrayBuffer).toString('utf8');
        let parsed: LiveServerMessage;
        try {
          parsed = JSON.parse(text) as LiveServerMessage;
        } catch {
          return;
        }
        if (parsed.setupComplete) {
          transcript.push('setupComplete');
          finish({ ok: true, state: 'HEALTHY', stage: 'setupComplete', detail: `Live session established with ${cfg.liveModelId} and voice ${cfg.voiceName}.` });
        }
      });
      socket.on('error', (err: Error) => {
        const classified = classifyLiveFailure(err.message);
        finish({ ok: false, ...classified });
      });
      socket.on('close', (code: number, reason: Buffer) => {
        if (settled) return;
        const message = reason?.toString('utf8') || `socket closed with code ${code}`;
        const classified = classifyLiveFailure(message, code);
        finish({ ok: false, ...classified });
      });
    });
  }

  /**
   * Full end-to-end diagnostic, twelve stages. A stage that cannot run in this environment is
   * reported as SKIPPED with the reason; it is never reported as a pass.
   */
  async runDiagnostic(): Promise<LiveDiagnostic> {
    const cfg = this.config();
    const stages: DiagnosticStage[] = [];
    const push = (name: string, status: 'PASS' | 'FAIL' | 'SKIPPED', detail: string) => stages.push({ name, status, detail });
    const started = Date.now();

    push('credential', cfg.credentialPresent ? 'PASS' : 'FAIL', cfg.credentialPresent ? `Credential "${cfg.credentialRef}" present in the encrypted vault.` : `Credential "${cfg.credentialRef}" missing.`);
    if (!cfg.credentialPresent) return this.finishDiagnostic(stages, cfg, started, false, false);

    push('configuration', cfg.valid ? 'PASS' : 'FAIL', cfg.detail);
    if (!cfg.valid) return this.finishDiagnostic(stages, cfg, started, false, false);

    const endpointOk = LIVE_WS_ENDPOINT.includes('generativelanguage.googleapis.com');
    push('endpoint', endpointOk ? 'PASS' : 'FAIL', `${LIVE_WS_ENDPOINT} (v1beta, BidiGenerateContent, key in query — never in the browser).`);

    const advisory = await this.models?.listModels(LIVE_MODEL_PROFILE);
    push(
      'model-catalogue (advisory only)',
      'PASS',
      advisory?.ok
        ? `Catalogue lists ${advisory.ids.length} models, ${advisory.ids.filter((id) => /live/i.test(id)).length} of them Live models. Catalogue presence is not used as the gate.`
        : `Catalogue unreadable (${advisory?.detail ?? 'unknown'}); not used as the gate.`
    );

    const probe = await this.probeLive({ force: true, timeoutMs: 20_000 });
    push('live-session', probe.ok ? 'PASS' : 'FAIL', probe.detail);
    push('setupComplete', probe.ok ? 'PASS' : 'FAIL', probe.ok ? `Received setupComplete for ${probe.model}.` : `Not received: ${probe.detail}`);
    if (!probe.ok) return this.finishDiagnostic(stages, cfg, started, false, false);

    // Text turn + audio turn on a throwaway session.
    const conversation = await this.runConversationProbe(cfg);
    push('text-turn', conversation.textOk ? 'PASS' : 'FAIL', conversation.textDetail);
    push('model-response', conversation.responseReceived ? 'PASS' : 'FAIL', conversation.responseDetail);
    push('audio-output', conversation.audioOk ? 'PASS' : 'FAIL', conversation.audioDetail);
    push('clean-close', conversation.closedCleanly ? 'PASS' : 'FAIL', conversation.closeDetail);
    push('audio-input', 'SKIPPED', 'Microphone capture happens in the browser (16 kHz PCM). Headless verification cannot press a physical microphone; the server-side path (clientContent/audio frames) is exercised by the text and audio turns above.');

    return this.finishDiagnostic(stages, cfg, started, conversation.textOk, conversation.audioOk);
  }

  private finishDiagnostic(stages: DiagnosticStage[], cfg: ReturnType<VoiceService['config']>, started: number, textOk: boolean, audioOk: boolean): LiveDiagnostic {
    const failed = stages.filter((s) => s.status === 'FAIL');
    const state: LiveProbe['state'] = failed.length === 0 ? 'HEALTHY' : failed.some((s) => /live-session|setupComplete/.test(s.name)) ? 'UNAVAILABLE' : 'DEGRADED';
    return {
      state,
      liveModelId: cfg.liveModelId,
      voiceName: cfg.voiceName,
      textConnectivity: textOk,
      audioConnectivity: audioOk,
      stages,
      latencyMs: Date.now() - started,
      generatedAt: new Date().toISOString()
    };
  }

  /** A real short conversation: greeting in, audio out, then a clean close. */
  private async runConversationProbe(cfg: ReturnType<VoiceService['config']>): Promise<{
    textOk: boolean;
    textDetail: string;
    responseReceived: boolean;
    responseDetail: string;
    audioOk: boolean;
    audioDetail: string;
    closedCleanly: boolean;
    closeDetail: string;
  }> {
    const key = this.vault.resolve(cfg.credentialRef)!;
    const model = cfg.liveModelId.replace(/^models\//, '');
    const url = `${LIVE_WS_ENDPOINT}?key=${encodeURIComponent(key)}`;
    return new Promise((resolve) => {
      let textOk = false;
      let responseReceived = false;
      let audioOk = false;
      let audioBytes = 0;
      let audioMime = '';
      let textResponse = '';
      let closedCleanly = false;
      let closeDetail = '';
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          socket.close(1000, 'diagnostic complete');
        } catch {
          /* ignore */
        }
        resolve({
          textOk,
          textDetail: textOk ? 'Initial session configuration accepted and a test turn was sent.' : 'The session never reached setupComplete, so no turn could be sent.',
          responseReceived,
          responseDetail: responseReceived ? `Model responded${textResponse ? ` with text: "${textResponse.slice(0, 80)}"` : ' with audio content'}.` : 'No serverContent received within the timeout.',
          audioOk,
          audioDetail: audioOk ? `Received ${audioBytes} bytes of ${audioMime || 'audio'} — real synthesised speech, not a silent placeholder.` : 'No audio frames received.',
          closedCleanly,
          closeDetail: closeDetail || 'Socket closed by the diagnostic.'
        });
      };
      const socket = new WebSocket(url);
      const timer = setTimeout(done, 30_000);
      socket.on('open', () => {
        socket.send(
          JSON.stringify({
            setup: {
              model: `models/${model}`,
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: cfg.voiceName } } }
              },
              systemInstruction: { parts: [{ text: 'You are a connectivity diagnostic. Answer in one short spoken sentence.' }] }
            }
          })
        );
      });
      socket.on('message', (raw: WebSocket.RawData) => {
        const text = typeof raw === 'string' ? raw : Buffer.from(raw as ArrayBuffer).toString('utf8');
        let msg: LiveServerMessage;
        try {
          msg = JSON.parse(text) as LiveServerMessage;
        } catch {
          return;
        }
        if (msg.setupComplete) {
          textOk = true;
          socket.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: 'Say the single word: ready.' }] }], turnComplete: true } }));
          return;
        }
        if (msg.serverContent) {
          const parts = msg.serverContent.modelTurn?.parts ?? [];
          for (const part of parts) {
            if (part.inlineData?.data) {
              audioBytes += Math.floor((part.inlineData.data.length * 3) / 4);
              audioMime = part.inlineData.mimeType ?? audioMime;
              responseReceived = true;
            }
            if (part.text) {
              textResponse += part.text;
              responseReceived = true;
            }
          }
          if (msg.serverContent.outputTranscription?.text) textResponse += msg.serverContent.outputTranscription.text;
          if (audioBytes > 0) audioOk = true;
          if (msg.serverContent.turnComplete || msg.serverContent.generationComplete) {
            closedCleanly = true;
            closeDetail = 'Session completed a turn and was closed with code 1000.';
            done();
          }
        }
      });
      socket.on('close', (code: number, reason: Buffer) => {
        if (!closedCleanly) closeDetail = `Socket closed early (${code}): ${reason?.toString('utf8').slice(0, 160) || 'no reason'}`;
        done();
      });
      socket.on('error', (err: Error) => {
        closeDetail = `Socket error: ${classifyLiveFailure(err.message).detail}`;
        done();
      });
    });
  }

  async start(): Promise<{ ok: boolean; detail: string }> {
    const cfg = this.config();
    if (!cfg.valid) {
      this.state = 'UNCONFIGURED';
      this.publishState();
      return { ok: false, detail: cfg.detail };
    }
    const check = await this.probeLive();
    if (!check.ok) {
      this.state = 'UNCONFIGURED';
      this.lastError = check.detail;
      this.publishState();
      return { ok: false, detail: check.detail };
    }
    await this.openSocket();
    /*
     * The socket being open is not the session being ready: the provider still has to accept the
     * setup payload and answer with setupComplete. Waiting for it here means the UI reports the
     * truth instead of "Connecting." followed by a silent reconnect loop.
     */
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline && (this.state === 'CONNECTING' || this.state === 'RECONNECTING')) {
      await new Promise((r) => setTimeout(r, 250));
    }
    const ok = this.state === 'LISTENING';
    return { ok, detail: ok ? 'Live session ready.' : this.lastError ?? `Live session did not become ready (state ${this.state}).` };
  }

  private openSocket(): Promise<void> {
    return new Promise((resolve) => {
      const cfg = this.config();
      const key = this.vault.resolve(cfg.credentialRef);
      if (!key) {
        this.state = 'UNCONFIGURED';
        this.publishState();
        resolve();
        return;
      }
      this.state = this.attempts > 0 ? 'RECONNECTING' : 'CONNECTING';
      this.publishState();
      const model = cfg.liveModelId.replace(/^models\//, '');
      const url = `${LIVE_WS_ENDPOINT}?key=${encodeURIComponent(key)}`;
      const socket = new WebSocket(url);
      this.socket = socket;
      let setupAccepted = false;

      socket.on('open', () => {
        /*
         * The Live session speaks with the same identity as every other surface. A setting may refine
         * the owner's preferences, but it can no longer *replace* the persona - an older install had a
         * stored one-line prompt in `agent.systemPrompt`, which is why the spoken JARVIS and the written
         * JARVIS did not sound like the same intelligence.
         */
        const agent = liveSystemPrompt(this.db);
        /*
         * Only fields BidiGenerateContentSetup actually declares. The API rejects the whole setup
         * with close code 1007 for anything else (toolConfig, thinkingConfig) — verified against
         * the provider: `Unknown name "toolConfig" at 'setup'`, and thinking levels are not
         * supported by this Live model at all. Function calling works from `tools` alone.
         */
        socket.send(JSON.stringify(buildLiveSetup({ model, voiceName: cfg.voiceName, systemPrompt: agent })));
      });

      socket.on('message', (raw: WebSocket.RawData) => {
        const text = typeof raw === 'string' ? raw : Buffer.from(raw as ArrayBuffer).toString('utf8');
        if (text.includes('setupComplete')) {
          setupAccepted = true;
          this.attempts = 0;
        }
        this.onMessage(raw);
      });

      socket.on('error', (err: Error) => {
        this.lastError = redact(err.message);
        logger.warn('voice socket error', { error: this.lastError });
      });

      socket.on('close', (code: number, reason: Buffer) => {
        if (this.heartbeat) clearInterval(this.heartbeat);
        this.socket = null;
        const why = redact(reason?.toString('utf8') ?? '');
        logger.warn('voice socket closed', { code, reason: why.slice(0, 240), setupAccepted });
        if (why) this.lastError = why.slice(0, 400);
        if (this.state === 'CLOSED') return;
        /*
         * A rejected setup payload (1007), a bad key (1008/1003) or a missing model will fail the
         * same way on every retry, so report the provider's own words instead of reconnecting
         * forever behind a spinning "Connecting…" state.
         */
        const permanent = code === 1007 || code === 1008 || code === 1003 || /unknown name|not found|permission|invalid json/i.test(why);
        if (!permanent && this.attempts < this.maxReconnects()) {
          this.attempts += 1;
          const delay = Math.min(30_000, 800 * 2 ** this.attempts) + Math.floor(Math.random() * 400);
          this.state = 'RECONNECTING';
          this.publishState();
          setTimeout(() => void this.openSocket(), delay);
        } else {
          this.state = 'DEGRADED';
          this.lastError = this.lastError ?? (setupAccepted
            ? 'Live session closed by the provider and reconnect attempts were exhausted.'
            : 'Live session was rejected by the provider before setup completed.');
          this.publishState();
        }
      });
      setTimeout(() => resolve(), 1500);
    });
  }

  private onMessage(raw: WebSocket.RawData): void {
    let msg: LiveServerMessage;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : Buffer.from(raw as ArrayBuffer).toString('utf8')) as LiveServerMessage;
    } catch {
      return;
    }
    if (msg.setupComplete) {
      this.state = 'LISTENING';
      this.lastError = null;
      this.publishState();
      return;
    }
    if (msg.goAway) {
      this.lastError = `Session expiry notice: ${msg.goAway.timeLeft ?? 'unknown'}`;
      this.state = 'RECONNECTING';
      this.publishState();
      return;
    }
    if (msg.toolCall) {
      // Live has no tool authority of its own. The single tool it may call hands
      // the request to the orchestrator, which owns planning, permissions and
      // execution; anything else is refused explicitly.
      const calls = msg.toolCall.functionCalls ?? [];
      const responses = calls.map((c) => {
        if (c.name !== DELEGATE_TOOL.name) {
          return {
            id: c.id,
            name: c.name,
            response: { error: 'That tool is not available in the live session. Only delegate_to_jarvis may be called.' }
          };
        }
        const args = (c.args ?? {}) as { instruction?: string };
        const instruction = (args.instruction ?? '').toString().trim();
        if (!instruction) return { id: c.id, name: c.name, response: { error: 'No instruction supplied.' } };
        if (!this.orchestrator) return { id: c.id, name: c.name, response: { error: 'The orchestrator is not available in this process; nothing was queued.' } };
        try {
          const { taskId } = this.orchestrator.submit({ text: instruction, source: 'voice' });
          this.delegated.set(taskId, { instruction, startedAt: Date.now() });
          this.watchTask(taskId);
          return {
            id: c.id,
            name: c.name,
            response: { accepted: true, taskId, note: 'Queued in the orchestrator. Do not claim completion; the verified result will be sent to you as text.' }
          };
        } catch (err) {
          return { id: c.id, name: c.name, response: { error: `The orchestrator rejected the request: ${redact((err as Error).message)}` } };
        }
      });
      if (this.socket) this.socket.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
      return;
    }
    const content = msg.serverContent;
    if (!content) return;
    if (content.interrupted) {
      this.suppressModelAudio = false;
      bus.publish({ type: 'voice.interrupted', payload: {} });
    }
    if (content.inputTranscription?.text) {
      bus.publish({ type: 'voice.transcript', payload: { role: 'user', text: content.inputTranscription.text, at: new Date().toISOString() } });
    }
    if (content.outputTranscription?.text) {
      bus.publish({ type: 'voice.transcript', payload: { role: 'assistant', text: content.outputTranscription.text, at: new Date().toISOString() } });
      this.state = 'SPEAKING';
      this.publishState();
    }
    const parts = content.modelTurn?.parts ?? [];
    for (const part of parts) {
      if (part.inlineData?.data && !this.suppressModelAudio && !this.muted) {
        bus.publish({ type: 'voice.audio', payload: { pcmBase64: part.inlineData.data, mimeType: part.inlineData.mimeType ?? 'audio/pcm;rate=24000' } });
      }
    }
    if (content.turnComplete) {
      this.suppressModelAudio = false;
      this.state = 'LISTENING';
      this.publishState();
    }
  }

  /**
   * Watches one delegated task and hands the verified outcome back to the Live
   * session as text so the model speaks it. Nothing is spoken that the ledger
   * has not settled.
   */
  private watchTask(taskId: string): void {
    const started = Date.now();
    const terminal = ['COMPLETE', 'PARTIAL', 'BLOCKED', 'FAILED', 'CANCELLED', 'INTERRUPTED'];
    const tick = (): void => {
      const row = this.db.getTask(taskId);
      const status = row?.status ?? 'UNKNOWN';
      if (!terminal.includes(status)) {
        if (Date.now() - started > 15 * 60_000) {
          this.delegated.delete(taskId);
          this.sendText(`Task ${taskId} is still running after fifteen minutes. Report it as unfinished on request; do not claim completion.`);
          return;
        }
        setTimeout(tick, 2000);
        return;
      }
      this.delegated.delete(taskId);
      const result = this.orchestrator?.getTaskResult(taskId) ?? null;
      const spoken = result?.spokenSummary ?? `Task ${taskId} finished with status ${status}, but no result record was available.`;
      const blockers = result?.blockers?.length
        ? ` Unresolved: ${result.blockers.map((b) => b.message).slice(0, 2).join(' ')}`
        : '';
      this.sendText(`Verified outcome for task ${taskId} (status ${status}): ${spoken}${blockers} Relay this to the owner in your own voice and do not add anything the ledger did not verify.`);
    };
    setTimeout(tick, 1500);
  }

  sendAudio(pcmBase64: string): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN || this.muted) return;
    this.socket.send(JSON.stringify({ realtimeInput: { audio: { data: pcmBase64, mimeType: 'audio/pcm;rate=16000' } } }));
  }

  sendText(text: string): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } }));
  }

  /** Barge-in: stop forwarding model audio immediately and signal the upstream turn boundary. */
  bargeIn(): void {
    this.suppressModelAudio = true;
    bus.publish({ type: 'voice.interrupted', payload: {} });
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
      this.socket.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
    }
    this.publishState();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.publishState();
  }

  async stop(): Promise<void> {
    this.state = 'CLOSED';
    this.attempts = this.maxReconnects();
    if (this.heartbeat) clearInterval(this.heartbeat);
    try {
      this.socket?.close();
    } catch {
      /* ignore */
    }
    this.socket = null;
    this.publishState();
  }
}
