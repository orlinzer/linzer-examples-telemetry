import Fastify, { type FastifyInstance } from 'fastify';
import type {
  HotStateStore,
  RealtimeFanout,
  StreamBroker,
  TelemetryRepository,
} from '@linzer-telemetry/shared';

import type { ApiConfig } from './config.js';

export interface ServerDependencies {
  config: ApiConfig;
  streamBroker: StreamBroker;
  repository: TelemetryRepository;
  hotState: HotStateStore;
  fanout: RealtimeFanout;
}

export function buildServer(deps: ServerDependencies): FastifyInstance {
  const app = Fastify({
    logger: {
      level: deps.config.LOG_LEVEL,
    },
  });

  app.get('/healthz', async () => ({
    status: 'ok',
    service: 'linzer-telemetry-api',
  }));

  app.get('/readyz', async (_request, reply) => {
    const [brokerOk, repoOk, hotStateOk] = await Promise.all([
      deps.streamBroker.healthCheck(),
      deps.repository.healthCheck(),
      deps.hotState.healthCheck(),
    ]);

    const ready = brokerOk && repoOk && hotStateOk;
    return reply.code(ready ? 200 : 503).send({
      status: ready ? 'ready' : 'degraded',
      checks: {
        streamBroker: brokerOk ? 'ok' : 'unavailable',
        repository: repoOk ? 'ok' : 'unavailable',
        hotState: hotStateOk ? 'ok' : 'unavailable',
      },
      activeConnections: deps.fanout.activeConnections(),
    });
  });

  app.get('/metrics', async (_request, reply) => {
    const body = [
      '# HELP telemetry_active_ws_connections Current active WebSocket client connections',
      '# TYPE telemetry_active_ws_connections gauge',
      `telemetry_active_ws_connections ${deps.fanout.activeConnections()}`,
      '',
    ].join('\n');

    return reply.type('text/plain; version=0.0.4; charset=utf-8').send(body);
  });

  return app;
}
