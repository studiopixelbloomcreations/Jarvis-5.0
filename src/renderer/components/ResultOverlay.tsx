import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import type { ArtifactRef } from '../lib/types';

/**
 * The result overlay: a floating panel above the Knowledge Galaxy.
 *
 * It exists so a finished Workshop task can be inspected without leaving the graph. Everything it shows
 * comes from a persisted artifact fetched from the server - there is no local copy that could outlive the
 * database, and closing the panel never deletes the result.
 *
 * Rendering rules (the reason this file is defensive):
 *  - text, markdown and code are rendered as text; no HTML is ever injected;
 *  - tables render from structured rows, not from parsed text;
 *  - a download is offered only when the server says the permission check passed and the file exists.
 */

interface Props {
  artifactId: string;
  onClose: () => void;
  onOpenTask?: (taskId: string) => void;
}

const KIND_LABEL: Record<ArtifactRef['kind'], string> = {
  report: 'Report',
  markdown: 'Document',
  table: 'Table',
  json: 'JSON',
  code: 'Code',
  file: 'File',
  note: 'Note',
  memory: 'Memory'
};

const formatBytes = (bytes?: number): string => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/** Minimal, safe markdown: headings, bold, list items, fenced code, tables → plain elements. */
function renderMarkdown(text: string): JSX.Element[] {
  const blocks = text.split(/\n{2,}/);
  const out: JSX.Element[] = [];
  blocks.forEach((block, index) => {
    const lines = block.split('\n');
    if (/^```/.test(lines[0] ?? '')) {
      const body = lines.filter((l) => !/^```/.test(l)).join('\n');
      out.push(
        <pre className="result-code" key={index}>
          <code>{body}</code>
        </pre>
      );
      return;
    }
    if (/^\|/.test(lines[0] ?? '') && lines.length > 1) {
      const cells = lines
        .filter((l) => !/^\|[\s:|-]+\|$/.test(l))
        .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
      const [head, ...body] = cells;
      out.push(
        <table className="result-table" key={index}>
          <thead>
            <tr>{head?.map((c, i) => <th key={i}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {body.map((row, r) => (
              <tr key={r}>{row.map((c, i) => <td key={i}>{c}</td>)}</tr>
            ))}
          </tbody>
        </table>
      );
      return;
    }
    if (/^#{1,3}\s/.test(lines[0] ?? '')) {
      const level = (lines[0]!.match(/^#+/) ?? ['#'])[0].length;
      const body = lines[0]!.replace(/^#+\s*/, '');
      out.push(level === 1 ? <h2 key={index}>{body}</h2> : <h3 key={index}>{body}</h3>);
      return;
    }
    if (lines.every((l) => /^[-*]\s/.test(l))) {
      out.push(
        <ul key={index}>
          {lines.map((l, i) => (
            <li key={i}>{l.replace(/^[-*]\s*/, '')}</li>
          ))}
        </ul>
      );
      return;
    }
    out.push(<p key={index}>{block}</p>);
  });
  return out;
}

export default function ResultOverlay(props: Props): JSX.Element | null {
  const [artifact, setArtifact] = useState<ArtifactRef | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [download, setDownload] = useState(false);
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [minimised, setMinimised] = useState(false);
  const [copied, setCopied] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setArtifact(null);
    setError(null);
    setFilter('');
    api<{ artifact: ArtifactRef; download: boolean }>(`/api/artifacts/${props.artifactId}`)
      .then((res) => {
        if (cancelled) return;
        setArtifact(res.artifact);
        setDownload(res.download);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'The result could not be loaded.');
      });
    return () => {
      cancelled = true;
    };
  }, [props.artifactId]);

  // Focus the panel when it opens so keyboard users are inside the dialog, and Escape closes it.
  useEffect(() => {
    panel.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape') props.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.onClose, props.artifactId]);

  const text = artifact?.content ?? '';
  const rows = useMemo(() => {
    if (!artifact?.rows) return [];
    const needle = filter.trim().toLowerCase();
    if (!needle) return artifact.rows;
    return artifact.rows.filter((row) => Object.values(row).some((v) => String(v ?? '').toLowerCase().includes(needle)));
  }, [artifact, filter]);

  const copy = useCallback(async () => {
    if (!artifact) return;
    try {
      await navigator.clipboard.writeText(artifact.content ?? JSON.stringify(artifact.rows ?? {}, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }, [artifact]);

  const exportFile = useCallback(() => {
    if (!artifact) return;
    const body = artifact.content ?? JSON.stringify(artifact.rows ?? {}, null, 2);
    const ext = artifact.kind === 'json' ? 'json' : artifact.kind === 'table' || artifact.kind === 'code' ? 'txt' : 'md';
    const blob = new Blob([body], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${artifact.title.replace(/[^\w\d-]+/g, '-').slice(0, 60) || 'result'}.${ext}`;
    link.click();
    URL.revokeObjectURL(url);
  }, [artifact]);

  if (error) {
    return (
      <div className="result-overlay" role="dialog" aria-label="Task result" ref={panel} tabIndex={-1}>
        <header className="result-head">
          <span className="result-title">Result unavailable</span>
          <button type="button" className="result-btn" onClick={props.onClose} aria-label="Close result">
            ×
          </button>
        </header>
        <div className="result-body">
          <p className="result-error">{error}</p>
        </div>
      </div>
    );
  }

  if (!artifact) {
    return (
      <div className="result-overlay" role="dialog" aria-label="Task result loading" ref={panel} tabIndex={-1}>
        <div className="result-body">
          <p className="result-muted">Loading result…</p>
        </div>
      </div>
    );
  }

  // Narrowed once for the JSX below: `artifact` is state, and this render body reads it many times.
  const item = artifact as ArtifactRef;
  const itemRows = item.rows ?? [];

  return (
    <div
      className={`result-overlay${expanded ? ' expanded' : ''}${minimised ? ' minimised' : ''}`}
      role="dialog"
      aria-label={`Task result: ${item.title}`}
      ref={panel}
      tabIndex={-1}
    >
      <header className="result-head">
        <span className="result-kind">{KIND_LABEL[item.kind]}</span>
        <span className="result-title" title={item.title}>
          {item.title}
        </span>
        <span className="result-meta">
          {formatBytes(item.bytes)} · {new Date(item.createdAt).toLocaleTimeString()}
        </span>
        <div className="result-actions">
          <button type="button" className="result-btn" onClick={() => setMinimised((v) => !v)} aria-label={minimised ? 'Restore result' : 'Minimise result'}>
            {minimised ? '▢' : '–'}
          </button>
          <button type="button" className="result-btn" onClick={() => setExpanded((v) => !v)} aria-label={expanded ? 'Collapse result' : 'Expand result'}>
            {expanded ? '⤡' : '⤢'}
          </button>
          <button type="button" className="result-btn" onClick={() => void copy()} aria-label="Copy result">
            {copied ? '✓' : '⧉'}
          </button>
          <button type="button" className="result-btn" onClick={exportFile} aria-label="Export result">
            ↓
          </button>
          {props.onOpenTask && (
            <button type="button" className="result-btn" onClick={() => props.onOpenTask?.(item.taskId)} aria-label="Open task in Workshop">
              ⌕
            </button>
          )}
          <button type="button" className="result-btn" onClick={props.onClose} aria-label="Close result">
            ×
          </button>
        </div>
      </header>

      {!minimised && (
        <div className="result-body">
          {item.summary && <p className="result-summary">{item.summary}</p>}

          {itemRows.length > 0 && (
            <>
              <input
                className="result-filter"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={`Filter ${itemRows.length} entries…`}
                aria-label="Filter result rows"
              />
              <div className="result-scroll">
                <table className="result-table">
                  <thead>
                    <tr>{(item.columns ?? Object.keys(itemRows[0]!)).map((c) => <th key={c}>{c}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.map((row, i) => (
                      <tr key={i}>
                        {(item.columns ?? Object.keys(row)).map((c) => (
                          <td key={c}>{String(row[c] ?? '')}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length === 0 && <p className="result-muted">Nothing matches “{filter}”.</p>}
              </div>
            </>
          )}

          {item.kind === 'json' && text && <pre className="result-code">{text}</pre>}
          {item.kind === 'code' && text && (
            <pre className="result-code">
              <code data-language={item.language ?? 'text'}>{text}</code>
            </pre>
          )}
          {(item.kind === 'markdown' || item.kind === 'report') && text && <div className="result-prose">{renderMarkdown(text)}</div>}
          {item.kind === 'file' && (
            <p className="result-muted">
              {download ? `Saved to ${item.path}` : `File recorded at ${item.path ?? 'an unknown path'} — not currently readable under the permission scope.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
