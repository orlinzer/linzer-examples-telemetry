import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import { WebSocket, WebSocketServer } from 'ws';
import type { EntityState, RealtimeFanout, ServerDeltaMessage } from '@linzer-telemetry/shared';

import type { TelemetryMetrics } from '../metrics.js';

export interface WebSocketFanoutOptions {
  broadcastIntervalMs: number;
  maxBufferedBytes: number;
  metrics: TelemetryMetrics;
}

/**
 * v1 RealtimeFanout: coalesces latest entity updates per tick (100-250 ms) and
 * protects memory against slow consumers by disconnecting sockets whose
 * `bufferedAmount` exceeds `maxBufferedBytes`.
 */
export class CoalescedWebSocketFanout implements RealtimeFanout {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly clients = new Set<WebSocket>();
  private readonly pending = new Map<string, EntityState>();
  private readonly options: WebSocketFanoutOptions;
  private timer: NodeJS.Timeout | null = null;

  constructor(options: WebSocketFanoutOptions) {
    this.options = options;

    this.wss.on('connection', (socket) => {
      this.clients.add(socket);
      this.options.metrics.wsActiveConnections.set(this.clients.size);

      socket.on('close', () => {
        this.clients.delete(socket);
        this.options.metrics.wsActiveConnections.set(this.clients.size);
      });

      socket.on('error', () => {
        this.clients.delete(socket);
        this.options.metrics.wsActiveConnections.set(this.clients.size);
      });
    });
  }

  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    this.wss.handleUpgrade(request, socket, head, (ws) => {
      this.wss.emit('connection', ws, request);
    });
  }

  enqueueDelta(states: readonly EntityState[]): void {
    for (const state of states) {
      this.pending.set(state.entityId, state);
    }
  }

  activeConnections(): number {
    return this.clients.size;
  }

  start(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      this.flushTick();
    }, this.options.broadcastIntervalMs);
    this.timer.unref();
  }

  /**
   * Flushes all coalesced entity deltas accumulated since the last tick to connected clients.
   */
  flushTick(): number {
    if (this.pending.size === 0 || this.clients.size === 0) {
      this.pending.clear();
      return 0;
    }

    const endTimer = this.options.metrics.wsBroadcastDuration.startTimer();
    const entities = Array.from(this.pending.values());
    this.pending.clear();

    const message: ServerDeltaMessage = {
      type: 'delta',
      tickMs: Date.now(),
      entities,
    };
    const payload = JSON.stringify(message);

    let delivered = 0;
    for (const client of this.clients) {
      if (client.readyState !== WebSocket.OPEN) {
        continue;
      }

      if (client.bufferedAmount > this.options.maxBufferedBytes) {
        this.options.metrics.wsSlowConsumersDropped.inc();
        this.clients.delete(client);
        this.options.metrics.wsActiveConnections.set(this.clients.size);
        client.close(1008, 'Slow consumer backpressure limit exceeded');
        continue;
      }

      client.send(payload);
      delivered += 1;
    }

    endTimer();
    return delivered;
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.pending.clear();

    for (const client of this.clients) {
      client.close(1001, 'Server shutting down');
    }
    this.clients.clear();
    this.options.metrics.wsActiveConnections.set(0);

    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
