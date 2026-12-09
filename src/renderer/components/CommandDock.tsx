import { useState, type KeyboardEvent } from 'react';
import type { VoiceStatus } from '../lib/types';

interface Props {
  busy: boolean;
  onSubmit: (text: string) => void;
  micState: 'idle' | 'requesting' | 'active' | 'denied' | 'error';
  onMic: () => void;
  onStop: () => void;
  voice: VoiceStatus | null;
  statusLine: string;
  onPanel: (panel: ActivePanel) => void;
}

export default function CommandDock(props: Props): JSX.Element {
  const [text, setText] = useState('');

  const submit = (): void => {
    const value = text.trim();
    if (!value || props.busy) return;
    props.onSubmit(value);
    setText('');
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') submit();
    if (e.key === 'Escape') props.onStop();
  };

  const micClass = props.micState === 'active' ? 'mic listening' : props.micState === 'denied' || props.micState === 'error' ? 'mic denied' : 'mic';

  return (
    <div className="dock">
      <div className="dock-inner">
        <input
          className="command"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder='Ask "remember me…" — ⌘K searches everything'
          aria-label="Command input"
        />
        <div className="dock-actions">
          <button type="button" className="circle" title="Open workshop" aria-label="Open workshop" onClick={() => props.onPanel('workshop')}>
            ◱
          </button>
          <button type="button" className={`circle ${props.voice?.state === 'UNCONFIGURED' ? 'dim' : ''}`} title={props.voice ? `Voice: ${props.voice.state}` : 'Voice'} aria-label="Voice status" onClick={() => props.onPanel('settings')}>
            EN
          </button>
          <button type="button" className="circle" title="Apps & MCP" aria-label="Apps and MCP" onClick={() => props.onPanel('apps')}>
            ▦
          </button>
          <button type="button" className="circle" title="Memory" aria-label="Memory" onClick={() => props.onPanel('memory')}>
            ◈
          </button>
          <button type="button" className="circle" title="Incidents and audit" aria-label="Incidents and audit" onClick={() => props.onPanel('incidents')}>
            ◑
          </button>
          <button type="button" className="circle" title="Evolution — agents, skills, failures, recovery" aria-label="Evolution" onClick={() => props.onPanel('evolution')}>
            ⟳
          </button>
          <button type="button" className="circle" title="Insights — brain structure and knowledge hygiene" aria-label="Insights" onClick={() => props.onPanel('insights')}>
            ◇
          </button>
          <button type="button" className="circle" title="Systems — measured runtime and ledger telemetry" aria-label="Systems" onClick={() => props.onPanel('systems')}>
            ▤
          </button>
          <button type="button" className="circle" title="Settings" aria-label="Settings" onClick={() => props.onPanel('settings')}>
            ⚙
          </button>
          <span className="divider" />
          <button type="button" className={micClass} onClick={props.onMic} title="Microphone" aria-label="Toggle microphone" aria-pressed={props.micState === 'active'}>
            {props.micState === 'active' ? '◉' : '🎙'}
          </button>
          <button type="button" className="send" onClick={submit} disabled={props.busy || !text.trim()} aria-label="Send command">
            ➤
          </button>
        </div>
      </div>
      <div className="dock-status" role="status" aria-live="polite">
        {props.busy ? 'executing…' : props.statusLine}
      </div>
    </div>
  );
}

export type ActivePanel = 'workshop' | 'apps' | 'settings' | 'memory' | 'incidents' | 'evolution' | 'insights' | 'systems';
