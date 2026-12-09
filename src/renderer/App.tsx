import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import Galaxy from './components/Galaxy';
import LeftRail from './components/LeftRail';
import RightRail from './components/RightRail';
import TopControls from './components/TopControls';
import CommandDock, { type ActivePanel } from './components/CommandDock';
import Workshop from './panels/Workshop';
import AppsPanel from './panels/AppsPanel';
import SettingsPanel from './panels/SettingsPanel';
import MemoryPanel from './panels/MemoryPanel';
import IncidentsPanel from './panels/IncidentsPanel';
import EvolutionPanel from './panels/EvolutionPanel';
import ResultOverlay from './components/ResultOverlay';
import { clickIntent, INITIAL_ORB, ORB_HINT, orbReducer, toReactorState, type OrbMachineState } from './lib/orb';
import { api, getToken, login, post } from './lib/api';
import { EventSocket, type ConnectionState } from './lib/ws';
import { useVoice } from './lib/useVoice';
import { useBuildWatch } from './lib/useBuildWatch';
import type { GraphNode, GraphSnapshot, McpServerInfo, StatusResponse, TaskSummary } from './lib/types';
import type { ServerEvent } from '../shared/contracts';

interface ConfirmationReq {
  taskId: string;
  confirmationId: string;
  capabilityId: string;
  preview: string;
}

export default function App(): JSX.Element {
  // The artifact currently shown above the galaxy; the graph stays mounted and usable behind it.
  const [resultArtifact, setResultArtifact] = useState<string | null>(null);
  const [authed, setAuthed] = useState<boolean>(() => Boolean(getToken()));
  // Reload the tab if a newer build takes over the port (launcher rebuild + restart).
  useBuildWatch(true);
  const [tokenInput, setTokenInput] = useState('');
  const [pairError, setPairError] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [graph, setGraph] = useState<GraphSnapshot | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [view, setView] = useState<'orbit' | 'top' | 'fit'>('fit');
  const [options, setOptions] = useState({ labels: true, focusMode: true, holo: false, reflex: false });
  const [lowPower, setLowPower] = useState(false);
  const [forces, setForces] = useState({ repel: 40, linkLength: 45 });
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [selectedTask, setSelectedTask] = useState<string | null>(null);
  const [taskRefresh, setTaskRefresh] = useState(0);
  const [panel, setPanel] = useState<ActivePanel | null>(null);
  const [activity, setActivity] = useState<string[]>([]);
  const [confirmation, setConfirmation] = useState<ConfirmationReq | null>(null);
  const [frameStats, setFrameStats] = useState<{ fps: number; drawMs: number } | null>(null);
  const [connState, setConnState] = useState<ConnectionState>('connecting');
  const [learnBusy, setLearnBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sourceModal, setSourceModal] = useState<{ title: string; path: string; content: string } | null>(null);
  const [memory, setMemory] = useState<Array<{ id: string; class: string; key: string; value: string; confidence: number; provenance: string; status: string; createdAt: string }>>([]);
  const [incidents, setIncidents] = useState<Array<Record<string, unknown>>>([]);
  const [audit, setAudit] = useState<Array<{ ts: string; actor: string; action: string; capability: string | null; target: string | null; decision: string | null; detail: string | null }>>([]);
  const [backups, setBackups] = useState<Array<{ file: string; size: number; createdAt: string }>>([]);
  const [servers, setServers] = useState<McpServerInfo[]>([]);

  const socketRef = useRef<EventSocket | null>(null);
  const reducedMotion = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);

  const pushActivity = useCallback((line: string) => {
    /*
     * Activity lines are one line. A task summary can legitimately be a whole markdown report, and
     * pushing that into the ticker wrapped the entire viewport with table rows.
     */
    const oneLine = line.replace(/\s+/g, ' ').trim();
    const clipped = oneLine.length > 180 ? `${oneLine.slice(0, 177)}...` : oneLine;
    setActivity((prev) => [...prev.slice(-80), `${new Date().toLocaleTimeString()} · ${clipped}`]);
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const s = await api<StatusResponse>('/api/status');
      setStatus(s);
      setServers((prev) => prev);
    } catch {
      /* the socket will report reconnects */
    }
  }, []);

  const loadGraph = useCallback(async (q = '', category: string | null = null) => {
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (category) params.set('category', category);
      const snapshot = await api<GraphSnapshot>(`/api/graph?${params.toString()}`);
      setGraph(snapshot);
      setSelectedIds((prev) => prev.filter((id) => snapshot.nodes.some((n) => n.id === id)));
    } catch (e) {
      pushActivity(`graph load failed: ${(e as Error).message}`);
    }
  }, [pushActivity]);

  const loadTasks = useCallback(async () => {
    try {
      const r = await api<{ tasks: TaskSummary[] }>('/api/tasks?limit=60');
      setTasks(r.tasks);
    } catch {
      /* ignore */
    }
  }, []);

  const loadApps = useCallback(async () => {
    const r = await api<{ servers: McpServerInfo[] }>('/api/apps/mcp');
    setServers(r.servers);
  }, []);

  const loadOperational = useCallback(async () => {
    const [m, i, a, b] = await Promise.all([
      api<{ memories: typeof memory }>('/api/memory'),
      api<{ incidents: Array<Record<string, unknown>> }>('/api/incidents'),
      api<{ audit: typeof audit }>('/api/audit'),
      api<{ output?: { output?: { backups?: typeof backups } } }>('/api/backups').catch(() => ({ output: undefined }))
    ]);
    setMemory(m.memories);
    setIncidents(i.incidents);
    setAudit(a.audit);
    const maybe = (b as { output?: { backups?: typeof backups } })?.output?.backups;
    setBackups(maybe ?? []);
  }, []);

  /* ------------------------------ bootstrap ------------------------ */
  useEffect(() => {
    if (!authed) return;
    void loadStatus();
    void loadGraph();
    void loadTasks();
    void loadApps().catch(() => undefined);
    const timer = setInterval(() => void loadStatus(), 10_000);
    return () => clearInterval(timer);
  }, [authed, loadStatus, loadGraph, loadTasks, loadApps]);

  useEffect(() => {
    const handler = (): void => setPanel('workshop');
    window.addEventListener('jarvis:open-workshop', handler);
    return () => window.removeEventListener('jarvis:open-workshop', handler);
  }, []);

  /* -------------------------------- socket ------------------------- */
  const voiceEnabled = Boolean(status && status.voice.state !== 'UNCONFIGURED');

  const onEvent = useCallback(
    (event: ServerEvent) => {
      switch (event.type) {
        case 'graph.updated':
          void loadGraph(query, activeCategory);
          break;
        case 'task.updated':
          void loadTasks();
          setTaskRefresh((n) => n + 1);
          if (event.payload.status === 'COMPLETE' || event.payload.status === 'BLOCKED' || event.payload.status === 'PARTIAL' || event.payload.status === 'FAILED') {
            void loadStatus();
          }
          break;
        case 'task.event':
          pushActivity(`${event.payload.phase}: ${event.payload.message}`);
          break;
        case 'task.confirmationRequired':
          setConfirmation(event.payload);
          break;
        case 'voice.status':
          setStatus((prev) => (prev ? { ...prev, voice: event.payload } : prev));
          break;
        case 'voice.transcript': {
          pushActivity(`${event.payload.role === 'user' ? 'you' : 'jarvis'}: ${event.payload.text}`);
          const sink = (globalThis as { __jarvisVoiceTranscript?: (t: { role: 'user' | 'assistant'; text: string; at: string }) => void }).__jarvisVoiceTranscript;
          sink?.(event.payload);
          break;
        }
        case 'voice.audio': {
          const api2 = globalThis as unknown as { __jarvisVoiceAudio?: (pcm: string, mime: string) => void };
          api2.__jarvisVoiceAudio?.(event.payload.pcmBase64, event.payload.mimeType);
          break;
        }
        case 'voice.interrupted':
          pushActivity('barge-in: assistant audio stopped');
          break;
        case 'memory.updated':
          void loadOperational();
          break;
        case 'artifact.created':
          /*
           * A completed task produced something worth reading. The workshop closes so the result is shown
           * over the graph itself - inspecting it should not mean leaving the galaxy - and the artifact is
           * still one click away in the workshop afterwards.
           */
          setPanel(null);
          setResultArtifact(event.payload.primaryId);
          break;
        default:
          break;
      }
    },
    [activeCategory, loadGraph, loadTasks, loadOperational, loadStatus, pushActivity, query]
  );

  const voice = useVoice((payload) => socketRef.current?.send(payload), voiceEnabled);

  useEffect(() => {
    if (!authed) return;
    const socket = new EventSocket(onEvent, setConnState);
    socketRef.current = socket;
    socket.connect();
    return () => {
      socket.close();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed]);

  useEffect(() => {
    const t = (globalThis as { __jarvisVoiceTranscript?: (x: { role: 'user' | 'assistant'; text: string; at: string }) => void }).__jarvisVoiceTranscript;
    void t;
  }, []);

  /* ------------------------------- actions ------------------------- */
  const submitCommand = useCallback(
    async (text: string) => {
      try {
        const r = await post<{ taskId: string }>('/api/tasks', { text, source: 'text' });
        setSelectedTask(r.taskId);
        setPanel('workshop');
        pushActivity(`queued ${r.taskId}`);
        void loadTasks();
      } catch (e) {
        setToast((e as Error).message);
      }
    },
    [loadTasks, pushActivity]
  );

  const cancelTask = useCallback(async (id: string) => {
    await post(`/api/tasks/${id}/cancel`, {});
    void loadTasks();
    setTaskRefresh((n) => n + 1);
  }, [loadTasks]);

  const decideConfirmation = async (approve: boolean): Promise<void> => {
    if (!confirmation) return;
    await post(`/api/tasks/${confirmation.taskId}/confirmation`, { confirmationId: confirmation.confirmationId, approve });
    setConfirmation(null);
    pushActivity(`${approve ? 'approved' : 'declined'} ${confirmation.capabilityId}`);
  };

  const onMic = async (): Promise<void> => {
    if (voice.micState === 'active') {
      voice.stopMic();
      return;
    }
    try {
      const r = await post<{ ok: boolean; detail: string }>('/api/voice/start', {});
      if (!r.ok) {
        setToast(r.detail);
        return;
      }
      await voice.startMic();
    } catch (e) {
      setToast((e as Error).message);
    }
  };

  /**
   * One click, one action, decided by the orb's own state. There is no "maybe" path: if voice cannot
   * open, the reason is surfaced and the orb holds the error state until the owner retries.
   */
  const onOrbActivate = async (): Promise<void> => {
    const intent = clickIntent(orb.state);
    if (intent === 'none') return;
    if (intent === 'stop_voice') {
      voice.stopMic();
      orbSignal('activate');
      pushActivity('microphone closed from the orb');
      return;
    }
    if (intent === 'interrupt') {
      voice.bargeIn();
      orbSignal('barge_in');
      pushActivity('interrupted the reply from the orb');
      return;
    }
    orbSignal('activate');
    try {
      const r = await post<{ ok: boolean; detail: string }>('/api/voice/start', {});
      if (!r.ok) {
        orbSignal('session_failed', r.detail);
        setToast(r.detail);
        return;
      }
      await voice.startMic();
      orbSignal('session_opened');
      pushActivity('voice session started from the orb');
    } catch (e) {
      const message = (e as Error).message;
      orbSignal('session_failed', message);
      setToast(message);
    }
  };

  const onStop = (): void => {
    voice.bargeIn();
    const running = tasks.find((t) => ['RUNNING', 'PLANNING', 'VERIFYING', 'WAITING_FOR_PERMISSION'].includes(t.status));
    if (running) void cancelTask(running.id);
  };

  const onLearn = async (): Promise<void> => {
    if (!status) return;
    setLearnBusy(true);
    try {
      const r = await post<{ report: { scanned: number; inserted: number; updated: number; removed: number; roots: Array<{ rootPath: string; scanned: number; errors: string[] }>; failures: Array<{ path: string; detail: string }> } }>('/api/knowledge/index-all', {});
      const where = r.report.roots.filter((x) => x.scanned > 0).map((x) => `${x.scanned} in ${x.rootPath}`).join(', ');
      const failed = r.report.failures.length ? ` · ${r.report.failures.map((f) => `${f.path}: ${f.detail}`).join(' · ')}` : '';
      setToast(
        r.report.scanned === 0
          ? `No Markdown found in ${r.report.roots.length} allowed root(s) — add notes or point Settings → Knowledge at a folder.${failed}`
          : `Indexed ${r.report.scanned} files (${r.report.inserted} new, ${r.report.updated} updated)${where ? ` — ${where}` : ''}.${failed}`
      );
      await loadGraph(query, activeCategory);
      await loadStatus();
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setLearnBusy(false);
    }
  };

  const onSelectNode = useCallback((id: string, additive: boolean) => {
    setFocusId(id);
    setSelectedIds((prev) => {
      if (!additive) return [id];
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      return [...prev, id].slice(-2);
    });
  }, []);

  const openSource = useCallback(async () => {
    const id = selectedIds[selectedIds.length - 1];
    if (!id) return;
    const r = await api<{ note: { title: string; path: string; content: string } }>(`/api/graph/node/${id}`);
    setSourceModal({ title: r.note.title, path: r.note.path, content: r.note.content });
  }, [selectedIds]);

  const openPanel = useCallback(
    (p: ActivePanel) => {
      setPanel(p);
      if (p === 'memory' || p === 'incidents') void loadOperational();
      if (p === 'apps') void loadApps();
    },
    [loadApps, loadOperational]
  );

  /* ----------------------------- derived --------------------------- */
  const nodes: GraphNode[] = graph?.nodes ?? [];
  const selectedNode = useMemo(() => nodes.find((n) => n.id === selectedIds[selectedIds.length - 1]) ?? null, [nodes, selectedIds]);
  const neighbours = useMemo(() => {
    if (!graph || !selectedNode) return [];
    const ids = new Set<string>();
    for (const e of graph.edges) {
      if (e.source === selectedNode.id) ids.add(e.target);
      if (e.target === selectedNode.id) ids.add(e.source);
    }
    return nodes.filter((n) => ids.has(n.id));
  }, [graph, nodes, selectedNode]);

  const runningTask = tasks.find((t) => ['RUNNING', 'PLANNING', 'AWAITING_TOOL', 'VERIFYING', 'RETRYING'].includes(t.status));

  /*
   * The orb runs on its own state machine (lib/orb.ts). Real signals feed it; the visual language is
   * untouched. An event the machine refuses is dropped by the reducer instead of painting a lie.
   */
  const [orb, dispatchOrb] = useReducer(orbReducer, INITIAL_ORB);
  const orbSignal = useCallback((event: Parameters<typeof orbReducer>[1]['event'], detail?: string) => {
    dispatchOrb({ event, detail });
  }, []);

  useEffect(() => {
    orbSignal(connState === 'open' ? 'socket_up' : 'socket_down');
  }, [connState, orbSignal]);

  useEffect(() => {
    if (voice.micState === 'active') orbSignal('mic_live');
    if (voice.micState === 'denied' || voice.micState === 'error') orbSignal('session_failed', 'The microphone was refused or failed to open.');
  }, [voice.micState, orbSignal]);

  useEffect(() => {
    const state = status?.voice.state;
    if (state === 'SPEAKING') orbSignal('speech_started');
    else if (state === 'UNCONFIGURED') orbSignal('session_failed', 'Gemini Live is not configured, so voice cannot open.');
    else if (state === 'IDLE' || state === 'CLOSED') orbSignal('speech_ended');
  }, [status?.voice.state, orbSignal]);

  useEffect(() => {
    orbSignal(runningTask ? 'task_started' : 'task_finished');
  }, [Boolean(runningTask), orbSignal]);

  const orbReactorState = toReactorState(orb.state, Boolean(runningTask), runningTask?.status === 'VERIFYING');
  const reactorState = orbReactorState;

  const statusLine = useMemo(() => {
    const bits: string[] = [];
    bits.push(`voice ${status?.voice.state.toLowerCase() ?? 'unknown'}`);
    bits.push(runningTask ? `task ${runningTask.status.toLowerCase()}` : `${tasks.length} task(s)`);
    if (status?.emergencyStop) bits.push('EMERGENCY STOP');
    if (connState !== 'open') bits.push(connState);
    if (query) bits.push(`filter “${query}”`);
    return bits.join(' · ');
  }, [connState, query, runningTask, status?.emergencyStop, status?.voice.state, tasks.length]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (authed) void loadGraph(query, activeCategory);
    }, 260);
    return () => clearTimeout(timer);
  }, [query, activeCategory, authed, loadGraph]);

  /* ------------------------------ pairing -------------------------- */
  if (!authed) {
    return (
      <div className="pairing">
        <div className="panel pairing-card">
          <div className="brand-row">
            <span className="brand-dot" aria-hidden="true" />
            <span className="brand-title">J.A.R.V.I.S. 5.0</span>
          </div>
          <h1>PAIR THIS BROWSER</h1>
          <p>
            This local service is authenticated. Paste the owner token printed by the backend at startup (also stored in
            <code> data/token.txt</code>). The token never leaves this browser tab's session storage.
          </p>
          <input
            className="text-input"
            type="password"
            placeholder="owner token"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                void login(tokenInput).then((ok) => {
                  if (ok) setAuthed(true);
                  else setPairError('That token was rejected.');
                });
              }
            }}
            aria-label="Owner token"
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                void login(tokenInput).then((ok) => {
                  if (ok) setAuthed(true);
                  else setPairError('That token was rejected.');
                })
              }
            >
              Pair
            </button>
          </div>
          {pairError && <p className="chip bad" style={{ marginTop: 10 }}>{pairError}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className={`app ${reducedMotion ? 'reduced' : ''}`}>
      <div className="stage">
        {graph && graph.nodes.length > 0 ? (
          <Galaxy
            nodes={graph.nodes}
            edges={graph.edges}
            categories={graph.categories}
            selectedIds={selectedIds}
            onSelect={onSelectNode}
            focusId={focusId}
            view={view}
            options={options}
            lowPower={lowPower}
            reducedMotion={reducedMotion}
            forces={forces}
            onFrameStats={setFrameStats}
          />
        ) : (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', zIndex: 1 }}>
            <div className="panel" style={{ padding: 22, maxWidth: 420, textAlign: 'center' }}>
              <div className="panel-title" style={{ marginBottom: 8 }}>{query ? 'No matches' : 'Galaxy empty'}</div>
              <p className="hint">
                {query
                  ? `No indexed note matches “${query}”${activeCategory ? ` in ${activeCategory}` : ''}. Clear the search box or widen the filter. Nothing is shown that is not in the index.`
                  : `No notes are indexed yet. LEARN indexes every allowed root (${(status?.allowedRoots ?? []).join(', ') || 'none configured'}). If that folder is empty, add Markdown files or point Settings → Knowledge at a folder that has some. The galaxy only renders real persisted notes.`}
              </p>
            </div>
          </div>
        )}
      </div>

      <LeftRail
        status={status}
        nodeCount={graph?.nodeCount ?? 0}
        edgeCount={graph?.edgeCount ?? 0}
        query={query}
        onQuery={setQuery}
        onFit={() => setView('fit')}
        selectedNode={selectedNode}
        neighbours={neighbours}
        hubs={graph?.categories ?? []}
        categoryNames={(graph?.categories ?? []).map((c) => c.name)}
        onHub={(c) => setActiveCategory(activeCategory === c ? null : c)}
        onRefreshHubs={() => void loadGraph(query, activeCategory)}
        repel={forces.repel}
        linkLength={forces.linkLength}
        onRepel={(v) => setForces((f) => ({ ...f, repel: v }))}
        onLinkLength={(v) => setForces((f) => ({ ...f, linkLength: v }))}
        onOpenSource={() => void openSource()}
      />

      <TopControls view={view} onView={setView} onLearn={() => void onLearn()} learnBusy={learnBusy} />

      <RightRail
        categories={graph?.categories ?? []}
        categoryNames={(graph?.categories ?? []).map((c) => c.name)}
        activeCategory={activeCategory}
        onCategory={setActiveCategory}
        reactorState={reactorState}
        orbHint={ORB_HINT[orb.state]}
        orbBusy={orb.state === 'connecting'}
        onOrbActivate={() => void onOrbActivate()}
        amplitude={voice.amplitude}
        muted={status?.voice.micMuted ?? false}
        reducedMotion={reducedMotion}
        voice={status?.voice ?? null}
        providers={status?.providers ?? []}
        lowPower={lowPower}
        onLowPower={setLowPower}
        options={options}
        onOptions={setOptions}
        frameStats={frameStats}
        connected={connState === 'open'}
      />

      <CommandDock
        busy={Boolean(runningTask)}
        onSubmit={(t) => void submitCommand(t)}
        micState={voice.micState}
        onMic={() => void onMic()}
        onStop={onStop}
        voice={status?.voice ?? null}
        statusLine={statusLine}
        onPanel={openPanel}
      />

      {toast && (
        <div className="panel" style={{ position: 'absolute', bottom: 96, left: '50%', transform: 'translateX(-50%)', padding: '8px 14px', zIndex: 40, maxWidth: 520 }}>
          <span className="hint">{toast}</span>
          <button type="button" className="btn small ghost" style={{ marginLeft: 10 }} onClick={() => setToast(null)}>
            dismiss
          </button>
        </div>
      )}

      {confirmation && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Permission confirmation">
          <div className="panel" style={{ margin: 'auto', maxWidth: 520, padding: 18 }}>
            <div className="panel-title" style={{ marginBottom: 8 }}>Permission required</div>
            <p className="hint" style={{ marginBottom: 10 }}>
              J.A.R.V.I.S. needs your explicit approval to run <span className="mono">{confirmation.capabilityId}</span>.
            </p>
            <pre className="log">{confirmation.preview}</pre>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="button" className="btn primary" onClick={() => void decideConfirmation(true)}>Approve once</button>
              <button type="button" className="btn danger" onClick={() => void decideConfirmation(false)}>Decline</button>
            </div>
          </div>
        </div>
      )}

      {sourceModal && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Source excerpt">
          <div className="sheet" style={{ width: 'min(680px, 100%)' }}>
            <div className="sheet-head">
              <span className="sheet-title">{sourceModal.title}</span>
              <button type="button" className="btn small ghost" onClick={() => setSourceModal(null)} aria-label="Close source">✕</button>
            </div>
            <div className="sheet-body">
              <p className="hint mono" style={{ wordBreak: 'break-all' }}>{sourceModal.path}</p>
              <pre className="log" style={{ maxHeight: 'none' }}>{sourceModal.content}</pre>
            </div>
          </div>
        </div>
      )}

      {/* Result overlay sits above the galaxy and below the full-screen panels. */}
      {resultArtifact && (
        <ResultOverlay
          artifactId={resultArtifact}
          onClose={() => setResultArtifact(null)}
          onOpenTask={(taskId) => {
            setSelectedTask(taskId);
            setPanel('workshop');
          }}
        />
      )}
      {panel === 'workshop' && (
        <Workshop
          tasks={tasks}
          selectedId={selectedTask}
          onSelect={setSelectedTask}
          refreshKey={taskRefresh}
          onClose={() => setPanel(null)}
          onCancel={(id) => void cancelTask(id)}
        />
      )}
      {panel === 'apps' && <AppsPanel servers={servers} onRefresh={() => void loadApps()} onClose={() => setPanel(null)} />}
      {panel === 'memory' && <MemoryPanel memories={memory} onRefresh={() => void loadOperational()} onClose={() => setPanel(null)} />}
      {panel === 'incidents' && (
        <IncidentsPanel
          incidents={incidents as never}
          audit={audit}
          backups={backups}
          onRefresh={() => void loadOperational()}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'evolution' && <EvolutionPanel onClose={() => setPanel(null)} />}
      {panel === 'settings' && status && (
        <SettingsPanel
          providers={status.providers}
          capabilities={status.capabilities}
          allowedRoots={status.allowedRoots}
          emergencyStop={status.emergencyStop}
          onRefresh={() => void loadStatus()}
          onClose={() => setPanel(null)}
        />
      )}

      <div aria-live="polite" className="sr-only" style={{ position: 'absolute', left: -9999 }}>
        {activity.slice(-1)[0] ?? ''}
      </div>
    </div>
  );
}
