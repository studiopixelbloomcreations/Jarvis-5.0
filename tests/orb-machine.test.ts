import { describe, expect, it } from 'vitest';
import {
  canOrbTransition,
  clickIntent,
  INITIAL_ORB,
  ORB_HINT,
  ORB_STATES,
  ORB_TRANSITIONS,
  orbReducer,
  toReactorState,
  type OrbAction,
  type OrbMachineState
} from '../src/renderer/lib/orb';

const run = (state: OrbMachineState, ...actions: OrbAction[]): OrbMachineState =>
  actions.reduce((prev, action) => orbReducer(prev, action), state);

const at = (state: OrbMachineState['state']): OrbMachineState => ({ state, detail: '', failures: 0 });

describe('orb state machine', () => {
  it('click starts a session from idle and reports connecting, not listening', () => {
    const next = run(at('idle'), { event: 'activate' });
    expect(next.state).toBe('connecting');
    // Nothing claims to be listening before the microphone is actually live.
    expect(next.state).not.toBe('listening');
  });

  it('a failed session lands on error with the reason kept', () => {
    const next = run(at('idle'), { event: 'activate' }, { event: 'session_failed', detail: 'Gemini Live is not configured.' });
    expect(next.state).toBe('error');
    expect(next.detail).toBe('Gemini Live is not configured.');
    expect(next.failures).toBe(1);
  });

  it('success clears the failure counter', () => {
    // Retrying always passes through connecting: a session cannot open from an error state directly.
    const next = run(at('idle'), { event: 'activate' }, { event: 'session_failed' }, { event: 'activate' }, { event: 'session_opened' });
    expect(next.state).toBe('ready');
    expect(next.failures).toBe(0);
  });

  it('listening requires a real microphone signal', () => {
    const next = run(at('idle'), { event: 'activate' }, { event: 'session_opened' }, { event: 'mic_live' });
    expect(next.state).toBe('listening');
  });

  it('each state maps to exactly one click intent', () => {
    expect(clickIntent('idle')).toBe('start_voice');
    expect(clickIntent('ready')).toBe('start_voice');
    expect(clickIntent('disconnected')).toBe('start_voice');
    expect(clickIntent('error')).toBe('retry');
    expect(clickIntent('listening')).toBe('stop_voice');
    expect(clickIntent('speaking')).toBe('interrupt');
    expect(clickIntent('thinking')).toBe('interrupt');
    expect(clickIntent('connecting')).toBe('none');
  });

  it('clicks while connecting are refused rather than double-opening a session', () => {
    const connecting = run(at('idle'), { event: 'activate' });
    const again = run(connecting, { event: 'activate' });
    expect(again.state).toBe('connecting');
    expect(ORB_STATES.every((s) => ORB_HINT[s].length > 0)).toBe(true);
  });

  it('an illegal edge is dropped, and the drop is visible in the detail', () => {
    // A socket_up while speaking is not an edge: the backend staying connected does not mean speech ended.
    const speaking = at('speaking');
    const next = run(speaking, { event: 'socket_up' });
    expect(next.state).toBe('speaking');
    expect(next.detail).toContain('ignored socket_up');
  });

  it('barge-in is available from speaking and thinking', () => {
    expect(run(at('speaking'), { event: 'barge_in' }).state).toBe('interrupted');
    expect(run(at('thinking'), { event: 'barge_in' }).state).toBe('interrupted');
    expect(canOrbTransition('interrupted', 'listening')).toBe(true);
  });

  it('every state is reachable and every edge target is a real state', () => {
    const seen = new Set(['idle', 'disconnected']);
    const queue = ['idle', 'disconnected'] as OrbMachineState['state'][];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const next of ORB_TRANSITIONS[cur]) {
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    expect(ORB_STATES.filter((s) => !seen.has(s))).toEqual([]);
    for (const edges of Object.values(ORB_TRANSITIONS)) for (const to of edges) expect(ORB_STATES).toContain(to);
  });

  it('maps onto the existing reactor palette without inventing new states', () => {
    for (const s of ORB_STATES) {
      const mapped = toReactorState(s, false, false);
      expect(typeof mapped).toBe('string');
    }
    expect(toReactorState('thinking', true, true)).toBe('verifying');
    expect(INITIAL_ORB.state).toBe('disconnected');
  });
});
