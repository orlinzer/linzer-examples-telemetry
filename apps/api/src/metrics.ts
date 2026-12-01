import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

export interface TelemetryMetrics {
  registry: Registry;
  eventsIngested: Counter<'transport'>;
  eventsPersisted: Counter;
  dbBatchFlushDuration: Histogram;
  wsBroadcastDuration: Histogram;
  wsActiveConnections: Gauge;
  wsSlowConsumersDropped: Counter;
}

export function createTelemetryMetrics(collectNodeDefaults = true): TelemetryMetrics {
  const registry = new Registry();
  if (collectNodeDefaults) {
    collectDefaultMetrics({ register: registry });
  }

  const eventsIngested = new Counter({
    name: 'telemetry_events_ingested_total',
    help: 'Total telemetry events accepted by the ingest gateway',
    labelNames: ['transport'] as const,
    registers: [registry],
  });

  const eventsPersisted = new Counter({
    name: 'telemetry_events_persisted_total',
    help: 'Total telemetry events flushed to the historical repository',
    registers: [registry],
  });

  const dbBatchFlushDuration = new Histogram({
    name: 'telemetry_db_batch_flush_duration_seconds',
    help: 'Duration of batched TelemetryRepository inserts in seconds',
    buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1],
    registers: [registry],
  });

  const wsBroadcastDuration = new Histogram({
    name: 'telemetry_ws_broadcast_duration_seconds',
    help: 'Duration of coalesced WebSocket delta broadcast ticks in seconds',
    buckets: [0.0005, 0.001, 0.005, 0.01, 0.025, 0.05, 0.1],
    registers: [registry],
  });

  const wsActiveConnections = new Gauge({
    name: 'telemetry_ws_active_connections',
    help: 'Current active WebSocket subscriber connections',
    registers: [registry],
  });

  const wsSlowConsumersDropped = new Counter({
    name: 'telemetry_ws_slow_consumers_dropped_total',
    help: 'Number of slow WebSocket clients disconnected due to backpressure buffer limits',
    registers: [registry],
  });

  return {
    registry,
    eventsIngested,
    eventsPersisted,
    dbBatchFlushDuration,
    wsBroadcastDuration,
    wsActiveConnections,
    wsSlowConsumersDropped,
  };
}
