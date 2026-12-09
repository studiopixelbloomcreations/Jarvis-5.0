import { useEffect, useRef } from 'react';

export type ReactorState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'executing'
  | 'verifying'
  | 'speaking'
  | 'blocked'
  | 'error'
  | 'disconnected'
  | 'offline';

const STATE_COLOR: Record<ReactorState, string> = {
  idle: '#1f93b0',
  connecting: '#3fc9de',
  listening: '#35e6ff',
  thinking: '#8b6cff',
  executing: '#2fd8c4',
  verifying: '#ffb020',
  speaking: '#4fe0ff',
  blocked: '#ff8a4c',
  error: '#ff6b6b',
  disconnected: '#40515c',
  offline: '#40515c'
};

interface Props {
  state: ReactorState;
  /** Live audio amplitude envelope 0..1 from the real playback/recording analyser. */
  amplitude: number;
  muted: boolean;
  reducedMotion: boolean;
  label: string;
  /** Click-to-activate: starts (or stops) the real voice session. Absent → display-only. */
  onActivate?: () => void;
  /** True while an activation request is in flight; further clicks are ignored. */
  activating?: boolean;
}

export default function Reactor({ state, amplitude, muted, reducedMotion, label, onActivate, activating }: Props): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ state, amplitude, muted, reducedMotion });
  stateRef.current = { state, amplitude, muted, reducedMotion };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let phase = 0;

    const draw = (): void => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = canvas.clientWidth || 200;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const cx = size / 2;
      const cy = size / 2;
      const s = stateRef.current;
      const color = STATE_COLOR[s.state];
      const amp = s.muted ? 0 : Math.max(0, Math.min(1, s.amplitude));
      if (!s.reducedMotion) phase += 0.012 + amp * 0.05;

      // Outer tick ring
      ctx.save();
      ctx.translate(cx, cy);
      const outerR = size * 0.47;
      const ticks = 96;
      for (let i = 0; i < ticks; i += 1) {
        const angle = (i / ticks) * Math.PI * 2 + phase * 0.25;
        const strong = i % 8 === 0;
        const len = strong ? size * 0.045 : size * 0.02;
        const r1 = outerR;
        const r2 = outerR - len - amp * size * 0.02;
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.globalAlpha = strong ? 0.75 : 0.25;
        ctx.lineWidth = strong ? 1.6 : 1;
        ctx.moveTo(Math.cos(angle) * r1, Math.sin(angle) * r1);
        ctx.lineTo(Math.cos(angle) * r2, Math.sin(angle) * r2);
        ctx.stroke();
      }
      ctx.restore();

      // Rotating dashed arcs
      ctx.save();
      ctx.translate(cx, cy);
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = color;
      for (let ring = 0; ring < 3; ring += 1) {
        const r = size * (0.40 - ring * 0.045);
        ctx.lineWidth = ring === 0 ? 2 : 1;
        const segments = 5 + ring;
        for (let seg = 0; seg < segments; seg += 1) {
          const a0 = (seg / segments) * Math.PI * 2 + phase * (ring % 2 === 0 ? 1 : -0.7);
          const a1 = a0 + (Math.PI * 2) / segments * 0.55;
          ctx.beginPath();
          ctx.arc(0, 0, r, a0, a1);
          ctx.stroke();
        }
      }
      ctx.restore();

      // Amplitude ring
      if (amp > 0.01) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.globalAlpha = 0.35 + amp * 0.45;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const r = size * 0.3 * (1 + amp * 0.12);
        for (let i = 0; i <= 128; i += 1) {
          const a = (i / 128) * Math.PI * 2;
          const wobble = 1 + Math.sin(a * 7 + phase * 3) * amp * 0.06;
          const x = Math.cos(a) * r * wobble;
          const y = Math.sin(a) * r * wobble;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }

      // Core
      const coreR = size * 0.24;
      const gradient = ctx.createRadialGradient(cx, cy, coreR * 0.15, cx, cy, coreR);
      gradient.addColorStop(0, 'rgba(6,16,22,0.95)');
      gradient.addColorStop(0.75, color);
      gradient.addColorStop(0.78, 'rgba(6,16,22,0.9)');
      gradient.addColorStop(1, 'rgba(4,10,14,0)');
      ctx.globalAlpha = s.state === 'offline' ? 0.35 : 0.9;
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      // Label
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = '#eafcff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${Math.max(9, size * 0.062)}px ui-monospace, monospace`;
      ctx.fillText('J.A.R.V.I.S', cx, cy - size * 0.018);
      ctx.globalAlpha = 0.7;
      ctx.font = `500 ${Math.max(7, size * 0.044)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillStyle = color;
      ctx.fillText(label.toUpperCase(), cx, cy + size * 0.045);

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [label]);

  const caption = muted ? 'microphone muted' : state;
  if (!onActivate) {
    return (
      <div className="reactor-card">
        <canvas ref={canvasRef} className="reactor-canvas" aria-hidden="true" />
        <div className="reactor-caption" aria-live="polite">
          {caption}
        </div>
      </div>
    );
  }
  // Click-to-activate. A native button keeps keyboard activation (Enter/Space) and
  // screen-reader support for free; the visual identity is the same canvas, untouched.
  const action = state === 'listening' || state === 'speaking' ? 'Deactivate' : 'Activate';
  return (
    <div className="reactor-card">
      <button
        type="button"
        className="reactor-button"
        aria-label={`${action} the JARVIS voice session — currently ${caption}`}
        aria-busy={Boolean(activating)}
        disabled={Boolean(activating)}
        title={`${action} voice session`}
        onClick={() => {
          if (!activating) onActivate();
        }}
      >
        <canvas ref={canvasRef} className="reactor-canvas" aria-hidden="true" />
        <span className="reactor-caption" aria-live="polite">
          {caption}
        </span>
      </button>
    </div>
  );
}
