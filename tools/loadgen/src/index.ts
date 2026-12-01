import { TelemetryEventSchema, type TelemetryEvent } from '@linzer-telemetry/shared';
import { z } from 'zod';

const LoadgenConfigSchema = z.object({
  LOADGEN_ENTITIES: z.coerce.number().int().min(1).max(50_000).default(1000),
  LOADGEN_RATE_HZ: z.coerce.number().positive().max(60).default(2),
  LOADGEN_DURATION_SEC: z.coerce.number().positive().max(3600).default(10),
  LOADGEN_BATCH_SIZE: z.coerce.number().int().min(1).max(5000).default(500),
  LOADGEN_DRY_RUN: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  API_URL: z.string().url().default('http://127.0.0.1:8100'),
});

export type LoadgenConfig = z.infer<typeof LoadgenConfigSchema>;

export function loadLoadgenConfig(env: NodeJS.ProcessEnv = process.env): LoadgenConfig {
  return LoadgenConfigSchema.parse(env);
}

export function generateSampleBatch(count: number, nowMs = Date.now(), tick = 0): TelemetryEvent[] {
  const events: TelemetryEvent[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = ((i * 17 + tick * 5) % 360) * (Math.PI / 180);
    events.push(
      TelemetryEventSchema.parse({
        entityId: `entity-${String(i + 1).padStart(5, '0')}`,
        timestampMs: nowMs,
        lat: 32.0 + (i % 100) * 0.001 + Math.sin(angle) * 0.0005,
        lon: 34.7 + Math.floor(i / 100) * 0.001 + Math.cos(angle) * 0.0005,
        speedMps: 10 + (i % 15),
        headingDeg: (i * 17 + tick * 5) % 360,
        status: i % 50 === 0 ? 'warning' : 'active',
      }),
    );
  }
  return events;
}

async function runLive(config: LoadgenConfig): Promise<void> {
  const totalTicks = Math.max(1, Math.round(config.LOADGEN_DURATION_SEC * config.LOADGEN_RATE_HZ));
  const intervalMs = 1000 / config.LOADGEN_RATE_HZ;
  let sentEvents = 0;

  for (let tick = 0; tick < totalTicks; tick += 1) {
    const tickStart = Date.now();
    const allEvents = generateSampleBatch(config.LOADGEN_ENTITIES, tickStart, tick);

    for (let offset = 0; offset < allEvents.length; offset += config.LOADGEN_BATCH_SIZE) {
      const slice = allEvents.slice(offset, offset + config.LOADGEN_BATCH_SIZE);
      const res = await fetch(`${config.API_URL}/api/v1/telemetry`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ events: slice }),
      });
      if (!res.ok) {
        throw new Error(`Ingest failed with status ${res.status}`);
      }
      sentEvents += slice.length;
    }

    const elapsed = Date.now() - tickStart;
    if (tick + 1 < totalTicks && elapsed < intervalMs) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs - elapsed));
    }
  }

  process.stdout.write(
    `${JSON.stringify({
      component: 'loadgen',
      mode: 'live',
      targetApi: config.API_URL,
      entities: config.LOADGEN_ENTITIES,
      ticks: totalTicks,
      sentEvents,
    })}\n`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = loadLoadgenConfig();
  if (config.LOADGEN_DRY_RUN) {
    const sample = generateSampleBatch(Math.min(config.LOADGEN_ENTITIES, 5));
    process.stdout.write(
      `${JSON.stringify({
        component: 'loadgen',
        mode: 'dry-run',
        targetApi: config.API_URL,
        configuredEntities: config.LOADGEN_ENTITIES,
        rateHz: config.LOADGEN_RATE_HZ,
        sampleBatchSize: sample.length,
      })}\n`,
    );
  } else {
    await runLive(config);
  }
}
