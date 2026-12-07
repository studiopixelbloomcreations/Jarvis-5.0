import WebSocket from 'ws';
import type { Db } from './db.js';
import type { CredentialVault } from './vault.js';
import type { ModelGateway } from './models.js';
import type { Orchestrator } from './orchestrator.js';
import type { VoiceStatus } from '../../shared/contracts.js';
import { bus } from './events.js';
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
  private modelCheck: { ok: boolean; detail: string; at: number } | null = null;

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
   * Confirms the configured Live model id is actually offered to this API key
   * before a socket is opened. A mismatch is reported, never worked around by
   * quietly picking a different model.
   */
  async verifyLiveModel(): Promise<{ ok: boolean; detail: string }> {
    if (this.modelCheck && Date.now() - this.modelCheck.at < 10 * 60_000) return { ok: this.modelCheck.ok, detail: this.modelCheck.detail };
    const cfg = this.config();
    if (!this.models || !cfg.credentialPresent) {
      const detail = 'Live model verification skipped: no provider client or credential.';
      this.modelCheck = { ok: true, detail, at: Date.now() };
      return { ok: true, detail };
    }
    const list = await this.models.listModels(LIVE_MODEL_PROFILE);
    const wanted = cfg.liveModelId.replace(/^models\//, '');
    if (!list.ok) {
      // Catalogue unreadable is not proof of absence: proceed but say so.
      this.modelCheck = { ok: true, detail: `Live model catalogue could not be read (${list.detail}); connecting with the configured id "${wanted}" anyway.`, at: Date.now() };
      return { ok: true, detail: this.modelCheck.detail };
    }
    const listed = list.ids.some((id) => id.replace(/^models\//, '') === wanted || id.startsWith(`${wanted}-`));
    const detail = listed
      ? `"${wanted}" is available to this key (${list.ids.length} models listed).`
      : `"${wanted}" is not offered to this key (${list.ids.length} models listed). Update JARVIS_GEMINI_LIVE_MODEL to a Live model id this key can use; no substitute model is selected automatically.`;
    this.modelCheck = { ok: listed, detail, at: Date.now() };
    if (!listed) this.lastError = detail;
    return { ok: listed, detail };
  }

  async start(): Promise<{ ok: boolean; detail: string }> {
    const cfg = this.config();
    if (!cfg.valid) {
      this.state = 'UNCONFIGURED';
      this.publishState();
      return { ok: false, detail: cfg.detail };
    }
    const check = await this.verifyLiveModel();
    if (!check.ok) {
      this.state = 'UNCONFIGURED';
      this.lastError = check.detail;
      this.publishState();
      return { ok: false, detail: check.detail };
    }
    await this.openSocket();
    return { ok: this.state === 'LISTENING' || this.state === 'CONNECTING', detail: this.lastError ?? 'Connecting.' };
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
      const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key)}`;
      const socket = new WebSocket(url);
      this.socket = socket;

      socket.on('open', () => {
        this.attempts = 0;
        const agent = this.db.getSetting('agent.systemPrompt') ?? 'You are J.A.R.V.I.S. 5.0: concise, capable, politely British, lightly dry. You are the conversation layer only: for anything needing research, code, files, tools or multiple steps, call delegate_to_jarvis and speak only the verified status the orchestrator returns. Never claim work the ledger has not verified.';
        const thinkingLevel = (this.db.getSetting('voice.thinkingLevel') ?? 'MINIMAL').toUpperCase();
        socket.send(
          JSON.stringify({
            setup: {
              model: `models/${model}`,
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: cfg.voiceName } } }
              },
              systemInstruction: { parts: [{ text: agent }] },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              // AUTO keeps the fast conversational path unless the owner asks for
              // deeper reasoning, in which case NON_BLOCKING is required by the API.
              toolConfig: { functionCallingConfig: { mode: thinkingLevel === 'MINIMAL' ? 'AUTO' : 'NON_BLOCKING' } },
              tools: [{ functionDeclarations: [DELEGATE_TOOL] }],
              ...(thinkingLevel !== 'MINIMAL' ? { thinkingConfig: { thinkingLevel } } : {})
            }
          })
        );
      });

      socket.on('message', (raw: WebSocket.RawData) => this.onMessage(raw));

      socket.on('error', (err: Error) => {
        this.lastError = redact(err.message);
        logger.warn('voice socket error', { error: this.lastError });
      });

      socket.on('close', () => {
        if (this.heartbeat) clearInterval(this.heartbeat);
        this.socket = null;
        if (this.state === 'CLOSED') return;
        if (this.attempts < this.maxReconnects()) {
          this.attempts += 1;
          const delay = Math.min(30_000, 800 * 2 ** this.attempts) + Math.floor(Math.random() * 400);
          this.state = 'RECONNECTING';
          this.publishState();
          setTimeout(() => void this.openSocket(), delay);
        } else {
          this.state = 'DEGRADED';
          this.lastError = this.lastError ?? 'Live session closed and reconnect attempts were exhausted.';
          this.publishState();
        }
      });
      setTimeout(() => {
        if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) resolve();
        else resolve();
      }, 1500);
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
