import { describe, expect, it } from 'vitest';
import { douglasPeucker, simplifyFeatures, triangleArea, visvalingamWhyatt } from '../geometry/simplify';
import { IDENTITY_FRAME } from '../projections/frame';
import { geospatialService } from '../../services/geospatialService';
import type { GeoFeature, Position, SimplificationConfig } from '../../types/gis';

const F = IDENTITY_FRAME;
const UTM = 'EPSG:25830';

/** Reference implementation: the O(n²) Visvalingam that the heap version replaced. */
function visvalingamNaive(points: Position[], areaThreshold: number, minPoints: number): Position[] {
  if (points.length <= minPoints || areaThreshold <= 0) return points.slice();
  const pts = points.map((p) => [p[0], p[1]] as Position);
  const areas: number[] = new Array(pts.length).fill(Infinity);
  for (let i = 1; i < pts.length - 1; i++) areas[i] = triangleArea(pts[i - 1], pts[i], pts[i + 1], F);
  let remaining = pts.length;
  while (remaining > minPoints) {
    let minArea = Infinity;
    let minIdx = -1;
    for (let i = 1; i < pts.length - 1; i++) {
      if (areas[i] < minArea) {
        minArea = areas[i];
        minIdx = i;
      }
    }
    if (minIdx < 0 || minArea >= areaThreshold) break;
    pts.splice(minIdx, 1);
    areas.splice(minIdx, 1);
    remaining--;
    if (minIdx - 1 >= 1 && minIdx - 1 < pts.length - 1) {
      areas[minIdx - 1] = triangleArea(pts[minIdx - 2], pts[minIdx - 1], pts[minIdx], F);
    }
    if (minIdx >= 1 && minIdx < pts.length - 1) {
      areas[minIdx] = triangleArea(pts[minIdx - 1], pts[minIdx], pts[minIdx + 1], F);
    }
  }
  return pts;
}

/** Deterministic pseudo-random generator (no flaky tests). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randomWalk(n: number, seed: number): Position[] {
  const r = rng(seed);
  const out: Position[] = [[500000, 4400000]];
  for (let i = 1; i < n; i++) {
    const p = out[i - 1];
    out.push([p[0] + (r() - 0.3) * 20, p[1] + (r() - 0.5) * 20]);
  }
  return out;
}

const cfg = (over: Partial<SimplificationConfig> = {}): SimplificationConfig => ({
  algorithm: 'douglas-peucker',
  tolerance: 10,
  preserveTopology: true,
  preserveBorders: false,
  previewActive: true,
  ...over,
});

describe('Visvalingam-Whyatt with a heap', () => {
  it('gives exactly the same result as the O(n²) reference', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const line = randomWalk(400, seed);
      for (const threshold of [5, 50, 400, 5000]) {
        expect(visvalingamWhyatt(line, threshold, 2, F)).toEqual(visvalingamNaive(line, threshold, 2));
      }
    }
  });

  it('respects minPoints and always keeps both end points', () => {
    const line = randomWalk(300, 9);
    const out = visvalingamWhyatt(line, 1e12, 6, F);
    expect(out).toHaveLength(6);
    expect(out[0]).toEqual(line[0]);
    expect(out[out.length - 1]).toEqual(line[line.length - 1]);
  });

  it('is fast on very long lines (the O(n²) version would take many seconds)', () => {
    const line = randomWalk(40_000, 7);
    const t0 = performance.now();
    const out = visvalingamWhyatt(line, 100, 2, F);
    const ms = performance.now() - t0;
    expect(out.length).toBeLessThan(line.length);
    expect(ms).toBeLessThan(3000);
  });
});

describe('Douglas-Peucker (iterative)', () => {
  it('keeps only vertices of the original line and its end points', () => {
    const line = randomWalk(500, 11);
    const out = douglasPeucker(line, 15, F);
    const set = new Set(line.map((p) => p.join(',')));
    expect(out.every((p) => set.has(p.join(',')))).toBe(true);
    expect(out[0]).toEqual(line[0]);
    expect(out[out.length - 1]).toEqual(line[line.length - 1]);
    expect(out.length).toBeLessThan(line.length);
  });

  it('does not overflow the stack on a 200 000-vertex line', () => {
    const n = 200_000;
    const line: Position[] = Array.from({ length: n }, (_, i) => [500000 + i, 4400000 + (i % 2 === 0 ? 0 : 0.5)]);
    expect(() => douglasPeucker(line, 5, F)).not.toThrow();
  });
});

// Two squares (1000 m) sharing the border x = 501000, which zig-zags by ±2 m every 50 m.
// The top edge of the left square also zig-zags, to tell exterior borders from shared ones.
const X0 = 500000;
const Y0 = 4400000;
function zigzagBorder(): Position[] {
  const pts: Position[] = [];
  for (let k = 0; k <= 20; k++) pts.push([X0 + 1000 + (k === 0 || k === 20 ? 0 : k % 2 ? 2 : -2), Y0 + k * 50]);
  return pts; // bottom -> top
}
function twoSquares(): GeoFeature[] {
  const border = zigzagBorder();
  const topLeft: Position[] = [];
  for (let k = 0; k <= 20; k++) topLeft.push([X0 + 1000 - k * 50, Y0 + 1000 + (k === 0 || k === 20 ? 0 : k % 2 ? 2 : -2)]); // right -> left
  const left: Position[] = [[X0, Y0], ...border, ...topLeft, [X0, Y0]]; // closes at the origin
  const right: Position[] = [
    border[0],
    [X0 + 2000, Y0],
    [X0 + 2000, Y0 + 1000],
    border[border.length - 1],
    ...[...border].reverse().slice(1),
  ];
  return [
    { type: 'Feature', id: 'L', properties: { name: 'left' }, geometry: { type: 'Polygon', coordinates: [left] } },
    { type: 'Feature', id: 'R', properties: { name: 'right' }, geometry: { type: 'Polygon', coordinates: [right] } },
  ];
}

function verticesNearX(f: GeoFeature, x: number, tol: number): Set<string> {
  const out = new Set<string>();
  const ring = (f.geometry!.coordinates as Position[][])[0];
  for (const p of ring) if (Math.abs(p[0] - x) <= tol) out.add(p.join(','));
  return out;
}

describe('topological simplification (shared borders)', () => {
  // T-junction: one polygon on the left, two on the right that meet at (501000, +500 m). For the
  // left polygon that point is just a vertex in the middle of a straight border; for the right
  // ones it is a corner. Simplified independently they stop agreeing on the border.
  const tJunction = (): GeoFeature[] => {
    const border = zigzagBorder();
    border[10] = [X0 + 1000, Y0 + 500];
    const poly = (id: string, ring: Position[]): GeoFeature => ({
      type: 'Feature',
      id,
      properties: { id },
      geometry: { type: 'Polygon', coordinates: [ring] },
    });
    return [
      poly('L', [[X0, Y0], ...border, [X0, Y0 + 1000], [X0, Y0]]),
      poly('R1', [border[0], [X0 + 2000, Y0], [X0 + 2000, Y0 + 500], ...border.slice(0, 11).reverse()]),
      poly('R2', [border[10], [X0 + 2000, Y0 + 500], [X0 + 2000, Y0 + 1000], ...border.slice(10).reverse()]),
    ];
  };
  const junctionKey = [X0 + 1000, Y0 + 500].join(',');
  const borderOf = (f: GeoFeature) => verticesNearX(f, X0 + 1000, 3);

  for (const [algorithm, tolerance] of [
    ['douglas-peucker', 10],
    ['visvalingam-whyatt', 40],
  ] as const) {
    it(`${algorithm}: shared borders stay identical in every neighbour (T-junction included)`, () => {
      const res = geospatialService.previewSimplification(tJunction(), cfg({ algorithm, tolerance }), UTM);
      const [l, r1, r2] = res.simplifiedFeatures.map(borderOf);
      expect(l.has(junctionKey)).toBe(true);
      expect([...l].sort()).toEqual([...new Set([...r1, ...r2])].sort());
      expect(l.size).toBeLessThan(borderOf(tJunction()[0]).size);
    });

    it(`${algorithm}: independent mode does NOT keep the T-junction border consistent`, () => {
      const res = geospatialService.previewSimplification(
        tJunction(),
        cfg({ algorithm, tolerance, preserveTopology: false, preserveBorders: false }),
        UTM,
      );
      const [l, r1, r2] = res.simplifiedFeatures.map(borderOf);
      expect([...l].sort()).not.toEqual([...new Set([...r1, ...r2])].sort());
    });
  }

  it('preserveBorders keeps exterior borders untouched and still simplifies shared ones', () => {
    const features = twoSquares();
    const res = geospatialService.previewSimplification(features, cfg({ tolerance: 10, preserveBorders: true }), UTM);
    const [l] = res.simplifiedFeatures;
    const topEdge = (f: GeoFeature) =>
      (f.geometry!.coordinates as Position[][])[0].filter((p) => Math.abs(p[1] - (Y0 + 1000)) <= 3 && p[0] < X0 + 1000);
    // exterior top edge: same vertices as the original
    expect(
      topEdge(l)
        .map((p) => p.join(','))
        .sort(),
    ).toEqual(
      topEdge(features[0])
        .map((p) => p.join(','))
        .sort(),
    );
    // shared border: fewer vertices than the original
    expect(verticesNearX(l, X0 + 1000, 3).size).toBeLessThan(verticesNearX(features[0], X0 + 1000, 3).size);
  });

  it('keeps ids, properties and order, and does not mutate the input', () => {
    const features = twoSquares();
    features.push({ type: 'Feature', id: 'P', properties: { name: 'point' }, geometry: { type: 'Point', coordinates: [X0, Y0] } });
    features.push({ type: 'Feature', id: 'N', properties: { name: 'null' }, geometry: null });
    const snapshot = JSON.parse(JSON.stringify(features));
    const res = geospatialService.previewSimplification(features, cfg(), UTM);
    expect(features).toEqual(snapshot);
    expect(res.simplifiedFeatures.map((f) => f.id)).toEqual(['L', 'R', 'P', 'N']);
    expect(res.simplifiedFeatures.map((f) => f.properties)).toEqual(snapshot.map((f: GeoFeature) => f.properties));
    expect(res.simplifiedFeatures[2].geometry).toEqual(snapshot[2].geometry);
    expect(res.simplifiedFeatures[3].geometry).toBeNull();
  });

  it('keeps rings closed and with at least 4 vertices', () => {
    const res = geospatialService.previewSimplification(twoSquares(), cfg({ tolerance: 400 }), UTM);
    for (const f of res.simplifiedFeatures) {
      const ring = (f.geometry!.coordinates as Position[][])[0];
      expect(ring.length).toBeGreaterThanOrEqual(4);
      expect(ring[0]).toEqual(ring[ring.length - 1]);
    }
  });

  it('does not collapse a polygon smaller than the tolerance', () => {
    const tiny: GeoFeature = {
      type: 'Feature',
      id: 't',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [X0, Y0],
            [X0 + 1, Y0],
            [X0 + 1, Y0 + 1],
            [X0, Y0 + 1],
            [X0, Y0],
          ],
        ],
      },
    };
    for (const algorithm of ['douglas-peucker', 'visvalingam-whyatt'] as const) {
      for (const preserveTopology of [true, false]) {
        const res = geospatialService.previewSimplification([tiny], cfg({ algorithm, tolerance: 100, preserveTopology }), UTM);
        const ring = (res.simplifiedFeatures[0].geometry!.coordinates as Position[][])[0];
        expect(ring.length).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('simplifies lines too, and lines sharing a stretch keep it identical', () => {
    const shared: Position[] = Array.from({ length: 21 }, (_, k) => [X0 + k * 50, Y0 + (k % 2 ? 2 : -2)]);
    shared[0] = [X0, Y0];
    shared[20] = [X0 + 1000, Y0];
    const a: GeoFeature = {
      type: 'Feature',
      id: 'a',
      properties: {},
      geometry: { type: 'LineString', coordinates: [[X0 - 100, Y0 + 100], ...shared] },
    };
    const b: GeoFeature = {
      type: 'Feature',
      id: 'b',
      properties: {},
      geometry: { type: 'LineString', coordinates: [...shared, [X0 + 1100, Y0 - 100]] },
    };
    const res = geospatialService.previewSimplification([a, b], cfg({ tolerance: 10 }), UTM);
    const inShared = (f: GeoFeature) =>
      (f.geometry!.coordinates as Position[]).filter((p) => p[0] >= X0 && p[0] <= X0 + 1000).map((p) => p.join(','));
    expect(inShared(res.simplifiedFeatures[0])).toEqual(inShared(res.simplifiedFeatures[1]));
    expect(inShared(res.simplifiedFeatures[0]).length).toBeLessThan(21);
  });

  it('falls back to independent simplification on malformed geometry instead of throwing', () => {
    const bad: GeoFeature = {
      type: 'Feature',
      id: 'bad',
      properties: {},
      geometry: { type: 'LineString', coordinates: [[X0, Y0]] }, // a line with a single vertex
    };
    const ok = twoSquares()[0];
    expect(() => simplifyFeatures([bad, ok], cfg(), F)).not.toThrow();
    const out = simplifyFeatures([bad, ok], cfg(), F);
    expect(out).toHaveLength(2);
  });

  it('independent mode (topology off) still works', () => {
    const res = geospatialService.previewSimplification(
      twoSquares(),
      cfg({ preserveTopology: false, preserveBorders: false, tolerance: 10 }),
      UTM,
    );
    expect(res.metrics.simplifiedVertices).toBeLessThan(res.metrics.originalVertices);
  });
});
