import { Pool } from 'pg';
import type { TelemetryEvent, TelemetryRepository } from '@linzer-telemetry/shared';

interface TelemetryRow {
  entity_id: string;
  recorded_at: Date;
  lat: number;
  lon: number;
  speed_mps: number;
  heading_deg: number;
  status: TelemetryEvent['status'];
  metadata: TelemetryEvent['metadata'] | null;
}

/**
 * v1 TelemetryRepository performing parameterized multi-row batch inserts into PostgreSQL.
 */
export class PostgresBatchRepository implements TelemetryRepository {
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
    });
  }

  async insertBatch(events: readonly TelemetryEvent[]): Promise<number> {
    if (events.length === 0) {
      return 0;
    }

    const values: unknown[] = [];
    const placeholders: string[] = [];

    for (let i = 0; i < events.length; i += 1) {
      const event = events[i];
      if (!event) {
        continue;
      }
      const base = i * 8;
      placeholders.push(
        `($${base + 1}, to_timestamp($${base + 2} / 1000.0), $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}::jsonb)`,
      );
      values.push(
        event.entityId,
        event.timestampMs,
        event.lat,
        event.lon,
        event.speedMps,
        event.headingDeg,
        event.status,
        event.metadata ? JSON.stringify(event.metadata) : null,
      );
    }

    const sql = `
      INSERT INTO telemetry_events (
        entity_id, recorded_at, lat, lon, speed_mps, heading_deg, status, metadata
      ) VALUES ${placeholders.join(', ')}
    `;
    await this.pool.query(sql, values);
    return events.length;
  }

  async queryRecent(entityId: string, limit: number): Promise<TelemetryEvent[]> {
    const safeLimit = Math.max(1, Math.min(limit, 500));
    const result = await this.pool.query<TelemetryRow>(
      `SELECT entity_id, recorded_at, lat, lon, speed_mps, heading_deg, status, metadata
       FROM telemetry_events
       WHERE entity_id = $1
       ORDER BY recorded_at DESC
       LIMIT $2`,
      [entityId, safeLimit],
    );

    return result.rows.map((row) => ({
      entityId: row.entity_id,
      timestampMs: row.recorded_at.getTime(),
      lat: row.lat,
      lon: row.lon,
      speedMps: row.speed_mps,
      headingDeg: row.heading_deg,
      status: row.status,
      ...(row.metadata ? { metadata: row.metadata } : {}),
    }));
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
