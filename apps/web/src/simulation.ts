export type EntityStatus = 'active' | 'idle' | 'warning' | 'offline';

export interface LiveEntity {
  entityId: string;
  timestampMs: number;
  updatedAtMs: number;
  lat: number;
  lon: number;
  speedMps: number;
  headingDeg: number;
  status: EntityStatus;
}

export const MAP_BOUNDS = {
  minLat: 31.95,
  maxLat: 32.15,
  minLon: 34.65,
  maxLon: 34.88,
};

export function createDemoEntities(count = 1000): Map<string, LiveEntity> {
  const map = new Map<string, LiveEntity>();
  const now = Date.now();
  const statuses: EntityStatus[] = ['active', 'active', 'active', 'idle', 'warning', 'offline'];

  for (let i = 0; i < count; i += 1) {
    const id = `entity-${String(i + 1).padStart(5, '0')}`;
    const lat = MAP_BOUNDS.minLat + ((i % 100) / 100) * (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat);
    const lon =
      MAP_BOUNDS.minLon +
      (Math.floor(i / 100) / Math.max(1, Math.ceil(count / 100))) *
        (MAP_BOUNDS.maxLon - MAP_BOUNDS.minLon);
    map.set(id, {
      entityId: id,
      timestampMs: now,
      updatedAtMs: now,
      lat,
      lon,
      speedMps: 8 + (i % 18),
      headingDeg: (i * 29) % 360,
      status: statuses[i % statuses.length] ?? 'active',
    });
  }
  return map;
}

export function stepDemoEntities(entities: Map<string, LiveEntity>): void {
  const now = Date.now();
  for (const entity of entities.values()) {
    if (entity.status === 'offline' || entity.status === 'idle') {
      continue;
    }
    const rad = (entity.headingDeg * Math.PI) / 180;
    const step = 0.00025 * (entity.speedMps / 12);
    entity.lat += Math.sin(rad) * step;
    entity.lon += Math.cos(rad) * step;
    if (entity.lat < MAP_BOUNDS.minLat || entity.lat > MAP_BOUNDS.maxLat) {
      entity.headingDeg = (360 - entity.headingDeg) % 360;
      entity.lat = Math.min(MAP_BOUNDS.maxLat, Math.max(MAP_BOUNDS.minLat, entity.lat));
    }
    if (entity.lon < MAP_BOUNDS.minLon || entity.lon > MAP_BOUNDS.maxLon) {
      entity.headingDeg = (180 - entity.headingDeg + 360) % 360;
      entity.lon = Math.min(MAP_BOUNDS.maxLon, Math.max(MAP_BOUNDS.minLon, entity.lon));
    }
    entity.updatedAtMs = now;
    entity.timestampMs = now;
  }
}

export function filterEntities(
  entities: Iterable<LiveEntity>,
  statusFilter: EntityStatus | 'all',
  query: string,
): LiveEntity[] {
  const needle = query.trim().toLowerCase();
  const out: LiveEntity[] = [];
  for (const entity of entities) {
    if (statusFilter !== 'all' && entity.status !== statusFilter) {
      continue;
    }
    if (needle && !entity.entityId.toLowerCase().includes(needle)) {
      continue;
    }
    out.push(entity);
  }
  return out;
}
