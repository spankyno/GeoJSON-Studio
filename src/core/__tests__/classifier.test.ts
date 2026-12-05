import { describe, expect, it } from 'vitest';
import {
  buildCategorizedStyle,
  buildGraduatedStyle,
  computeBreaks,
  resolveFeatureColor,
  uniqueValues,
} from '../style/classifier';
import { GeoFeature } from '../../types/gis';

const feats = (rows: Array<Record<string, string | number>>): GeoFeature[] =>
  rows.map((properties, i) => ({
    type: 'Feature',
    id: i + 1,
    properties,
    geometry: { type: 'Point', coordinates: [0, 0] },
  }));

describe('uniqueValues', () => {
  it('returns sorted unique strings', () => {
    const f = feats([{ t: 'b' }, { t: 'a' }, { t: 'b' }, { t: 'c' }]);
    expect(uniqueValues(f, 't')).toEqual(['a', 'b', 'c']);
  });
});

describe('buildCategorizedStyle', () => {
  it('assigns a color per category', () => {
    const f = feats([{ type: 'A' }, { type: 'B' }, { type: 'A' }]);
    const style = buildCategorizedStyle(f, 'type');
    expect(style.mode).toBe('categorized');
    expect(Object.keys(style.categories ?? {}).sort()).toEqual(['A', 'B']);
    expect(style.categories!['A']).toMatch(/^#/);
  });
});

describe('computeBreaks', () => {
  it('equal-interval splits range evenly', () => {
    const breaks = computeBreaks([0, 10, 20, 30, 40, 50], 5, 'equal-interval');
    expect(breaks[0]).toBe(0);
    expect(breaks[breaks.length - 1]).toBe(50);
    expect(breaks.length).toBe(6);
  });

  it('quantile returns classCount+1 breaks', () => {
    const values = Array.from({ length: 100 }, (_, i) => i);
    const breaks = computeBreaks(values, 4, 'quantile');
    expect(breaks.length).toBe(5);
  });
});

describe('resolveFeatureColor', () => {
  it('falls back to base color in single mode', () => {
    const f = feats([{ x: 1 }])[0];
    expect(resolveFeatureColor(f, { mode: 'single' }, '#ff0000')).toBe('#ff0000');
  });

  it('resolves categorized color', () => {
    const f = feats([{ region: 'Norte' }])[0];
    const style = {
      mode: 'categorized' as const,
      field: 'region',
      categories: { Norte: '#00ff00' },
    };
    expect(resolveFeatureColor(f, style, '#000')).toBe('#00ff00');
  });

  it('resolves graduated color by breaks', () => {
    const f = feats([{ v: 25 }])[0];
    const style = buildGraduatedStyle(feats([{ v: 0 }, { v: 50 }, { v: 25 }]), 'v', 2, 'equal-interval');
    const color = resolveFeatureColor(f, style, '#000');
    expect(color).toMatch(/^#/);
  });
});
