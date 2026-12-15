import { describe, expect, it } from 'vitest';
import { snapVertices } from '../geometry/simplify';
import { IDENTITY_FRAME, getMetricFrame } from '../projections/frame';
import { geospatialService } from '../../services/geospatialService';
import { handleWorkerMessage } from '../../workers/geoWorker';
import type { GeoFeature, Position, SimplificationConfig } from '../../types/gis';

const F = IDENTITY_FRAME;
const UTM = 'EPSG:25830';
const X0 = 500000;
const Y0 = 4400000;

const poly = (id: string, ring: Position[]): GeoFeature => ({
  type: 'Feature',
  id,
  properties: { id },
  geometry: { type: 'Polygon', coordinates: [ring] },
});
const ringOf = (f: GeoFeature) => (f.geometry!.coordinates as Position[][])[0];
const cfg = (over: Partial<SimplificationConfig> = {}): SimplificationConfig => ({
  algorithm: 'douglas-peucker',
  tolerance: 10,
  preserveTopology: true,
  preserveBorders: false,
  previewActive: true,
  ...over,
});

describe('snapVertices', () => {
  it('moves a vertex onto an earlier one that is within the tolerance, and counts it', () => {
    const a = poly('a', [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 0],
    ]);
    const b = poly('b', [
      [10.03, 0.02],
      [20, 0],
      [20, 10],
      [10.03, 0.02],
    ]);
    const r = snapVertices([a, b], 0.1, F);
    expect(ringOf(r.features[1])[0]).toEqual([10, 0]); // snapped onto a's vertex
    expect(ringOf(r.features[1])[3]).toEqual([10, 0]); // the closing vertex follows the first
    expect(r.snapped).toBe(2);
    expect(ringOf(r.features[0])).toEqual(ringOf(a)); // the first one wins: it does not move
  });

  it('does not touch vertices farther than the tolerance', () => {
    const a = poly('a', [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 0],
    ]);
    const b = poly('b', [
      [10.5, 0],
      [20, 0],
      [20, 10],
      [10.5, 0],
    ]);
    const r = snapVertices([a, b], 0.1, F);
    expect(r.snapped).toBe(0);
    expect(ringOf(r.features[1])).toEqual(ringOf(b));
  });

  it('never moves a vertex farther than the tolerance (and only onto existing vertices)', () => {
    let s = 7;
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    const pts: Position[] = Array.from({ length: 400 }, () => [rnd() * 5, rnd() * 5]);
    const feats = pts.map((p, i) => poly(`p${i}`, [p, [p[0] + 100, p[1]], [p[0] + 100, p[1] + 100], p]));
    const tol = 0.3;
    const r = snapVertices(feats, tol, F);
    const originals = new Set(pts.map((p) => p.join(',')));
    r.features.forEach((f, i) => {
      const v = ringOf(f)[0];
      expect(Math.hypot(v[0] - pts[i][0], v[1] - pts[i][1])).toBeLessThanOrEqual(tol + 1e-12);
      expect(originals.has(v.join(','))).toBe(true);
    });
    expect(r.snapped).toBeGreaterThan(0);
  });

  it('keeps rings closed and keeps Z values', () => {
    const a = poly('a', [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 0],
    ]);
    const b = poly('b', [
      [10.01, 0, 55],
      [20, 0, 5],
      [20, 10, 5],
      [10.01, 0, 55],
    ]);
    const out = ringOf(snapVertices([a, b], 0.1, F).features[1]);
    expect(out[0]).toEqual([10, 0, 55]);
    expect(out[0]).toEqual(out[out.length - 1]);
  });

  it('a ring that would collapse keeps its original coordinates (and is not counted)', () => {
    const tiny = poly('tiny', [
      [0, 0],
      [0.01, 0],
      [0.01, 0.01],
      [0, 0.01],
      [0, 0],
    ]);
    const r = snapVertices([tiny], 0.5, F);
    expect(ringOf(r.features[0])).toEqual(ringOf(tiny));
    expect(r.snapped).toBe(0);
  });

  it('removes consecutive duplicates created by snapping', () => {
    const a: GeoFeature = {
      type: 'Feature',
      id: 'l',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [0.01, 0],
          [0.02, 0.01],
          [10, 0],
        ],
      },
    };
    const out = snapVertices([a], 0.5, F).features[0].geometry!.coordinates as Position[];
    expect(out).toEqual([
      [0, 0],
      [10, 0],
    ]);
  });

  it('does nothing (same objects back) with a tolerance of 0 or less, and passes points/null through', () => {
    const a = poly('a', [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 0],
    ]);
    const feats = [a];
    expect(snapVertices(feats, 0, F)).toEqual({ features: feats, snapped: 0 });
    expect(snapVertices(feats, -1, F).features).toBe(feats);
    const pt: GeoFeature = { type: 'Feature', id: 'p', properties: {}, geometry: { type: 'Point', coordinates: [10.01, 0] } };
    const nul: GeoFeature = { type: 'Feature', id: 'n', properties: {}, geometry: null };
    const r = snapVertices([a, pt, nul], 0.1, F);
    expect(r.features[1]).toBe(pt);
    expect(r.features[2]).toBe(nul);
  });

  it('does not mutate its input', () => {
    const a = poly('a', [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 0],
    ]);
    const b = poly('b', [
      [10.03, 0.02],
      [20, 0],
      [20, 10],
      [10.03, 0.02],
    ]);
    const snap = JSON.parse(JSON.stringify([a, b]));
    snapVertices([a, b], 0.1, F);
    expect([a, b]).toEqual(snap);
  });

  it('the tolerance is in metres in a geographic CRS', () => {
    const lon = -3.7;
    const lat = 40.4;
    const frame = getMetricFrame(
      [
        poly('x', [
          [lon, lat],
          [lon + 0.001, lat],
          [lon, lat + 0.001],
          [lon, lat],
        ]),
      ],
      'EPSG:4326',
    );
    const a = poly('a', [
      [lon, lat],
      [lon + 0.001, lat],
      [lon, lat + 0.001],
      [lon, lat],
    ]);
    const near = poly('n', [
      [lon + 1e-8, lat],
      [lon + 0.002, lat],
      [lon + 0.002, lat + 0.001],
      [lon + 1e-8, lat],
    ]); // ~0.85 mm
    const far = poly('f', [
      [lon + 1e-4, lat],
      [lon + 0.002, lat],
      [lon + 0.002, lat + 0.001],
      [lon + 1e-4, lat],
    ]); // ~8.5 m
    expect(snapVertices([a, near], 0.01, frame).snapped).toBe(2);
    expect(snapVertices([a, far], 0.01, frame).snapped).toBe(0);
  });
});

describe('snapping makes topological simplification share borders that differ by noise', () => {
  // Two squares with a zig-zag border; the right one has the same border plus ~2 cm of noise.
  const border = (dx: number, dy: number): Position[] =>
    Array.from(
      { length: 21 },
      (_, k) => [X0 + 1000 + (k === 0 || k === 20 ? 0 : k % 2 ? 2 : -2) + dx * (k % 3), Y0 + k * 50 + dy * (k % 2)] as Position,
    );
  const left = poly('L', [[X0, Y0], ...border(0, 0), [X0, Y0 + 1000], [X0, Y0]]);
  const rightBorder = border(0.02, 0.01);
  const right = poly('R', [rightBorder[0], [X0 + 2000, Y0], [X0 + 2000, Y0 + 1000], ...[...rightBorder].reverse()]);
  const nearBorder = (f: GeoFeature) =>
    new Set(
      ringOf(f)
        .filter((p) => Math.abs(p[0] - (X0 + 1000)) <= 5)
        .map((p) => p.join(',')),
    );
  const same = (a: Set<string>, b: Set<string>) => [...a].sort().join('|') === [...b].sort().join('|');

  it('WITHOUT snapping the two borders are treated as different (the problem)', () => {
    const r = geospatialService.previewSimplification([left, right], cfg(), UTM);
    expect(same(nearBorder(r.simplifiedFeatures[0]), nearBorder(r.simplifiedFeatures[1]))).toBe(false);
    expect(r.metrics.snappedVertices).toBeUndefined();
  });

  it('WITH snapping (5 cm) both polygons end up with exactly the same border', () => {
    const r = geospatialService.previewSimplification([left, right], cfg({ snapTolerance: 0.05 }), UTM);
    expect(same(nearBorder(r.simplifiedFeatures[0]), nearBorder(r.simplifiedFeatures[1]))).toBe(true);
    expect(r.metrics.snappedVertices).toBeGreaterThan(0);
  });

  it('a tolerance smaller than the noise does not fix it', () => {
    const r = geospatialService.previewSimplification([left, right], cfg({ snapTolerance: 0.001 }), UTM);
    expect(same(nearBorder(r.simplifiedFeatures[0]), nearBorder(r.simplifiedFeatures[1]))).toBe(false);
  });

  it('works with Visvalingam-Whyatt and with "preserve borders" only', () => {
    for (const c of [
      cfg({ algorithm: 'visvalingam-whyatt', tolerance: 40, snapTolerance: 0.05 }),
      cfg({ preserveTopology: false, preserveBorders: true, snapTolerance: 0.05 }),
    ]) {
      const r = geospatialService.previewSimplification([left, right], c, UTM);
      expect(r.metrics.snappedVertices).toBeGreaterThan(0);
    }
  });

  it('is ignored in independent mode (topology and borders both off): no vertex moves', () => {
    const r = geospatialService.previewSimplification(
      [left, right],
      cfg({ preserveTopology: false, preserveBorders: false, snapTolerance: 0.05 }),
      UTM,
    );
    expect(r.metrics.snappedVertices).toBe(0);
  });

  it('reports 0 when snapping was on but nothing was close enough', () => {
    const a = poly('a', [
      [X0, Y0],
      [X0 + 100, Y0],
      [X0 + 100, Y0 + 100],
      [X0, Y0],
    ]);
    const r = geospatialService.previewSimplification([a], cfg({ snapTolerance: 0.05 }), UTM);
    expect(r.metrics.snappedVertices).toBe(0);
  });

  it('the worker message honours snapTolerance', () => {
    const out = handleWorkerMessage({ id: '1', type: 'simplify', features: [left, right], config: cfg({ snapTolerance: 0.05 }), crs: UTM });
    expect(out.ok).toBe(true);
    const metrics = (out as { result: { metrics: { snappedVertices?: number } } }).result.metrics;
    expect(metrics.snappedVertices).toBeGreaterThan(0);
  });
});
