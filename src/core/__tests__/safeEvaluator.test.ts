import { describe, expect, it } from 'vitest';
import { safeEvaluateFilter, safeEvaluateFieldExpression } from '../expressions/safeEvaluator';

const features = [
  {
    type: 'Feature' as const,
    id: 1,
    properties: { name: 'Madrid', population: 3200000, active: true },
    geometry: { type: 'Point' as const, coordinates: [-3.7, 40.4] },
  },
  {
    type: 'Feature' as const,
    id: 2,
    properties: { name: 'Pueblo', population: 500, active: false },
    geometry: { type: 'Point' as const, coordinates: [-4, 41] },
  },
];

describe('safeEvaluateFilter', () => {
  it('filters by numeric comparison', () => {
    const r = safeEvaluateFilter(features, 'properties.population > 1000');
    expect(r.error).toBeUndefined();
    expect(r.matchingIds.length).toBe(1);
  });

  it('filters by string equality', () => {
    const r = safeEvaluateFilter(features, 'properties.name == "Pueblo"');
    expect(r.error).toBeUndefined();
    expect(r.matchingIds.length).toBe(1);
  });

  it('returns error on empty expression', () => {
    const r = safeEvaluateFilter(features, '   ');
    expect(r.error).toBeTruthy();
  });
});

describe('safeEvaluateFieldExpression', () => {
  it('computes arithmetic', () => {
    const fn = safeEvaluateFieldExpression('properties.population / 1000');
    expect(fn(features[0], 0)).toBe(3200);
  });
});

describe('safeEvaluator hardening and shorthand', () => {
  it('supports `properties.x` together with Math (shorthand was ignored when Math. appeared)', () => {
    const fn = safeEvaluateFieldExpression('Math.round(properties.population / 1000)');
    expect(fn(features[0], 0)).toBe(3200);
    expect(safeEvaluateFieldExpression('p.name')(features[1], 1)).toBe('Pueblo');
  });

  it('does not expose the prototype chain', () => {
    expect(safeEvaluateFilter(features, 'feature.properties.__proto__').error).toBeTruthy();
    expect(safeEvaluateFilter(features, 'feature.properties.constructor').error).toBeTruthy();
    expect(safeEvaluateFilter(features, 'feature.properties["constructor"]').error).toBeTruthy();
    expect(safeEvaluateFilter(features, 'feature.properties.toString === null').matchingIds).toHaveLength(0);
  });
});
