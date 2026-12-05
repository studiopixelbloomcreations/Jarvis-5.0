interface Props {
  view: 'orbit' | 'top' | 'fit';
  onView: (v: 'orbit' | 'top' | 'fit') => void;
  onLearn: () => void;
  learnBusy: boolean;
}

export default function TopControls({ view, onView, onLearn, learnBusy }: Props): JSX.Element {
  return (
    <div className="top-controls" role="toolbar" aria-label="Galaxy view controls">
      <button type="button" className={`btn ${view === 'fit' ? 'active' : ''}`} onClick={() => onView('fit')}>
        <span aria-hidden="true">⊙</span> Fit
      </button>
      <button type="button" className={`btn ${view === 'orbit' ? 'active' : ''}`} onClick={() => onView('orbit')}>
        <span aria-hidden="true">⟳</span> Orbit
      </button>
      <button type="button" className={`btn ${view === 'top' ? 'active' : ''}`} onClick={() => onView('top')}>
        <span aria-hidden="true">⇡</span> Top View
      </button>
      <button type="button" className="btn primary" onClick={onLearn} disabled={learnBusy}>
        <span aria-hidden="true">✦</span> {learnBusy ? 'Indexing…' : 'LEARN'}
      </button>
    </div>
  );
}
