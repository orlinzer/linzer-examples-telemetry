import type {
  EntityState,
  HotStateStore,
  RealtimeFanout,
  StreamBroker,
  StreamRecord,
  TelemetryEvent,
  TelemetryRepository,
} from '@linzer-telemetry/shared';

import type { TelemetryMetrics } from './metrics.js';

export interface ProcessorOptions {
  group: string;
  consumer: string;
  readBatchSize: number;
  blockMs: number;
  dbBatchSize: number;
  dbFlushIntervalMs: number;
  onError?: (err: unknown) => void;
}

/**
 * Core stream processing pipeline:
 * StreamBroker -> HotStateStore + Coalesced RealtimeFanout + Batched TelemetryRepository + XACK.
 */
export class TelemetryProcessor {
  private readonly broker: StreamBroker;
  private readonly hotState: HotStateStore;
  private readonly repository: TelemetryRepository;
  private readonly fanout: RealtimeFanout;
  private readonly metrics: TelemetryMetrics;
  private readonly options: ProcessorOptions;

  private readonly pendingEvents: TelemetryEvent[] = [];
  private readonly pendingAckIds: string[] = [];
  private abortController: AbortController | null = null;
  private loopPromise: Promise<void> | null = null;
  private flushTimer: NodeJS.Timeout | null = null;
  private flushing = false;

  constructor(deps: {
    broker: StreamBroker;
    hotState: HotStateStore;
    repository: TelemetryRepository;
    fanout: RealtimeFanout;
    metrics: TelemetryMetrics;
    options: ProcessorOptions;
  }) {
    this.broker = deps.broker;
    this.hotState = deps.hotState;
    this.repository = deps.repository;
    this.fanout = deps.fanout;
    this.metrics = deps.metrics;
    this.options = deps.options;
  }

  start(): void {
    if (this.abortController) {
      return;
    }

    this.abortController = new AbortController();
    const signal = this.abortController.signal;

    this.flushTimer = setInterval(() => {
      void this.flushPending().catch((err) => this.options.onError?.(err));
    }, this.options.dbFlushIntervalMs);
    this.flushTimer.unref();

    this.loopPromise = this.broker
      .consumeGroup(
        {
          group: this.options.group,
          consumer: this.options.consumer,
          batchSize: this.options.readBatchSize,
          blockMs: this.options.blockMs,
        },
        async (records) => {
          await this.handleRecords(records);
        },
        signal,
      )
      .catch((err) => {
        if (!signal.aborted) {
          this.options.onError?.(err);
        }
      });
  }

  async handleRecords(records: readonly StreamRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }

    const nowMs = Date.now();
    const states: EntityState[] = records.map(({ event }) => ({
      ...event,
      updatedAtMs: nowMs,
    }));

    await this.hotState.upsertStates(states);
    this.fanout.enqueueDelta(states);

    for (const record of records) {
      this.pendingEvents.push(record.event);
      this.pendingAckIds.push(record.id);
    }

    if (this.pendingEvents.length >= this.options.dbBatchSize) {
      await this.flushPending();
    }
  }

  async flushPending(): Promise<number> {
    if (this.flushing || this.pendingEvents.length === 0) {
      return 0;
    }

    this.flushing = true;
    const eventsBatch = this.pendingEvents.splice(0, this.pendingEvents.length);
    const ackBatch = this.pendingAckIds.splice(0, this.pendingAckIds.length);

    const endTimer = this.metrics.dbBatchFlushDuration.startTimer();
    try {
      const inserted = await this.repository.insertBatch(eventsBatch);
      this.metrics.eventsPersisted.inc(inserted);
      await this.broker.acknowledge(this.options.group, ackBatch);
      return inserted;
    } catch (err) {
      // Re-queue failed batch at front for retry on next flush cycle
      this.pendingEvents.unshift(...eventsBatch);
      this.pendingAckIds.unshift(...ackBatch);
      throw err;
    } finally {
      endTimer();
      this.flushing = false;
    }
  }

  async stop(): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.loopPromise) {
      await this.loopPromise;
      this.loopPromise = null;
    }
    await this.flushPending();
  }
}
