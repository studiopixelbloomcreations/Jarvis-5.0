import { useState } from 'react';
import { api, post } from '../lib/api';

interface Incident {
  id: string;
  createdAt: string;
  status: string;
  component: string;
  taskId: string | null;
  expected: string;
  observed: string;
  sanitizedError: string;
  impact: string;
  rootCause: string;
  attemptsJson: string;
  fixReference: string | null;
  regressionTestId: string | null;
}

interface AuditRow {
  ts: string;
  actor: string;
  action: string;
  capability: string | null;
  target: string | null;
  decision: string | null;
  detail: string | null;
}

export default function IncidentsPanel({
  incidents,
  audit,
  backups,
  onRefresh,
  onClose
}: {
  incidents: Incident[];
  audit: AuditRow[];
  backups: Array<{ file: string; size: number; createdAt: string }>;
  onRefresh: () => void;
  onClose: () => void;
}): JSX.Element {
  const [hypothesis, setHypothesis] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Incidents and audit">
      <div className="sheet">
        <div className="sheet-head">
          <span className="sheet-title">Incidents · Audit · Backups</span>
          <button type="button" className="btn small ghost" onClick={onClose} aria-label="Close incidents panel">✕</button>
        </div>
        <div className="sheet-body">
          {message && <p className="hint" style={{ marginBottom: 8 }}>{message}</p>}
          <div className="block">
            <h4>Backups</h4>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                void post<{ summary?: string }>('/api/backup', {}).then((r) => {
                  setMessage(r.summary ?? 'Backup created.');
                  onRefresh();
                });
              }}
            >
              Create backup now
            </button>
            <ul className="plain" style={{ marginTop: 8 }}>
              {backups.slice(0, 6).map((b) => (
                <li key={b.file}>
                  <span className="mono">{b.file}</span> <span className="dim">{Math.round(b.size / 1024)} KB · {new Date(b.createdAt).toLocaleString()}</span>
                </li>
              ))}
              {backups.length === 0 && <li className="dim">No backups yet.</li>}
            </ul>
          </div>

          <div className="block">
            <h4>Incidents ({incidents.length})</h4>
            <p className="hint">A proposed fix stays HYPOTHESIS / FIXED_UNVERIFIED until a regression test id and repeatable evidence are recorded.</p>
            {incidents.length === 0 && <p className="hint">No incidents recorded.</p>}
            {incidents.map((inc) => (
              <div key={inc.id} className="block" style={{ marginTop: 8 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                  <span className="chip mono">{inc.id}</span>
                  <span className={`chip ${inc.status === 'VERIFIED' ? 'ok' : inc.status === 'OPEN' || inc.status === 'REGRESSION' ? 'warn' : ''}`}>{inc.status}</span>
                  <span className="chip">{inc.impact}</span>
                  <span className="chip">{inc.component}</span>
                  <span className="chip mono">root cause: {inc.rootCause}</span>
                </div>
                <div className="kv">
                  <dt>Expected</dt>
                  <dd>{inc.expected}</dd>
                  <dt>Observed</dt>
                  <dd>{inc.observed}</dd>
                  <dt>Error</dt>
                  <dd className="mono" style={{ fontSize: 11 }}>{inc.sanitizedError.slice(0, 400)}</dd>
                  {inc.taskId && (<><dt>Task</dt><dd className="mono">{inc.taskId}</dd></>)}
                  {inc.regressionTestId && (<><dt>Regression test</dt><dd className="mono">{inc.regressionTestId}</dd></>)}
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  <input
                    className="text-input"
                    style={{ flex: 1, minWidth: 180 }}
                    placeholder="Root-cause hypothesis (kept as hypothesis)"
                    value={hypothesis[inc.id] ?? ''}
                    onChange={(e) => setHypothesis({ ...hypothesis, [inc.id]: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      void post(`/api/incidents/${inc.id}/hypothesis`, { hypothesis: hypothesis[inc.id] ?? '' }).then(() => {
                        setMessage('Hypothesis recorded (not a verified fix).');
                        onRefresh();
                      });
                    }}
                  >
                    Record hypothesis
                  </button>
                  <input
                    className="text-input"
                    style={{ width: 190 }}
                    placeholder="regression test id"
                    value={hypothesis[`${inc.id}:test`] ?? ''}
                    onChange={(e) => setHypothesis({ ...hypothesis, [`${inc.id}:test`]: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      void post(`/api/incidents/${inc.id}/verify`, {
                        regressionTestId: hypothesis[`${inc.id}:test`] ?? '',
                        evidence: ['manual entry by owner']
                      }).then((r: unknown) => {
                        setMessage(JSON.stringify(r).slice(0, 200));
                        onRefresh();
                      });
                    }}
                  >
                    Verify
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="block">
            <h4>Audit trail (latest 200)</h4>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
              <thead>
                <tr style={{ color: 'var(--dim)', textAlign: 'left' }}>
                  <th style={{ fontWeight: 500 }}>Time</th>
                  <th style={{ fontWeight: 500 }}>Actor</th>
                  <th style={{ fontWeight: 500 }}>Action</th>
                  <th style={{ fontWeight: 500 }}>Capability</th>
                  <th style={{ fontWeight: 500 }}>Decision</th>
                </tr>
              </thead>
              <tbody>
                {audit.slice(0, 60).map((a, i) => (
                  <tr key={i} style={{ borderTop: '1px solid rgba(64,120,140,.1)' }}>
                    <td className="mono dim">{new Date(a.ts).toLocaleTimeString()}</td>
                    <td>{a.actor}</td>
                    <td className="mono">{a.action}</td>
                    <td className="dim">{a.capability ?? '—'}</td>
                    <td className={a.decision === 'DENY' ? 'bad' : ''}>{a.decision ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
