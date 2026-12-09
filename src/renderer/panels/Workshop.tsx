import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { TaskDetail, TaskSummary, TaskTimeline } from '../lib/types';

const STAGE_TEXT: Record<string, string> = {
  PLANNING: 'Queued',
  RUNNING: 'Running',
  AWAITING_TOOL: 'Awaiting tool',
  VERIFYING: 'Validating',
  COMPLETE: 'Completed'
};

interface Props {
  tasks: TaskSummary[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  refreshKey: number;
  onClose: () => void;
  onCancel: (id: string) => void;
  onOpenResult?: (id: string) => void;
}

interface BrainView {
  brain: { mainModel: string; configured: boolean; detail: string; registry: { mainModelListed: boolean; detail: string } | null; roles: number };
  routing: Array<{ role: string; modelId: string; note: string }>;
}

const duration = (ms: number | null | undefined): string => {
  if (ms === null || ms === undefined) return '—';
  return ms >= 1_000 ? `${(ms / 1_000).toFixed(1)} s` : `${ms} ms`;
};

const dotClass = (status: string): string => {
  if (['PASS', 'DONE', 'COMPLETE', 'RECORDED', 'STORED'].includes(status)) return 'ok';
  if (['FAIL', 'FAILED', 'BLOCKED', 'CANCELLED'].includes(status)) return 'bad';
  return 'warn';
};

export default function Workshop({ tasks, selectedId, onSelect, refreshKey, onClose, onCancel, onOpenResult }: Props): JSX.Element {
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [timeline, setTimeline] = useState<TaskTimeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brain, setBrain] = useState<BrainView | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<BrainView>('/api/orchestration')
      .then((b) => {
        // The strip is informational; ignore anything that is not the shape we expect.
        if (!cancelled && b && typeof b === 'object' && (b as BrainView).brain?.mainModel) setBrain(b);
      })
      .catch(() => {
        /* status strip is informational only */
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    api<TaskDetail>(`/api/tasks/${selectedId}`)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, refreshKey]);

  useEffect(() => {
    if (!selectedId) {
      setTimeline(null);
      return;
    }
    let cancelled = false;
    api<{ timeline: TaskTimeline }>(`/api/tasks/${selectedId}/timeline`)
      .then((response) => {
        // The timeline endpoint is newer than some fixtures; a payload without one is "no timeline".
        if (!cancelled) setTimeline(response?.timeline ?? null);
      })
      .catch(() => {
        if (!cancelled) setTimeline(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, refreshKey]);

  const exportResult = (): void => {
    if (!detail?.result) return;
    const blob = new Blob([JSON.stringify(detail.result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${detail.task.id}-result.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Task workshop">
      <div className="sheet">
        <div className="sheet-head">
          <span className="sheet-title">Workshop · Task Workbench</span>
          {brain && (
            <span className="hint mono" style={{ fontSize: 10.5, marginRight: 'auto', marginLeft: 12 }}>
              brain {brain.brain.mainModel} ·{' '}
              <span style={{ color: brain.brain.configured ? 'var(--ok, #46d39a)' : 'var(--bad)' }}>
                {brain.brain.configured ? 'configured' : 'unconfigured'}
              </span>{' '}
              · {brain.brain.roles} roles · catalogue{' '}
              {brain.brain.registry ? (brain.brain.registry.mainModelListed ? 'verified' : 'id not listed') : 'unchecked'}
            </span>
          )}
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn small" onClick={exportResult} disabled={!detail?.result}>
              Export JSON
            </button>
            <button type="button" className="btn small ghost" onClick={onClose} aria-label="Close workshop">
              ✕
            </button>
          </div>
        </div>
        <div className="sheet-body">
          <div className="block">
            <h4>Recent tasks</h4>
            <div className="task-list">
              {tasks.length === 0 && <p className="hint">No tasks yet. Issue a command from the dock.</p>}
              {tasks.map((t) => (
                <button key={t.id} type="button" className={`task-card ${selectedId === t.id ? 'sel' : ''}`} onClick={() => onSelect(t.id)}>
                  <span className="t">{t.summary || t.id}</span>
                  <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span className={`chip ${t.status === 'COMPLETE' ? 'ok' : t.status === 'BLOCKED' || t.status === 'FAILED' ? 'bad' : 'warn'}`}>{t.status}</span>
                    <span className="chip">{t.intent}</span>
                    <span className="chip">{t.risk}</span>
                    <span className="chip mono">{new Date(t.createdAt).toLocaleTimeString()}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          {error && <p className="chip bad">{error}</p>}
          {detail && (
            <>
              <div className="block">
                <h4>Request</h4>
                <p style={{ margin: '0 0 8px', fontSize: 12.5, color: 'var(--text-strong)' }}>{detail.task.requestText}</p>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                  <span className={`chip ${detail.task.status === 'COMPLETE' ? 'ok' : ['BLOCKED', 'FAILED'].includes(detail.task.status) ? 'bad' : 'warn'}`}>{detail.task.status}</span>
                  <span className="chip">{detail.task.intent}</span>
                  <span className="chip">{detail.task.risk}</span>
                  <span className="chip mono">{detail.task.id}</span>
                </div>
                <h4 style={{ marginTop: 10 }}>Acceptance criteria</h4>
                <ul className="plain">
                  {detail.task.criteria.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
                {['RUNNING', 'PLANNING', 'VERIFYING', 'WAITING_FOR_PERMISSION'].includes(detail.task.status) && (
                  <button type="button" className="btn small danger" style={{ marginTop: 8 }} onClick={() => onCancel(detail.task.id)}>
                    Cancel task
                  </button>
                )}
              </div>

              <div className="block">
                <h4>Plan &amp; agents</h4>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                  <thead>
                    <tr style={{ color: 'var(--dim)', textAlign: 'left' }}>
                      <th style={{ fontWeight: 500, paddingBottom: 4 }}>Step</th>
                      <th style={{ fontWeight: 500 }}>Agent</th>
                      <th style={{ fontWeight: 500 }}>Executor</th>
                      <th style={{ fontWeight: 500 }}>Model</th>
                      <th style={{ fontWeight: 500 }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.plan.steps.map((s) => (
                      <tr key={s.key} style={{ borderTop: '1px solid rgba(64,120,140,.12)' }}>
                        <td style={{ padding: '5px 0' }}>{s.title}</td>
                        <td className="mono">{s.agentId}</td>
                        <td className="dim">{s.executor}</td>
                        <td className="mono dim" style={{ wordBreak: 'break-all' }}>{s.modelId ?? s.profileId}</td>
                        <td>
                          <span className={`chip ${s.status === 'DONE' ? 'ok' : s.status === 'FAILED' || s.status === 'BLOCKED' ? 'bad' : 'warn'}`}>{s.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="block">
                <h4>Flight recorder · real ledger events</h4>
                {!timeline && <p className="hint">No timeline available for this task.</p>}
                {timeline && timeline.events.length > 0 && (
                  <>
                    <p className="hint" style={{ marginTop: -2 }}>
                      {timeline.events.length} timestamped events{timeline.totalMs !== null ? ` · ${duration(timeline.totalMs)} total` : ''}
                    </p>
                    <ol className="timeline">
                      {timeline.events.slice(0, 60).map((event, i) => (
                        <li key={`${event.at}-${i}`} className="tl-event">
                          <span className={`tl-dot ${dotClass(event.status)}`} aria-hidden="true" />
                          <div className="tl-body">
                            <div className="tl-title">
                              {event.title} <span className="chip mono">{event.type}</span>
                              {event.agentId && <span className="chip mono">{event.agentId}</span>}
                            </div>
                            <div className="tl-meta">
                              {new Date(event.at).toLocaleTimeString()} · {event.status}
                              {event.durationMs !== undefined && event.durationMs !== null ? ` · ${duration(event.durationMs)}` : ''}
                            </div>
                            {event.detail && <div className="tl-detail">{event.detail}</div>}
                          </div>
                        </li>
                      ))}
                    </ol>
                    {timeline.events.length > 60 && <p className="hint">Showing the first 60 of {timeline.events.length} events.</p>}
                  </>
                )}
              </div>

              <div className="block">
                <h4>Lifecycle</h4>
                {/*
                 * Rendered from the persisted transition log, not guessed from the current status: if a
                 * task never validated, this strip shows it never reached validating.
                 */}
                <div className="lifecycle">
                  {['PLANNING', 'RUNNING', 'AWAITING_TOOL', 'VERIFYING', 'COMPLETE'].map((stage) => {
                    const hit = (detail.transitions ?? []).find((t) => t.to === stage);
                    return (
                      <div key={stage} className={`lifecycle-step${hit ? ' reached' : ''}${detail.task.status === stage ? ' current' : ''}`}>
                        <span className="dot" />
                        <span className="label">{STAGE_TEXT[stage] ?? stage}</span>
                        <span className="at">{hit ? new Date(hit.at).toLocaleTimeString() : '—'}</span>
                      </div>
                    );
                  })}
                </div>
                {(detail.transitions ?? []).length > 0 && (
                  <ul className="plain transitions">
                    {detail.transitions!.slice(-8).map((t, i) => (
                      <li key={i}>
                        <span className="mono dim">{new Date(t.at).toLocaleTimeString()}</span>{' '}
                        <span className="mono">{t.from ?? 'new'} → {t.to}</span>
                        {t.reason && <span className="hint"> · {t.reason}</span>}
                      </li>
                    ))}
                  </ul>
                )}
                {(detail.transitions ?? []).length === 0 && <p className="hint">No transitions recorded for this task yet.</p>}
              </div>

              <div className="block">
                <h4>Four verification gates</h4>
                {detail.gates.length === 0 && <p className="hint">Gates run after execution completes.</p>}
                {detail.gates.map((g, i) => (
                  <div className="gate" key={`${g.gate}-${i}`}>
                    <span className={`chip ${g.status === 'PASS' ? 'ok' : g.status === 'FAIL' ? 'bad' : 'warn'}`}>{g.status}</span>
                    <div style={{ flex: 1 }}>
                      <div className="g-name">{g.gate.replace(/_/g, ' ')}</div>
                      <div className="hint">{g.detail}</div>
                      <ul className="plain" style={{ marginTop: 4 }}>
                        {g.checks.map((c, j) => (
                          <li key={j} style={{ color: c.pass ? 'var(--text)' : 'var(--bad)' }}>
                            {c.pass ? '✓' : '✗'} {c.name} — <span className="dim">{c.detail}</span>
                          </li>
                        ))}
                      </ul>
                      {g.reviewerAgentId && <div className="hint mono" style={{ fontSize: 10 }}>reviewer: {g.reviewerAgentId}</div>}
                    </div>
                  </div>
                ))}
              </div>

              {detail.result && (
                <div className="block">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <h4>Result</h4>
                    {onOpenResult && (
                      <button type="button" className="btn small" onClick={() => onOpenResult(detail.task.id)}>
                        View result overlay
                      </button>
                    )}
                  </div>
                  <p style={{ margin: '0 0 8px', fontSize: 12.5 }}>{detail.result.spokenSummary}</p>
                  {detail.result.blockers.length > 0 && (
                    <>
                      <h4 style={{ marginTop: 8 }}>Blockers</h4>
                      <ul className="plain">
                        {detail.result.blockers.map((b, i) => (
                          <li key={i}>
                            <span className="chip bad">{b.code}</span> {b.message}
                            {b.requiredAction && <div className="dim">↳ {b.requiredAction}</div>}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {detail.result.actualModels.length > 0 && (
                    <>
                      <h4 style={{ marginTop: 8 }}>Actual models used</h4>
                      <ul className="plain">
                        {detail.result.actualModels.map((m, i) => (
                          <li key={i}>
                            <span className="mono">{m.agentId}</span> → {m.modelId} <span className="dim">({m.provider}, {m.profileId})</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {detail.result.artifacts.length > 0 && (
                    <>
                      <h4 style={{ marginTop: 8 }}>Artifacts</h4>
                      <ul className="plain">
                        {detail.result.artifacts.map((a, i) => (
                          <li key={a.id ?? i}>
                            {onOpenResult ? (
                              <button type="button" className="link-btn" onClick={() => onOpenResult(detail.task.id)}>
                                {a.title}
                              </button>
                            ) : (
                              a.title
                            )}{' '}
                            <span className="mono dim">{a.kind}{a.byteSize ? ` · ${a.byteSize} B` : ''}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}

              <div className="block">
                <h4>Evidence ({detail.evidence.length})</h4>
                {detail.evidence.slice(0, 12).map((e) => (
                  <details key={e.id} style={{ marginBottom: 6 }}>
                    <summary style={{ cursor: 'pointer', fontSize: 11.5 }}>
                      <span className="chip cyan">{e.kind}</span> {e.title}
                    </summary>
                    <pre className="log" style={{ marginTop: 6 }}>{JSON.stringify(e.body, null, 2).slice(0, 2000)}</pre>
                  </details>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
