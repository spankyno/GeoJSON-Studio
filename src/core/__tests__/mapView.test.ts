import { describe, expect, it } from 'vitest';
import {
  computeFitView,
  lonToX,
  latToY,
  makeView,
  screenToLonLat,
  viewX,
  viewY,
  viewportBBoxInLayerCrs,
} from '../../components/map/mapMath';
import { RasterTileCache } from '../../components/map/rasterTiles';
import { FeatureSpatialIndex } from '../spatial/featureIndex';
import type { GeoFeature } from '../../types/gis';

const size = { width: 800, height: 600 };

describe('MapView transform', () => {
  it('matches the per-call projection and round-trips screen <-> lon/lat', () => {
    const center: [number, number] = [-3.7038, 40.4168];
    const v = makeView(center, 12, size);
    const cx = lonToX(center[0], 12);
    const cy = latToY(center[1], 12);
    expect(viewX(v, -3.69)).toBeCloseTo(lonToX(-3.69, 12) - cx + size.width / 2, 6);
    expect(viewY(v, 40.42)).toBeCloseTo(latToY(40.42, 12) - cy + size.height / 2, 6);
    const [lon, lat] = screenToLonLat(v, viewX(v, -3.5), viewY(v, 40.5));
    expect(lon).toBeCloseTo(-3.5, 8);
    expect(lat).toBeCloseTo(40.5, 8);
  });

  it('centre of the viewport maps to the centre', () => {
    const v = makeView([10, 45], 8, size);
    const [lon, lat] = screenToLonLat(v, size.width / 2, size.height / 2);
    expect(lon).toBeCloseTo(10, 8);
    expect(lat).toBeCloseTo(45, 8);
  });
});

describe('viewportBBoxInLayerCrs', () => {
  it('covers the visible area in degrees', () => {
    const v = makeView([-3.7, 40.4], 12, size);
    const [minX, minY, maxX, maxY] = viewportBBoxInLayerCrs(v, 'EPSG:4326', 0)!;
    expect(minX).toBeLessThan(-3.7);
    expect(maxX).toBeGreaterThan(-3.7);
    expect(minY).toBeLessThan(40.4);
    expect(maxY).toBeGreaterThan(40.4);
  });

  it('returns metres for a projected CRS and contains the centre', () => {
    const v = makeView([-3.7, 40.4], 12, size);
    const bbox = viewportBBoxInLayerCrs(v, 'EPSG:25830')!;
    expect(bbox).not.toBeNull();
    // Madrid in ETRS89 / UTM 30N is ~ (440000, 4474000)
    expect(bbox[0]).toBeLessThan(441000);
    expect(bbox[2]).toBeGreaterThan(439000);
    expect(bbox[1]).toBeLessThan(4475000);
    expect(bbox[3]).toBeGreaterThan(4473000);
  });
});

describe('computeFitView', () => {
  const pt = (x: number, y: number): GeoFeature => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'Point', coordinates: [x, y] },
  });
  it('centres on the data and pads single points', () => {
    const fit = computeFitView([pt(-3.7, 40.4)], 'EPSG:4326', size)!;
    expect(fit.center[0]).toBeCloseTo(-3.7, 6);
    expect(fit.zoom).toBeGreaterThan(8);
  });
  it('returns null with no geometry', () => {
    expect(computeFitView([], 'EPSG:4326', size)).toBeNull();
  });
});

describe('FeatureSpatialIndex', () => {
  it('keeps features that share an id (dedupes by position, not by id)', () => {
    const f = (x: number): GeoFeature => ({
      type: 'Feature',
      id: 'same',
      properties: {},
      geometry: { type: 'Point', coordinates: [x, 0] },
    });
    const idx = new FeatureSpatialIndex([f(0), f(1), f(2)]);
    expect(
      idx
        .search([-1, -1, 3, 1])
        .map((i) => i.index)
        .sort(),
    ).toEqual([0, 1, 2]);
    expect(idx.items()).toHaveLength(3);
  });
});

describe('FeatureSpatialIndex queries far larger than the data', () => {
  const pt = (x: number, y: number): GeoFeature => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'Point', coordinates: [x, y] },
  });
  const idx = new FeatureSpatialIndex([pt(0, 0), pt(1, 1), pt(2, 2)]);

  it('returns everything, in layer order, when the query covers all data', () => {
    expect(idx.search([-1e6, -1e6, 1e6, 1e6]).map((i) => i.index)).toEqual([0, 1, 2]);
  });
  it('returns nothing for a query that misses the data', () => {
    expect(idx.search([100, 100, 1e6, 1e6])).toEqual([]);
  });
  it('still filters when the query partly overlaps the data', () => {
    expect(
      idx
        .search([-1e6, -1e6, 1.5, 1.5])
        .map((i) => i.index)
        .sort(),
    ).toEqual([0, 1]);
  });
  it('is fast for a huge, mostly empty query window', () => {
    const t = performance.now();
    for (let i = 0; i < 50; i++) idx.search([-1e5, -1e5, 1.5, 1e5]);
    expect(performance.now() - t).toBeLessThan(200);
  });
});

describe('RasterTileCache', () => {
  it('evicts the oldest entries beyond its cap', () => {
    const cache = new RasterTileCache(3);
    const g = globalThis as unknown as { Image: unknown };
    const prev = g.Image;
    g.Image = class {
      crossOrigin = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      complete = false;
      naturalWidth = 0;
      set src(_: string) {}
    };
    try {
      for (let i = 0; i < 6; i++) cache.request(`k${i}`, 'u', () => {});
      expect(cache.size).toBe(3);
      expect(cache.has('k0')).toBe(false);
      expect(cache.has('k5')).toBe(true);
    } finally {
      g.Image = prev;
    }
  });
});
