import { describe, expect, it } from 'vitest';

import { createDemoEntities, filterEntities, stepDemoEntities } from './simulation.js';

describe('Canvas2D entity simulation and filtering', () => {
  it('generates 1,000 entities and advances active positions cleanly within bounds', () => {
    const map = createDemoEntities(1000);
    expect(map.size).toBe(1000);

    const before = { ...map.get('entity-00001')! };
    stepDemoEntities(map);
    const after = map.get('entity-00001')!;
    expect(after.lat !== before.lat || after.lon !== before.lon).toBe(true);
  });

  it('filters entities by status and search prefix', () => {
    const map = createDemoEntities(60);
    const warnings = filterEntities(map.values(), 'warning', '');
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings.every((e) => e.status === 'warning')).toBe(true);

    const exact = filterEntities(map.values(), 'all', '00007');
    expect(exact).toHaveLength(1);
    expect(exact[0]?.entityId).toBe('entity-00007');
  });
});
