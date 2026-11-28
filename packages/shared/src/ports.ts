import type { EntityState, TelemetryEvent } from './schemas.js';

export interface StreamRecord {
  id: string;
  event: TelemetryEvent;
}

export interface ConsumerGroupOptions {
  group: string;
  consumer: string;
  batchSize: number;
  blockMs: number;
}

/**
 * Pluggable event streaming boundary.
 * - v1 default: RedisStreamsBroker (ioredis)
 * - v2+ roadmap: KafkaBroker (Apache Kafka / Redpanda via --profile kafka)
 */
export interface StreamBroker {
  publishBatch(events: readonly TelemetryEvent[]): Promise<number>;
  consumeGroup(
    options: ConsumerGroupOptions,
    handler: (records: readonly StreamRecord[]) => Promise<void>,
    signal: AbortSignal,
  ): Promise<void>;
  acknowledge(group: string, ids: readonly string[]): Promise<void>;
  healthCheck(): Promise<boolean>;
  close(): Promise<void>;
}

/**
 * Pluggable historical telemetry persistence boundary.
 * - v1 default: PostgresBatchRepository (pg batched SQL inserts + SQL migrations)
 * - v2+ roadmap: TimescaleRepository / ClickHouseRepository
 */
export interface TelemetryRepository {
  insertBatch(events: readonly TelemetryEvent[]): Promise<number>;
  queryRecent(entityId: string, limit: number): Promise<TelemetryEvent[]>;
  healthCheck(): Promise<boolean>;
  close(): Promise<void>;
}

/**
 * Pluggable hot entity state store for latest coordinates and status.
 * - v1 default: RedisHotStateStore (ioredis hashes)
 * - v2+ roadmap: Redis Cluster / Valkey
 */
export interface HotStateStore {
  upsertStates(states: readonly EntityState[]): Promise<void>;
  getEntity(entityId: string): Promise<EntityState | null>;
  listEntities(limit?: number): Promise<EntityState[]>;
  healthCheck(): Promise<boolean>;
  close(): Promise<void>;
}

/**
 * Pluggable real-time client fan-out boundary with coalesced broadcasts and backpressure.
 * - v1 default: In-process coalesced WebSocket hub (100-250 ms tick)
 * - v2+ roadmap: Multi-node Redis Pub/Sub or NATS fan-out
 */
export interface RealtimeFanout {
  enqueueDelta(states: readonly EntityState[]): void;
  activeConnections(): number;
  start(): void;
  stop(): Promise<void>;
}
