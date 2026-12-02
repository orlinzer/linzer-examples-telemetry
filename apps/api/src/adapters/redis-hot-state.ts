import { Redis } from 'ioredis';
import { EntityStateSchema, type EntityState, type HotStateStore } from '@linzer-telemetry/shared';

const HOT_STATE_HASH_KEY = 'telemetry:hot_state';

/**
 * v1 HotStateStore backed by a Redis hash storing the latest EntityState per entityId.
 */
export class RedisHotStateStore implements HotStateStore {
  private readonly redis: Redis;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, { maxRetriesPerRequest: 3 });
  }

  async upsertStates(states: readonly EntityState[]): Promise<void> {
    if (states.length === 0) {
      return;
    }

    const args: string[] = [];
    for (const state of states) {
      args.push(state.entityId, JSON.stringify(state));
    }
    await this.redis.hset(HOT_STATE_HASH_KEY, ...args);
  }

  async getEntity(entityId: string): Promise<EntityState | null> {
    const raw = await this.redis.hget(HOT_STATE_HASH_KEY, entityId);
    if (!raw) {
      return null;
    }
    const parsed = EntityStateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  }

  async listEntities(limit = 1000): Promise<EntityState[]> {
    const values = await this.redis.hvals(HOT_STATE_HASH_KEY);
    const entities: EntityState[] = [];
    for (const raw of values) {
      if (entities.length >= limit) {
        break;
      }
      const parsed = EntityStateSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        entities.push(parsed.data);
      }
    }
    return entities;
  }

  async healthCheck(): Promise<boolean> {
    try {
      return (await this.redis.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}
