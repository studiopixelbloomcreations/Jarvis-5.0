import { useEffect, useState } from 'react';
import { api, del, post } from '../lib/api';
import type { CapabilityInfo, ProviderStatus } from '../lib/types';

interface Credential { id: string; label: string; masked: string; updatedAt: string }
interface Source { id: string; rootPath: string; lastScanAt: string | null }

export default function SettingsPanel({
  providers,
  capabilities,
  allowedRoots,
  emergencyStop,
  onRefresh,
  onClose
}: {
  providers: ProviderStatus[];
  capabilities: CapabilityInfo[];
  allowedRoots: string[];
  emergencyStop: boolean;
  onRefresh: () => void;
  onClose: () => void;
}): JSX.Element {
  const [tab, setTab] = useState<'models' | 'knowledge' | 'permissions' | 'voice'>('models');
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [newCred, setNewCred] = useState({ id: '', label: '', value: '' });
  const [indexPath, setIndexPath] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [voiceName, setVoiceName] = useState('Charon');
  const [search, setSearch] = useState({ provider: '', credentialRef: '' });

  useEffect(() => {
    void api<{ credentials: Credential[] }>('/api/credentials').then((r) => setCredentials(r.credentials));
    void api<{ sources: Source[] }>('/api/knowledge/sources').then((r) => setSources(r.sources));
    void api<{ settings: Record<string, string | null> }>('/api/settings').then((r) => {
      setVoiceName(r.settings['voice.voiceName'] ?? 'Charon');
      setSearch({ provider: r.settings['search.provider'] ?? '', credentialRef: r.settings['search.credentialRef'] ?? '' });
    });
  }, []);

  const saveProfile = async (profileId: string): Promise<void> => {
    setBusy(true);
    try {
      await post(`/api/models/${encodeURIComponent(profileId)}`, {
        modelId: draft[`${profileId}:modelId`] || undefined,
        baseUrl: draft[`${profileId}:baseUrl`] || undefined,
        credentialRef: draft[`${profileId}:credentialRef`] || undefined
      });
      setMessage(`Profile ${profileId} saved. Run a health check to verify access.`);
      onRefresh();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const health = async (profileId: string): Promise<void> => {
    setBusy(true);
    try {
      const r = await post<{ health: string; detail: string }>(`/api/models/${encodeURIComponent(profileId)}/health`, {});
      setMessage(`${profileId}: ${r.health} — ${r.detail}`);
      onRefresh();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Settings">
      <div className="sheet">
        <div className="sheet-head">
          <span className="sheet-title">Settings</span>
          <button type="button" className="btn small ghost" onClick={onClose} aria-label="Close settings">✕</button>
        </div>
        <div className="sheet-tabs">
          {(['models', 'knowledge', 'permissions', 'voice'] as const).map((t) => (
            <button key={t} type="button" className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>
        <div className="sheet-body">
          {message && <p className="hint" style={{ marginBottom: 10 }}>{message}</p>}

          {tab === 'models' && (
            <>
              <div className="block">
                <h4>Credentials (encrypted vault)</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.2fr 1.6fr auto', gap: 6 }}>
                  <input className="text-input" placeholder="id (e.g. nvidia-nim-primary)" value={newCred.id} onChange={(e) => setNewCred({ ...newCred, id: e.target.value })} />
                  <input className="text-input" placeholder="label" value={newCred.label} onChange={(e) => setNewCred({ ...newCred, label: e.target.value })} />
                  <input className="text-input" type="password" placeholder="secret value" value={newCred.value} onChange={(e) => setNewCred({ ...newCred, value: e.target.value })} />
                  <button
                    type="button"
                    className="btn small primary"
                    disabled={busy || !newCred.id || !newCred.label || !newCred.value}
                    onClick={() => {
                      void post('/api/credentials', newCred)
                        .then(() => api<{ credentials: Credential[] }>('/api/credentials'))
                        .then((r) => {
                          setCredentials(r.credentials);
                          setNewCred({ id: '', label: '', value: '' });
                          setMessage('Credential stored encrypted. Values are never returned by the API.');
                          onRefresh();
                        })
                        .catch((e: Error) => setMessage(e.message));
                    }}
                  >
                    Store
                  </button>
                </div>
                <ul className="plain" style={{ marginTop: 8 }}>
                  {credentials.map((c) => (
                    <li key={c.id}>
                      <span className="mono">{c.id}</span> · {c.label} · <span className="dim mono">{c.masked}</span>{' '}
                      <button type="button" className="btn small danger" onClick={() => void del(`/api/credentials/${c.id}`).then(() => api<{ credentials: Credential[] }>('/api/credentials')).then((r) => { setCredentials(r.credentials); onRefresh(); })}>
                        revoke
                      </button>
                    </li>
                  ))}
                  {credentials.length === 0 && <li className="dim">None stored.</li>}
                </ul>
              </div>

              <div className="block">
                <h4>Model profiles</h4>
                <p className="hint">Model ids must be the provider’s exact API ids. Placeholders beginning “SET_” are rejected for calls.</p>
                {providers.map((p) => (
                  <div key={p.providerId} className="tile" style={{ marginTop: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span className="name">{p.displayName}</span>
                      <span className={`chip ${p.health === 'HEALTHY' ? 'ok' : p.health === 'CONFIGURATION_REQUIRED' ? 'warn' : 'bad'}`}>{p.health}</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <input
                        className="text-input"
                        defaultValue={p.modelId}
                        placeholder="exact model id"
                        onChange={(e) => setDraft({ ...draft, [`${p.providerId}:modelId`]: e.target.value })}
                      />
                      <input
                        className="text-input"
                        defaultValue={p.baseUrl ?? ''}
                        placeholder="base url"
                        onChange={(e) => setDraft({ ...draft, [`${p.providerId}:baseUrl`]: e.target.value })}
                      />
                      <input
                        className="text-input"
                        defaultValue={p.credentialRef}
                        placeholder="credential ref"
                        onChange={(e) => setDraft({ ...draft, [`${p.providerId}:credentialRef`]: e.target.value })}
                      />
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="btn small" disabled={busy} onClick={() => void saveProfile(p.providerId)}>Save</button>
                        <button type="button" className="btn small" disabled={busy} onClick={() => void health(p.providerId)}>Health check</button>
                      </div>
                    </div>
                    {p.detail && <span className="hint">{p.detail}</span>}
                  </div>
                ))}
              </div>

              <div className="block">
                <h4>Web search provider</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6 }}>
                  <select className="text-input" value={search.provider} onChange={(e) => setSearch({ ...search, provider: e.target.value })}>
                    <option value="">not configured</option>
                    <option value="brave">Brave Search</option>
                  </select>
                  <input className="text-input" placeholder="credential ref" value={search.credentialRef} onChange={(e) => setSearch({ ...search, credentialRef: e.target.value })} />
                  <button
                    type="button"
                    className="btn small"
                    onClick={() =>
                      void post('/api/settings', { 'search.provider': search.provider, 'search.credentialRef': search.credentialRef }).then(() => {
                        setMessage('Search provider settings saved.');
                        onRefresh();
                      })
                    }
                  >
                    Save
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === 'knowledge' && (
            <>
              <div className="block">
                <h4>Allowed roots</h4>
                <ul className="plain">
                  {allowedRoots.map((r) => (
                    <li key={r} className="mono">{r}</li>
                  ))}
                </ul>
                <p className="hint">Paths outside these roots are rejected by the path guard (traversal, symlink escape and UNC attempts included).</p>
              </div>
              <div className="block">
                <h4>Index a folder</h4>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input className="text-input" placeholder="/absolute/path/inside/allowed/roots" value={indexPath} onChange={(e) => setIndexPath(e.target.value)} />
                  <button
                    type="button"
                    className="btn small primary"
                    disabled={busy || !indexPath}
                    onClick={() => {
                      setBusy(true);
                      void post<{ report: { scanned: number; inserted: number; updated: number; removed: number; errors: string[] } }>('/api/knowledge/index', { path: indexPath })
                        .then((r) => {
                          setMessage(`Indexed ${r.report.scanned} files (${r.report.inserted} new, ${r.report.updated} updated, ${r.report.removed} removed). ${r.report.errors.length} errors.`);
                          return api<{ sources: Source[] }>('/api/knowledge/sources');
                        })
                        .then((r) => setSources(r.sources))
                        .then(onRefresh)
                        .catch((e: Error) => setMessage(e.message))
                        .finally(() => setBusy(false));
                    }}
                  >
                    Index
                  </button>
                </div>
                <ul className="plain" style={{ marginTop: 8 }}>
                  {sources.map((s) => (
                    <li key={s.id}>
                      <span className="mono">{s.rootPath}</span> <span className="dim">{s.lastScanAt ? `scanned ${new Date(s.lastScanAt).toLocaleString()}` : 'never scanned'}</span>
                    </li>
                  ))}
                  {sources.length === 0 && <li className="dim">No sources indexed yet.</li>}
                </ul>
              </div>
            </>
          )}

          {tab === 'permissions' && (
            <>
              <div className="block">
                <h4>Emergency stop</h4>
                <p className="hint">When engaged, every mutating capability is refused immediately.</p>
                <button
                  type="button"
                  className={`btn small ${emergencyStop ? 'danger' : ''}`}
                  onClick={() => void post('/api/emergency-stop', { engage: !emergencyStop }).then(onRefresh)}
                >
                  {emergencyStop ? 'Release emergency stop' : 'Engage emergency stop'}
                </button>
              </div>
              <div className="block">
                <h4>Capabilities ({capabilities.length})</h4>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                  <thead>
                    <tr style={{ color: 'var(--dim)', textAlign: 'left' }}>
                      <th style={{ fontWeight: 500 }}>Capability</th>
                      <th style={{ fontWeight: 500 }}>Tier</th>
                      <th style={{ fontWeight: 500 }}>State</th>
                      <th style={{ fontWeight: 500 }}>Grant</th>
                    </tr>
                  </thead>
                  <tbody>
                    {capabilities.map((c) => (
                      <tr key={c.id} style={{ borderTop: '1px solid rgba(64,120,140,.1)' }}>
                        <td className="mono">{c.id}</td>
                        <td className="dim">{c.tier}</td>
                        <td className="dim">{c.state}</td>
                        <td style={{ display: 'flex', gap: 4 }}>
                          <button type="button" className="btn small" onClick={() => void post('/api/permissions', { capabilityId: c.id, scope: 'none', decision: 'ALLOW' }).then(onRefresh)}>
                            allow
                          </button>
                          <button type="button" className="btn small danger" onClick={() => void post('/api/permissions', { capabilityId: c.id, scope: 'none', decision: 'DENY' }).then(onRefresh)}>
                            deny
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {tab === 'voice' && (
            <div className="block">
              <h4>Gemini Live voice</h4>
              <p className="hint">
                The voice name and the model id are separate settings. No other speech provider is used anywhere in this application.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6, marginBottom: 8 }}>
                <input className="text-input" value={voiceName} onChange={(e) => setVoiceName(e.target.value)} aria-label="Voice name" />
                <button
                  type="button"
                  className="btn small"
                  onClick={() =>
                    void post('/api/settings', { 'voice.voiceName': voiceName }).then(() => {
                      setMessage('Voice name saved. It is used when a Gemini Live session starts.');
                      onRefresh();
                    })
                  }
                >
                  Save voice
                </button>
              </div>
              <p className="hint">
                “Charon” is a voice name, never a model id. Set the liveModelId on the <span className="mono">gemini.live</span> profile in
                the Models tab.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
