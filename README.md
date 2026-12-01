# linzer-examples-telemetry

[![CI](https://github.com/orlinzer/linzer-examples-telemetry/actions/workflows/ci.yml/badge.svg)](https://github.com/orlinzer/linzer-examples-telemetry/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

Real-Time Telemetry & Entity Tracker in **TypeScript / Node.js 24** — demonstrating high-throughput HTTP/WebSocket ingestion, Redis Streams processing, batched PostgreSQL persistence, coalesced WebSocket fan-out with slow-consumer backpressure protection, Prometheus + Grafana observability, and a 60 FPS Canvas2D live entity map.

---

## Observed Throughput & Latency Proof

Reproducible single-command benchmark (`npm run bench`, 1,000 concurrent moving entities × 10 ticks = 10,000 events, Node.js 24, Linux x86_64):

| Metric                                     | Observed Value                                 |
| ------------------------------------------ | ---------------------------------------------- |
| Concurrent live entities simulated         | `1,000`                                        |
| Total events ingested & persisted          | `10,000 / 10,000` (100% acked after persist)   |
| Sustained ingest throughput                | **`~89,500 events/sec`**                       |
| HTTP batch latency (`p50` / `p95` / `p99`) | **`4.22 ms`** / **`6.55 ms`** / **`28.23 ms`** |
| Coalesced WebSocket delta broadcasts       | `2` ticks (`2,000` entity updates delivered)   |

---

## Architecture

```mermaid
flowchart LR
    LG["CLI Load Generator / Producers"] -->|"HTTP Batch & /ws/ingest (Zod)"| API["Fastify Ingest API & WS Gateway"]
    API -->|"StreamBroker"| RS[("Redis Streams v1 / Kafka v2+")]
    RS -->|"Consumer Group + XACK"| PROC["TelemetryProcessor"]
    PROC -->|"HotStateStore"| RH[("Redis Hash State")]
    PROC -->|"TelemetryRepository (Batched SQL)"| PG[("PostgreSQL v1 / TimescaleDB v2+")]
    PROC -->|"RealtimeFanout (150ms Coalesced Tick)"| WS["Coalesced WS Hub (/ws/stream)"]
    WS -->|"Nginx Proxy"| UI["React + 60 FPS Canvas2D Dashboard"]
    API & PROC -->|"/metrics"| PROM["Prometheus"]
    PROM --> GRAF["Pre-Provisioned Grafana Dashboard"]
```

### Monorepo Layout (`npm` Workspaces)

```text
├── packages/shared/     # Single source of truth: Zod event/batch schemas & 4 hexagonal port interfaces
├── apps/api/            # Fastify gateway, TelemetryProcessor, Redis/Postgres/WS adapters, prom-client /metrics, bench.ts
├── apps/web/            # React (Vite) + 60 FPS HTML5 Canvas2D live map, status filters, inspector & Nginx WS proxy
├── tools/loadgen/       # CLI load generator (1,000–5,000 moving entities) with p50/p95/p99 latency reporting
├── infra/               # Prometheus scrape config & pre-provisioned Grafana dashboard JSON
├── migrations/          # PostgreSQL telemetry_events schema & composite entity/timestamp index
├── docs/benchmarks.md   # Loadgen usage, observability guide & baseline numbers
└── docker-compose.yml   # Full 6-service stack on non-overlapping local ports
```

---

## Quickstart

### Option 1: Full Production-Like Stack via Docker Compose

```bash
docker compose up --build -d

# Stream 1,500 concurrent moving entities at 2 Hz for 30 seconds
LOADGEN_DRY_RUN=false LOADGEN_ENTITIES=1500 LOADGEN_RATE_HZ=2 LOADGEN_DURATION_SEC=30 npm run loadgen
```

Open in your browser:

- **Live Canvas2D Map Dashboard:** `http://127.0.0.1:3100`
- **Grafana Pre-Provisioned Dashboard:** `http://127.0.0.1:3101` (`admin` / `admin` → _Telemetry → Linzer Telemetry — Real-Time Pipeline Overview_)
- **Prometheus:** `http://127.0.0.1:9090`
- **API Probes & Metrics:** `http://127.0.0.1:8100/healthz`, `/readyz`, `/metrics`

### Option 2: Zero-Docker Local Verification & Benchmark

```bash
npm install
npm run format:check
npm run lint
npm run typecheck
npm run build
npm test
npm run bench
```

### Default Local Host Ports

| Service                            | Host Port | Env Override      |
| ---------------------------------- | --------- | ----------------- |
| Backend API & WebSocket            | `8100`    | `API_PORT`        |
| Live Map Web Dashboard (Nginx)     | `3100`    | `WEB_PORT`        |
| Grafana                            | `3101`    | `GRAFANA_PORT`    |
| Prometheus                         | `9090`    | `PROMETHEUS_PORT` |
| PostgreSQL                         | `5432`    | `POSTGRES_PORT`   |
| Redis                              | `6379`    | `REDIS_PORT`      |
| Kafka / Redpanda _(`v2+` profile)_ | `9092`    | `KAFKA_PORT`      |

---

## Key Engineering Highlights

- **Coalesced WebSocket fan-out & explicit backpressure:** Accumulates the latest state per `entityId` inside a `Map` between ticks (`WS_BROADCAST_INTERVAL_MS=150`), serializes each delta frame once, and disconnects slow consumers whose `bufferedAmount` exceeds `WS_MAX_BUFFERED_BYTES` (close code `1008`) while incrementing `telemetry_ws_slow_consumers_dropped_total`.
- **Ack-after-persist batched writes:** `TelemetryProcessor` buffers incoming stream records and flushes parameterized multi-row SQL inserts by batch size (`DB_BATCH_SIZE=500`) or interval (`DB_FLUSH_INTERVAL_MS=500`), only issuing `XACK` after persistence succeeds — and drains remaining buffered rows cleanly on `SIGTERM`/`SIGINT`.
- **Shared Zod boundary contracts:** `@linzer-telemetry/shared` guarantees HTTP ingest, WebSocket frames, loadgen payloads, and strict TypeScript types (`noUncheckedIndexedAccess: true`) never drift.
- **Zero-API-key 60 FPS Canvas2D map:** Renders 1,000+ moving entities smoothly with DPR scaling, status filters, search, click-to-inspect details, and a built-in Demo Simulator toggle.
- **Out-of-the-box observability:** Real `prom-client` counters, gauges, and latency histograms automatically scraped by Prometheus and charted in Grafana.

---

## Design Decisions & Trade-offs

| Decision                                                  | Why                                                                                                  | Alternative Rejected                                      | When to Revisit                                                                                                  |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Redis Streams (`v1`) behind `StreamBroker` interface      | Low RAM footprint on any laptop while preserving consumer groups, backpressure, and replay semantics | Mandatory Kafka/ZooKeeper cluster on day 1                | Plug in `KafkaBroker` (`--profile kafka`) when multi-partition horizontal throughput exceeds a single Redis node |
| Coalesced 150ms delta fan-out + `bufferedAmount` eviction | Caps browser render work and bounds server socket memory under 1,000+ entities and slow clients      | Unbounded per-event immediate WS broadcast                | Add Redis Pub/Sub or NATS fan-out adapter in `v2+` when scaling horizontally across multiple gateway replicas    |
| Write-behind batched PostgreSQL inserts (`pg`)            | Reduces DB round-trips by ~500× vs per-event inserts while keeping SQL migrations simple             | Per-event synchronous `INSERT` on the ingest request path | Swap `TelemetryRepository` for `TimescaleRepository` / `ClickHouseRepository` for multi-billion-row retention    |
| HTML5 Canvas2D instead of DOM nodes or paid map SDKs      | Renders 1,000–5,000 moving entities smoothly at 60 FPS with zero external tile API keys              | React SVG/DOM markers (janky >300 nodes) or Mapbox keys   | Swap renderer to WebGL / Deck.gl when scaling past 20k–50k simultaneous points                                   |

---

## Verification & Benchmarks

- **Quality Gates:** `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm test` (**9 tests across 4 test files**), `npm run bench`, and `docker compose config --quiet`.
- **Details:** See [docs/benchmarks.md](./docs/benchmarks.md) for live loadgen commands and Grafana panel metrics.

---

## Production Roadmap (`v2+` Pluggable Adapters)

| Port Interface        | `v1` Lightweight Default (Laptop-Ready) | `v2+` Planned Production Adapter               | Activation Mechanism                     |
| --------------------- | --------------------------------------- | ---------------------------------------------- | ---------------------------------------- |
| `StreamBroker`        | `RedisStreamsBroker` (`ioredis`)        | `KafkaBroker` (Apache Kafka / Redpanda)        | `STORAGE_MODE=kafka` + `--profile kafka` |
| `TelemetryRepository` | `PostgresBatchRepository` (`pg`)        | `TimescaleRepository` / `ClickHouseRepository` | Adapter config switch + Compose profile  |
| `HotStateStore`       | `RedisHotStateStore` (`ioredis` hashes) | Redis Cluster / Valkey                         | Cluster URL configuration                |
| `RealtimeFanout`      | `CoalescedWebSocketFanout` (in-process) | Multi-node Redis Pub/Sub / NATS fan-out        | `FANOUT_MODE=redis-pubsub`               |
| Observability         | Prometheus + Grafana                    | OpenTelemetry distributed tracing              | OTel SDK instrumentation                 |

### Explicit `v1` Non-Goals

- User authentication / multi-tenant RBAC UI
- External paid map tile providers
- Kubernetes manifests or multi-region clustering
- Full BI / historical reporting suite
