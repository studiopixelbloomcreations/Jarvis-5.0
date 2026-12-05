import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceStatus } from '../../shared/contracts';

interface VoiceApi {
  status: VoiceStatus | null;
  micState: 'idle' | 'requesting' | 'active' | 'denied' | 'error';
  amplitude: number;
  transcripts: Array<{ role: 'user' | 'assistant'; text: string; at: string }>;
  error: string | null;
  startMic: () => Promise<void>;
  stopMic: () => void;
  bargeIn: () => void;
  say: (text: string) => void;
}

/**
 * Microphone capture + playback for the Gemini Live bridge.
 * PCM16/16 kHz goes up, PCM16/24 kHz comes back. Everything is driven by the
 * backend session; the browser never holds a provider key.
 */
export function useVoice(send: (payload: unknown) => void, enabled: boolean): VoiceApi {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [micState, setMicState] = useState<VoiceApi['micState']>('idle');
  const [amplitude, setAmplitude] = useState(0);
  const [transcripts, setTranscripts] = useState<VoiceApi['transcripts']>([]);
  const [error, setError] = useState<string | null>(null);

  const captureRef = useRef<{ ctx: AudioContext; stream: MediaStream; node: ScriptProcessorNode; analyser: AnalyserNode; source: MediaStreamAudioSourceNode } | null>(null);
  const playbackRef = useRef<{ ctx: AudioContext; queue: AudioBuffer[]; playing: boolean; analyser: AnalyserNode } | null>(null);
  const rafRef = useRef<number | null>(null);

  const setStatusFromServer = useCallback((s: VoiceStatus) => setStatus(s), []);
  (globalThis as { __jarvisVoiceStatus?: (s: VoiceStatus) => void }).__jarvisVoiceStatus = setStatusFromServer;

  const toBase64 = (buffer: ArrayBuffer): string => {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  };

  const startMic = useCallback(async (): Promise<void> => {
    if (!enabled) {
      setError('The voice bridge is not configured. Add a Google Gemini credential and the exact Live model id in Settings.');
      setMicState('error');
      return;
    }
    setMicState('requesting');
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      const ctx = new AudioContext({ sampleRate: 16000 });
      const source = ctx.createMediaStreamSource(stream);
      const node = ctx.createScriptProcessor(2048, 1, 1);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      source.connect(node);
      node.connect(ctx.destination);
      node.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        const pcm = new Int16Array(input.length);
        for (let i = 0; i < input.length; i += 1) {
          const s = Math.max(-1, Math.min(1, input[i] ?? 0));
          pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        send({ type: 'audio', pcmBase64: toBase64(pcm.buffer) });
      };
      captureRef.current = { ctx, stream, node, analyser, source };
      setMicState('active');

      const meter = new Uint8Array(analyser.frequencyBinCount);
      const tick = (): void => {
        const cap = captureRef.current;
        if (!cap) return;
        cap.analyser.getByteFrequencyData(meter);
        let sum = 0;
        for (let i = 0; i < meter.length; i += 1) sum += meter[i] ?? 0;
        setAmplitude(Math.min(1, sum / meter.length / 120));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch (err) {
      setMicState('denied');
      setError((err as Error).message);
    }
  }, [enabled, send]);

  const stopMic = useCallback((): void => {
    const cap = captureRef.current;
    if (cap) {
      cap.node.disconnect();
      cap.source.disconnect();
      cap.stream.getTracks().forEach((t) => t.stop());
      void cap.ctx.close();
      captureRef.current = null;
    }
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setAmplitude(0);
    setMicState('idle');
  }, []);

  const bargeIn = useCallback((): void => {
    send({ type: 'bargeIn' });
    const pb = playbackRef.current;
    if (pb) pb.queue = [];
  }, [send]);

  /** Queue a PCM16/24 kHz chunk received from the Live session. */
  const playChunk = useCallback((pcmBase64: string, mimeType: string) => {
    const rate = Number(/rate=(\d+)/.exec(mimeType)?.[1] ?? 24000);
    if (!playbackRef.current) {
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.connect(ctx.destination);
      playbackRef.current = { ctx, queue: [], playing: false, analyser };
    }
    const pb = playbackRef.current;
    const binary = atob(pcmBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const int16 = new Int16Array(bytes.buffer);
    const buffer = pb.ctx.createBuffer(1, int16.length, rate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < int16.length; i += 1) channel[i] = (int16[i] ?? 0) / 0x8000;
    pb.queue.push(buffer);
    if (!pb.playing) {
      pb.playing = true;
      const playNext = (): void => {
        const current = playbackRef.current;
        if (!current) return;
        const next = current.queue.shift();
        if (!next) {
          current.playing = false;
          setAmplitude(0);
          return;
        }
        const src = current.ctx.createBufferSource();
        src.buffer = next;
        src.connect(current.analyser);
        src.onended = playNext;
        src.start();
        const meter = new Uint8Array(current.analyser.frequencyBinCount);
        const meterTick = (): void => {
          if (!playbackRef.current) return;
          playbackRef.current.analyser.getByteFrequencyData(meter);
          let sum = 0;
          for (let i = 0; i < meter.length; i += 1) sum += meter[i] ?? 0;
          setAmplitude(Math.min(1, sum / meter.length / 120));
          if (playbackRef.current.playing) requestAnimationFrame(meterTick);
        };
        meterTick();
      };
      void pb.ctx.resume().then(playNext);
    }
  }, []);

  useEffect(() => {
    const api = globalThis as unknown as { __jarvisVoiceAudio?: (pcm: string, mime: string) => void; __jarvisVoiceTranscript?: (t: { role: 'user' | 'assistant'; text: string; at: string }) => void };
    api.__jarvisVoiceAudio = playChunk;
    api.__jarvisVoiceTranscript = (t) => setTranscripts((prev) => [...prev.slice(-40), t]);
    return () => {
      delete api.__jarvisVoiceAudio;
      delete api.__jarvisVoiceTranscript;
    };
  }, [playChunk]);

  const say = useCallback(
    (text: string): void => {
      send({ type: 'voiceText', text });
    },
    [send]
  );

  useEffect(() => () => stopMic(), [stopMic]);

  return { status, micState, amplitude, transcripts, error, startMic, stopMic, bargeIn, say };
}
