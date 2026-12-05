import { describe, expect, it } from 'vitest';
import { topology } from 'topojson-server';
import { fromWgs84 } from '../projections/crs';
import { GeoFeature } from '../../types/gis';
import {
  featuresFromTopoJSON,
  fileService,
  parseWkt,
  toWkt,
} from '../../services/fileService';

const square = (x: number, y: number, size = 1): number[][] => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
  [x, y],
];

const baseExport = {
  scope: 'active' as const,
  precision: 6,
  selectedProperties: [] as string[],
  fileName: 'test',
  minify: true,
};

describe('WKT', () => {
  it('parses polygons with holes and round-trips them', () => {
    const wkt = 'POLYGON ((0 0, 10 0, 10 10, 0 10, 0 0), (2 2, 4 2, 4 4, 2 4, 2 2))';
    const geom = parseWkt(wkt)!;
    expect(geom.type).toBe('Polygon');
    expect((geom.coordinates as number[][][]).length).toBe(2);
    expect(toWkt(geom)).toBe(wkt);
  });

  it('parses MULTIPOLYGON (was silently dropped before)', () => {
    const wkt = 'MULTIPOLYGON (((0 0, 1 0, 1 1, 0 0)), ((5 5, 6 5, 6 6, 5 5)))';
    const geom = parseWkt(wkt)!;
    expect(geom.type).toBe('MultiPolygon');
    expect((geom.coordinates as number[][][][]).length).toBe(2);
    expect(toWkt(geom)).toBe(wkt);
  });

  it('accepts both MULTIPOINT syntaxes, Z values, SRID prefix and EMPTY', () => {
    expect(parseWkt('MULTIPOINT ((1 2), (3 4))')!.coordinates).toEqual([[1, 2], [3, 4]]);
    expect(parseWkt('MULTIPOINT (1 2, 3 4)')!.coordinates).toEqual([[1, 2], [3, 4]]);
    expect(parseWkt('POINT Z (1 2 3)')!.coordinates).toEqual([1, 2, 3]);
    expect(parseWkt('SRID=4326;POINT (1 2)')!.coordinates).toEqual([1, 2]);
    expect(parseWkt('POLYGON EMPTY')!.type).toBe('Polygon');
  });

  it('returns null for invalid WKT', () => {
    expect(parseWkt('POINT (a b)')).toBeNull();
    expect(parseWkt('NOT WKT')).toBeNull();
    expect(parseWkt('POLYGON ((0 0, 1 1')).toBeNull();
  });
});

describe('TopoJSON import', () => {
  // Two adjacent squares share an edge, so one of them uses a reversed (negative) arc.
  const features: GeoFeature[] = [
    { type: 'Feature', id: 'a', properties: { n: 1 }, geometry: { type: 'Polygon', coordinates: [square(0, 0)] } },
    { type: 'Feature', id: 'b', properties: { n: 2 }, geometry: { type: 'Polygon', coordinates: [square(1, 0)] } },
  ];

  it('decodes quantized topologies (transform + delta-encoded arcs)', () => {
    const topo = topology({ layer: { type: 'FeatureCollection', features } } as never, 1e6);
    expect((topo as { transform?: unknown }).transform).toBeDefined();
    const out = featuresFromTopoJSON(topo as unknown as Record<string, unknown>);
    expect(out).toHaveLength(2);
    const ring = (out[1].geometry!.coordinates as number[][][])[0];
    for (const [i, p] of ring.entries()) {
      expect(p[0]).toBeCloseTo(square(1, 0)[i][0], 4);
      expect(p[1]).toBeCloseTo(square(1, 0)[i][1], 4);
    }
    expect(out[0].properties).toEqual({ n: 1 });
  });

  it('round-trips through the exporter', () => {
    const { content } = fileService.generateExportContent(features, {
      ...baseExport,
      format: 'topojson',
      crs: 'EPSG:4326',
    });
    const topo = JSON.parse(content);
    expect(topo.type).toBe('Topology');
    expect(topo.bbox).toEqual([0, 0, 2, 1]);
    const out = featuresFromTopoJSON(topo);
    expect(out.map((f) => f.id)).toEqual(['a', 'b']);
    expect((out[0].geometry!.coordinates as number[][][])[0]).toHaveLength(5);
  });
});

describe('export CRS', () => {
  it('uses the layer CRS as source (UTM data was treated as lon/lat before)', () => {
    const [x, y] = fromWgs84(-3.7038, 40.4168, 'EPSG:25830');
    const f: GeoFeature[] = [
      { type: 'Feature', id: 1, properties: {}, geometry: { type: 'Point', coordinates: [x, y] } },
    ];
    const { content } = fileService.generateExportContent(f, {
      ...baseExport,
      format: 'geojson',
      crs: 'EPSG:4326',
      sourceCrs: 'EPSG:25830',
      precision: 4,
    });
    const [lon, lat] = JSON.parse(content).features[0].geometry.coordinates;
    expect(lon).toBeCloseTo(-3.7038, 3);
    expect(lat).toBeCloseTo(40.4168, 3);
  });
});

describe('CSV import', () => {
  const csv = (text: string, name = 'data.csv') => [new File([text], name, { type: 'text/csv' })];

  it('handles quoted newlines, semicolons and leading zeros', async () => {
    const text = 'id;zip;nota;lon;lat\n1;00123;"línea 1\nlínea 2";-3,70;40,41\n2;28001;ok;-3,71;40,42\n';
    const [layer] = await fileService.parseCsvFiles(csv(text));
    expect(layer.features).toHaveLength(2);
    expect(layer.features[0].properties.zip).toBe('00123');
    expect(layer.features[0].properties.nota).toBe('línea 1\nlínea 2');
    expect(layer.features[0].geometry?.coordinates).toEqual([-3.7, 40.41]);
  });

  it('re-imports its own CSV export, including multi-part geometries', async () => {
    const mp: GeoFeature = {
      type: 'Feature',
      id: 1,
      properties: { name: 'multi' },
      geometry: { type: 'MultiPolygon', coordinates: [[square(0, 0)], [square(5, 5)]] },
    };
    const { content } = fileService.generateExportContent([mp], {
      ...baseExport,
      format: 'csv',
      crs: 'EPSG:4326',
    });
    const [layer] = await fileService.parseCsvFiles(csv(content));
    expect(layer.features[0].geometry?.type).toBe('MultiPolygon');
    expect(layer.features[0].geometry?.coordinates).toEqual(mp.geometry!.coordinates);
  });
});

describe('local persistence', () => {
  it('does not throw when localStorage is unavailable or full', () => {
    expect(
      fileService.saveProjectLocally({ projectName: 'x', crs: 'EPSG:4326', savedAt: '', layers: [] })
    ).toBe(false);
  });
});
