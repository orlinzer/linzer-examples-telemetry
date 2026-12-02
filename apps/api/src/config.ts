import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  STORAGE_MODE: z.enum(['memory', 'redis-postgres']).default('memory'),
  API_HOST: z.string().min(1).default('0.0.0.0'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(8100),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgres://telemetry:telemetry_local_dev_only@postgres:5432/telemetry'),
  REDIS_URL: z.string().min(1).default('redis://redis:6379'),
  REDIS_STREAM_KEY: z.string().min(1).default('telemetry:events'),
  REDIS_CONSUMER_GROUP: z.string().min(1).default('telemetry-processors'),
  REDIS_CONSUMER_NAME: z.string().min(1).default('worker-1'),
  WS_BROADCAST_INTERVAL_MS: z.coerce.number().int().min(20).max(5000).default(150),
  WS_MAX_BUFFERED_BYTES: z.coerce.number().int().min(1024).default(262_144),
  DB_BATCH_SIZE: z.coerce.number().int().min(1).max(10_000).default(500),
  DB_FLUSH_INTERVAL_MS: z.coerce.number().int().min(25).max(30_000).default(500),
});

export type ApiConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid API configuration: ${details}`);
  }
  return parsed.data;
}
