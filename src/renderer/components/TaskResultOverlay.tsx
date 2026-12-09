import { useEffect, useMemo, useState } from 'react';
import { api, getToken } from '../lib/api';
import { Markdown } from '../lib/markdown';
import type { ArtifactDetail, ArtifactRef, TaskDetail } from '../lib/types';

interface Props {
  taskId: string;
  onClose: () => void;
  onOpenWorkshop: (id: string) => void;
}

const kb = (bytes: number): string => (bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`);

const statusClass = (status: string): string =>
  status === 'COMPLETE' ? 'ok' : status === 'FAILED' || status === 'BLOCKED' ? 'bad' : 'warn';

/**
 * Result overlay over the Knowledge Galaxy.
 *
 * The galaxy stays alive behind it: this layer is pointer-transparent except for
 * the panel itself, so the graph keeps rendering and the owner can still focus a
 * node outside the panel. Content is fetched from the durable artifact store, so
 * reopening a task after a restart shows the same result.
 */
export default function TaskResultOverlay({ taskId, onClose, onOpenWorkshop }: Props): JSX.Element {
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [artifacts, setArtifacts] = useState<ArtifactRef[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [artifact, setArtifact] = useState<ArtifactDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setArtifact(null);
    setSelectedId(null);
    Promise.all([
      api<TaskDetail>(`/api/tasks/${taskId}`),
      api<{ artifacts: ArtifactRef[] }>(`/api/artifacts?taskId=${encodeURIComponent(taskId)}`)
    ])
      .then(([task, list]) => {
        if (cancelled) return;
        setDetail(task);
        setArtifacts(list.artifacts);
        const preferred =
          list.artifacts.find((a) => a.kind === 'markdown' && /report/i.test(a.title)) ??
          list.artifacts.find((a) => a.kind === 'markdown') ??
          list.artifacts[0];
        setSelectedId(preferred?.id ?? null);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  useEffect(() => {
    if (!selectedId) {
      setArtifact(null);
      return;
    }
    let cancelled = false;
    setArtifact(null);
    api<{ artifact: ArtifactDetail }>(`/api/artifacts/${encodeURIComponent(selectedId)}`)
      .then((r) => {
        if (!cancelled) setArtifact(r.artifact);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const status = detail?.task.status ?? 'PLANNING';
  const summary = detail?.result?.spokenSummary ?? '';
  const selected = useMemo(() => artifacts.find((a) => a.id === selectedId) ?? null, [artifacts, selectedId]);

  const copy = async (): Promise<void> => {
    if (!artifact) return;
    try {
      await navigator.clipboard.writeText(artifact.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch (e) {
      setError(`Copy failed: ${(e as Error).message}`);
    }
  };

  const download = async (): Promise<void> => {
    if (!artifact) return;
    try {
      const res = await fetch(`/api/artifacts/${encodeURIComponent(artifact.id)}/download`, {
        headers: { authorization: `Bearer ${getToken()}` }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const ext = artifact.mime.includes('json') ? '.json' : artifact.mime.includes('markdown') ? '.md' : '.txt';
      a.href = url;
      a.download = artifact.title.replace(/[^\w.-]+/g, '_') + ext;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(`Download failed: ${(e as Error).message}`);
    }
  };

  return (
    <div className="result-overlay" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="result-sheet panel" role="dialog" aria-modal="false" aria-label="Task result">
        <header className="result-head">
          <div style={{ minWidth: 0 }}>
            <div className="result-kicker">
              Task result
              <span className={`chip ${statusClass(status)}`}>{status}</span>
              <span className="chip mono">{taskId}</span>
            </div>
            <div className="result-request">{detail?.task.requestText ?? 'Loading task…'}</div>
          </div>
          <button type="button" className="btn small ghost" aria-label="Close task result" onClick={onClose}>✕</button>
        </header>

        {error && <p className="chip bad" style={{ margin: '8px 14px' }}>{error}</p>}

        {artifacts.length > 0 && (
          <div className="result-tabs" role="tablist" aria-label="Artifacts">
            {artifacts.map((a) => (
              <button
                key={a.id}
                type="button"
                role="tab"
                aria-selected={a.id === selectedId}
                className={`result-tab ${a.id === selectedId ? 'on' : ''}`}
                onClick={() => setSelectedId(a.id)}
                title={`${a.kind} · ${a.byteSize} bytes`}
              >
                {a.title}
              </button>
            ))}
          </div>
        )}

        <div className="result-toolbar">
          <span className="hint mono" style={{ fontSize: 10 }}>
            {selected ? `${selected.kind} · ${selected.mime} · ${kb(selected.byteSize)}` : loading ? 'loading artifact…' : 'no stored artifact'}
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn small" disabled={!artifact} onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button type="button" className="btn small" disabled={!artifact} onClick={() => void download()}>
              Download
            </button>
          </div>
        </div>

        <div className="result-body">
          {artifact ? (
            artifact.kind === 'markdown' ? (
              <Markdown text={artifact.content} />
            ) : (
              <pre className="artifact-code" aria-label={artifact.title}>{artifact.content}</pre>
            )
          ) : (
            !loading && (
              <div className="block">
                <h4>Outcome</h4>
                <p style={{ margin: '0 0 8px', fontSize: 12.5 }}>{summary || 'No persisted artifact exists for this task.'}</p>
                {detail?.result?.blockers.map((b, i) => (
                  <p key={i} className="hint"><span className="chip bad">{b.code}</span> {b.message}</p>
                ))}
              </div>
            )
          )}
          {detail?.result && detail.result.blockers.length > 0 && artifact && (
            <div className="block" style={{ marginTop: 12 }}>
              <h4>Blockers recorded by the task</h4>
              <ul className="plain">
                {detail.result.blockers.map((b, i) => (
                  <li key={i}><span className="chip bad">{b.code}</span> {b.message}{b.requiredAction ? <div className="dim">↳ {b.requiredAction}</div> : null}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <footer className="result-foot">
          <span className="hint">
            {detail?.result ? `${detail.result.evidence.length} evidence · ${detail.result.artifacts.length} artifact(s) · ${detail.result.verification.filter((g) => g.status === 'PASS').length}/4 gates passed` : 'Reading task ledger…'}
          </span>
          <button type="button" className="btn small ghost" onClick={() => onOpenWorkshop(taskId)}>
            Open in Workshop
          </button>
        </footer>
      </aside>
    </div>
  );
}
