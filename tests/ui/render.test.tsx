import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import LeftRail from '../../src/renderer/components/LeftRail';
import RightRail from '../../src/renderer/components/RightRail';
import Workshop from '../../src/renderer/panels/Workshop';
import CommandDock from '../../src/renderer/components/CommandDock';
import type { StatusResponse } from '../../src/renderer/lib/types';
import type { GraphNode } from '../../src/shared/contracts';

afterEach(cleanup);

const status: StatusResponse = {
  version: '5.0.0',
  platform: { platform: 'linux' },
  caps: { nodeCount: 2, edgeCount: 1, categories: [{ name: 'Models', count: 2 }] },
  providers: [
    {
      providerId: 'gemini.live',
      displayName: 'Gemini Live',
      endpointType: 'GOOGLE_GEMINI_LIVE',
      modelId: 'SET_VALIDATED_GEMINI_LIVE_MODEL_ID',
      credentialRef: 'google-gemini-primary',
      credentialPresent: false,
      enabled: true,
      health: 'CONFIGURATION_REQUIRED',
      capabilities: {}
    }
  ],
  voice: { state: 'UNCONFIGURED', liveModelId: 'SET_', voiceName: 'Charon', micMuted: false },
  capabilities: [],
  agents: 48,
  emergencyStop: false,
  counts: { tasks: 0, memories: 0, incidents: 0, mcpServers: 0, notes: 2 },
  allowedRoots: ['/tmp/workspace']
};

const node: GraphNode = {
  id: 'note-aaaaaaaaaaaaaaaa',
  title: 'Model routing notes',
  category: 'Models',
  tags: ['models', 'routing'],
  excerpt: 'Gemini Live is the only audio provider.',
  sourceKind: 'file',
  sourcePath: '/tmp/workspace/notes/routing.md',
  contentHash: 'abc',
  updatedAt: new Date().toISOString(),
  degree: 3,
  provenance: 'file:/tmp/workspace/notes/routing.md'
};

describe('Render — HUD components', () => {
  it('renders the left rail with real counts and the inspector hint', () => {
    render(
      <LeftRail
        status={status}
        nodeCount={2}
        edgeCount={1}
        query=""
        onQuery={() => undefined}
        onFit={() => undefined}
        selectedNode={null}
        neighbours={[]}
        hubs={[{ name: 'Models', count: 2 }]}
        categoryNames={['Models']}
        onHub={() => undefined}
        onRefreshHubs={() => undefined}
        repel={40}
        linkLength={45}
        onRepel={() => undefined}
        onLinkLength={() => undefined}
        onOpenSource={() => undefined}
      />
    );
    expect(screen.getByText('J.A.R.V.I.S. OS')).toBeTruthy();
    expect(screen.getByText('2 notes · 1 connections')).toBeTruthy();
    expect(screen.getByText(/Click a node to focus it/)).toBeTruthy();
    expect(screen.getByLabelText('Search indexed notes')).toBeTruthy();
  });

  it('shows the selected node with provenance and neighbours', () => {
    render(
      <LeftRail
        status={status}
        nodeCount={2}
        edgeCount={1}
        query=""
        onQuery={() => undefined}
        onFit={() => undefined}
        selectedNode={node}
        neighbours={[{ ...node, id: 'note-bbbbbbbbbbbbbbbb', title: 'Release checklist' }]}
        hubs={[]}
        categoryNames={['Models']}
        onHub={() => undefined}
        onRefreshHubs={() => undefined}
        repel={40}
        linkLength={45}
        onRepel={() => undefined}
        onLinkLength={() => undefined}
        onOpenSource={() => undefined}
      />
    );
    expect(screen.getByText('Model routing notes')).toBeTruthy();
    expect(screen.getByText('1 neighbours')).toBeTruthy();
    expect(screen.getByText(/routing\.md/)).toBeTruthy();
  });

  it('marks the reactor offline when voice is unconfigured (no fake listening state)', () => {
    render(
      <RightRail
        categories={[{ name: 'Models', count: 2 }]}
        categoryNames={['Models']}
        activeCategory={null}
        onCategory={() => undefined}
        reactorState="offline"
        amplitude={0}
        muted={false}
        reducedMotion
        voice={status.voice}
        providers={status.providers}
        lowPower={false}
        onLowPower={() => undefined}
        options={{ labels: true, focusMode: true, holo: false, reflex: false }}
        onOptions={() => undefined}
        frameStats={{ fps: 60, drawMs: 1.2 }}
        connected
        micState="idle"
        onOrbActivate={() => undefined}
      />
    );
    expect(screen.getByText('offline')).toBeTruthy();
    expect(screen.getByText('Monitoring')).toBeTruthy();
    expect(screen.getByText('not configured')).toBeTruthy();
  });

  it('offers click-to-activate on the orb with a real labelled action', () => {
    let activated = false;
    render(
      <RightRail
        categories={[]}
        categoryNames={[]}
        activeCategory={null}
        onCategory={() => undefined}
        reactorState="idle"
        amplitude={0}
        muted={false}
        reducedMotion
        voice={status.voice}
        providers={status.providers}
        lowPower={false}
        onLowPower={() => undefined}
        options={{ labels: true, focusMode: true, holo: false, reflex: false }}
        onOptions={() => undefined}
        frameStats={{ fps: 60, drawMs: 1.2 }}
        connected
        micState="idle"
        onOrbActivate={() => {
          activated = true;
        }}
      />
    );
    const orb = screen.getByRole('button', { name: /Activate the JARVIS voice session/i });
    orb.click();
    expect(activated).toBe(true);
  });

  it('renders the workshop with acceptance criteria and gate table', async () => {
    // Each request needs its own Response instance: the workshop now fetches both
    // the orchestration status and the task detail.
    const payload = JSON.stringify({
          task: { id: 't1', status: 'COMPLETE', requestText: 'remember that X', intent: 'memory.capture', risk: 'SAFE_REVERSIBLE', createdAt: new Date().toISOString(), completedAt: null, criteria: ['The fact is persisted as memory with provenance'] },
          plan: { steps: [{ key: 't1_s0', agentId: 'A50', title: 'Capture memory', status: 'DONE', dependsOn: [], executor: 'local', profileId: 'local', modelId: null, error: null }] },
          gates: [
            { gate: 'G1_REQUIREMENT_MATCH', status: 'PASS', detail: 'All 2 acceptance criteria matched.', checks: [{ name: 'c1', pass: true, detail: 'ok' }], evidenceIds: [], at: new Date().toISOString() },
            { gate: 'G2_EXECUTION_PROOF', status: 'PASS', detail: 'read back', checks: [{ name: 'memory persisted', pass: true, detail: 'mem_1' }], evidenceIds: [], at: new Date().toISOString() }
          ],
          evidence: [{ id: 'e1', taskId: 't1', kind: 'db_readback', title: 'Memory stored', body: { id: 'mem_1' }, createdAt: new Date().toISOString() }],
          result: { taskId: 't1', status: 'COMPLETE', requestSummary: 'remember that X', completedItems: ['Capture memory'], incompleteItems: [], artifacts: [], evidence: [], agents: [], actualModels: [], verification: [], blockers: [], incidentIds: [], spokenSummary: 'Stored, sir.' }
        });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(payload, { status: 200, headers: { 'content-type': 'application/json' } }));
    render(<Workshop tasks={[{ id: 't1', status: 'COMPLETE', summary: 'remember that X', intent: 'memory.capture', risk: 'SAFE_REVERSIBLE', source: 'text', createdAt: new Date().toISOString(), completedAt: null }]} selectedId="t1" onSelect={() => undefined} refreshKey={0} onClose={() => undefined} onCancel={() => undefined} />);
    expect(await screen.findByText(/The fact is persisted as memory with provenance/)).toBeTruthy();
    expect(await screen.findByText(/G1 REQUIREMENT MATCH/i)).toBeTruthy();
    expect(screen.getByText('Export JSON')).toBeTruthy();
    fetchMock.mockRestore();
  });

  it('submits a typed command from the dock and clears the field', () => {
    const calls: string[] = [];
    render(
      <CommandDock busy={false} onSubmit={(t) => calls.push(t)} micState="idle" onMic={() => undefined} onStop={() => undefined} voice={status.voice} statusLine="voice unconfigured" onPanel={() => undefined} />
    );
    const input = screen.getByLabelText('Command input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'good morning' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(calls).toEqual(['good morning']);
    expect(input.value).toBe('');
    expect(screen.getByText('voice unconfigured')).toBeTruthy();
  });
});
