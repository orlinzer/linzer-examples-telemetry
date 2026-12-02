import { WebSocket } from 'ws';

import {
  InMemoryHotStateStore,
  InMemoryStreamBroker,
  InMemoryTelemetryRepository,
} from './adapters/memory.js';
import { CoalescedWebSocketFanout } from './adapters/ws-fanout.js';
import { loadConfig } from './config.js';
import { createTelemetryMetrics } from './metrics.js';
import { TelemetryProcessor } from './pipeline.js';
import { buildServer } from './server.js';

const ENTITIES = Number(process.env.BENCH_ENTITIES ?? 1000);
const TICKS = Number(process.env.BENCH_TICKS ?? 10);
const BATCH_SIZE = 500;

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number((sorted[idx] ?? 0).toFixed(2));
}

async function runInProcessBenchmark(): Promise<void> {
  const config = loadConfig({ LOG_LEVEL: 'silent' });
  const metrics = createTelemetryMetrics(false);
  const broker = new InMemoryStreamBroker();
  const repository = new InMemoryTelemetryRepository();
  const hotState = new InMemoryHotStateStore();
  const wsFanout = new CoalescedWebSocketFanout({
    broadcastIntervalMs: 100,
    maxBufferedBytes: 512_000,
    metrics,
  });

  const processor = new TelemetryProcessor({
    broker,
    hotState,
    repository,
    fanout: wsFanout,
    metrics,
    options: {
      group: 'bench-group',
      consumer: 'bench-worker',
      readBatchSize: 500,
      blockMs: 25,
      dbBatchSize: 500,
      dbFlushIntervalMs: 100,
    },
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

  wsFanout.start();
  processor.start();

  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const wsUrl = `${address.replace('http://', 'ws://')}/ws/stream`;

  let wsDeltaMessages = 0;
  let wsDeltaEntities = 0;
  const subscriber = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    subscriber.once('open', () => resolve());
    subscriber.once('error', reject);
  });
  subscriber.on('message', (data) => {
    const parsed = JSON.parse(data.toString('utf8')) as { entities: unknown[] };
    wsDeltaMessages += 1;
    wsDeltaEntities += parsed.entities.length;
  });

  const latenciesMs: number[] = [];
  const startedAt = performance.now();
  let totalEvents = 0;

  for (let tick = 0; tick < TICKS; tick += 1) {
    const nowMs = Date.now();
    const events = Array.from({ length: ENTITIES }, (_, i) => ({
      entityId: `entity-${String(i + 1).padStart(5, '0')}`,
      timestampMs: nowMs,
      lat: 32.0 + (i % 100) * 0.001,
      lon: 34.7 + Math.floor(i / 100) * 0.001,
      speedMps: 12.5,
      headingDeg: (i * 13 + tick * 5) % 360,
      status: 'active' as const,
    }));

    for (let offset = 0; offset < events.length; offset += BATCH_SIZE) {
      const slice = events.slice(offset, offset + BATCH_SIZE);
      const t0 = performance.now();
      const res = await fetch(`${address}/api/v1/telemetry`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ events: slice }),
      });
      latenciesMs.push(performance.now() - t0);
      if (!res.ok) {
        throw new Error(`Benchmark POST failed: ${res.status}`);
      }
      totalEvents += slice.length;
    }
  }

  const ingestDurationSec = Math.max(0.001, (performance.now() - startedAt) / 1000);
  await new Promise((resolve) => setTimeout(resolve, 200));
  wsFanout.flushTick();
  await new Promise((resolve) => setTimeout(resolve, 50));

  subscriber.close();
  await processor.stop();
  await wsFanout.stop();
  await app.close();

  const sorted = [...latenciesMs].sort((a, b) => a - b);
  const report = {
    benchmark: 'in-process-telemetry-pipeline',
    concurrentEntities: ENTITIES,
    ticks: TICKS,
    totalEventsIngested: totalEvents,
    totalEventsPersisted: repository.totalCount(),
    hotEntitiesTracked: (await hotState.listEntities(ENTITIES + 10)).length,
    sustainedIngestEventsPerSec: Math.round(totalEvents / ingestDurationSec),
    httpBatchLatencyMs: {
      batches: sorted.length,
      p50: percentile(sorted, 50),
      p95: percentile(sorted, 95),
      p99: percentile(sorted, 99),
      max: percentile(sorted, 100),
    },
    wsSubscriber: {
      coalescedDeltaMessages: wsDeltaMessages,
      totalEntityUpdatesDelivered: wsDeltaEntities,
    },
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

await runInProcessBenchmark();
