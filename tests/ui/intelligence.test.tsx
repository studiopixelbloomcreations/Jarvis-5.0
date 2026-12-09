import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CommandPalette, { matchCommands } from '../../src/renderer/components/CommandPalette';
import InsightsPanel from '../../src/renderer/panels/InsightsPanel';
import SystemsPanel from '../../src/renderer/panels/SystemsPanel';
import Workshop from '../../src/renderer/panels/Workshop';
import EvolutionPanel from '../../src/renderer/panels/EvolutionPanel';
import type { GraphAnalytics, KnowledgeHealth, Observability, SearchResponse } from '../../src/renderer/lib/types';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

const emptySearch: SearchResponse = {
  query: 'x',
  tookMs: 1,
  total: 0,
  groups: { notes: [], tasks: [], agents: [], skills: [], artifacts: [] }
};

const analytics: GraphAnalytics = {
  nodeCount: 5,
  edgeCount: 4,
  density: 0.4,
  avgDegree: 1.6,
  components: 1,
  largestComponent: 5,
  communities: [
    { id: 0, label: 'Models', size: 3, members: ['n1', 'n2', 'n3'], truncated: false, hue: 120 },
    { id: 1, label: 'Ops', size: 2, members: ['n4', 'n5'], truncated: false, hue: 240 }
  ],
  hubs: [{ id: 'n1', title: 'Routing', category: 'Models', degree: 3 }],
  bridges: [{ id: 'n2', title: 'Bridge note', category: 'Models', degree: 2, communities: 2 }],
  orphans: [{ id: 'n9', title: 'Lonely', category: 'Ops', degree: 0 }],
  relations: [{ relation: 'wikilink', count: 4 }]
};

const health: KnowledgeHealth = {
  generatedAt: new Date().toISOString(),
  totals: { notes: 5, links: 4, orphans: 1, duplicates: 2, brokenLinks: 0, stale: 0, empty: 0 },
  duplicateGroups: [{ contentHash: 'h1', noteIds: ['n1', 'n2'], titles: ['A', 'B'] }],
  orphans: [{ id: 'n9', title: 'Lonely', category: 'Ops' }],
  brokenLinks: [],
  stale: [],
  empty: [],
  categories: [{ name: 'Models', count: 3 }]
};

const observability: Observability = {
  generatedAt: new Date().toISOString(),
  process: { uptimeSec: 90, rssMb: 120.5, heapUsedMb: 40.2, heapTotalMb: 80, externalMb: 3, nodeVersion: 'v20.0.0', platform: 'win32/x64', pid: 4242 },
  db: { path: 'C:/tmp/jarvis.sqlite', sizeMb: 1.2, walMb: 0.3, sizeBytes: 1200, walBytes: 300 },
  tasks: { total: 7, byStatus: { COMPLETE: 5, FAILED: 2 }, avgDurationMs: 1500, p95DurationMs: 4000, last24h: 3 },
  gates: [{ gate: 'G1_REQUIREMENT_MATCH', pass: 5, fail: 1, blocked: 0, total: 6, passRate: 0.833 }],
  models: { runs: 9, ok: 8, failed: 1, p50LatencyMs: 700, p95LatencyMs: 2100, byStage: [{ stage: 'plan', count: 4, ok: 4, p50: 500, p95: 900 }] },
  queue: { pending: 1, running: 0, done: 4, failed: 1, oldestPendingAt: null },
  failures: { total: 3, unresolved: 2, recurring: 1 },
  incidents: { total: 1, open: 0 },
  knowledge: { notes: 5, edges: 4 }
};

describe('UI — command palette', () => {
  it('filters the real static commands by text', () => {
    expect(matchCommands('systems').map((c) => c.key)).toEqual(['panel:systems']);
    expect(matchCommands('').length).toBeGreaterThan(5);
  });

  it('runs a static command with Enter', async () => {
    const actions: string[] = [];
    render(
      <CommandPalette
        open
        onClose={() => undefined}
        onOpenNote={() => undefined}
        onOpenTask={() => undefined}
        onAction={(action) => actions.push(action.kind === 'panel' ? `panel:${action.panel}` : action.kind)}
      />
    );
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(emptySearch));
    const input = screen.getByLabelText('Search JARVIS') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'systems' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(actions).toEqual(['panel:systems']);
  });

  it('shows real search hits and opens the selected note', async () => {
    const opened: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      json({
        ...emptySearch,
        total: 1,
        groups: {
          ...emptySearch.groups,
          notes: [{ id: 'note-1', title: 'Model routing notes', category: 'Models', snippet: 'routing table', score: -1 }]
        }
      })
    );
    render(
      <CommandPalette open onClose={() => undefined} onOpenNote={(id) => opened.push(id)} onOpenTask={() => undefined} onAction={() => undefined} />
    );
    const input = screen.getByLabelText('Search JARVIS') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'routing' } });
    const hit = await screen.findByText('Model routing notes');
    fireEvent.click(hit);
    expect(opened).toEqual(['note-1']);
  });
});

describe('UI — insights and systems panels', () => {
  it('selects a community and opens an orphan from real analytics', () => {
    const communities: string[][] = [];
    const nodes: string[] = [];
    render(
      <InsightsPanel
        analytics={analytics}
        health={health}
        busy={false}
        error={null}
        onRefresh={() => undefined}
        onSelectNode={(id) => nodes.push(id)}
        onSelectCommunity={(ids) => communities.push(ids)}
        onClose={() => undefined}
      />
    );
    expect(screen.getAllByText('Models').length).toBeGreaterThan(0);
    expect(screen.getByText(/Duplicate notes/)).toBeTruthy();
    fireEvent.click(screen.getAllByText('Models')[0]!);
    expect(communities[0]).toEqual(['n1', 'n2', 'n3']);
    fireEvent.click(screen.getAllByText(/Lonely/)[0]!);
    expect(nodes).toEqual(['n9']);
  });

  it('renders measured telemetry with durations and gate pass rates', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(observability));
    render(<SystemsPanel onClose={() => undefined} />);
    expect(await screen.findByText('120.5 MB')).toBeTruthy();
    expect(screen.getByText('1m 30s')).toBeTruthy();
    expect(screen.getByText(/5\/6/)).toBeTruthy();
    expect(screen.getByText('700 ms')).toBeTruthy();
    expect(screen.getByText('v20.0.0')).toBeTruthy();
  });
});

describe('UI — evolution performance and playbooks', () => {
  it('renders measured agent performance and signature playbooks', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : String(input);
      if (url.includes('/api/evolution')) {
        return json({
          failures: { total: 2, unresolved: 1, recurring: 1, byCategory: [{ category: 'TOOL_ERROR', count: 2 }] },
          recentFailures: [],
          agents: { total: 1, byOrigin: { user: 1 }, byStatus: { IDLE: 1 } },
          skills: { total: 0, published: 0, unverified: 0, byStatus: [] },
          recovery: { total: 0, pending: 0, recovered: 0, escalated: 0 },
          recentRecoveries: []
        });
      }
      if (url.includes('/api/swarm/agents')) return json({ agents: [] });
      if (url.includes('/api/skills')) return json({ skills: [] });
      if (url.includes('/api/swarm/performance')) {
        return json({
          rows: [{ agentId: 'A22', name: 'File Organizer', role: 'file', steps: 4, done: 3, failed: 1, successRate: 0.75, avgDurationMs: 1500, toolCalls: 5, lastActivity: new Date().toISOString() }],
          totals: { agents: 1, steps: 4, done: 3, failed: 1 }
        });
      }
      return json({
        playbooks: [{ signature: 'tool_error|uploader retry exhausted', category: 'TOOL_ERROR', occurrences: 2, verified: true, recurring: true, rootCause: 'no backoff', repair: 'added jittered backoff', verification: 'unit test passed', lastSeen: new Date().toISOString(), failureIds: ['f1', 'f2'] }],
        totals: { signatures: 1, verified: 1, unresolved: 0 }
      });
    });
    render(<EvolutionPanel onClose={() => undefined} />);
    fireEvent.click(await screen.findByText('performance'));
    expect(await screen.findByText('File Organizer')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    fireEvent.click(screen.getByText('playbooks'));
    expect(await screen.findByText('VERIFIED PLAYBOOK')).toBeTruthy();
    expect(screen.getByText(/added jittered backoff/)).toBeTruthy();
  });
});

describe('UI — workshop flight recorder', () => {
  it('renders the timeline fetched from the ledger', async () => {
    const at = new Date().toISOString();
    const detail = {
      task: { id: 't1', status: 'COMPLETE', requestText: 'write a file', intent: 'fs.write', risk: 'SAFE_REVERSIBLE', createdAt: at, completedAt: at, criteria: ['file exists'] },
      plan: { steps: [] },
      gates: [],
      evidence: [],
      result: null
    };
    const timeline = {
      timeline: {
        taskId: 't1',
        status: 'COMPLETE',
        startedAt: at,
        completedAt: at,
        totalMs: 5000,
        events: [
          { at, type: 'task', title: 'Task submitted', detail: 'intent fs.write', status: 'PLANNING' },
          { at, type: 'step', title: 'Write the file', detail: 'step 1 · done', status: 'DONE', agentId: 'A22', durationMs: 2000 },
          { at, type: 'result', title: 'Task finished', detail: 'terminal state COMPLETE', status: 'COMPLETE' }
        ]
      }
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : String(input);
      return json(url.includes('/timeline') ? timeline : detail);
    });
    render(
      <Workshop
        tasks={[{ id: 't1', status: 'COMPLETE', summary: 'write a file', intent: 'fs.write', risk: 'SAFE_REVERSIBLE', source: 'text', createdAt: at, completedAt: at }]}
        selectedId="t1"
        onSelect={() => undefined}
        refreshKey={0}
        onClose={() => undefined}
        onCancel={() => undefined}
      />
    );
    expect(await screen.findByText('Flight recorder · real ledger events')).toBeTruthy();
    expect(await screen.findByText('Task submitted')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Write the file')).toBeTruthy());
    expect(screen.getByText(/2\.0 s/)).toBeTruthy();
  });
});
