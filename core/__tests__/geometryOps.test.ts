import { describe, expect, it } from 'vitest';
import { perimeterM, sharedBoundaryM, unionMany, unionPair, polygonalParts, type MultiPolygonCoords } from '../geometry/polygonOps';
import { IDENTITY_FRAME } from '../projections/frame';
import { bufferFeatures, dissolveFeatures } from '../../services/geometryOpsService';
import { transformCoords } from '../projections/crs';
import type { GeoFeature, Position } from '../../types/gis';

const F = IDENTITY_FRAME;
const sq = (x: number, y: number, w = 10, h = 10): MultiPolygonCoords => [
  [
    [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
      [x, y],
    ],
  ],
];
const poly = (id: string, parts: MultiPolygonCoords, props: Record<string, unknown> = {}): GeoFeature => ({
  type: 'Feature',
  id,
  properties: props as GeoFeature['properties'],
  geometry: parts.length === 1 ? { type: 'Polygon', coordinates: parts[0] } : { type: 'MultiPolygon', coordinates: parts },
});
const area = (parts: MultiPolygonCoords): number => {
  let a = 0;
  for (const p of parts) {
    p.forEach((ring, i) => {
      let s = 0;
      for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) s += ring[j][0] * ring[k][1] - ring[k][0] * ring[j][1];
      a += (i === 0 ? 1 : -1) * Math.abs(s / 2);
    });
  }
  return a;
};

describe('polygon union', () => {
  it('merges adjacent squares into one polygon', () => {
    const u = unionPair(sq(0, 0), sq(10, 0));
    expect(u).toHaveLength(1);
    expect(area(u)).toBeCloseTo(200, 6);
  });

  it('keeps disjoint polygons as separate parts', () => {
    const u = unionPair(sq(0, 0), sq(50, 50));
    expect(u).toHaveLength(2);
    expect(area(u)).toBeCloseTo(200, 6);
  });

  it('counts overlaps once', () => {
    const u = unionPair(sq(0, 0), sq(5, 0));
    expect(area(u)).toBeCloseTo(150, 6);
  });

  it('unionMany over many cells equals the area of the grid', () => {
    const cells: MultiPolygonCoords[] = [];
    for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) cells.push(sq(i * 10, j * 10));
    const u = unionMany(cells);
    expect(u).toHaveLength(1);
    expect(area(u)).toBeCloseTo(144 * 100, 4);
  });

  it('blocks of 64: 40 x 40 touching cells (more than one block, several levels) give one polygon of the exact area', () => {
    const cells: MultiPolygonCoords[] = [];
    for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) cells.push(sq(i * 10, j * 10));
    const u = unionMany(cells);
    expect(u).toHaveLength(1);
    expect(area(u)).toBeCloseTo(1600 * 100, 3);
    expect(u[0][0]).toHaveLength(5); // a clean 400 x 400 square: every inner border is gone
  });

  it('blocks of 64: separate cells stay separate, overlapping ones are counted once', () => {
    const apart = Array.from({ length: 150 }, (_, i) => sq(i * 30, 0));
    expect(unionMany(apart)).toHaveLength(150);
    const overlapping = Array.from({ length: 150 }, (_, i) => sq(i * 5, 0)); // each overlaps the next by 5
    expect(area(unionMany(overlapping))).toBeCloseTo((149 * 5 + 10) * 10, 3);
  });

  it('reports progress as an increasing fraction that ends at 1', () => {
    const cells = Array.from({ length: 300 }, (_, i) => sq(i * 10, 0));
    const seen: number[] = [];
    unionMany(cells, (f) => seen.push(f));
    expect(seen.length).toBeGreaterThan(3);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen[seen.length - 1]).toBe(1);
    expect(seen.every((f) => f > 0 && f <= 1)).toBe(true);
  });

  it('preserves holes', () => {
    const donut: MultiPolygonCoords = [
      [
        [
          [0, 0],
          [30, 0],
          [30, 30],
          [0, 30],
          [0, 0],
        ],
        [
          [10, 10],
          [10, 20],
          [20, 20],
          [20, 10],
          [10, 10],
        ],
      ],
    ];
    const u = unionMany([donut, sq(100, 100)]);
    expect(area(u)).toBeCloseTo(900 - 100 + 100, 6);
  });

  it('ignores Z values', () => {
    const z: MultiPolygonCoords = [
      [
        [
          [0, 0, 5],
          [10, 0, 5],
          [10, 10, 5],
          [0, 10, 5],
          [0, 0, 5],
        ],
      ],
    ];
    expect(area(unionPair(z, sq(10, 0)))).toBeCloseTo(200, 6);
  });

  it('polygonalParts returns null for non-polygons', () => {
    expect(polygonalParts({ type: 'Point', coordinates: [0, 0] })).toBeNull();
    expect(polygonalParts(null)).toBeNull();
  });
});

describe('shared boundary', () => {
  it('is the length of the common edge', () => {
    expect(sharedBoundaryM(sq(0, 0), sq(10, 0), F)).toBeCloseTo(10, 6);
    expect(sharedBoundaryM(sq(0, 0), sq(10, 4, 10, 3), F)).toBeCloseTo(3, 6);
  });
  it('is 0 for disjoint shapes and for a single touching corner', () => {
    expect(sharedBoundaryM(sq(0, 0), sq(50, 50), F)).toBe(0);
    expect(sharedBoundaryM(sq(0, 0), sq(10, 10), F)).toBeLessThan(1e-6);
  });
  it('perimeter counts holes', () => {
    const donut: MultiPolygonCoords = [
      [
        [
          [0, 0],
          [30, 0],
          [30, 30],
          [0, 30],
          [0, 0],
        ],
        [
          [10, 10],
          [10, 20],
          [20, 20],
          [20, 10],
          [10, 10],
        ],
      ],
    ];
    expect(perimeterM(donut, F)).toBeCloseTo(120 + 40, 6);
  });
});

describe('dissolve', () => {
  const cells = [
    poly('a', sq(0, 0), { zone: 'N', pop: 1 }),
    poly('b', sq(10, 0), { zone: 'N', pop: 2 }),
    poly('c', sq(40, 0), { zone: 'S', pop: 3 }),
    poly('d', sq(50, 0), { zone: 'S', pop: 4 }),
    poly('e', sq(0, 90), { pop: 5 }),
  ];

  it('without a field everything goes into one feature', () => {
    const r = dissolveFeatures(cells, null);
    expect(r.features).toHaveLength(1);
    expect(r.features[0].properties).toEqual({ _count: 5 });
    expect(area(polygonalParts(r.features[0].geometry)!)).toBeCloseTo(500, 6);
  });

  it('with a field there is one feature per value (missing values form their own group)', () => {
    const r = dissolveFeatures(cells, 'zone');
    expect(r.features.map((f) => f.properties)).toEqual([
      { zone: 'N', _count: 2 },
      { zone: 'S', _count: 2 },
      { zone: null, _count: 1 },
    ]);
    // adjacent cells of one group fuse into a single Polygon
    expect(r.features[0].geometry?.type).toBe('Polygon');
  });

  it('distinguishes 1 from "1" and reports non-polygons without failing', () => {
    const feats: GeoFeature[] = [
      poly('n', sq(0, 0), { k: 1 }),
      poly('s', sq(20, 0), { k: '1' }),
      { type: 'Feature', id: 'p', properties: {}, geometry: { type: 'Point', coordinates: [0, 0] } },
      { type: 'Feature', id: 'x', properties: {}, geometry: null },
    ];
    const r = dissolveFeatures(feats, 'k');
    expect(r.features).toHaveLength(2);
    expect(r.skippedNonPolygon).toBe(1);
    expect(r.merged).toBe(2);
  });

  it('reports progress weighted by group size, ending at 1', () => {
    const feats = Array.from({ length: 200 }, (_, i) => poly(`p${i}`, sq(i * 10, 0), { g: i % 2 }));
    const seen: number[] = [];
    dissolveFeatures(feats, 'g', (f) => seen.push(f));
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen[seen.length - 1]).toBeCloseTo(1, 9);
  });

  it('does not mutate its input', () => {
    const snapshot = JSON.parse(JSON.stringify(cells));
    dissolveFeatures(cells, 'zone');
    expect(cells).toEqual(snapshot);
  });
});

/** Vincenty inverse on WGS84: geodesic distance in metres between two lon/lat points. */
function geodesicM(a: Position, b: Position): number {
  const A = 6378137,
    f = 1 / 298.257223563,
    B = (1 - f) * A;
  const rad = (d: number) => (d * Math.PI) / 180;
  const U1 = Math.atan((1 - f) * Math.tan(rad(a[1]))),
    U2 = Math.atan((1 - f) * Math.tan(rad(b[1])));
  const L = rad(b[0] - a[0]);
  let lambda = L,
    sinSigma = 0,
    cosSigma = 0,
    sigma = 0,
    cos2Alpha = 0,
    cos2SigmaM = 0;
  for (let i = 0; i < 200; i++) {
    const sinL = Math.sin(lambda),
      cosL = Math.cos(lambda);
    sinSigma = Math.hypot(Math.cos(U2) * sinL, Math.cos(U1) * Math.sin(U2) - Math.sin(U1) * Math.cos(U2) * cosL);
    if (sinSigma === 0) return 0;
    cosSigma = Math.sin(U1) * Math.sin(U2) + Math.cos(U1) * Math.cos(U2) * cosL;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (Math.cos(U1) * Math.cos(U2) * sinL) / sinSigma;
    cos2Alpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cos2Alpha === 0 ? 0 : cosSigma - (2 * Math.sin(U1) * Math.sin(U2)) / cos2Alpha;
    const C = (f / 16) * cos2Alpha * (4 + f * (4 - 3 * cos2Alpha));
    const prev = lambda;
    lambda = L + (1 - C) * f * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM ** 2)));
    if (Math.abs(lambda - prev) < 1e-12) break;
  }
  const u2 = (cos2Alpha * (A * A - B * B)) / (B * B);
  const kA = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const kB = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const dSigma =
    kB *
    sinSigma *
    (cos2SigmaM +
      (kB / 4) * (cosSigma * (-1 + 2 * cos2SigmaM ** 2) - (kB / 6) * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)));
  return B * kA * (sigma - dSigma);
}

/** Geodesic distance (m) from `centreWgs84` to every vertex of the first ring of a buffer. */
function radii(geometry: GeoFeature['geometry'], centreWgs84: Position, fromCrs: string): number[] {
  const ring = (geometry!.coordinates as Position[][])[0];
  return ring.map((p) => geodesicM(centreWgs84, transformCoords(p, fromCrs, 'EPSG:4326') as Position));
}

describe('buffer in metres, whatever the CRS', () => {
  const centreUtm: Position = [440000, 4474000]; // Madrid area
  const cases: Array<[string, Position]> = [
    ['EPSG:25830', centreUtm],
    ['EPSG:4326', transformCoords(centreUtm, 'EPSG:25830', 'EPSG:4326') as Position],
    ['EPSG:3857', transformCoords(centreUtm, 'EPSG:25830', 'EPSG:3857') as Position],
  ];

  for (const [crs, pt] of cases) {
    it(`a 250 m buffer of a point is a 250 m circle in ${crs}`, async () => {
      const f: GeoFeature = { type: 'Feature', id: 1, properties: { name: 'x' }, geometry: { type: 'Point', coordinates: pt } };
      const r = await bufferFeatures([f], crs, { distanceM: 250, dissolve: false });
      expect(r.features).toHaveLength(1);
      expect(r.features[0].geometry?.type).toBe('Polygon');
      expect(r.features[0].properties).toMatchObject({ name: 'x', buffer_m: 250 });
      const centreWgs84 = transformCoords(centreUtm, 'EPSG:25830', 'EPSG:4326') as Position;
      // true ellipsoidal distance: within 1 cm of the requested 250 m
      for (const d of radii(r.features[0].geometry, centreWgs84, crs)) expect(Math.abs(d - 250)).toBeLessThan(0.01);
    });
  }

  it('buffers lines and polygons (polygon grows by the distance)', async () => {
    const line: GeoFeature = {
      type: 'Feature',
      id: 'l',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [440000, 4474000],
          [440500, 4474000],
        ],
      },
    };
    const square: GeoFeature = poly('p', sq(440000, 4474000, 100, 100));
    const r = await bufferFeatures([line, square], 'EPSG:25830', { distanceM: 50, dissolve: false });
    expect(r.features).toHaveLength(2);
    const a = area(polygonalParts(r.features[1].geometry)!);
    // 100x100 square buffered by 50 = 100² + 4·(100·50) + π·50² ≈ 37 854
    expect(a).toBeGreaterThan(37_500);
    expect(a).toBeLessThan(38_200);
  });

  it('dissolve merges overlapping buffers into one feature', async () => {
    const mk = (x: number): GeoFeature => ({
      type: 'Feature',
      id: x,
      properties: {},
      geometry: { type: 'Point', coordinates: [x, 4474000] },
    });
    const r = await bufferFeatures([mk(440000), mk(440100), mk(445000)], 'EPSG:25830', { distanceM: 100, dissolve: true });
    expect(r.features).toHaveLength(1);
    expect(r.features[0].properties).toMatchObject({ buffer_m: 100, source_features: 3 });
    expect(r.features[0].geometry?.type).toBe('MultiPolygon'); // two overlapping + one apart
    expect((r.features[0].geometry!.coordinates as unknown[]).length).toBe(2);
  });

  it('skips features without geometry and rejects invalid distances', async () => {
    const r = await bufferFeatures([{ type: 'Feature', id: 1, properties: {}, geometry: null }], 'EPSG:4326', {
      distanceM: 10,
      dissolve: false,
    });
    expect(r.skipped).toBe(1);
    expect(r.features).toHaveLength(0);
    await expect(bufferFeatures([], 'EPSG:4326', { distanceM: 0, dissolve: false })).rejects.toThrow();
    await expect(bufferFeatures([], 'EPSG:4326', { distanceM: Number.NaN, dissolve: false })).rejects.toThrow();
    await expect(bufferFeatures([], 'EPSG:4326', { distanceM: 2e6, dissolve: false })).rejects.toThrow();
  });

  it('does not mutate its input', async () => {
    const f: GeoFeature = { type: 'Feature', id: 1, properties: { a: 1 }, geometry: { type: 'Point', coordinates: [-3.7, 40.4] } };
    const snap = JSON.parse(JSON.stringify(f));
    await bufferFeatures([f], 'EPSG:4326', { distanceM: 100, dissolve: false });
    expect(f).toEqual(snap);
  });
});
