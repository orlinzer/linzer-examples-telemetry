# Load Generation, Benchmarks & Observability

## 1. Reproducible Single-Command Pipeline Benchmark (Zero Docker)

Spins up the Fastify HTTP/WS server, `TelemetryProcessor`, and `CoalescedWebSocketFanout` in-process on an ephemeral localhost port, streams `1,000` concurrent moving entities × `10` ticks (`10,000` total events), and measures HTTP batch latency (`p50`/`p95`/`p99`) plus coalesced WebSocket delivery:

```bash
npm run bench
```

### Observed Baseline (Node.js 24, Linux x86_64)

| Metric                                     | Observed Value                     |
| ------------------------------------------ | ---------------------------------- |
| Concurrent entities simulated              | `1,000`                            |
| Total events ingested & persisted          | `10,000 / 10,000`                  |
| Sustained ingest throughput                | `~89,500 events/sec`               |
| HTTP batch latency (`p50` / `p95` / `p99`) | `4.22 ms` / `6.55 ms` / `28.23 ms` |
| Coalesced WebSocket delta frames delivered | `2` ticks (`2,000` entity updates) |

## 2. Live Load Generator Against Full Docker Compose Stack

```bash
docker compose up --build -d
LOADGEN_DRY_RUN=false LOADGEN_ENTITIES=1500 LOADGEN_RATE_HZ=2 LOADGEN_DURATION_SEC=30 npm run loadgen
```

## 3. Pre-Provisioned Prometheus & Grafana Observability

When running `docker compose up`:

- **Prometheus:** `http://127.0.0.1:9090` (scrapes `api:8100/metrics` every 5s)
- **Grafana:** `http://127.0.0.1:3101` (`admin` / `admin`) — automatically loads **Telemetry → Linzer Telemetry — Real-Time Pipeline Overview** ([telemetry-overview.json](../infra/grafana/dashboards/telemetry-overview.json)) tracking ingestion rate, persistence rate, active WS subscribers, slow-consumer evictions, WS broadcast p50/p95/p99 latency, and PostgreSQL batch flush p50/p95/p99 latency.
