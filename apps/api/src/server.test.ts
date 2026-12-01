import { describe, expect, it } from 'vitest';

import {
  InMemoryHotStateStore,
  InMemoryRealtimeFanout,
  InMemoryStreamBroker,
  InMemoryTelemetryRepository,
} from './adapters/memory.js';
import { loadConfig } from './config.js';
import { buildServer } from './server.js';

describe('Telemetry API walking skeleton', () => {
  it('validates config fail-fast on invalid port', () => {
    expect(() => loadConfig({ API_PORT: 'not-a-number' })).toThrow(/Invalid API configuration/);
  });

  it('serves /healthz, /readyz, and /metrics', async () => {
    const config = loadConfig({ LOG_LEVEL: 'silent' });
    const app = buildServer({
      config,
      streamBroker: new InMemoryStreamBroker(),
      repository: new InMemoryTelemetryRepository(),
      hotState: new InMemoryHotStateStore(),
      fanout: new InMemoryRealtimeFanout(),
    });

    const health = await app.inject({ method: 'GET', url: '/healthz' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({
      status: 'ok',
      service: 'linzer-telemetry-api',
    });

    const ready = await app.inject({ method: 'GET', url: '/readyz' });
    expect(ready.statusCode).toBe(200);
    expect(ready.json().status).toBe('ready');

    const metrics = await app.inject({ method: 'GET', url: '/metrics' });
    expect(metrics.statusCode).toBe(200);
    expect(metrics.body).toContain('telemetry_active_ws_connections');

    await app.close();
  });
});
