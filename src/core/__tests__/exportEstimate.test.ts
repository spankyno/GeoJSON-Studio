import { describe, expect, it } from 'vitest';
import { EXACT_ESTIMATE_MAX, SAMPLE_SIZE, estimateExportBytes, evenlySpaced, utf8Bytes } from '../export/sizeEstimate';
import {
  EXPORT_TILE_BUDGET,
  MAX_EXPORT_PIXELS,
  defaultExportScale,
  exportPixelSize,
  scaleAllowed,
  tileZoomOffset,
} from '../../components/map/exportScale';
import { fileService } from '../../services/fileService';
import type { ExportFormat, GeoFeature } from '../../types/gis';

const make = (n: number): GeoFeature[] =>
  Array.from({ length: n }, (_, i) => {
    const cx = -3.7 + (i % 300) * 0.0005;
    const cy = 40.4 + Math.floor(i / 300) * 0.0005;
    return {
      type: 'Feature' as const,
      id: i,
      properties: { name: `parcela ${i}`, v: i, tipo: i % 3 === 0 ? 'a' : 'bb' },
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [cx, cy],
            [cx + 0.0004, cy],
            [cx + 0.0004, cy + 0.0004],
            [cx, cy + 0.0004],
            [cx, cy],
          ],
        ],
      },
    };
  });

const generator = (format: ExportFormat) => (fs: GeoFeature[]) =>
  fileService.generateExportContent(fs, {
    format,
    scope: 'active',
    crs: 'EPSG:4326',
    sourceCrs: 'EPSG:4326',
    precision: 6,
    selectedProperties: ['name', 'v', 'tipo'],
    fileName: 'x',
    minify: false,
  }).content;

describe('utf8Bytes / evenlySpaced', () => {
  it('counts bytes, not characters', () => {
    expect(utf8Bytes('abc')).toBe(3);
    expect(utf8Bytes('ñ')).toBe(2);
    expect(utf8Bytes('€')).toBe(3);
    expect(utf8Bytes('😀')).toBe(4);
  });
  it('picks evenly spaced items, in order, first and last included', () => {
    expect(evenlySpaced([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 4)).toEqual([0, 3, 6, 9]);
    expect(evenlySpaced([1, 2, 3], 10)).toEqual([1, 2, 3]);
    expect(evenlySpaced([1, 2, 3], 0)).toEqual([]);
    expect(evenlySpaced([1, 2, 3], 1)).toEqual([1]);
  });
});

describe('export size estimate', () => {
  it('is exact up to EXACT_ESTIMATE_MAX features', () => {
    const f = make(500);
    const gen = generator('geojson');
    const est = estimateExportBytes(f.length, (k) => evenlySpaced(f, k), gen);
    expect(est.exact).toBe(true);
    expect(est.bytes).toBe(utf8Bytes(gen(f)));
  });

  for (const format of ['geojson', 'csv', 'svg'] as const) {
    it(`${format}: the sample estimate is within 5 % of the real file (20 000 features)`, () => {
      const f = make(20_000);
      const gen = generator(format);
      const est = estimateExportBytes(f.length, (k) => evenlySpaced(f, k), gen);
      const real = utf8Bytes(gen(f));
      expect(est.exact).toBe(false);
      expect(Math.abs(est.bytes - real) / real).toBeLessThan(0.05);
    });
  }

  it('topojson (shared arcs make it irregular): right order of magnitude', () => {
    const f = make(5000);
    const gen = generator('topojson');
    const est = estimateExportBytes(f.length, (k) => evenlySpaced(f, k), gen);
    const real = utf8Bytes(gen(f));
    expect(est.bytes).toBeGreaterThan(real * 0.4);
    expect(est.bytes).toBeLessThan(real * 2.5);
  });

  it('does not generate the whole file: 100 000 features are estimated from a sample', () => {
    const f = make(100_000);
    let generatedFeatures = 0;
    const gen = generator('geojson');
    const t0 = performance.now();
    const est = estimateExportBytes(
      f.length,
      (k) => evenlySpaced(f, k),
      (fs) => {
        generatedFeatures += fs.length;
        return gen(fs);
      },
    );
    expect(generatedFeatures).toBe(SAMPLE_SIZE);
    expect(performance.now() - t0).toBeLessThan(250);
    expect(est.bytes).toBeGreaterThan(10_000_000);
  });

  it('a format that cannot write an empty file still gets an estimate', () => {
    const f = make(EXACT_ESTIMATE_MAX + 500);
    const gen = (fs: GeoFeature[]) => {
      if (fs.length === 0) throw new Error('empty');
      return generator('geojson')(fs);
    };
    expect(estimateExportBytes(f.length, (k) => evenlySpaced(f, k), gen).bytes).toBeGreaterThan(0);
  });

  it('zero features', () => {
    expect(estimateExportBytes(0, () => [], generator('geojson')).bytes).toBeGreaterThan(0); // the empty file itself
  });
});

describe('image export resolution', () => {
  const screen = { width: 1200, height: 800 };

  it('output size is the screen size times the scale', () => {
    expect(exportPixelSize(screen, 1)).toEqual({ width: 1200, height: 800 });
    expect(exportPixelSize(screen, 3)).toEqual({ width: 3600, height: 2400 });
  });

  it('scales over the memory limit are not allowed', () => {
    expect(scaleAllowed(screen, 3)).toBe(true); // 8.6 Mpx
    const big = { width: 2000, height: 1200 };
    expect(scaleAllowed(big, 2)).toBe(true); // 9.6 Mpx
    expect(scaleAllowed(big, 3)).toBe(false); // 21.6 Mpx > 16.7
    expect(exportPixelSize(big, 3).width * exportPixelSize(big, 3).height).toBeGreaterThan(MAX_EXPORT_PIXELS);
    expect(scaleAllowed({ width: 9000, height: 100 }, 1)).toBe(false); // one side too long
  });

  it('the default follows the screen density, never an impossible scale', () => {
    expect(defaultExportScale(1, screen)).toBe(1);
    expect(defaultExportScale(2, screen)).toBe(2);
    expect(defaultExportScale(1.25, screen)).toBe(1);
    expect(defaultExportScale(2, { width: 5000, height: 4000 })).toBe(1);
  });

  it('tile zoom offset: sharp tiles (log2 scale) while they fit the budget, fewer when they do not', () => {
    const c: [number, number] = [-3.7, 40.4];
    expect(tileZoomOffset(12, c, screen, 1)).toBe(0);
    expect(tileZoomOffset(12, c, { width: 600, height: 400 }, 2)).toBe(1);
    const e3 = tileZoomOffset(12, c, { width: 600, height: 400 }, 3);
    expect(e3).toBeGreaterThan(0);
    expect(e3).toBeLessThanOrEqual(Math.log2(3));
    // a big view at 3x would need far more than the budget: it falls back to coarser tiles
    const eBig = tileZoomOffset(12, c, { width: 1800, height: 1100 }, 3);
    expect(eBig).toBeLessThan(Math.log2(3));
    expect(EXPORT_TILE_BUDGET).toBe(120);
  });
});
