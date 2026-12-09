import { useMemo } from 'react';
import type { GraphNode, StatusResponse } from '../lib/types';
import { categoryColor } from '../lib/colors';

interface Props {
  status: StatusResponse | null;
  nodeCount: number;
  edgeCount: number;
  query: string;
  onQuery: (q: string) => void;
  onFit: () => void;
  selectedNode: GraphNode | null;
  neighbours: GraphNode[];
  hubs: Array<{ name: string; count: number }>;
  categoryNames: string[];
  onHub: (category: string) => void;
  onRefreshHubs: () => void;
  repel: number;
  linkLength: number;
  onRepel: (v: number) => void;
  onLinkLength: (v: number) => void;
  onOpenSource: () => void;
  /** Opens the insights sheet (structure, communities, hygiene). Optional for embedders. */
  onOpenInsights?: () => void;
}

export default function LeftRail(props: Props): JSX.Element {
  const { status, selectedNode, neighbours } = props;
  const connectionLabel = useMemo(() => {
    if (!status) return 'connecting…';
    // The graph is what is rendered; the status total is what is stored. Say both when a filter is
    // narrowing the view, so the header never claims to show more than it does.
    const total = status.counts.notes;
    const shown = props.nodeCount;
    const notes = shown === total ? `${shown} notes` : `${shown} of ${total} notes`;
    return `${notes} · ${props.edgeCount} connections`;
  }, [status, props.edgeCount, props.nodeCount]);

  return (
    <div className="left-rail">
      <section className="panel brand">
        <div className="brand-row">
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-title">J.A.R.V.I.S. OS</span>
        </div>
        <div className="brand-meta">{connectionLabel}</div>
        <div className="brand-actions">
          <button type="button" className="btn small" onClick={props.onFit}>
            <span aria-hidden="true">⊙</span> Fit 3D Galaxy
          </button>
          <button type="button" className="btn small ghost" onClick={() => window.dispatchEvent(new CustomEvent('jarvis:open-workshop'))}>
            Workshop
          </button>
          {props.onOpenInsights && (
            <button type="button" className="btn small ghost" onClick={props.onOpenInsights} title="Brain structure, communities and knowledge hygiene">
              Insights
            </button>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="search-wrap">
          <span className="search-icon" aria-hidden="true">⌕</span>
          <input
            className="search-input"
            placeholder="Search the brain…"
            value={props.query}
            onChange={(e) => props.onQuery(e.target.value)}
            aria-label="Search indexed notes"
          />
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <span className="panel-title">Inspector</span>
          {selectedNode && <span className="chip cyan">{selectedNode.category}</span>}
        </div>
        <div className="inspector">
          {selectedNode ? (
            <>
              <h3>{selectedNode.title}</h3>
              <div className="meta">
                <span className="chip">{neighbours.length} neighbours</span>
                <span className="chip mono">{selectedNode.id.slice(0, 12)}</span>
                <span className="chip">{selectedNode.sourceKind}</span>
              </div>
              <div className="excerpt">{selectedNode.excerpt || 'No excerpt available.'}</div>
              <button type="button" className="btn small" onClick={props.onOpenSource}>
                Open source excerpt
              </button>
              <div className="hint mono" style={{ fontSize: 10, wordBreak: 'break-all' }}>
                {selectedNode.sourcePath ?? selectedNode.provenance}
              </div>
            </>
          ) : (
            <p className="hint">
              Click a node to focus it — only that node and its connections light up, and you can read its note here. Shift-click a
              second node to trace the path.
            </p>
          )}
        </div>
      </section>

      <section className="panel scroll-y" style={{ minHeight: 0 }}>
        <div className="panel-head">
          <span className="panel-title">Top hubs</span>
          <button type="button" className="btn small ghost" onClick={props.onRefreshHubs}>
            Refresh
          </button>
        </div>
        <div className="hub-list">
          {props.hubs.slice(0, 9).map((hub) => (
            <button key={hub.name} type="button" className="row" onClick={() => props.onHub(hub.name)}>
              <span className="dot" style={{ background: categoryColor(hub.name, props.categoryNames), color: categoryColor(hub.name, props.categoryNames) }} />
              <span className="name">{hub.name}</span>
              <span className="count">{hub.count}</span>
            </button>
          ))}
          {props.hubs.length === 0 && <p className="hint">No indexed notes yet. Index a folder from Settings → Knowledge.</p>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <span className="panel-title">Forces</span>
        </div>
        <div className="panel-body" style={{ paddingTop: 0 }}>
          <label className="force-row">
            <span className="dim">Repel</span>
            <input type="range" min={0} max={100} value={props.repel} onChange={(e) => props.onRepel(Number(e.target.value))} aria-label="Repel force" />
          </label>
          <label className="force-row">
            <span className="dim">Link length</span>
            <input type="range" min={0} max={100} value={props.linkLength} onChange={(e) => props.onLinkLength(Number(e.target.value))} aria-label="Link length" />
          </label>
        </div>
      </section>
    </div>
  );
}
