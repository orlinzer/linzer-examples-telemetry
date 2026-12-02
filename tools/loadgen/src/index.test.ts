import { describe, expect, it } from 'vitest';

import { computePercentiles, generateSampleBatch } from './index.js';

describe('Loadgen utilities', () => {
  it('computes latency percentiles accurately', () => {
    const samples = Array.from({ length: 100 }, (_, i) => i + 1);
    const summary = computePercentiles(samples);
    expect(summary.count).toBe(100);
    expect(summary.p50Ms).toBe(50);
    expect(summary.p95Ms).toBe(95);
    expect(summary.p99Ms).toBe(99);
    expect(summary.maxMs).toBe(100);
  });

  it('generates 1,000 valid moving entities per tick', () => {
    const batch = generateSampleBatch(1000, 1_735_000_000_000, 3);
    expect(batch).toHaveLength(1000);
    expect(batch[0]?.entityId).toBe('entity-00001');
    expect(batch[999]?.entityId).toBe('entity-01000');
  });
});
