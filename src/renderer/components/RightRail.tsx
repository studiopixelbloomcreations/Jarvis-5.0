import type { ProviderStatus, VoiceStatus } from '../lib/types';
import { categoryColor } from '../lib/colors';
import Reactor, { type ReactorState } from './Reactor';

interface Props {
  categories: Array<{ name: string; count: number }>;
  categoryNames: string[];
  activeCategory: string | null;
  onCategory: (c: string | null) => void;
  reactorState: ReactorState;
  /** Click-to-activate: the orb is a control, not a picture. */
  orbHint: string;
  orbBusy: boolean;
  onOrbActivate: () => void;
  amplitude: number;
  muted: boolean;
  reducedMotion: boolean;
  voice: VoiceStatus | null;
  providers: ProviderStatus[];
  lowPower: boolean;
  onLowPower: (v: boolean) => void;
  options: { labels: boolean; focusMode: boolean; holo: boolean; reflex: boolean };
  onOptions: (o: Props['options']) => void;
  frameStats: { fps: number; drawMs: number } | null;
  connected: boolean;
}

export default function RightRail(props: Props): JSX.Element {
  const gemini = props.providers.find((p) => p.endpointType === 'GOOGLE_GEMINI_LIVE');
  const nimHealthy = props.providers.filter((p) => p.endpointType === 'NVIDIA_NIM' && p.health === 'HEALTHY').length;
  const voiceLabel = props.voice ? props.voice.state.toLowerCase() : 'unknown';
  return (
    <div className="right-rail">
      <section className="panel">
        <div className="panel-head">
          <span className="panel-title">Filter</span>
          {props.activeCategory && (
            <button type="button" className="btn small ghost" onClick={() => props.onCategory(null)}>
              clear
            </button>
          )}
        </div>
        <div className="hub-list">
          {props.categories.slice(0, 10).map((cat) => (
            <button
              key={cat.name}
              type="button"
              className={`row ${props.activeCategory === cat.name ? 'selected' : ''}`}
              onClick={() => props.onCategory(props.activeCategory === cat.name ? null : cat.name)}
            >
              <span className="dot" style={{ background: categoryColor(cat.name, props.categoryNames), color: categoryColor(cat.name, props.categoryNames) }} />
              <span className="name" style={{ textTransform: 'none', letterSpacing: 0 }}>
                {cat.name}
              </span>
              <span className="count">{cat.count}</span>
            </button>
          ))}
          {props.categories.length === 0 && <p className="hint" style={{ padding: '0 6px 8px' }}>No categories yet.</p>}
        </div>
      </section>

      <section className="panel">
        <Reactor
          state={props.reactorState}
          amplitude={props.amplitude}
          muted={props.muted}
          reducedMotion={props.reducedMotion}
          label={voiceLabel}
          hint={props.orbHint}
          busy={props.orbBusy}
          onActivate={props.onOrbActivate}
        />
      </section>

      <section className="panel">
        <div className="monitoring-bar">
          <span className="left">
            <span className="status-dot" style={{ background: props.connected ? '#2fd8c4' : '#ff6b6b', color: props.connected ? '#2fd8c4' : '#ff6b6b' }} />
            {props.connected ? 'Monitoring' : 'Reconnecting'}
          </span>
          <span className="dim mono">{gemini?.health === 'HEALTHY' ? 'GEMINI LIVE' : gemini?.modelId?.startsWith('SET_') ? 'GEMINI · CONFIG' : gemini?.health ?? 'GEMINI'}</span>
        </div>
        <div className="option-row" style={{ borderTop: '1px solid rgba(64,120,140,.12)' }}>
          <span>NIM workers</span>
          <span className={nimHealthy > 0 ? 'mono' : 'mono dim'}>{nimHealthy > 0 ? `${nimHealthy} healthy` : 'not configured'}</span>
        </div>
        <div className="option-row">
          <span>Graph fps</span>
          <span className="mono">{props.frameStats ? `${props.frameStats.fps} · ${props.frameStats.drawMs}ms` : '—'}</span>
        </div>
      </section>

      <section className="panel">
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="seg" role="group" aria-label="Display mode">
            <button type="button" className="on">
              Ring
            </button>
            <button type="button" onClick={props.onLowPower ? () => props.onLowPower(!props.lowPower) : undefined} className={props.lowPower ? 'on' : ''}>
              Cube
            </button>
            <button type="button" onClick={() => props.onOptions({ ...props.options, focusMode: !props.options.focusMode })}>
              Face
            </button>
          </div>
          <div className="option-row" style={{ borderTop: 'none', padding: 0 }}>
            <span>Low-power</span>
            <button type="button" className={`btn small ${props.lowPower ? 'active' : ''}`} onClick={() => props.onLowPower(!props.lowPower)} aria-pressed={props.lowPower}>
              {props.lowPower ? 'on' : 'off'}
            </button>
          </div>
          <div className="option-row" style={{ borderTop: 'none', padding: 0 }}>
            <span>Eyes · labels</span>
            <button type="button" className={`btn small ${props.options.labels ? 'active' : ''}`} onClick={() => props.onOptions({ ...props.options, labels: !props.options.labels })} aria-pressed={props.options.labels}>
              {props.options.labels ? 'on' : 'off'}
            </button>
          </div>
          <div className="option-row" style={{ borderTop: 'none', padding: 0 }}>
            <span>Holo · glow</span>
            <button type="button" className={`btn small ${props.options.holo ? 'active' : ''}`} onClick={() => props.onOptions({ ...props.options, holo: !props.options.holo })} aria-pressed={props.options.holo}>
              {props.options.holo ? 'on' : 'off'}
            </button>
          </div>
          <div className="option-row" style={{ borderTop: 'none', padding: 0 }}>
            <span>Focus mode</span>
            <button type="button" className={`btn small ${props.options.focusMode ? 'active' : ''}`} onClick={() => props.onOptions({ ...props.options, focusMode: !props.options.focusMode })} aria-pressed={props.options.focusMode}>
              {props.options.focusMode ? 'on' : 'off'}
            </button>
          </div>
          <div className="option-row" style={{ borderTop: 'none', padding: 0 }}>
            <span>Reflex · pulse</span>
            <button type="button" className={`btn small ${props.options.reflex ? 'active' : ''}`} onClick={() => props.onOptions({ ...props.options, reflex: !props.options.reflex })} aria-pressed={props.options.reflex}>
              {props.options.reflex ? 'on' : 'off'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
