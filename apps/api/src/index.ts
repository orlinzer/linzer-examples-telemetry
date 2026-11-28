import {
  InMemoryHotStateStore,
  InMemoryRealtimeFanout,
  InMemoryStreamBroker,
  InMemoryTelemetryRepository,
} from './adapters/memory.js';
import { loadConfig } from './config.js';
import { buildServer } from './server.js';

const config = loadConfig();
const streamBroker = new InMemoryStreamBroker();
const repository = new InMemoryTelemetryRepository();
const hotState = new InMemoryHotStateStore();
const fanout = new InMemoryRealtimeFanout();

fanout.start();

const app = buildServer({
  config,
  streamBroker,
  repository,
  hotState,
  fanout,
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  app.log.info({ signal }, 'graceful shutdown started');

  try {
    await app.close();
    await fanout.stop();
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
