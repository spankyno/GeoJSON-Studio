import { describe, expect, it } from 'vitest';
import { fromWgs84, reprojectGeometry } from '../projections/crs';
import { geospatialService } from '../../services/geospatialService';
import { CleaningParams, GeoFeature, SimplificationConfig } from '../../types/gis';

const CRSS = ['EPSG:4326', 'EPSG:4258', 'EPSG:3857', 'EPSG:25830', 'EPSG:3035', 'EPSG:3042'] as const;

/** A wiggly line around Madrid (WGS84), ~12 km long. */
const wgsLine = (): GeoFeature => ({
  type: 'Feature',
  id: 1,
  properties: {},
  geometry: {
    type: 'LineString',
    coordinates: Array.from({ length: 300 }, (_, i) => [-3.75 + i * 0.0005, 40.4 + Math.sin(i / 6) * 0.002]),
  },
});

const inCrs = (f: GeoFeature, crs: string): GeoFeature => ({
  ...f,
  geometry: reprojectGeometry(f.geometry as never, 'EPSG:4326', crs) as GeoFeature['geometry'],
});

const cfg = (tolerance: number, algorithm: SimplificationConfig['algorithm'] = 'douglas-peucker'): SimplificationConfig => ({
  algorithm,
  tolerance,
  preserveTopology: false,
  preserveBorders: false,
  previewActive: false,
});

describe('simplification is CRS-aware (tolerance in metres)', () => {
  it('keeps (almost) the same number of vertices in every CRS', () => {
    for (const algorithm of ['douglas-peucker', 'visvalingam-whyatt'] as const) {
      const counts = CRSS.map((crs) => {
        const f = inCrs(wgsLine(), crs);
        const { metrics } = geospatialService.previewSimplification([f], cfg(40, algorithm), crs);
        return metrics.simplifiedVertices;
      });
      const base = counts[0];
      expect(base).toBeGreaterThan(5);
      expect(base).toBeLessThan(300);
      for (const c of counts) expect(Math.abs(c - base)).toBeLessThanOrEqual(Math.ceil(base * 0.05));
    }
  });

  it('a tolerance in metres means metres: 1 m barely changes the line, 500 m collapses it', () => {
    const f = wgsLine();
    const fine = geospatialService.previewSimplification([f], cfg(1), 'EPSG:4326').metrics.simplifiedVertices;
    const coarse = geospatialService.previewSimplification([f], cfg(500), 'EPSG:4326').metrics.simplifiedVertices;
    expect(fine).toBeGreaterThan(coarse * 3);
  });

  it('never alters the surviving vertices (they are a subset of the originals)', () => {
    const crs = 'EPSG:25830';
    const f = inCrs(wgsLine(), crs);
    const { simplifiedFeatures } = geospatialService.previewSimplification([f], cfg(40), crs);
    const original = new Set((f.geometry!.coordinates as number[][]).map((p) => p.join(',')));
    for (const p of simplifiedFeatures[0].geometry!.coordinates as number[][]) {
      expect(original.has(p.join(','))).toBe(true);
    }
  });
});

const square = (size: number): number[][] => [
  [0, 0],
  [size, 0],
  [size, size],
  [0, size],
  [0, 0],
];

/** A square of `side` metres placed near Madrid, expressed in the requested CRS. */
function metreSquare(side: number, crs: string): GeoFeature {
  const [e, n] = fromWgs84(-3.7, 40.4, 'EPSG:25830');
  const ring = square(side).map(([dx, dy]) => {
    const [lon, lat] = reprojectGeometry({ type: 'Point', coordinates: [e + dx, n + dy] }, 'EPSG:25830', 'EPSG:4326')!
      .coordinates as number[];
    return fromWgs84(lon, lat, crs);
  });
  return { type: 'Feature', id: `sq${side}`, properties: { name: `sq${side}` }, geometry: { type: 'Polygon', coordinates: [ring] } };
}

const params: CleaningParams = {
  sliverAreaThreshold: 0.5, // hectares -> 5 000 m²
  snapTolerance: 5,
  duplicateCheckGeometry: true,
  duplicateCheckAttributes: false,
  mergeMaxGap: 5,
};

describe('cleaning thresholds are CRS-aware', () => {
  it('detects slivers by real area (0.5 ha = 5 000 m²) in every CRS', () => {
    for (const crs of CRSS) {
      const small = metreSquare(50, crs); // 2 500 m²  -> sliver
      const big = metreSquare(200, crs); // 40 000 m² -> not a sliver
      const res = geospatialService.previewCleaning([small, big], 'remove-slivers', params, crs);
      expect(res.affectedFeatureIds, crs).toEqual(['sq50']);
    }
  });

  it('removes redundant vertices closer than the tolerance in metres, in any CRS', () => {
    for (const crs of CRSS) {
      const [e, n] = fromWgs84(-3.7, 40.4, 'EPSG:25830');
      const mk = (dx: number) => {
        const [lon, lat] = reprojectGeometry({ type: 'Point', coordinates: [e + dx, n] }, 'EPSG:25830', 'EPSG:4326')!
          .coordinates as number[];
        return fromWgs84(lon, lat, crs);
      };
      // vertices at 0, 2 m (too close, tolerance 5 m), 100 m, 200 m
      const line: GeoFeature = {
        type: 'Feature',
        id: 1,
        properties: {},
        geometry: { type: 'LineString', coordinates: [mk(0), mk(2), mk(100), mk(200)] },
      };
      const out = geospatialService.applyCleaning([line], 'remove-redundant-vertices', params, crs);
      expect((out[0].geometry!.coordinates as number[][]).length, crs).toBe(3);
    }
  });

  it('merges line ends closer than mergeMaxGap metres, regardless of CRS', () => {
    for (const crs of CRSS) {
      const [e, n] = fromWgs84(-3.7, 40.4, 'EPSG:25830');
      const mk = (dx: number) => {
        const [lon, lat] = reprojectGeometry({ type: 'Point', coordinates: [e + dx, n] }, 'EPSG:25830', 'EPSG:4326')!
          .coordinates as number[];
        return fromWgs84(lon, lat, crs);
      };
      const a: GeoFeature = { type: 'Feature', id: 'a', properties: {}, geometry: { type: 'LineString', coordinates: [mk(0), mk(100)] } };
      const near: GeoFeature = {
        type: 'Feature',
        id: 'b',
        properties: {},
        geometry: { type: 'LineString', coordinates: [mk(103), mk(200)] },
      }; // 3 m gap
      const far: GeoFeature = {
        type: 'Feature',
        id: 'c',
        properties: {},
        geometry: { type: 'LineString', coordinates: [mk(300), mk(400)] },
      }; // 100 m gap
      const out = geospatialService.applyCleaning([a, near, far], 'merge-segments', params, crs);
      expect(out.length, crs).toBe(2); // a+near merged, far stays alone
    }
  });

  it('does not mutate the input features (they are shared with the store/undo history)', () => {
    const small = metreSquare(50, 'EPSG:25830');
    const big = metreSquare(200, 'EPSG:25830');
    const before = JSON.stringify([small, big]);
    geospatialService.applyCleaning([small, big], 'remove-slivers', params, 'EPSG:25830');
    expect(JSON.stringify([small, big])).toBe(before);
  });
});

describe('hit testing works in the layer CRS', () => {
  it('finds a point in UTM using UTM coordinates and a tolerance in layer units', () => {
    const [e, n] = fromWgs84(-3.7, 40.4, 'EPSG:25830');
    const f: GeoFeature = { type: 'Feature', id: 1, properties: {}, geometry: { type: 'Point', coordinates: [e, n] } };
    expect(geospatialService.hitTestPoint(f, e + 5, n + 5, 10)).toBe(true);
    expect(geospatialService.hitTestPoint(f, e + 500, n, 10)).toBe(false);
  });
});
