import type { HotStateStore, StreamBroker, TelemetryRepository } from '@linzer-telemetry/shared';

import {
  InMemoryHotStateStore,
  InMemoryStreamBroker,
  InMemoryTelemetryRepository,
} from './adapters/memory.js';
import { PostgresBatchRepository } from './adapters/postgres-repository.js';
import { RedisHotStateStore } from './adapters/redis-hot-state.js';
import { RedisStreamsBroker } from './adapters/redis-stream-broker.js';
import { CoalescedWebSocketFanout } from './adapters/ws-fanout.js';
import { loadConfig } from './config.js';
import { createTelemetryMetrics } from './metrics.js';
import { TelemetryProcessor } from './pipeline.js';
import { buildServer } from './server.js';

const config = loadConfig();
const metrics = createTelemetryMetrics(true);

const streamBroker: StreamBroker =
  config.STORAGE_MODE === 'redis-postgres'
    ? new RedisStreamsBroker(config.REDIS_URL, config.REDIS_STREAM_KEY)
    : new InMemoryStreamBroker();

const repository: TelemetryRepository =
  config.STORAGE_MODE === 'redis-postgres'
    ? new PostgresBatchRepository(config.DATABASE_URL)
    : new InMemoryTelemetryRepository();

const hotState: HotStateStore =
  config.STORAGE_MODE === 'redis-postgres'
    ? new RedisHotStateStore(config.REDIS_URL)
    : new InMemoryHotStateStore();

const wsFanout = new CoalescedWebSocketFanout({
  broadcastIntervalMs: config.WS_BROADCAST_INTERVAL_MS,
  maxBufferedBytes: config.WS_MAX_BUFFERED_BYTES,
  metrics,
});

const app = buildServer({
  config,
  streamBroker,
  repository,
  hotState,
  fanout: wsFanout,
  wsFanout,
  metrics,
});

const processor = new TelemetryProcessor({
  broker: streamBroker,
  hotState,
  repository,
  fanout: wsFanout,
  metrics,
  options: {
    group: config.REDIS_CONSUMER_GROUP,
    consumer: config.REDIS_CONSUMER_NAME,
    readBatchSize: config.DB_BATCH_SIZE,
    blockMs: 250,
    dbBatchSize: config.DB_BATCH_SIZE,
    dbFlushIntervalMs: config.DB_FLUSH_INTERVAL_MS,
    onError: (err) => {
      app.log.error({ err }, 'telemetry processor error');
    },
  },
});

wsFanout.start();
processor.start();

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  app.log.info({ signal }, 'graceful shutdown started');

  try {
    await app.close();
    await processor.stop();
    await wsFanout.stop();
    await Promise.all([streamBroker.close(), repository.close(), hotState.close()]);
    app.log.info('graceful shutdown completed');
    process.exit(0);
  } catch (err) {
    app.log.error({ err }, 'graceful shutdown failed');
    process.exit(1);
  }
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

await app.listen({ host: config.API_HOST, port: config.API_PORT });
app.log.info({ storageMode: config.STORAGE_MODE }, 'linzer-telemetry-api listening');
