# linzer-examples-telemetry

Real-Time Telemetry & Entity Tracker — a production-grade reference project demonstrating high-throughput live entity tracking, real-time WebSocket fan-out, backpressure handling, and observability for 1,000+ concurrent entities.

## Architectural Approach: Lightweight `v1` + Pluggable `v2+` Stack

This repository is engineered with **Hexagonal / Ports & Adapters boundaries** from day 1:

- **`v1` (Lightweight Default):** Runs smoothly on any low-spec laptop (`docker compose up`) with minimal memory footprint and zero external API keys.
- **`v2+` (Production-Scale Roadmap):** Core ingestion, streaming, and fan-out logic depend on explicit TypeScript interfaces so high-scale enterprise components can be swapped in via adapters and optional Docker Compose profiles without rewriting domain code.

| Layer / Interface         | `v1` Lightweight Default (Laptop-Ready)                                                    | `v2+` Planned Production Adapter                            |
| ------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| **Runtime & Tooling**     | Node.js 24 LTS (`>=24`), TypeScript (`strict`), `npm` workspaces, ESLint, Prettier, Vitest | Same workspace with horizontal service scaling              |
| **Ingest & Gateway**      | `Fastify` + `ws`, Zod boundary validation, `pino` JSON logging                             | Horizontal stateless gateway replicas behind L7 LB          |
| **`StreamBroker`**        | `RedisStreamsBroker` (`ioredis`, consumer groups + replay)                                 | `KafkaBroker` — Apache Kafka / Redpanda (`--profile kafka`) |
| **`TelemetryRepository`** | `PostgresBatchRepository` (`pg` batched SQL inserts + versioned SQL migrations)            | `TimescaleRepository` / `ClickHouseRepository`              |
| **`HotStateStore`**       | `RedisHotStateStore` (`ioredis` hashes)                                                    | Redis Cluster / Valkey                                      |
| **`RealtimeFanout`**      | In-process coalesced WebSocket hub (100–250 ms tick)                                       | Multi-node fan-out via Redis Pub/Sub or NATS                |
| **Observability**         | Prometheus + pre-provisioned Grafana dashboards                                            | OpenTelemetry (OTel) distributed tracing + metrics          |
| **Live Map UI**           | React (`Vite` + HTML5 Canvas2D, zero API keys)                                             | WebGL / Deck.gl renderer for 50k+ concurrent entities       |

## Architecture Overview

```mermaid
flowchart LR
    LG[Load Generator / Producers] -->|HTTP Batch / WS| API[Ingest API & WS Gateway]
    API -->|StreamBroker| RS[(Redis Streams v1 / Kafka v2+)]
    RS -->|Consumer Group| PROC[Stream Processor]
    PROC -->|HotStateStore| RH[(Redis State)]
    PROC -->|TelemetryRepository| PG[(PostgreSQL v1 / TimescaleDB v2+)]
    PROC -->|RealtimeFanout| WS[Coalesced WebSocket Hub]
    WS --> UI[React Canvas2D Dashboard]
    API & PROC -->|/metrics| PROM[Prometheus]
    PROM --> GRAF[Grafana]
```

## Planned Monorepo Layout (`npm` Workspaces)

```text
├── apps/
│   ├── api/            # Fastify + ws ingest gateway, stream processor, WS fan-out hub, /metrics
│   └── web/            # React (Vite) + HTML5 Canvas2D live entity dashboard
├── packages/
│   └── shared/         # Shared domain types, Zod schemas, and WS/HTTP protocol contracts
├── tools/
│   └── loadgen/        # CLI load generator (1,000–5,000 concurrent moving entities)
└── docker-compose.yml  # Full local stack + pre-provisioned Prometheus & Grafana
```

## Local Default Ports

| Service                            | Default Host Port | Env Override      |
| ---------------------------------- | ----------------- | ----------------- |
| Backend API & WebSocket            | `8100`            | `API_PORT`        |
| Frontend Dashboard                 | `3100`            | `WEB_PORT`        |
| Grafana                            | `3101`            | `GRAFANA_PORT`    |
| Prometheus                         | `9090`            | `PROMETHEUS_PORT` |
| PostgreSQL                         | `5432`            | `POSTGRES_PORT`   |
| Redis                              | `6379`            | `REDIS_PORT`      |
| Kafka / Redpanda _(`v2+` profile)_ | `9092`            | `KAFKA_PORT`      |

## `v1` MVP Scope

- **Real-time ingestion & streaming:** Validated HTTP batch and WebSocket telemetry ingestion published through the `StreamBroker` interface (`RedisStreamsBroker` in `v1`).
- **Coalesced WebSocket fan-out & backpressure:** Throttled delta broadcasts (100–250 ms tick) with slow-consumer buffer protection (`bufferedAmount` thresholds) and graceful `SIGTERM` shutdown.
- **Write-behind persistence:** Hot entity state in Redis (`HotStateStore`) paired with async batched SQL writes through `TelemetryRepository` (`pg` + versioned SQL migrations in `v1`).
- **Built-in CLI load generator:** Simulates 1,000–5,000 concurrent moving entities at configurable Hz to reproduce throughput and latency metrics locally.
- **Observability out of the box:** Prometheus metrics and pre-provisioned Grafana dashboards covering ingestion rate, WS broadcast p95/p99 latency, stream lag, DB flush latency, and active connections.
- **Live Canvas2D dashboard:** Smooth 60 FPS live entity visualization with status filters, entity inspector, and live throughput stats.

## `v1` Non-Goals (Intentional Boundaries)

- User authentication / multi-tenant RBAC UI
- External paid map tile providers
- Kubernetes manifests or multi-region clustering
- Full BI / historical reporting suite

## Verification, Load Generation & Observability

```bash
npm install
npm run format:check
npm run lint
npm run typecheck
npm run build
npm test
npm run bench
docker compose config --quiet
```

See [docs/benchmarks.md](./docs/benchmarks.md) for full load-generator usage (`1,000–5,000` concurrent entities), observed throughput (`~89.5k events/sec` in-process, `p95 = 6.55 ms`), and the pre-provisioned Grafana dashboard at `http://127.0.0.1:3101`.

## Status

M4 (60 FPS React + HTML5 Canvas2D Live Entity Map, Status Filters, Entity Inspector & Nginx WS Proxy) complete. Next milestone: M5 (Senior/Lead Docs, Audit & `v1.0.0` Release).
