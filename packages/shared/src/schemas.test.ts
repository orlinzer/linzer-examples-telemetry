import { describe, expect, it } from 'vitest';

import { TelemetryBatchSchema, TelemetryEventSchema } from './schemas.js';

describe('Telemetry schemas', () => {
  it('validates a well-formed telemetry event and applies defaults', () => {
    const parsed = TelemetryEventSchema.parse({
      entityId: 'unit-001',
      timestampMs: 1_735_000_000_000,
      lat: 32.0853,
      lon: 34.7818,
    });

    expect(parsed.status).toBe('active');
    expect(parsed.speedMps).toBe(0);
    expect(parsed.headingDeg).toBe(0);
  });

  it('rejects out-of-range coordinates and empty batches', () => {
    expect(
      TelemetryEventSchema.safeParse({
        entityId: 'unit-bad',
        timestampMs: 1_735_000_000_000,
        lat: 95,
        lon: 0,
      }).success,
    ).toBe(false);

    expect(TelemetryBatchSchema.safeParse({ events: [] }).success).toBe(false);
  });
});
