import type { ServerEvent } from '../../shared/contracts';
import { getToken } from './api';

export type ConnectionState = 'connecting' | 'open' | 'closed';

/**
 * Authenticated WebSocket transport with bounded exponential backoff.
 *
 * The frame handler is replaceable on purpose: React re-creates event callbacks on
 * every render, and a socket that kept the closure from mount time would silently
 * act on stale state (for example, resetting an active search filter whenever a
 * knowledge event arrives).
 */
export class EventSocket {
  private ws: WebSocket | null = null;
  private backoff = 500;
  private closedByUser = false;
  private onEvent: (event: ServerEvent) => void;
  private readonly onState: (s: ConnectionState) => void;

  constructor(onEvent: (event: ServerEvent) => void, onState: (s: ConnectionState) => void) {
    this.onEvent = onEvent;
    this.onState = onState;
  }

  /** Swap the handler without reconnecting. */
  setHandler(onEvent: (event: ServerEvent) => void): void {
    this.onEvent = onEvent;
  }

  /** Parse and dispatch a single frame. Exposed so the handoff is testable without a socket. */
  handleFrame(raw: string): void {
    try {
      this.onEvent(JSON.parse(raw) as ServerEvent);
    } catch {
      /* ignore malformed frames */
    }
  }

  connect(): void {
    this.closedByUser = false;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const token = encodeURIComponent(getToken());
    this.onState('connecting');
    const ws = new WebSocket(`${proto}://${location.host}/ws?token=${token}`);
    this.ws = ws;
    ws.onopen = () => {
      this.backoff = 500;
      this.onState('open');
    };
    ws.onmessage = (ev) => this.handleFrame(String(ev.data));
    ws.onclose = () => {
      this.onState('closed');
      if (this.closedByUser) return;
      const delay = Math.min(15000, this.backoff * 2) + Math.random() * 300;
      this.backoff = delay;
      setTimeout(() => this.connect(), delay);
    };
    ws.onerror = () => ws.close();
  }

  send(payload: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }

  close(): void {
    this.closedByUser = true;
    this.ws?.close();
  }
}
