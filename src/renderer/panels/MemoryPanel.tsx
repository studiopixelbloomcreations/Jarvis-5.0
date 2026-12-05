import { useState } from 'react';
import { api, del, patch } from '../lib/api';

interface MemoryRow {
  id: string;
  class: string;
  key: string;
  value: string;
  confidence: number;
  provenance: string;
  status: string;
  createdAt: string;
}

export default function MemoryPanel({ memories, onRefresh, onClose }: { memories: MemoryRow[]; onRefresh: () => void; onClose: () => void }): JSX.Element {
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  const save = async (id: string): Promise<void> => {
    try {
      await patch(`/api/memory/${id}`, { value: editing[id] });
      setMessage('Memory updated.');
      onRefresh();
    } catch (e) {
      setMessage((e as Error).message);
    }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Memory">
      <div className="sheet">
        <div className="sheet-head">
          <span className="sheet-title">Memory</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <a className="btn small" href="/api/memory/export" onClick={(e) => {
              // Export requires the auth header, so fetch it explicitly.
              e.preventDefault();
              void api<unknown>('/api/memory/export').then((data) => {
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'jarvis-memory-export.json';
                a.click();
                URL.revokeObjectURL(url);
              });
            }}>Export</a>
            <button type="button" className="btn small ghost" onClick={onClose} aria-label="Close memory panel">✕</button>
          </div>
        </div>
        <div className="sheet-body">
          {message && <p className="hint" style={{ marginBottom: 8 }}>{message}</p>}
          <p className="hint" style={{ marginBottom: 10 }}>
            Every memory is editable, pausable and deletable. Provenance and confidence are stored with each record; secrets are
            filtered at capture time.
          </p>
          {memories.length === 0 && <p className="hint">Nothing stored yet. Say or type “remember that …”.</p>}
          {memories.map((m) => (
            <div key={m.id} className="block">
              <div style={{ display: 'flex', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
                <span className="chip cyan">{m.class}</span>
                <span className={`chip ${m.status === 'ACTIVE' ? 'ok' : 'warn'}`}>{m.status}</span>
                <span className="chip mono">{Math.round(m.confidence * 100)}%</span>
                <span className="chip mono">{m.id}</span>
              </div>
              <input
                className="text-input"
                value={editing[m.id] ?? m.value}
                onChange={(e) => setEditing({ ...editing, [m.id]: e.target.value })}
                aria-label={`Memory ${m.id}`}
              />
              <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn small" onClick={() => void save(m.id)}>Save</button>
                <button type="button" className="btn small" onClick={() => void patch(`/api/memory/${m.id}`, { status: m.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' }).then(onRefresh)}>
                  {m.status === 'ACTIVE' ? 'Pause' : 'Resume'}
                </button>
                <button type="button" className="btn small danger" onClick={() => void del(`/api/memory/${m.id}`).then(onRefresh)}>Delete</button>
                <span className="hint mono" style={{ fontSize: 10 }}>provenance: {m.provenance}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
