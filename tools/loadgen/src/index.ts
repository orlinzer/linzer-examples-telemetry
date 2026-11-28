import { TelemetryEventSchema, type TelemetryEvent } from '@linzer-telemetry/shared';
import { z } from 'zod';

const LoadgenConfigSchema = z.object({
  LOADGEN_ENTITIES: z.coerce.number().int().min(1).max(50_000).default(1000),
  LOADGEN_RATE_HZ: z.coerce.number().positive().max(60).default(2),
  API_URL: z.string().url().default('http://127.0.0.1:8100'),
});

export type LoadgenConfig = z.infer<typeof LoadgenConfigSchema>;

export function loadLoadgenConfig(env: NodeJS.ProcessEnv = process.env): LoadgenConfig {
  return LoadgenConfigSchema.parse(env);
}

export function generateSampleBatch(count: number, nowMs = Date.now()): TelemetryEvent[] {
  const events: TelemetryEvent[] = [];
  for (let i = 0; i < count; i += 1) {
    events.push(
      TelemetryEventSchema.parse({
        entityId: `entity-${String(i + 1).padStart(5, '0')}`,
        timestampMs: nowMs,
        lat: 32.0 + (i % 100) * 0.001,
        lon: 34.7 + Math.floor(i / 100) * 0.001,
        speedMps: 12.5,
        headingDeg: (i * 17) % 360,
        status: 'active',
      }),
    );
  }
  return events;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = loadLoadgenConfig();
  const sample = generateSampleBatch(Math.min(config.LOADGEN_ENTITIES, 5));
  process.stdout.write(
    `${JSON.stringify({
      component: 'loadgen',
      mode: 'm1-walking-skeleton',
      targetApi: config.API_URL,
      configuredEntities: config.LOADGEN_ENTITIES,
      rateHz: config.LOADGEN_RATE_HZ,
      sampleBatchSize: sample.length,
    })}\n`,
  );
}
