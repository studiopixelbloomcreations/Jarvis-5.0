/*
 * The orb state machine.
 *
 * The orb is the one control the owner reaches for first, and clicking it used to do nothing at all.
 * Its visual language is unchanged (the canvas in Reactor.tsx still draws the same rings); what is
 * new is that the orb knows what state it is in, refuses impossible transitions, and every click
 * does the one thing that state allows.
 */

export const ORB_STATES = [
  'idle',
  'connecting',
  'ready',
  'listening',
  'thinking',
  'speaking',
  'interrupted',
  'error',
  'disconnected'
] as const;
export type OrbState = (typeof ORB_STATES)[number];

export type OrbEvent =
  | 'activate' // the owner clicked the orb
  | 'session_opened' // a live session actually opened
  | 'session_failed' // opening failed, with a reason already surfaced
  | 'mic_live' // microphone is capturing
  | 'task_started'
  | 'task_finished'
  | 'speech_started'
  | 'speech_ended'
  | 'barge_in' // owner interrupted the reply, by clicking or speaking
  | 'socket_down'
  | 'socket_up'
  | 'reset';

/** Legal edges. Anything not listed is a defect in the caller, not a state to invent. */
export const ORB_TRANSITIONS: Record<OrbState, OrbState[]> = {
  idle: ['connecting', 'listening', 'error', 'disconnected'],
  connecting: ['ready', 'listening', 'error', 'disconnected', 'idle'],
  ready: ['listening', 'thinking', 'speaking', 'error', 'disconnected', 'idle'],
  listening: ['thinking', 'ready', 'interrupted', 'error', 'disconnected', 'idle'],
  thinking: ['speaking', 'ready', 'interrupted', 'error', 'disconnected'],
  speaking: ['ready', 'listening', 'interrupted', 'thinking', 'error', 'disconnected'],
  interrupted: ['listening', 'ready', 'thinking', 'idle', 'error', 'disconnected'],
  error: ['connecting', 'idle', 'listening', 'disconnected'],
  disconnected: ['connecting', 'idle', 'error']
};

export interface OrbMachineState {
  state: OrbState;
  /** Why the orb is in this state, in the owner's language. Never a stack trace. */
  detail: string;
  /** Count of consecutive failures, used to stop retry storms. */
  failures: number;
}

export const INITIAL_ORB: OrbMachineState = { state: 'disconnected', detail: 'Not connected yet.', failures: 0 };

export function canOrbTransition(from: OrbState, to: OrbState): boolean {
  return from === to || (ORB_TRANSITIONS[from] ?? []).includes(to);
}

/**
 * What a click does depends on where the orb is. Returning the intent keeps the decision testable
 * and stops the UI from guessing.
 */
export type OrbClickIntent = 'start_voice' | 'stop_voice' | 'interrupt' | 'retry' | 'reconnect' | 'none';

export function clickIntent(state: OrbState): OrbClickIntent {
  switch (state) {
    case 'idle':
    case 'ready':
    case 'disconnected':
      return 'start_voice';
    case 'error':
      return 'retry';
    case 'listening':
      return 'stop_voice';
    case 'speaking':
    case 'thinking':
      return 'interrupt';
    case 'connecting':
    case 'interrupted':
      return 'none';
    default:
      return 'none';
  }
}

export const ORB_HINT: Record<OrbState, string> = {
  idle: 'Click to start a voice session',
  connecting: 'Opening the voice session…',
  ready: 'Click to speak',
  listening: 'Listening — click to stop',
  thinking: 'Working on it — click to interrupt',
  speaking: 'Speaking — click to interrupt',
  interrupted: 'Interrupted — click to speak again',
  error: 'Something failed — click to retry',
  disconnected: 'Click to reconnect'
};

/**
 * Signals from the real system, folded into the orb. The reducer refuses an illegal edge and keeps
 * the previous state rather than pretending: an event that could not happen is dropped, loudly
 * marked in `detail`, so it shows up in the browser console instead of becoming decoration.
 */
export interface OrbAction {
  event: OrbEvent;
  /** Human-readable reason, shown in the caption and never a stack trace. */
  detail?: string;
}

export function orbReducer(prev: OrbMachineState, action: OrbAction): OrbMachineState {
  const { event } = action;
  const detail = action.detail ?? '';
  const target = TARGET[event]?.(prev, detail);
  if (!target) return prev;
  if (!canOrbTransition(prev.state, target.state)) {
    // Staying put is the honest answer, but say why rather than silently swallowing the event.
    return { ...prev, detail: `${prev.detail} (ignored ${event} from ${prev.state})` };
  }
  return {
    state: target.state,
    detail: target.detail,
    failures: event === 'session_failed' ? prev.failures + 1 : event === 'session_opened' ? 0 : prev.failures
  };
}

const TARGET: Partial<Record<OrbEvent, (prev: OrbMachineState, detail: string) => { state: OrbState; detail: string } | null>> = {
  activate: (prev) => {
    switch (clickIntent(prev.state)) {
      case 'start_voice':
        return { state: 'connecting', detail: 'Opening the voice session…' };
      case 'retry':
        return { state: 'connecting', detail: 'Retrying the voice session…' };
      case 'stop_voice':
        return { state: 'ready', detail: 'Microphone closed.' };
      case 'interrupt':
        return { state: 'interrupted', detail: 'Interrupted.' };
      default:
        return null;
    }
  },
  session_opened: () => ({ state: 'ready', detail: 'Voice session ready.' }),
  session_failed: (_prev, detail) => ({ state: 'error', detail: detail || 'The voice session could not be opened.' }),
  mic_live: () => ({ state: 'listening', detail: 'Listening.' }),
  task_started: () => ({ state: 'thinking', detail: 'Working on your request.' }),
  task_finished: () => ({ state: 'ready', detail: 'Done.' }),
  speech_started: () => ({ state: 'speaking', detail: 'Speaking.' }),
  speech_ended: () => ({ state: 'ready', detail: 'Ready.' }),
  barge_in: () => ({ state: 'interrupted', detail: 'Interrupted.' }),
  socket_down: () => ({ state: 'disconnected', detail: 'Lost contact with the backend; reconnecting.' }),
  socket_up: () => ({ state: 'idle', detail: 'Connected.' }),
  reset: () => ({ state: 'idle', detail: 'Idle.' })
};

/** The orb states the Reactor canvas can already draw, plus the ones that used to be missing. */
export type ReactorState = 'idle' | 'listening' | 'thinking' | 'executing' | 'verifying' | 'speaking' | 'blocked' | 'offline' | 'connecting' | 'ready' | 'interrupted' | 'error' | 'disconnected';

export function toReactorState(orb: OrbState, taskActive: boolean, verifying: boolean): ReactorState {
  if (orb === 'listening') return 'listening';
  if (orb === 'thinking') return taskActive && verifying ? 'verifying' : 'thinking';
  if (orb === 'speaking') return 'speaking';
  if (orb === 'connecting') return 'connecting';
  if (orb === 'ready') return 'ready';
  if (orb === 'interrupted') return 'interrupted';
  if (orb === 'error') return 'error';
  if (orb === 'disconnected') return 'disconnected';
  return 'idle';
}
