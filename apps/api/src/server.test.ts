import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import {
  InMemoryHotStateStore,
  InMemoryRealtimeFanout,
  InMemoryStreamBroker,
  InMemoryTelemetryRepository,
} from './adapters/memory.js';
import { CoalescedWebSocketFanout } from './adapters/ws-fanout.js';
import { loadConfig } from './config.js';
import { createTelemetryMetrics } from './metrics.js';
import { TelemetryProcessor } from './pipeline.js';
import { buildServer } from './server.js';

describe('Telemetry API & M2 pipeline', () => {
  it('validates config fail-fast on invalid port', () => {
    expect(() => loadConfig({ API_PORT: 'not-a-number' })).toThrow(/Invalid API configuration/);
  });

  it('ingests HTTP batches, updates hot state, persists in batches, and exposes Prometheus metrics', async () => {
    const config = loadConfig({ LOG_LEVEL: 'silent' });
    const metrics = createTelemetryMetrics(false);
    const broker = new InMemoryStreamBroker();
    const repository = new InMemoryTelemetryRepository();
    const hotState = new InMemoryHotStateStore();
    const fanout = new InMemoryRealtimeFanout();

    const processor = new TelemetryProcessor({
      broker,
      hotState,
      repository,
      fanout,
      metrics,
      options: {
        group: 'test-group',
        consumer: 'test-consumer',
        readBatchSize: 10,
        blockMs: 20,
        dbBatchSize: 2,
        dbFlushIntervalMs: 50,
      },
    });
    processor.start();

    const app = buildServer({
      config,
      streamBroker: broker,
      repository,
      hotState,
      fanout,
      metrics,
    });

    const ingest = await app.inject({
      method: 'POST',
      url: '/api/v1/telemetry',
      payload: {
        events: [
          {
            entityId: 'drone-1',
            timestampMs: 1_735_000_000_000,
            lat: 32.0853,
            lon: 34.7818,
            speedMps: 14,
            headingDeg: 90,
            status: 'active',
          },
          {
            entityId: 'drone-1',
            timestampMs: 1_735_000_000_500,
            lat: 32.086,
            lon: 34.7825,
            speedMps: 15,
            headingDeg: 92,
            status: 'active',
          },
        ],
      },
    });
    expect(ingest.statusCode).toBe(202);
    expect(ingest.json()).toEqual({ accepted: 2 });

    // Wait briefly for processor loop to consume and flush batch
    await new Promise((resolve) => setTimeout(resolve, 60));
    await processor.stop();

    const entitiesRes = await app.inject({ method: 'GET', url: '/api/v1/entities' });
    expect(entitiesRes.statusCode).toBe(200);
    expect(entitiesRes.json().count).toBe(1);
    expect(entitiesRes.json().entities[0].lat).toBe(32.086);

    const historyRes = await app.inject({ method: 'GET', url: '/api/v1/entities/drone-1/history' });
    expect(historyRes.statusCode).toBe(200);
    expect(historyRes.json().count).toBe(2);
    expect(broker.acknowledgedCount()).toBe(2);

    const metricsRes = await app.inject({ method: 'GET', url: '/metrics' });
    expect(metricsRes.statusCode).toBe(200);
    expect(metricsRes.body).toContain('telemetry_events_ingested_total{transport="http"} 2');
    expect(metricsRes.body).toContain('telemetry_events_persisted_total 2');

    await app.close();
  });

  it('coalesces multiple updates per entity and streams deltas over /ws/stream', async () => {
    const config = loadConfig({ LOG_LEVEL: 'silent' });
    const metrics = createTelemetryMetrics(false);
    const broker = new InMemoryStreamBroker();
    const repository = new InMemoryTelemetryRepository();
    const hotState = new InMemoryHotStateStore();
    const wsFanout = new CoalescedWebSocketFanout({
      broadcastIntervalMs: 50,
      maxBufferedBytes: 262_144,
      metrics,
    });

    const app = buildServer({
      config,
      streamBroker: broker,
      repository,
      hotState,
      fanout: wsFanout,
      wsFanout,
      metrics,
    });

    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    const wsUrl = `${address.replace('http://', 'ws://')}/ws/stream`;

    const received = new Promise<string>((resolve, reject) => {
      const client = new WebSocket(wsUrl);
      client.on('open', () => {
        wsFanout.enqueueDelta([
          {
            entityId: 'truck-7',
            timestampMs: 1_735_000_000_000,
            updatedAtMs: 1_735_000_000_000,
            lat: 32.0,
            lon: 34.7,
            speedMps: 10,
            headingDeg: 0,
            status: 'active',
          },
          {
            entityId: 'truck-7',
            timestampMs: 1_735_000_000_100,
            updatedAtMs: 1_735_000_000_100,
            lat: 32.01,
            lon: 34.71,
            speedMps: 12,
            headingDeg: 5,
            status: 'warning',
          },
        ]);
        wsFanout.flushTick();
      });
      client.on('message', (data) => {
        client.close();
        resolve(data.toString('utf8'));
      });
      client.on('error', reject);
    });

    const delta = JSON.parse(await received) as {
      type: string;
      entities: { entityId: string; lat: number; status: string }[];
    };
    expect(delta.type).toBe('delta');
    expect(delta.entities).toHaveLength(1);
    expect(delta.entities[0]?.lat).toBe(32.01);
    expect(delta.entities[0]?.status).toBe('warning');

    await wsFanout.stop();
    await app.close();
  });
});
