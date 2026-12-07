import WebSocket from 'ws';
import type { Db } from './db.js';
import type { CredentialVault } from './vault.js';
import type { VoiceStatus } from '../../shared/contracts.js';
import { bus } from './events.js';
import { logger, redact } from './logging.js';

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

  constructor(
    private readonly db: Db,
    private readonly vault: CredentialVault
  ) {}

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

  async start(): Promise<{ ok: boolean; detail: string }> {
    const cfg = this.config();
    if (!cfg.valid) {
      this.state = 'UNCONFIGURED';
      this.publishState();
      return { ok: false, detail: cfg.detail };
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
        const agent = this.db.getSetting('agent.systemPrompt') ?? 'You are J.A.R.V.I.S. 5.0: concise, capable, politely British, lightly dry. Speak only verified task status supplied by the orchestrator. Never claim work the ledger has not verified.';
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
              outputAudioTranscription: {}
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
      // Live is deliberately not given tool authority: tools run through the
      // orchestrator and permission manager only.
      const calls = msg.toolCall.functionCalls ?? [];
      if (this.socket) {
        this.socket.send(
          JSON.stringify({
            toolResponse: {
              functionResponses: calls.map((c) => ({
                id: c.id,
                name: c.name,
                response: { error: 'Direct tool calls from the live session are not permitted. Route the work through the local orchestrator.' }
              }))
            }
          })
        );
      }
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
