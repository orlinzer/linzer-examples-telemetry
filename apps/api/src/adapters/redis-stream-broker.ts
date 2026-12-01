import { Redis } from 'ioredis';
import {
  TelemetryEventSchema,
  type ConsumerGroupOptions,
  type StreamBroker,
  type StreamRecord,
  type TelemetryEvent,
} from '@linzer-telemetry/shared';

const DEFAULT_MAX_STREAM_LEN = 100_000;

/**
 * v1 StreamBroker backed by Redis Streams (`XADD`, `XREADGROUP`, `XACK`).
 */
export class RedisStreamsBroker implements StreamBroker {
  private readonly producer: Redis;
  private readonly consumer: Redis;
  private readonly streamKey: string;

  constructor(redisUrl: string, streamKey: string) {
    this.producer = new Redis(redisUrl, { maxRetriesPerRequest: 3 });
    this.consumer = new Redis(redisUrl, { maxRetriesPerRequest: null });
    this.streamKey = streamKey;
  }

  async publishBatch(events: readonly TelemetryEvent[]): Promise<number> {
    if (events.length === 0) {
      return 0;
    }

    const pipeline = this.producer.pipeline();
    for (const event of events) {
      pipeline.xadd(
        this.streamKey,
        'MAXLEN',
        '~',
        String(DEFAULT_MAX_STREAM_LEN),
        '*',
        'payload',
        JSON.stringify(event),
      );
    }
    await pipeline.exec();
    return events.length;
  }

  async consumeGroup(
    options: ConsumerGroupOptions,
    handler: (records: readonly StreamRecord[]) => Promise<void>,
    signal: AbortSignal,
  ): Promise<void> {
    await this.ensureGroup(options.group);

    while (!signal.aborted) {
      const response = (await this.consumer.xreadgroup(
        'GROUP',
        options.group,
        options.consumer,
        'COUNT',
        options.batchSize,
        'BLOCK',
        options.blockMs,
        'STREAMS',
        this.streamKey,
        '>',
      )) as [string, [string, string[]][]][] | null;

      if (!response || response.length === 0) {
        continue;
      }

      const records: StreamRecord[] = [];
      for (const [, entries] of response) {
        for (const [id, fields] of entries) {
          const payloadIdx = fields.findIndex((f) => f === 'payload');
          const raw = payloadIdx >= 0 ? fields[payloadIdx + 1] : undefined;
          if (!raw) {
            continue;
          }
          const parsed = TelemetryEventSchema.safeParse(JSON.parse(raw));
          if (parsed.success) {
            records.push({ id, event: parsed.data });
          }
        }
      }

      if (records.length > 0) {
        await handler(records);
      }
    }
  }

  async acknowledge(group: string, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.producer.xack(this.streamKey, group, ...ids);
  }

  async healthCheck(): Promise<boolean> {
    try {
      return (await this.producer.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.producer.quit(), this.consumer.quit()]);
  }

  private async ensureGroup(group: string): Promise<void> {
    try {
      await this.producer.xgroup('CREATE', this.streamKey, group, '0', 'MKSTREAM');
    } catch (err) {
      if (!(err instanceof Error) || !err.message.includes('BUSYGROUP')) {
        throw err;
      }
    }
  }
}
