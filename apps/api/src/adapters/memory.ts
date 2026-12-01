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
 * In-memory walking-skeleton adapters used during M1 and CI tests.
 * Milestone M2 plugs in RedisStreamsBroker, PostgresBatchRepository,
 * RedisHotStateStore, and the coalesced WebSocket fan-out hub.
 */
export class InMemoryStreamBroker implements StreamBroker {
  private readonly records: StreamRecord[] = [];
  private seq = 0;

  async publishBatch(events: readonly TelemetryEvent[]): Promise<number> {
    for (const event of events) {
      this.seq += 1;
      this.records.push({ id: `${Date.now()}-${this.seq}`, event });
    }
    return events.length;
  }

  async consumeGroup(
    _options: ConsumerGroupOptions,
    handler: (records: readonly StreamRecord[]) => Promise<void>,
    signal: AbortSignal,
  ): Promise<void> {
    if (!signal.aborted && this.records.length > 0) {
      await handler([...this.records]);
    }
  }

  async acknowledge(_group: string, _ids: readonly string[]): Promise<void> {}

  async healthCheck(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {}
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

  enqueueDelta(states: readonly EntityState[]): void {
    for (const state of states) {
      this.pending.set(state.entityId, state);
    }
  }

  activeConnections(): number {
    return 0;
  }

  start(): void {}

  async stop(): Promise<void> {
    this.pending.clear();
  }
}
