import { EventEmitter } from 'node:events';

import type {
  ConsumerGroupOptions,
  EntityState,
  HotStateStore,
  RealtimeFanout,
  StreamBroker,
  StreamRecord,
  TelemetryEvent,
  TelemetryRepository,
} from '@linzer-telemetry/shared';

/**
 * In-memory adapters for zero-dependency local runs and deterministic CI integration tests.
 */
export class InMemoryStreamBroker implements StreamBroker {
  private readonly records: StreamRecord[] = [];
  private readonly acked = new Set<string>();
  private readonly events = new EventEmitter();
  private cursor = 0;
  private seq = 0;

  async publishBatch(batch: readonly TelemetryEvent[]): Promise<number> {
    for (const event of batch) {
      this.seq += 1;
      this.records.push({ id: `${Date.now()}-${this.seq}`, event });
    }
    this.events.emit('data');
    return batch.length;
  }

  async consumeGroup(
    options: ConsumerGroupOptions,
    handler: (records: readonly StreamRecord[]) => Promise<void>,
    signal: AbortSignal,
  ): Promise<void> {
    while (!signal.aborted) {
      if (this.cursor < this.records.length) {
        const end = Math.min(this.cursor + options.batchSize, this.records.length);
        const slice = this.records.slice(this.cursor, end);
        this.cursor = end;
        await handler(slice);
        continue;
      }

      await new Promise<void>((resolve) => {
        const onData = () => {
          cleanup();
          resolve();
        };
        const onAbort = () => {
          cleanup();
          resolve();
        };
        const timer = setTimeout(() => {
          cleanup();
          resolve();
        }, options.blockMs);

        const cleanup = () => {
          clearTimeout(timer);
          this.events.off('data', onData);
          signal.removeEventListener('abort', onAbort);
        };

        this.events.once('data', onData);
        signal.addEventListener('abort', onAbort, { once: true });
      });
    }
  }

  async acknowledge(_group: string, ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      this.acked.add(id);
    }
  }

  acknowledgedCount(): number {
    return this.acked.size;
  }

  async healthCheck(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {
    this.events.removeAllListeners();
  }
}

export class InMemoryTelemetryRepository implements TelemetryRepository {
  private readonly events: TelemetryEvent[] = [];

  async insertBatch(events: readonly TelemetryEvent[]): Promise<number> {
    this.events.push(...events);
    return events.length;
  }

  async queryRecent(entityId: string, limit: number): Promise<TelemetryEvent[]> {
    return this.events
      .filter((event) => event.entityId === entityId)
      .slice(-limit)
      .reverse();
  }

  totalCount(): number {
    return this.events.length;
  }

  async healthCheck(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {}
}

export class InMemoryHotStateStore implements HotStateStore {
  private readonly state = new Map<string, EntityState>();

  async upsertStates(states: readonly EntityState[]): Promise<void> {
    for (const entry of states) {
      this.state.set(entry.entityId, entry);
    }
  }

  async getEntity(entityId: string): Promise<EntityState | null> {
    return this.state.get(entityId) ?? null;
  }

  async listEntities(limit = 1000): Promise<EntityState[]> {
    return Array.from(this.state.values()).slice(0, limit);
  }

  async healthCheck(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {}
}

export class InMemoryRealtimeFanout implements RealtimeFanout {
  private readonly pending = new Map<string, EntityState>();
  readonly publishedTicks: EntityState[][] = [];

  enqueueDelta(states: readonly EntityState[]): void {
    for (const state of states) {
      this.pending.set(state.entityId, state);
    }
  }

  flushForTest(): EntityState[] {
    const batch = Array.from(this.pending.values());
    this.pending.clear();
    if (batch.length > 0) {
      this.publishedTicks.push(batch);
    }
    return batch;
  }

  activeConnections(): number {
    return 0;
  }

  start(): void {}

  async stop(): Promise<void> {
    this.pending.clear();
  }
}
