import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import type { Observability } from '../lib/types';

interface Props {
  onClose: () => void;
}

const secs = (total: number): string => {
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
};

const ms = (value: number | null): string => {
  if (value === null) return '—';
  return value >= 1_000 ? `${(value / 1_000).toFixed(2)} s` : `${value} ms`;
};

const pct = (value: number): string => `${(value * 100).toFixed(1)}%`;

/**
 * Systems panel: measured, not estimated.
 *
 * Every metric is fetched from /api/observability, which samples the running process and
 * aggregates the task, gate, model-run, queue and knowledge tables. The panel polls while it is
 * open and stops on unmount; it never animates a value it did not receive.
 */
export default function SystemsPanel({ onClose }: Props): JSX.Element {
  const [data, setData] = useState<Observability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  /** An in-flight sample must not update state after the sheet closes. */
  const mounted = useRef(true);

  const load = useCallback(async () => {
    try {
      const response = await api<Observability>('/api/observability');
      if (!mounted.current) return;
      setData(response);
      setError(null);
    } catch (err) {
      if (!mounted.current) return;
      setError((err as Error).message);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    const timer = setInterval(() => void load(), 5_000);
    return () => {
      mounted.current = false;
      clearInterval(timer);
    };
  }, [load]);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Systems">
      <div className="sheet" style={{ width: 'min(1080px, 95vw)', maxHeight: '88vh' }}>
        <div className="sheet-head">
          <span className="sheet-title">Systems · live measurements</span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {data && <span className="hint mono" style={{ fontSize: 10 }}>sampled {new Date(data.generatedAt).toLocaleTimeString()} · every 5 s</span>}
            <button type="button" className="btn small" onClick={() => void load()} disabled={loading}>
              Refresh
            </button>
            <button type="button" className="btn small ghost" onClick={onClose} aria-label="Close systems">
              ✕
            </button>
          </div>
        </div>

        <div className="sheet-body" style={{ display: 'grid', gap: 16 }}>
          {error && <p className="chip bad">Could not read telemetry: {error}</p>}
          {!data && !error && <p className="hint">Sampling the running process…</p>}

          {data && (
            <>
              <section className="block">
                <h4>Process</h4>
                <div className="metric-grid">
                  <Card label="Uptime" value={secs(data.process.uptimeSec)} />
                  <Card label="RSS memory" value={`${data.process.rssMb} MB`} />
                  <Card label="Heap used" value={`${data.process.heapUsedMb} / ${data.process.heapTotalMb} MB`} />
                  <Card label="External" value={`${data.process.externalMb} MB`} />
                  <Card label="Node" value={data.process.nodeVersion} mono />
                  <Card label="Platform" value={data.process.platform} mono />
                  <Card label="PID" value={String(data.process.pid)} mono />
                  <Card label="DB on disk" value={`${data.db.sizeMb} MB`} hint={`WAL ${data.db.walMb} MB`} />
                </div>
                <p className="hint mono" style={{ marginTop: 6, fontSize: 10, wordBreak: 'break-all' }}>{data.db.path}</p>
              </section>

              <section className="block">
                <h4>Tasks</h4>
                <div className="metric-grid compact">
                  <Card label="Total" value={String(data.tasks.total)} />
                  <Card label="Last 24 h" value={String(data.tasks.last24h)} />
                  <Card label="Avg duration" value={ms(data.tasks.avgDurationMs)} />
                  <Card label="p95 duration" value={ms(data.tasks.p95DurationMs)} />
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  {Object.entries(data.tasks.byStatus).sort((a, b) => b[1] - a[1]).map(([status, count]) => (
                    <span key={status} className={`chip ${status === 'COMPLETE' ? 'ok' : status === 'FAILED' || status === 'BLOCKED' ? 'bad' : 'warn'}`}>
                      {status} {count}
                    </span>
                  ))}
                  {Object.keys(data.tasks.byStatus).length === 0 && <span className="hint">No tasks recorded yet.</span>}
                </div>
              </section>

              <div className="insight-columns">
                <section className="block">
                  <h4>Verification gates — latest run per task</h4>
                  {data.gates.length === 0 && <p className="hint">No gate has run yet.</p>}
                  {data.gates.map((gate) => (
                    <div key={gate.gate} style={{ marginBottom: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span className="mono">{gate.gate.replace(/_/g, ' ')}</span>
                        <span className="dim">{gate.pass}/{gate.total} · {pct(gate.passRate)}</span>
                      </div>
                      <div className="bar" aria-hidden="true">
                        <span style={{ width: `${Math.round(gate.passRate * 100)}%` }} />
                      </div>
                    </div>
                  ))}
                </section>

                <section className="block">
                  <h4>Model runs</h4>
                  <div className="metric-grid compact">
                    <Card label="Runs" value={String(data.models.runs)} />
                    <Card label="OK" value={String(data.models.ok)} tone="ok" />
                    <Card label="Failed" value={String(data.models.failed)} tone={data.models.failed > 0 ? 'bad' : undefined} />
                    <Card label="p50 latency" value={ms(data.models.p50LatencyMs)} />
                    <Card label="p95 latency" value={ms(data.models.p95LatencyMs)} />
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, marginTop: 8 }}>
                    <thead>
                      <tr style={{ color: 'var(--dim)', textAlign: 'left' }}>
                        <th style={{ fontWeight: 500 }}>Stage</th>
                        <th style={{ fontWeight: 500 }}>Runs</th>
                        <th style={{ fontWeight: 500 }}>OK</th>
                        <th style={{ fontWeight: 500 }}>p50</th>
                        <th style={{ fontWeight: 500 }}>p95</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.models.byStage.map((stage) => (
                        <tr key={stage.stage} style={{ borderTop: '1px solid rgba(64,120,140,.12)' }}>
                          <td className="mono">{stage.stage}</td>
                          <td>{stage.count}</td>
                          <td>{stage.ok}</td>
                          <td>{ms(stage.p50)}</td>
                          <td>{ms(stage.p95)}</td>
                        </tr>
                      ))}
                      {data.models.byStage.length === 0 && (
                        <tr>
                          <td colSpan={5} className="hint">No model runs recorded. A run appears here only after a real provider call.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </section>
              </div>

              <section className="block">
                <h4>Queue, memory and reliability</h4>
                <div className="metric-grid compact">
                  <Card label="Queue pending" value={String(data.queue.pending)} tone={data.queue.pending > 0 ? 'warn' : 'ok'} />
                  <Card label="Queue running" value={String(data.queue.running)} />
                  <Card label="Queue failed" value={String(data.queue.failed)} tone={data.queue.failed > 0 ? 'bad' : 'ok'} />
                  <Card label="Oldest pending" value={data.queue.oldestPendingAt ? new Date(data.queue.oldestPendingAt).toLocaleString() : '—'} />
                  <Card label="Failures" value={`${data.failures.total}`} hint={`${data.failures.unresolved} open · ${data.failures.recurring} recurring`} />
                  <Card label="Incidents" value={`${data.incidents.total}`} hint={`${data.incidents.open} open`} />
                  <Card label="Notes" value={String(data.knowledge.notes)} />
                  <Card label="Edges" value={String(data.knowledge.edges)} />
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Card({ label, value, hint, tone, mono }: { label: string; value: string; hint?: string; tone?: 'ok' | 'warn' | 'bad'; mono?: boolean }): JSX.Element {
  const color = tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : tone === 'ok' ? 'var(--ok)' : 'var(--text-strong)';
  return (
    <div className="metric">
      <div className={`metric-value ${mono ? 'mono' : ''}`} style={{ color }}>{value}</div>
      <div className="metric-label">{label}</div>
      {hint && <div className="metric-hint">{hint}</div>}
    </div>
  );
}
