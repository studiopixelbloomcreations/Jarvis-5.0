import type { GraphAnalytics, KnowledgeHealth } from '../lib/types';

interface Props {
  analytics: GraphAnalytics | null;
  health: KnowledgeHealth | null;
  busy: boolean;
  error: string | null;
  onRefresh: () => void;
  onSelectNode: (id: string) => void;
  onSelectCommunity: (ids: string[]) => void;
  onClose: () => void;
}

const pct = (value: number): string => `${(value * 100).toFixed(1)}%`;

/**
 * Brain insights: structure, communities, bridges and knowledge hygiene.
 *
 * All numbers arrive from /api/graph/analytics and /api/knowledge/health, which compute them
 * from the notes and links tables at request time. Selecting a community selects its real node
 * ids in the galaxy — the panel never fabricates a cluster.
 */
export default function InsightsPanel({ analytics, health, busy, error, onRefresh, onSelectNode, onSelectCommunity, onClose }: Props): JSX.Element {
  const communities = analytics?.communities ?? [];
  const hygiene = health?.totals;

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Brain insights">
      <div className="sheet" style={{ width: 'min(1120px, 95vw)', maxHeight: '88vh' }}>
        <div className="sheet-head">
          <span className="sheet-title">Insights · brain structure &amp; knowledge hygiene</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn small" onClick={onRefresh} disabled={busy}>
              {busy ? 'Scanning…' : 'Re-scan'}
            </button>
            <button type="button" className="btn small ghost" onClick={onClose} aria-label="Close insights">
              ✕
            </button>
          </div>
        </div>

        <div className="sheet-body" style={{ display: 'grid', gap: 16 }}>
          {error && <p className="chip bad">Could not load insights: {error}</p>}
          {!analytics && !error && <p className="hint">Reading the graph…</p>}

          {analytics && (
            <>
              <div className="metric-grid">
                <Metric label="Notes" value={String(analytics.nodeCount)} />
                <Metric label="Unique links" value={String(analytics.edgeCount)} />
                <Metric label="Density" value={pct(analytics.density)} />
                <Metric label="Components" value={`${analytics.components}`} hint={`largest ${analytics.largestComponent}`} />
                <Metric label="Communities" value={String(communities.length)} />
                <Metric label="Orphans" value={String(analytics.orphans.length)} tone={analytics.orphans.length > 0 ? 'warn' : 'ok'} />
              </div>

              <div className="insight-columns">
                <section className="block">
                  <h4>Communities — select one to light it up in the galaxy</h4>
                  <div className="insight-list">
                    {communities.slice(0, 14).map((community) => (
                      <button key={community.id} type="button" className="insight-row" onClick={() => onSelectCommunity(community.members)}>
                        <span className="hue-dot" style={{ background: `hsl(${community.hue} 80% 60%)` }} />
                        <span className="insight-name">{community.label}</span>
                        <span className="chip mono">{community.size} nodes</span>
                        {community.truncated && <span className="chip warn">capped</span>}
                      </button>
                    ))}
                    {communities.length === 0 && <p className="hint">No communities — the graph is empty.</p>}
                  </div>
                </section>

                <section className="block">
                  <h4>Hubs — highest real degree</h4>
                  <div className="insight-list">
                    {analytics.hubs.map((hub) => (
                      <button key={hub.id} type="button" className="insight-row" onClick={() => onSelectNode(hub.id)}>
                        <span className="insight-name">{hub.title}</span>
                        <span className="chip">{hub.category}</span>
                        <span className="chip cyan mono">{hub.degree}</span>
                      </button>
                    ))}
                    {analytics.hubs.length === 0 && <p className="hint">No connected notes yet.</p>}
                  </div>
                </section>

                <section className="block">
                  <h4>Bridges — notes that span communities</h4>
                  <div className="insight-list">
                    {analytics.bridges.map((bridge) => (
                      <button key={bridge.id} type="button" className="insight-row" onClick={() => onSelectNode(bridge.id)}>
                        <span className="insight-name">{bridge.title}</span>
                        <span className="chip warn mono">{bridge.communities} communities</span>
                        <span className="chip mono">{bridge.degree} links</span>
                      </button>
                    ))}
                    {analytics.bridges.length === 0 && <p className="hint">No note currently spans more than one community.</p>}
                  </div>
                </section>

                <section className="block">
                  <h4>Link kinds</h4>
                  <div className="insight-list">
                    {analytics.relations.map((relation) => (
                      <div key={relation.relation} className="insight-row static">
                        <span className="insight-name mono">{relation.relation}</span>
                        <span className="chip mono">{relation.count}</span>
                      </div>
                    ))}
                    {analytics.relations.length === 0 && <p className="hint">No links recorded.</p>}
                  </div>
                </section>
              </div>
            </>
          )}

          {health && hygiene && (
            <section className="block">
              <h4>Knowledge hygiene — from the notes and links tables</h4>
              <div className="metric-grid compact">
                <Metric label="Duplicate notes" value={String(hygiene.duplicates)} tone={hygiene.duplicates > 0 ? 'warn' : 'ok'} />
                <Metric label="Broken links" value={String(hygiene.brokenLinks)} tone={hygiene.brokenLinks > 0 ? 'bad' : 'ok'} />
                <Metric label="Stale (>30d)" value={String(hygiene.stale)} tone={hygiene.stale > 0 ? 'warn' : 'ok'} />
                <Metric label="Empty notes" value={String(hygiene.empty)} tone={hygiene.empty > 0 ? 'warn' : 'ok'} />
              </div>

              <div className="insight-columns">
                <div>
                  <h4 style={{ marginTop: 10 }}>Duplicates</h4>
                  {health.duplicateGroups.length === 0 && <p className="hint">No two notes share the same content hash.</p>}
                  {health.duplicateGroups.slice(0, 8).map((group) => (
                    <div key={group.contentHash} className="hint" style={{ marginBottom: 4 }}>
                      <span className="chip warn mono">{group.titles.length}×</span> {group.titles.join(' · ')}
                    </div>
                  ))}
                </div>
                <div>
                  <h4 style={{ marginTop: 10 }}>Broken links</h4>
                  {health.brokenLinks.length === 0 && <p className="hint">Every recorded link points at an existing note.</p>}
                  {health.brokenLinks.slice(0, 8).map((link) => (
                    <div key={`${link.fromId}-${link.toId}`} className="hint mono" style={{ marginBottom: 4 }}>
                      {link.fromId.slice(0, 12)} → {link.toId.slice(0, 12)} <span className="dim">({link.relation})</span>
                    </div>
                  ))}
                </div>
                <div>
                  <h4 style={{ marginTop: 10 }}>Orphans — nothing links to them</h4>
                  {health.orphans.length === 0 && <p className="hint">Every note is connected.</p>}
                  {health.orphans.slice(0, 10).map((note) => (
                    <button key={note.id} type="button" className="link-btn" style={{ display: 'block', marginBottom: 3 }} onClick={() => onSelectNode(note.id)}>
                      {note.title} <span className="dim">· {note.category}</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'ok' | 'warn' | 'bad' }): JSX.Element {
  const color = tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : tone === 'ok' ? 'var(--ok)' : 'var(--text-strong)';
  return (
    <div className="metric">
      <div className="metric-value" style={{ color }}>{value}</div>
      <div className="metric-label">{label}</div>
      {hint && <div className="metric-hint">{hint}</div>}
    </div>
  );
}
