CREATE TABLE IF NOT EXISTS telemetry_events (
    id BIGSERIAL PRIMARY KEY,
    entity_id TEXT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lon DOUBLE PRECISION NOT NULL,
    speed_mps DOUBLE PRECISION NOT NULL DEFAULT 0,
    heading_deg DOUBLE PRECISION NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    metadata JSONB
);

CREATE INDEX IF NOT EXISTS idx_telemetry_events_entity_recorded_at
    ON telemetry_events (entity_id, recorded_at DESC);
