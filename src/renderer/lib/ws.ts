import type { ServerEvent } from '../../shared/contracts';
import { getToken } from './api';

export type ConnectionState = 'connecting' | 'open' | 'closed';

export class EventSocket {
  private ws: WebSocket | null = null;
  private backoff = 500;
  private closedByUser = false;

  constructor(
    private readonly onEvent: (event: ServerEvent) => void,
    private readonly onState: (s: ConnectionState) => void
  ) {}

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
    ws.onmessage = (ev) => {
      try {
        this.onEvent(JSON.parse(String(ev.data)) as ServerEvent);
      } catch {
        /* ignore malformed frames */
      }
    };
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
