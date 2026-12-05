import { useState } from 'react';
import { api, post } from '../lib/api';
import type { McpServerInfo } from '../lib/types';

interface DiscoveryState {
  ok: boolean;
  source: string;
  fetchedAt: string;
  entries: Array<{ name: string; description: string; publisher: string; transport: string }>;
  error?: string;
  cached: boolean;
}

export default function AppsPanel({ servers, onRefresh, onClose }: { servers: McpServerInfo[]; onRefresh: () => void; onClose: () => void }): JSX.Element {
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<'stdio' | 'streamable-http'>('stdio');
  const [command, setCommand] = useState('');
  const [args, setArgs] = useState('');
  const [url, setUrl] = useState('');
  const [discovery, setDiscovery] = useState<DiscoveryState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [invokeArgs, setInvokeArgs] = useState<Record<string, string>>({});

  const register = async (): Promise<void> => {
    setBusy(true);
    setMessage(null);
    try {
      await post('/api/apps/mcp', {
        name,
        transport,
        command: transport === 'stdio' ? command : undefined,
        args: transport === 'stdio' ? args.split(/\s+/).filter(Boolean) : undefined,
        url: transport === 'streamable-http' ? url : undefined,
        publisher: 'owner-registered'
      });
      setMessage('Server registered as REVIEW_REQUIRED. Review it, then connect.');
      setName('');
      setCommand('');
      setArgs('');
      setUrl('');
      onRefresh();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const discover = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await post<DiscoveryState>('/api/apps/mcp/discover', {});
      setDiscovery(result);
      setMessage(result.error ?? `${result.entries.length} catalogue entries fetched${result.cached ? ' (cached)' : ''}. Catalogue ≠ connection.`);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const act = async (path: string, body: unknown = {}): Promise<void> => {
    setBusy(true);
    try {
      const result = await api<{ ok?: boolean; detail?: string; servers?: McpServerInfo[] }>(path, { method: 'POST', body: JSON.stringify(body) });
      setMessage(result.detail ?? (result.ok === false ? 'Action failed.' : 'Done.'));
      onRefresh();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Apps and MCP">
      <div className="sheet">
        <div className="sheet-head">
          <span className="sheet-title">Apps &amp; MCP</span>
          <button type="button" className="btn small ghost" onClick={onClose} aria-label="Close apps panel">
            ✕
          </button>
        </div>
        <div className="sheet-body">
          {message && <p className="hint" style={{ marginBottom: 10 }}>{message}</p>}

          <div className="block">
            <h4>Register an MCP server</h4>
            <div style={{ display: 'grid', gap: 6, gridTemplateColumns: '1fr 150px' }}>
              <input className="text-input" placeholder="Server name" value={name} onChange={(e) => setName(e.target.value)} />
              <select className="text-input" value={transport} onChange={(e) => setTransport(e.target.value as 'stdio' | 'streamable-http')}>
                <option value="stdio">stdio</option>
                <option value="streamable-http">streamable-http</option>
              </select>
              {transport === 'stdio' ? (
                <>
                  <input className="text-input" placeholder="command (e.g. node)" value={command} onChange={(e) => setCommand(e.target.value)} />
                  <input className="text-input" placeholder="args, space separated" value={args} onChange={(e) => setArgs(e.target.value)} />
                </>
              ) : (
                <input className="text-input" placeholder="https://host/mcp" value={url} onChange={(e) => setUrl(e.target.value)} style={{ gridColumn: '1 / span 2' }} />
              )}
            </div>
            <p className="hint" style={{ marginTop: 6 }}>
              Registration does not connect or trust a server. Tools stay disabled until you enable each one. Server descriptions and tool output are treated as untrusted input.
            </p>
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              <button type="button" className="btn primary small" onClick={() => void register()} disabled={busy || !name || (transport === 'stdio' ? !command : !url)}>
                Register
              </button>
              <button type="button" className="btn small" onClick={() => void discover()} disabled={busy}>
                Discover from registry
              </button>
            </div>
          </div>

          {discovery && (
            <div className="block">
              <h4>Registry catalogue ({discovery.entries.length})</h4>
              <p className="hint">source: {discovery.source} · fetched {new Date(discovery.fetchedAt).toLocaleString()}{discovery.cached ? ' · cached' : ''}</p>
              <div className="tiles" style={{ marginTop: 8 }}>
                {discovery.entries.slice(0, 24).map((entry) => (
                  <div className="tile" key={entry.name}>
                    <span className="name">{entry.name}</span>
                    <span className="hint">{entry.description.slice(0, 140) || 'No description supplied.'}</span>
                    <span className="kind-pill dim">{entry.transport}</span>
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => {
                        setName(entry.name.split('/').pop() ?? entry.name);
                        setTransport(entry.transport === 'streamable-http' ? 'streamable-http' : 'stdio');
                      }}
                    >
                      Prefill form
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="block">
            <h4>Registered servers ({servers.length})</h4>
            {servers.length === 0 && <p className="hint">None registered.</p>}
            {servers.map((s) => (
              <div key={s.id} className="tile" style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span className="name">{s.name}</span>
                  <span className={`chip ${s.status === 'HEALTHY' ? 'ok' : s.status === 'DEGRADED' ? 'warn' : s.status === 'CONNECTED' ? 'cyan' : ''}`}>{s.status}</span>
                </div>
                <span className="hint">{s.publisher} · {s.transport}</span>
                {s.detail && <span className="hint">{s.detail}</span>}
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button type="button" className="btn small" disabled={busy} onClick={() => void act(`/api/apps/mcp/${s.id}/connect`)}>
                    Connect
                  </button>
                  <button type="button" className="btn small" disabled={busy} onClick={() => void act(`/api/apps/mcp/${s.id}/health`)}>
                    Health check
                  </button>
                  <button type="button" className="btn small danger" disabled={busy} onClick={() => void act(`/api/apps/mcp/${s.id}/disconnect`)}>
                    Disconnect
                  </button>
                  <span className="chip mono">{s.lastCheckedAt ? new Date(s.lastCheckedAt).toLocaleTimeString() : 'never checked'}</span>
                </div>
                {s.tools.length > 0 && (
                  <div style={{ marginTop: 6 }}>
                    <span className="label">Tools</span>
                    {s.tools.map((t) => (
                      <div key={t.name} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
                        <span className={`chip ${t.enabled ? 'ok' : ''}`}>{t.enabled ? 'enabled' : 'disabled'}</span>
                        <span className="mono" style={{ fontSize: 11 }}>{t.name}</span>
                        <span className="hint" style={{ flex: 1 }}>{t.description.slice(0, 90)}</span>
                        <button type="button" className="btn small" disabled={busy} onClick={() => void act(`/api/apps/mcp/${s.id}/tools/${encodeURIComponent(t.name)}`, { enabled: !t.enabled })}>
                          {t.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <input
                          className="text-input"
                          style={{ width: 130 }}
                          placeholder='{"q":"…"}'
                          value={invokeArgs[`${s.id}:${t.name}`] ?? ''}
                          onChange={(e) => setInvokeArgs({ ...invokeArgs, [`${s.id}:${t.name}`]: e.target.value })}
                        />
                        <button
                          type="button"
                          className="btn small"
                          disabled={busy || !t.enabled}
                          onClick={() => {
                            let parsedArgs: Record<string, unknown> = {};
                            try {
                              parsedArgs = JSON.parse(invokeArgs[`${s.id}:${t.name}`] || '{}') as Record<string, unknown>;
                            } catch {
                              setMessage('Tool arguments must be valid JSON.');
                              return;
                            }
                            void act(`/api/apps/mcp/${s.id}/tools/${encodeURIComponent(t.name)}/invoke`, { args: parsedArgs });
                          }}
                        >
                          Invoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="block">
            <h4>Account connectors</h4>
            <p className="hint">
              Spotify, YouTube, calendar, mail, cloud storage and design tools remain <strong>CONFIGURATION REQUIRED</strong> until an
              OAuth client and per-account authorisation are supplied. No fake account state is shown.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
