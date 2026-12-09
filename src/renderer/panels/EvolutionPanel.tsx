import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { AgentPerformance, PlaybookReport } from '../lib/types';

/**
 * Evolution panel: the honest window into the self-evolving layer.
 *
 * Everything shown here is read from the server's own records — agents and their real run statistics,
 * skills with the lifecycle stage they actually reached, failures with their recurrence state, and
 * recoveries with their attempt counts. Nothing is computed in the browser, so the panel cannot
 * flatter the system.
 */

interface AgentRow {
  id: string;
  name: string;
  purpose: string;
  origin: string;
  status: string;
  tools: string[];
  parentId: string | null;
  stats: { runs: number; completed: number; failed: number; toolCalls: number; lastError: string | null };
}

interface SkillRow {
  id: string;
  name: string;
  status: string;
  requiredTools: string[];
  unitTests: Array<{ name: string; pass: boolean; detail: string }>;
  integrationTests: Array<{ name: string; pass: boolean; detail: string }>;
  verification: { at: string; testsPassed: number } | null;
  failureHistory: Array<{ at: string; stage: string; message: string }>;
}

interface FailureRow {
  id: string;
  category: string;
  message: string;
  toolOrSkill: string | null;
  recurring: boolean;
  resolved: boolean;
  rootCause: string | null;
  createdAt: string;
}

interface RecoveryRow {
  id: string;
  taskId: string;
  status: string;
  attempts: number;
  strategy: string;
  detail: string | null;
}

interface EvolutionPayload {
  failures: { total: number; unresolved: number; recurring: number; byCategory: Array<{ category: string; count: number }> };
  recentFailures: FailureRow[];
  agents: { total: number; byOrigin: Record<string, number>; byStatus: Record<string, number> };
  skills: { total: number; published: number; unverified: number; byStatus: Array<{ status: string; count: number }> };
  recovery: { total: number; pending: number; recovered: number; escalated: number };
  recentRecoveries: RecoveryRow[];
}

export interface EvolutionPanelProps {
  onClose: () => void;
}

const statusColor = (status: string): string => {
  if (['completed', 'PUBLISHED', 'RECOVERED'].includes(status)) return '#3ddc97';
  if (['failed', 'FAILED', 'ESCALATED'].includes(status)) return '#ff6b81';
  if (['blocked', 'PENDING', 'RETRYING', 'QUARANTINED'].includes(status)) return '#ffb454';
  return '#7fd4e8';
};

export default function EvolutionPanel({ onClose }: EvolutionPanelProps): JSX.Element {
  const [tab, setTab] = useState<'agents' | 'skills' | 'failures' | 'recovery' | 'performance' | 'playbooks'>('agents');
  const [evolution, setEvolution] = useState<EvolutionPayload | null>(null);
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [performance, setPerformance] = useState<AgentPerformance | null>(null);
  const [playbooks, setPlaybooks] = useState<PlaybookReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ name: '', purpose: '', tools: 'fs.list, fs.read' });
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ev, ag, sk] = await Promise.all([
        api<EvolutionPayload>('/api/evolution'),
        api<{ agents: AgentRow[] }>('/api/swarm/agents'),
        api<{ skills: SkillRow[] }>('/api/skills')
      ]);
      setEvolution(ev);
      setAgents(ag.agents);
      setSkills(sk.skills);
      // Secondary analytics: a failure here must not blank the core panel.
      const [pf, pb] = await Promise.all([
        api<AgentPerformance>('/api/swarm/performance').catch(() => null),
        api<PlaybookReport>('/api/playbooks').catch(() => null)
      ]);
      setPerformance(pf);
      setPlaybooks(pb);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const createAgent = async (): Promise<void> => {
    setNotice(null);
    try {
      await api('/api/swarm/agents', { method: 'POST', body: JSON.stringify({
        name: form.name,
        purpose: form.purpose,
        instructions: form.purpose,
        origin: 'user',
        tools: form.tools.split(',').map((t) => t.trim()).filter(Boolean)
      }) });
      setForm({ name: '', purpose: '', tools: 'fs.list, fs.read' });
      setNotice('Agent created. It stays idle until you run it — nothing is simulated.');
      await load();
    } catch (err) {
      setNotice(`Not created: ${(err as Error).message}`);
    }
  };

  const runAgent = async (agent: AgentRow): Promise<void> => {
    const objective = window.prompt(`Objective for "${agent.name}" (it will use only its own tools: ${agent.tools.join(', ') || 'none'})`);
    if (!objective) return;
    setNotice(`Running ${agent.name}…`);
    try {
      const result = await api<{ ok: boolean; error: string | null; traces: Array<{ tool: string; status: string }> }>(`/api/swarm/agents/${agent.id}/run`, { method: 'POST', body: JSON.stringify({ objective }) });
      setNotice(
        result.ok
          ? `${agent.name} finished with ${result.traces.filter((t) => t.status === 'OK').length} real tool call(s).`
          : `${agent.name} did not complete: ${result.error}`
      );
      await load();
    } catch (err) {
      setNotice(`Run failed: ${(err as Error).message}`);
    }
  };

  const publishSkill = async (skill: SkillRow): Promise<void> => {
    try {
      await api(`/api/skills/${skill.id}/publish`, { method: 'POST', body: JSON.stringify({}) });
      setNotice(`"${skill.name}" published — it passed its sandbox tests and was verified.`);
      await load();
    } catch (err) {
      setNotice(`Not published: ${(err as Error).message}`);
    }
  };

  const testSkill = async (skill: SkillRow): Promise<void> => {
    try {
      const result = await api<{ ok: boolean; error?: string }>(`/api/skills/${skill.id}/test`, { method: 'POST', body: JSON.stringify({}) });
      setNotice(result.ok ? `"${skill.name}" tests passed.` : `"${skill.name}" tests failed: ${result.error}`);
      await load();
    } catch (err) {
      setNotice(`Test run failed: ${(err as Error).message}`);
    }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Evolution">
      <div className="sheet" style={{ width: 'min(1080px, 94vw)', maxHeight: '86vh' }}>
        <div className="sheet-head">
          <span className="sheet-title">Evolution — agents, skills, failures, recovery</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn small" onClick={() => void load()} disabled={loading}>
              {loading ? 'Loading…' : 'Refresh'}
            </button>
            <button type="button" className="btn small ghost" onClick={onClose} aria-label="Close evolution">
              ✕
            </button>
          </div>
        </div>

        <div className="sheet-body" style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            {(['agents', 'skills', 'performance', 'playbooks', 'failures', 'recovery'] as const).map((name) => (
              <button key={name} type="button" className={`btn small ${tab === name ? 'active' : ''}`} style={{ textTransform: 'uppercase', letterSpacing: '0.12em' }} onClick={() => setTab(name)}>
                {name}
              </button>
            ))}
          </div>

          {error && <p className="hint" style={{ color: '#ff6b81' }}>Could not load: {error}</p>}
          {notice && <p className="hint mono" style={{ color: '#9ff0ff' }}>{notice}</p>}

          {evolution && (
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 11, color: '#8fb6c4' }}>
              <span>agents {evolution.agents.total}</span>
              <span>skills {evolution.skills.published}/{evolution.skills.total} published</span>
              <span>failures {evolution.failures.total} ({evolution.failures.unresolved} open, {evolution.failures.recurring} recurring)</span>
              <span>recovery {evolution.recovery.recovered} recovered · {evolution.recovery.escalated} escalated</span>
            </div>
          )}

          {tab === 'agents' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                <input className="input" placeholder="Agent name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label="Agent name" />
                <input className="input" placeholder="Purpose (what it must achieve)" value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} aria-label="Agent purpose" style={{ flex: 1, minWidth: 240 }} />
                <input className="input" placeholder="Tools: fs.list, fs.read" value={form.tools} onChange={(e) => setForm({ ...form, tools: e.target.value })} aria-label="Agent tools" />
                <button type="button" className="btn small" onClick={() => void createAgent()} disabled={!form.name || !form.purpose}>
                  Create agent
                </button>
              </div>
              <div style={{ display: 'grid', gap: 6, maxHeight: '44vh', overflowY: 'auto' }}>
                {agents.map((agent) => (
                  <div key={agent.id} className="task-card" style={{ cursor: 'default' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                      <strong style={{ fontSize: 12 }}>{agent.name}</strong>
                      <span style={{ fontSize: 10, color: statusColor(agent.status), letterSpacing: '0.08em' }}>{agent.status.toUpperCase()}</span>
                    </div>
                    <div className="hint" style={{ fontSize: 11 }}>{agent.purpose}</div>
                    <div className="hint mono" style={{ fontSize: 10 }}>
                      {agent.origin} · tools: {agent.tools.join(', ') || 'none'} · runs {agent.stats.runs} · ok {agent.stats.completed} · failed {agent.stats.failed} · tool calls {agent.stats.toolCalls}
                    </div>
                    {agent.stats.lastError && <div className="hint" style={{ fontSize: 10, color: '#ff6b81' }}>last error: {agent.stats.lastError}</div>}
                    {agent.origin !== 'catalogue' && (
                      <button type="button" className="btn small" style={{ marginTop: 6 }} onClick={() => void runAgent(agent)}>
                        Run with a real objective
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'skills' && (
            <div style={{ display: 'grid', gap: 6, maxHeight: '50vh', overflowY: 'auto' }}>
              {skills.length === 0 && <p className="hint">No skills yet. A skill must pass sandboxed tests and verification before it can be published.</p>}
              {skills.map((skill) => (
                <div key={skill.id} className="task-card" style={{ cursor: 'default' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                    <strong style={{ fontSize: 12 }}>{skill.name}</strong>
                    <span style={{ fontSize: 10, color: statusColor(skill.status), letterSpacing: '0.08em' }}>{skill.status}</span>
                  </div>
                  <div className="hint mono" style={{ fontSize: 10 }}>
                    tools: {skill.requiredTools.join(' → ')} · tests {[...skill.unitTests, ...skill.integrationTests].filter((t) => t.pass).length}/
                    {skill.unitTests.length + skill.integrationTests.length} passing
                    {skill.verification ? ` · verified ${new Date(skill.verification.at).toLocaleString()}` : ' · not verified'}
                  </div>
                  {skill.failureHistory.length > 0 && (
                    <div className="hint" style={{ fontSize: 10, color: '#ffb454' }}>last failure: {skill.failureHistory.at(-1)?.message.slice(0, 140)}</div>
                  )}
                  <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                    <button type="button" className="btn small" onClick={() => void testSkill(skill)}>
                      Re-run tests
                    </button>
                    {skill.status === 'VERIFIED' && (
                      <button type="button" className="btn small" onClick={() => void publishSkill(skill)}>
                        Publish
                      </button>
                    )}
                    {skill.status !== 'PUBLISHED' && skill.status !== 'VERIFIED' && (
                      <span className="hint" style={{ fontSize: 10 }}>not usable until verified and published</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'performance' && (
            <div style={{ display: 'grid', gap: 8 }}>
              {!performance && <p className="hint">Reading the step ledger…</p>}
              {performance && (
                <>
                  <div className="hint mono" style={{ fontSize: 11 }}>
                    {performance.totals.agents} agents · {performance.totals.steps} steps · {performance.totals.done} done · {performance.totals.failed} failed
                  </div>
                  <div style={{ maxHeight: '52vh', overflowY: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                      <thead>
                        <tr style={{ color: 'var(--dim)', textAlign: 'left' }}>
                          <th style={{ fontWeight: 500 }}>Agent</th>
                          <th style={{ fontWeight: 500 }}>Name</th>
                          <th style={{ fontWeight: 500 }}>Steps</th>
                          <th style={{ fontWeight: 500 }}>Done</th>
                          <th style={{ fontWeight: 500 }}>Failed</th>
                          <th style={{ fontWeight: 500 }}>Success</th>
                          <th style={{ fontWeight: 500 }}>Avg time</th>
                          <th style={{ fontWeight: 500 }}>Tools</th>
                          <th style={{ fontWeight: 500 }}>Last active</th>
                        </tr>
                      </thead>
                      <tbody>
                        {performance.rows.map((row) => (
                          <tr key={row.agentId} style={{ borderTop: '1px solid rgba(64,120,140,.12)' }}>
                            <td className="mono">{row.agentId}</td>
                            <td>{row.name}</td>
                            <td>{row.steps}</td>
                            <td>{row.done}</td>
                            <td style={{ color: row.failed > 0 ? '#ff6b81' : undefined }}>{row.failed}</td>
                            <td>{Math.round(row.successRate * 100)}%</td>
                            <td>{row.avgDurationMs === null ? '—' : `${(row.avgDurationMs / 1_000).toFixed(1)} s`}</td>
                            <td>{row.toolCalls}</td>
                            <td className="dim">{row.lastActivity ? new Date(row.lastActivity).toLocaleString() : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {performance.rows.length === 0 && <p className="hint">No step has executed yet, so there is no performance to rank.</p>}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'playbooks' && (
            <div style={{ display: 'grid', gap: 6, maxHeight: '52vh', overflowY: 'auto' }}>
              <p className="hint">
                Failure signatures grouped from the durable failure ledger. Only a row with a recorded verification claims a fix;
                everything else is labelled unverified on purpose.
              </p>
              {playbooks && (
                <div className="hint mono" style={{ fontSize: 11 }}>
                  {playbooks.totals.signatures} signatures · {playbooks.totals.verified} verified · {playbooks.totals.unresolved} unverified
                </div>
              )}
              {(playbooks?.playbooks ?? []).map((book) => (
                <div key={book.signature} className="task-card" style={{ cursor: 'default' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                    <strong style={{ fontSize: 12 }}>{book.category}</strong>
                    <span style={{ fontSize: 10, color: book.verified ? '#3ddc97' : '#ffb454', letterSpacing: '0.08em' }}>
                      {book.verified ? 'VERIFIED PLAYBOOK' : 'UNVERIFIED — no proven repair'}
                    </span>
                  </div>
                  <div className="hint mono" style={{ fontSize: 10, wordBreak: 'break-all' }}>{book.signature.slice(0, 140)}</div>
                  <div className="hint" style={{ fontSize: 11 }}>
                    {book.occurrences} occurrence(s){book.recurring ? ' · recurring' : ''} · last {new Date(book.lastSeen).toLocaleString()}
                  </div>
                  {book.rootCause && <div className="hint mono" style={{ fontSize: 10 }}>root cause: {book.rootCause.slice(0, 200)}</div>}
                  {book.repair && <div className="hint" style={{ fontSize: 10 }}>repair: {book.repair.slice(0, 200)}</div>}
                  {book.verification && <div className="hint" style={{ fontSize: 10 }}>verified by: {book.verification.slice(0, 200)}</div>}
                </div>
              ))}
              {(playbooks?.playbooks ?? []).length === 0 && <p className="hint">No failure has been recorded, so there is nothing to learn from yet.</p>}
            </div>
          )}

          {tab === 'failures' && (
            <div style={{ display: 'grid', gap: 6, maxHeight: '50vh', overflowY: 'auto' }}>
              {(evolution?.recentFailures ?? []).length === 0 && <p className="hint">No failures recorded — nothing has failed yet.</p>}
              {(evolution?.recentFailures ?? []).map((failure) => (
                <div key={failure.id} className="task-card" style={{ cursor: 'default' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                    <strong style={{ fontSize: 12 }}>{failure.category}{failure.toolOrSkill ? ` · ${failure.toolOrSkill}` : ''}</strong>
                    <span style={{ fontSize: 10, color: failure.resolved ? '#3ddc97' : failure.recurring ? '#ffb454' : '#ff6b81' }}>
                      {failure.resolved ? 'RESOLVED' : failure.recurring ? 'RECURRING' : 'OPEN'}
                    </span>
                  </div>
                  <div className="hint" style={{ fontSize: 11 }}>{failure.message.slice(0, 240)}</div>
                  {failure.rootCause && <div className="hint mono" style={{ fontSize: 10 }}>root cause: {failure.rootCause.slice(0, 160)}</div>}
                  <div className="hint mono" style={{ fontSize: 10 }}>{new Date(failure.createdAt).toLocaleString()}</div>
                </div>
              ))}
            </div>
          )}

          {tab === 'recovery' && (
            <div style={{ display: 'grid', gap: 6, maxHeight: '50vh', overflowY: 'auto' }}>
              {(evolution?.recentRecoveries ?? []).length === 0 && <p className="hint">No recoveries queued. Recovery rows appear when a task ends incomplete.</p>}
              {(evolution?.recentRecoveries ?? []).map((row) => (
                <div key={row.id} className="task-card" style={{ cursor: 'default' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                    <strong style={{ fontSize: 12 }}>{row.strategy}</strong>
                    <span style={{ fontSize: 10, color: statusColor(row.status) }}>{row.status}</span>
                  </div>
                  <div className="hint mono" style={{ fontSize: 10 }}>
                    task {row.taskId} · attempts {row.attempts}
                  </div>
                  {row.detail && <div className="hint" style={{ fontSize: 11 }}>{row.detail.slice(0, 200)}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
