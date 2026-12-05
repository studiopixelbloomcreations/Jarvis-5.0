import { EventEmitter } from 'node:events';
import type { ServerEvent } from '../../shared/contracts.js';

/**
 * Single in-process event bus. Everything the UI sees is projected from here,
 * so the UI never becomes a second source of truth.
 */
class Bus {
  private readonly emitter = new EventEmitter();
  constructor() {
    this.emitter.setMaxListeners(50);
  }
  publish(event: ServerEvent): void {
    this.emitter.emit('event', event);
  }
  subscribe(listener: (e: ServerEvent) => void): () => void {
    this.emitter.on('event', listener);
    return () => this.emitter.off('event', listener);
  }
}

export const bus = new Bus();
