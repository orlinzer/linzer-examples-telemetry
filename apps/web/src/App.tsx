import { useEffect, useMemo, useRef, useState } from 'react';

import {
  MAP_BOUNDS,
  createDemoEntities,
  filterEntities,
  stepDemoEntities,
  type EntityStatus,
  type LiveEntity,
} from './simulation.js';

const STATUS_COLORS: Record<EntityStatus, string> = {
  active: '#22c55e',
  idle: '#94a3b8',
  warning: '#f59e0b',
  offline: '#ef4444',
};

const ALL_STATUSES: readonly (EntityStatus | 'all')[] = [
  'all',
  'active',
  'idle',
  'warning',
  'offline',
];

function project(entity: LiveEntity, width: number, height: number): [number, number] {
  const x =
    ((entity.lon - MAP_BOUNDS.minLon) / (MAP_BOUNDS.maxLon - MAP_BOUNDS.minLon)) * (width - 40) +
    20;
  const y =
    height -
    20 -
    ((entity.lat - MAP_BOUNDS.minLat) / (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat)) * (height - 40);
  return [x, y];
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const entitiesRef = useRef<Map<string, LiveEntity>>(new Map());
  const updatesCounterRef = useRef(0);

  const [mode, setMode] = useState<'live' | 'demo'>('live');
  const [wsState, setWsState] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [statusFilter, setStatusFilter] = useState<EntityStatus | 'all'>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stats, setStats] = useState({ total: 0, visible: 0, updatesPerSec: 0, fps: 60 });
  const [selectedSnapshot, setSelectedSnapshot] = useState<LiveEntity | null>(null);

  const filterRef = useRef(statusFilter);
  const searchRef = useRef(search);
  const selectedRef = useRef(selectedId);
  filterRef.current = statusFilter;
  searchRef.current = search;
  selectedRef.current = selectedId;

  useEffect(() => {
    if (mode === 'demo') {
      entitiesRef.current = createDemoEntities(1000);
      setWsState('connected');
      const simTimer = window.setInterval(() => {
        stepDemoEntities(entitiesRef.current);
        updatesCounterRef.current += entitiesRef.current.size;
      }, 150);
      return () => window.clearInterval(simTimer);
    }

    entitiesRef.current = new Map();
    let closed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const loadInitial = async () => {
      try {
        const res = await fetch('/api/v1/entities?limit=5000');
        if (!res.ok) return;
        const data = (await res.json()) as { entities: LiveEntity[] };
        for (const e of data.entities) {
          entitiesRef.current.set(e.entityId, e);
        }
      } catch {
        // Backend may still be booting
      }
    };

    const connect = () => {
      if (closed) return;
      setWsState('connecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${proto}//${window.location.host}/ws/stream`);

      socket.onopen = () => {
        setWsState('connected');
        void loadInitial();
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            entities?: LiveEntity[];
          };
          if (msg.type === 'delta' && Array.isArray(msg.entities)) {
            for (const item of msg.entities) {
              entitiesRef.current.set(item.entityId, item);
            }
            updatesCounterRef.current += msg.entities.length;
          }
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onclose = () => {
        setWsState('disconnected');
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 1500);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [mode]);

  useEffect(() => {
    let rafId = 0;
    let frames = 0;
    let lastStatAt = performance.now();

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const width = Math.max(300, Math.floor(rect.width));
        const height = Math.max(300, Math.floor(rect.height));
        if (
          canvas.width !== Math.floor(width * dpr) ||
          canvas.height !== Math.floor(height * dpr)
        ) {
          canvas.width = Math.floor(width * dpr);
          canvas.height = Math.floor(height * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = '#090f1d';
          ctx.fillRect(0, 0, width, height);

          // Subtle coordinate grid
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
          ctx.lineWidth = 1;
          for (let gx = 40; gx < width; gx += 60) {
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, height);
            ctx.stroke();
          }
          for (let gy = 40; gy < height; gy += 60) {
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(width, gy);
            ctx.stroke();
          }

          const visible = filterEntities(
            entitiesRef.current.values(),
            filterRef.current,
            searchRef.current,
          );

          for (const entity of visible) {
            const [x, y] = project(entity, width, height);
            const isSelected = entity.entityId === selectedRef.current;
            ctx.fillStyle = STATUS_COLORS[entity.status];
            ctx.beginPath();
            ctx.arc(x, y, isSelected ? 6 : 3.2, 0, Math.PI * 2);
            ctx.fill();

            if (isSelected) {
              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(x, y, 11, 0, Math.PI * 2);
              ctx.stroke();
            }
          }

          frames += 1;
          const now = performance.now();
          if (now - lastStatAt >= 500) {
            const elapsedSec = (now - lastStatAt) / 1000;
            const fps = Math.round(frames / elapsedSec);
            const updatesPerSec = Math.round(updatesCounterRef.current / elapsedSec);
            updatesCounterRef.current = 0;
            frames = 0;
            lastStatAt = now;
            setStats({
              total: entitiesRef.current.size,
              visible: visible.length,
              updatesPerSec,
              fps,
            });
            if (selectedRef.current) {
              const found = entitiesRef.current.get(selectedRef.current);
              setSelectedSnapshot(found ? { ...found } : null);
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const handleCanvasClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = event.clientX - rect.left;
    const clickY = event.clientY - rect.top;

    let closest: LiveEntity | null = null;
    let bestDistSq = 18 * 18;
    const visible = filterEntities(entitiesRef.current.values(), statusFilter, search);
    for (const entity of visible) {
      const [x, y] = project(entity, rect.width, rect.height);
      const distSq = (x - clickX) ** 2 + (y - clickY) ** 2;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        closest = entity;
      }
    }
    setSelectedId(closest?.entityId ?? null);
    setSelectedSnapshot(closest ? { ...closest } : null);
  };

  const statusBadgeColor = useMemo(() => {
    if (mode === 'demo') return '#38bdf8';
    if (wsState === 'connected') return '#22c55e';
    if (wsState === 'connecting') return '#f59e0b';
    return '#ef4444';
  }, [mode, wsState]);

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#0b1220',
        color: '#f8fafc',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <header
        style={{
          padding: '0.85rem 1.25rem',
          borderBottom: '1px solid #1e293b',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
        }}
      >
        <div>
          <strong style={{ fontSize: '1.1rem' }}>linzer-examples-telemetry</strong>
          <span style={{ marginLeft: '0.75rem', fontSize: '0.82rem', color: '#94a3b8' }}>
            Real-Time Canvas2D Live Entity Map
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: '0.78rem',
              padding: '0.2rem 0.6rem',
              borderRadius: 999,
              border: `1px solid ${statusBadgeColor}`,
              color: statusBadgeColor,
            }}
          >
            {mode === 'demo' ? 'DEMO SIMULATOR (1,000)' : `WS: ${wsState.toUpperCase()}`}
          </span>
          <button
            type="button"
            onClick={() => setMode((prev) => (prev === 'live' ? 'demo' : 'live'))}
            style={{
              padding: '0.35rem 0.75rem',
              borderRadius: 6,
              border: '1px solid #334155',
              background: '#1e293b',
              color: '#f8fafc',
              cursor: 'pointer',
              fontSize: '0.82rem',
            }}
          >
            Switch to {mode === 'live' ? 'Demo Simulator' : 'Live WS Feed'}
          </button>
        </div>
      </header>

      <div
        style={{
          padding: '0.65rem 1.25rem',
          borderBottom: '1px solid #1e293b',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.5rem',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {ALL_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              style={{
                padding: '0.3rem 0.7rem',
                borderRadius: 999,
                border: statusFilter === st ? '1px solid #38bdf8' : '1px solid #334155',
                background: statusFilter === st ? '#0c4a6e' : '#1e293b',
                color: '#f8fafc',
                cursor: 'pointer',
                fontSize: '0.8rem',
                textTransform: 'capitalize',
              }}
            >
              {st}
            </button>
          ))}
          <input
            type="text"
            placeholder="Filter entityId..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              marginLeft: '0.4rem',
              padding: '0.32rem 0.6rem',
              borderRadius: 6,
              border: '1px solid #334155',
              background: '#0f172a',
              color: '#f8fafc',
              fontSize: '0.82rem',
            }}
          />
        </div>

        <div style={{ display: 'flex', gap: '1rem', fontSize: '0.82rem', color: '#94a3b8' }}>
          <span>
            Entities: <strong style={{ color: '#f8fafc' }}>{stats.visible}</strong>/{stats.total}
          </span>
          <span>
            Updates/s: <strong style={{ color: '#38bdf8' }}>{stats.updatesPerSec}</strong>
          </span>
          <span>
            FPS: <strong style={{ color: '#22c55e' }}>{stats.fps}</strong>
          </span>
        </div>
      </div>

      <main
        style={{
          flex: 1,
          display: 'grid',
          gridTemplateColumns: '1fr 300px',
          minHeight: 520,
        }}
      >
        <div style={{ position: 'relative', padding: '0.75rem' }}>
          <canvas
            ref={canvasRef}
            onClick={handleCanvasClick}
            style={{
              width: '100%',
              height: '100%',
              minHeight: 480,
              borderRadius: 8,
              border: '1px solid #1e293b',
              cursor: 'crosshair',
              display: 'block',
            }}
          />
        </div>

        <aside
          style={{
            borderLeft: '1px solid #1e293b',
            padding: '1rem',
            background: '#0f172a',
          }}
        >
          <h2 style={{ margin: '0 0 0.75rem', fontSize: '0.95rem' }}>Entity Inspector</h2>
          {selectedSnapshot ? (
            <dl style={{ margin: 0, fontSize: '0.85rem', display: 'grid', gap: '0.5rem' }}>
              <div>
                <dt style={{ color: '#94a3b8' }}>Entity ID</dt>
                <dd style={{ margin: 0, fontWeight: 600 }}>{selectedSnapshot.entityId}</dd>
              </div>
              <div>
                <dt style={{ color: '#94a3b8' }}>Status</dt>
                <dd style={{ margin: 0, color: STATUS_COLORS[selectedSnapshot.status] }}>
                  {selectedSnapshot.status}
                </dd>
              </div>
              <div>
                <dt style={{ color: '#94a3b8' }}>Coordinates</dt>
                <dd style={{ margin: 0 }}>
                  {selectedSnapshot.lat.toFixed(5)}, {selectedSnapshot.lon.toFixed(5)}
                </dd>
              </div>
              <div>
                <dt style={{ color: '#94a3b8' }}>Speed / Heading</dt>
                <dd style={{ margin: 0 }}>
                  {selectedSnapshot.speedMps.toFixed(1)} m/s &middot;{' '}
                  {selectedSnapshot.headingDeg.toFixed(0)}&deg;
                </dd>
              </div>
              <div>
                <dt style={{ color: '#94a3b8' }}>Last Update</dt>
                <dd style={{ margin: 0 }}>
                  {new Date(selectedSnapshot.updatedAtMs).toLocaleTimeString()}
                </dd>
              </div>
            </dl>
          ) : (
            <p style={{ margin: 0, fontSize: '0.85rem', color: '#94a3b8' }}>
              Click any moving dot on the Canvas2D viewport to inspect its live telemetry state.
            </p>
          )}
        </aside>
      </main>
    </div>
  );
}
