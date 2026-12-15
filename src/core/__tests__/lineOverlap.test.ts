import { describe, expect, it } from 'vitest';
import { findOverlappingLinePairs, segmentWithinToleranceLength } from '../geometry/lineOverlap';
import { IDENTITY_FRAME } from '../projections/frame';
import { geospatialService } from '../../services/geospatialService';
import type { CleaningParams, GeoFeature, Position } from '../../types/gis';

const F = IDENTITY_FRAME;
const UTM = 'EPSG:25830';
const X = 500000;
const Y = 4400000;
const TOL = 0.2;

const params: CleaningParams = {
  sliverAreaThreshold: 0.5,
  snapTolerance: TOL,
  duplicateCheckGeometry: true,
  duplicateCheckAttributes: false,
  mergeMaxGap: 1,
};
const line = (id: string, coords: Position[]): GeoFeature => ({
  type: 'Feature',
  id,
  properties: {},
  geometry: { type: 'LineString', coordinates: coords },
});
const overlaps = (features: GeoFeature[], crs = UTM, p = params) =>
  geospatialService.previewCleaning(features, 'detect-overlapping-lines', p, crs);

describe('segmentWithinToleranceLength', () => {
  const seg = (a: number[], b: number[], t = TOL) => segmentWithinToleranceLength(a[0], a[1], a[2], a[3], b[0], b[1], b[2], b[3], t);

  it('identical segments: the whole length', () => {
    expect(seg([0, 0, 100, 0], [0, 0, 100, 0])).toBeCloseTo(100, 9);
  });
  it('partial collinear overlap', () => {
    expect(seg([0, 0, 100, 0], [60, 0, 160, 0])).toBeCloseTo(40 + TOL, 6); // capsule end cap adds `tol`
  });
  it('parallel inside the tolerance counts, outside does not', () => {
    expect(seg([0, 0, 100, 0], [0, 0.1, 100, 0.1])).toBeCloseTo(100, 9);
    expect(seg([0, 0, 100, 0], [0, 0.5, 100, 0.5])).toBe(0);
  });
  it('a perpendicular crossing only shares ~2 x tol', () => {
    expect(seg([0, 0, 100, 0], [50, -50, 50, 50])).toBeCloseTo(2 * TOL, 9);
  });
  it('disjoint segments share nothing', () => {
    expect(seg([0, 0, 10, 0], [50, 0, 60, 0])).toBe(0);
  });
  it('is symmetric when both segments have the same length', () => {
    expect(seg([0, 0, 50, 0], [20, 0.05, 70, 0.05])).toBeCloseTo(seg([20, 0.05, 70, 0.05], [0, 0, 50, 0]), 9);
  });
  it('zero-length segment gives 0 (no division by zero)', () => {
    expect(seg([5, 5, 5, 5], [0, 0, 10, 0])).toBe(0);
    expect(seg([0, 0, 10, 0], [5, 0, 5, 0])).toBeGreaterThanOrEqual(0);
  });
});

describe('detect-overlapping-lines between different features', () => {
  it('flags two lines digitised over the same path, and both are reported', () => {
    const a = line('a', [
      [X, Y],
      [X + 100, Y],
    ]);
    const b = line('b', [
      [X, Y],
      [X + 100, Y],
    ]);
    const r = overlaps([a, b]);
    expect(r.affectedFeatureIds).toEqual(['a', 'b']);
    expect(r.details[0]).toMatch(/#a y #b: ≈ 100\.\d m en común/);
    expect(r.summary).toContain('1 par(es) entre líneas distintas');
    expect(r.summary).not.toContain('retroceden'); // no self-overlaps here
  });

  it('works when the vertices are in different places (partial overlap ≈ the shared stretch)', () => {
    const a = line(
      'a',
      Array.from({ length: 11 }, (_, i) => [X + i * 10, Y] as Position),
    ); // 0..100
    const b = line('b', [
      [X + 53, Y],
      [X + 71, Y],
      [X + 99, Y],
      [X + 150, Y],
    ]); // 53..150 → shares 53..100
    const pairs = findOverlappingLinePairs([a, b], TOL, F);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].lengthM).toBeGreaterThan(46);
    expect(pairs[0].lengthM).toBeLessThan(50);
  });

  it('parallel lines closer than the tolerance overlap; farther ones do not', () => {
    const a = line('a', [
      [X, Y],
      [X + 100, Y],
    ]);
    expect(
      overlaps([
        a,
        line('near', [
          [X, Y + 0.1],
          [X + 100, Y + 0.1],
        ]),
      ]).affectedFeatureIds,
    ).toEqual(['a', 'near']);
    expect(
      overlaps([
        a,
        line('far', [
          [X, Y + 1],
          [X + 100, Y + 1],
        ]),
      ]).affectedFeatureIds,
    ).toEqual([]);
  });

  it('the tolerance is the one in the form (metres)', () => {
    const a = line('a', [
      [X, Y],
      [X + 100, Y],
    ]);
    const b = line('b', [
      [X, Y + 1],
      [X + 100, Y + 1],
    ]);
    expect(overlaps([a, b], UTM, { ...params, snapTolerance: 2 }).affectedFeatureIds).toEqual(['a', 'b']);
  });

  it('crossing lines are not overlapping (perpendicular, 45°, 20°)', () => {
    const a = line('a', [
      [X, Y],
      [X + 100, Y],
    ]);
    for (const deg of [90, 45, 20]) {
      const r = (deg * Math.PI) / 180;
      const b = line('b', [
        [X + 50 - 40 * Math.cos(r), Y - 40 * Math.sin(r)],
        [X + 50 + 40 * Math.cos(r), Y + 40 * Math.sin(r)],
      ]);
      expect(overlaps([a, b]).affectedFeatureIds, `${deg}°`).toEqual([]);
    }
  });

  it('touching end to end, or in a T, is not an overlap', () => {
    const a = line('a', [
      [X, Y],
      [X + 100, Y],
    ]);
    expect(
      overlaps([
        a,
        line('next', [
          [X + 100, Y],
          [X + 200, Y],
        ]),
      ]).affectedFeatureIds,
    ).toEqual([]);
    expect(
      overlaps([
        a,
        line('T', [
          [X + 50, Y],
          [X + 50, Y + 100],
        ]),
      ]).affectedFeatureIds,
    ).toEqual([]);
  });

  it('segments of the SAME feature are not compared with each other here', () => {
    const multi: GeoFeature = {
      type: 'Feature',
      id: 'm',
      properties: {},
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [
            [X, Y],
            [X + 100, Y],
          ],
          [
            [X, Y],
            [X + 100, Y],
          ],
        ],
      },
    };
    expect(overlaps([multi]).affectedFeatureIds).toEqual([]);
  });

  it('finds a MultiLineString part that overlaps another feature', () => {
    const multi: GeoFeature = {
      type: 'Feature',
      id: 'm',
      properties: {},
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [
            [X + 1000, Y],
            [X + 1100, Y],
          ],
          [
            [X, Y],
            [X + 100, Y],
          ],
        ],
      },
    };
    const r = overlaps([
      multi,
      line('l', [
        [X, Y],
        [X + 100, Y],
      ]),
    ]);
    expect(r.affectedFeatureIds).toEqual(['m', 'l']);
  });

  it('lines running in opposite directions still overlap', () => {
    const a = line('a', [
      [X, Y],
      [X + 100, Y],
    ]);
    const b = line('b', [
      [X + 100, Y],
      [X, Y],
    ]);
    expect(overlaps([a, b]).affectedFeatureIds).toEqual(['a', 'b']);
  });

  it('ignores points and polygons', () => {
    const poly: GeoFeature = {
      type: 'Feature',
      id: 'p',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [X, Y],
            [X + 100, Y],
            [X + 100, Y + 10],
            [X, Y],
          ],
        ],
      },
    };
    const pt: GeoFeature = { type: 'Feature', id: 'pt', properties: {}, geometry: { type: 'Point', coordinates: [X, Y] } };
    expect(
      overlaps([
        poly,
        pt,
        line('l', [
          [X, Y],
          [X + 100, Y],
        ]),
      ]).affectedFeatureIds,
    ).toEqual([]);
  });

  it('the tolerance is in real metres in a geographic CRS', () => {
    const lon = -3.7;
    const lat = 40;
    const mPerDegLat = 111_000;
    const mPerDegLon = 111_000 * Math.cos((lat * Math.PI) / 180);
    const base = line('a', [
      [lon, lat],
      [lon + 100 / mPerDegLon, lat],
    ]);
    const cm = line('1cm', [
      [lon, lat + 0.01 / mPerDegLat],
      [lon + 100 / mPerDegLon, lat + 0.01 / mPerDegLat],
    ]);
    const metre = line('1m', [
      [lon, lat + 1 / mPerDegLat],
      [lon + 100 / mPerDegLon, lat + 1 / mPerDegLat],
    ]);
    expect(overlaps([base, cm], 'EPSG:4326').affectedFeatureIds).toEqual(['a', '1cm']);
    expect(overlaps([base, metre], 'EPSG:4326').affectedFeatureIds).toEqual([]);
  });

  it('keeps reporting a line that doubles back on itself, and combines both kinds', () => {
    const back = line('back', [
      [X + 500, Y],
      [X + 600, Y],
      [X + 550, Y],
    ]);
    const a = line('a', [
      [X, Y],
      [X + 100, Y],
    ]);
    const b = line('b', [
      [X, Y],
      [X + 100, Y],
    ]);
    const r = overlaps([a, b, back]);
    expect(r.affectedFeatureIds).toEqual(['a', 'b', 'back']);
    expect(r.details.some((d) => d.includes('retrocede sobre sí mismo'))).toBe(true);
    expect(r.summary).toContain('1 con tramos que retroceden sobre sí mismas');
  });

  it('a MultiLineString is not mistaken for a line that doubles back (parts are checked on their own)', () => {
    // the end of part 1 and the start of part 2 touch, but no part retraces itself
    const multi: GeoFeature = {
      type: 'Feature',
      id: 'm',
      properties: {},
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [
            [X, Y],
            [X + 100, Y],
          ],
          [
            [X + 50, Y],
            [X + 50, Y + 80],
          ],
        ],
      },
    };
    expect(overlaps([multi]).affectedFeatureIds).toEqual([]);
    const real: GeoFeature = {
      type: 'Feature',
      id: 'r',
      properties: {},
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [
            [X, Y],
            [X + 100, Y],
          ],
          [
            [X + 500, Y],
            [X + 600, Y],
            [X + 550, Y],
          ],
        ],
      },
    };
    expect(overlaps([real]).affectedFeatureIds).toEqual(['r']);
  });

  it('is diagnostic only: applying changes nothing', () => {
    const f = [
      line('a', [
        [X, Y],
        [X + 100, Y],
      ]),
      line('b', [
        [X, Y],
        [X + 100, Y],
      ]),
    ];
    expect(geospatialService.applyCleaning(f, 'detect-overlapping-lines', params, UTM)).toEqual(f);
  });

  it('does not report many crossing lines as overlaps, and scales to thousands of lines (2 500 lines, ~1 250 000 crossings)', () => {
    // 2 000 parallel lines 10 m apart (never within tolerance) + 500 short perpendicular ones, 1 m apart
    const features: GeoFeature[] = [];
    for (let i = 0; i < 2000; i++)
      features.push(
        line(`h${i}`, [
          [X, Y + i * 10],
          [X + 500, Y + i * 10],
        ]),
      );
    for (let i = 0; i < 500; i++)
      features.push(
        line(`v${i}`, [
          [X + i, Y - 5],
          [X + i, Y + 30],
        ]),
      );
    features.push(
      line('twin', [
        [X, Y + 1000 * 10],
        [X + 500, Y + 1000 * 10],
      ]),
    ); // same path as h1000
    const t0 = performance.now();
    const pairs = findOverlappingLinePairs(features, TOL, F);
    const ms = performance.now() - t0;
    expect(pairs).toHaveLength(1);
    expect(features[pairs[0].a].id).toBe('h1000');
    expect(features[pairs[0].b].id).toBe('twin');
    expect(ms).toBeLessThan(3000);
  });
});
