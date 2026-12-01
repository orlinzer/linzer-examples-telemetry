import Fastify, { type FastifyInstance } from 'fastify';
import { WebSocketServer } from 'ws';
import {
  TelemetryBatchSchema,
  TelemetryEventSchema,
  type HotStateStore,
  type RealtimeFanout,
  type StreamBroker,
  type TelemetryRepository,
} from '@linzer-telemetry/shared';

import type { CoalescedWebSocketFanout } from './adapters/ws-fanout.js';
import type { ApiConfig } from './config.js';
import { createTelemetryMetrics, type TelemetryMetrics } from './metrics.js';

export interface ServerDependencies {
  config: ApiConfig;
  streamBroker: StreamBroker;
  repository: TelemetryRepository;
  hotState: HotStateStore;
  fanout: RealtimeFanout;
  wsFanout?: CoalescedWebSocketFanout;
  metrics?: TelemetryMetrics;
}

export function buildServer(deps: ServerDependencies): FastifyInstance {
  const metrics = deps.metrics ?? createTelemetryMetrics(false);

  const app = Fastify({
    logger: {
      level: deps.config.LOG_LEVEL,
    },
    bodyLimit: 5 * 1024 * 1024,
  });

  const ingestWss = new WebSocketServer({ noServer: true });
  ingestWss.on('connection', (socket) => {
    socket.on('message', (raw) => {
      void (async () => {
        try {
          const parsedJson: unknown = JSON.parse(raw.toString('utf8'));
          const batchResult = TelemetryBatchSchema.safeParse(parsedJson);
          if (batchResult.success) {
            const accepted = await deps.streamBroker.publishBatch(batchResult.data.events);
            metrics.eventsIngested.inc({ transport: 'ws' }, accepted);
            socket.send(JSON.stringify({ type: 'ack', accepted }));
            return;
          }

          const singleResult = TelemetryEventSchema.safeParse(parsedJson);
          if (singleResult.success) {
            const accepted = await deps.streamBroker.publishBatch([singleResult.data]);
            metrics.eventsIngested.inc({ transport: 'ws' }, accepted);
            socket.send(JSON.stringify({ type: 'ack', accepted }));
            return;
          }

          socket.send(JSON.stringify({ type: 'error', message: 'Invalid telemetry payload' }));
        } catch {
          socket.send(JSON.stringify({ type: 'error', message: 'Malformed JSON payload' }));
        }
      })();
    });
  });

  app.server.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url ?? '/').split('?')[0];
    if (urlPath === '/ws/stream' && deps.wsFanout) {
      deps.wsFanout.handleUpgrade(request, socket, head);
      return;
    }
    if (urlPath === '/ws/ingest') {
      ingestWss.handleUpgrade(request, socket, head, (ws) => {
        ingestWss.emit('connection', ws, request);
      });
      return;
    }
    socket.destroy();
  });

  app.addHook('onClose', async () => {
    await new Promise<void>((resolve) => {
      ingestWss.close(() => resolve());
    });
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
    const body = await metrics.registry.metrics();
    return reply.type(metrics.registry.contentType).send(body);
  });

  app.post('/api/v1/telemetry', async (request, reply) => {
    const parsed = TelemetryBatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid telemetry batch',
        issues: parsed.error.issues,
      });
    }

    const accepted = await deps.streamBroker.publishBatch(parsed.data.events);
    metrics.eventsIngested.inc({ transport: 'http' }, accepted);
    return reply.code(202).send({ accepted });
  });

  app.get('/api/v1/entities', async (request) => {
    const query = request.query as { limit?: string };
    const limit = query.limit ? Math.max(1, Math.min(Number(query.limit) || 1000, 5000)) : 1000;
    const entities = await deps.hotState.listEntities(limit);
    return { count: entities.length, entities };
  });

  app.get('/api/v1/entities/:entityId', async (request, reply) => {
    const { entityId } = request.params as { entityId: string };
    const entity = await deps.hotState.getEntity(entityId);
    if (!entity) {
      return reply.code(404).send({ error: `Entity '${entityId}' not found` });
    }
    return entity;
  });

  app.get('/api/v1/entities/:entityId/history', async (request) => {
    const { entityId } = request.params as { entityId: string };
    const query = request.query as { limit?: string };
    const limit = query.limit ? Math.max(1, Math.min(Number(query.limit) || 50, 500)) : 50;
    const events = await deps.repository.queryRecent(entityId, limit);
    return { entityId, count: events.length, events };
  });

  return app;
}
