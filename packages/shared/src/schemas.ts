import { z } from 'zod';

export const EntityStatusSchema = z.enum(['active', 'idle', 'warning', 'offline']);
export type EntityStatus = z.infer<typeof EntityStatusSchema>;

export const TelemetryEventSchema = z.object({
  entityId: z.string().min(1).max(128),
  timestampMs: z.number().int().nonnegative(),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  speedMps: z.number().min(0).max(1000).default(0),
  headingDeg: z.number().min(0).max(360).default(0),
  status: EntityStatusSchema.default('active'),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});
export type TelemetryEvent = z.infer<typeof TelemetryEventSchema>;

export const TelemetryBatchSchema = z.object({
  events: z.array(TelemetryEventSchema).min(1).max(5000),
});
export type TelemetryBatch = z.infer<typeof TelemetryBatchSchema>;

export const EntityStateSchema = TelemetryEventSchema.extend({
  updatedAtMs: z.number().int().nonnegative(),
});
export type EntityState = z.infer<typeof EntityStateSchema>;

export const ServerDeltaMessageSchema = z.object({
  type: z.literal('delta'),
  tickMs: z.number().int().nonnegative(),
  entities: z.array(EntityStateSchema),
});
export type ServerDeltaMessage = z.infer<typeof ServerDeltaMessageSchema>;
