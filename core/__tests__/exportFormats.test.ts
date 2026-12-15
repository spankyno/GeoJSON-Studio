import { describe, expect, it } from 'vitest';
import { DOMParser } from '@xmldom/xmldom';
import { fileService } from '../../services/fileService';
import { featuresToKml } from '../export/kml';
import { featuresToGpx } from '../export/gpx';
import { crsExportNotice, exportCrsFor } from '../export/formatRules';
import { rewindGeometry, wgs84Issues } from '../export/rfc7946';
import { featuresFromXml, sanitizeProperties, type XmlParser } from '../import/kmlGpx';
import type { ExportOptions, GeoFeature } from '../../types/gis';

const opts = (o: Partial<ExportOptions>): ExportOptions => ({
  format: 'geojson',
  scope: 'active',
  crs: 'EPSG:4326',
  sourceCrs: 'EPSG:4326',
  precision: 6,
  selectedProperties: [],
  fileName: 'capa',
  minify: false,
  ...o,
});
const pt = (x: number, y: number, props: Record<string, unknown> = {}): GeoFeature => ({
  type: 'Feature',
  id: 1,
  properties: props as GeoFeature['properties'],
  geometry: { type: 'Point', coordinates: [x, y] },
});
const clockwise = [
  [0, 0],
  [0, 1],
  [1, 1],
  [1, 0],
  [0, 0],
];
const parse: XmlParser = (t) =>
  new DOMParser({
    onError: (_l: string, m: string) => {
      throw new Error(m);
    },
  }).parseFromString(t, 'text/xml') as unknown as Document;

describe('3.3 GeoJSON RFC 7946 strict', () => {
  it('is always WGS84 and never writes a crs member, even if another CRS is requested', () => {
    // UTM 30N point near Madrid
    const r = fileService.generateExportContent([pt(440000, 4474000)], opts({ sourceCrs: 'EPSG:25830', crs: 'EPSG:25830' }));
    const fc = JSON.parse(r.content);
    expect(fc.crs).toBeUndefined();
    const [lon, lat] = fc.features[0].geometry.coordinates;
    expect(lon).toBeGreaterThan(-5);
    expect(lon).toBeLessThan(-3);
    expect(lat).toBeGreaterThan(39);
    expect(lat).toBeLessThan(41);
    expect(r.warnings).toEqual([]);
  });

  it('text is identical to JSON.stringify of the collection (pretty and minified, also when empty)', () => {
    const feats = [pt(1, 2, { a: 'x\ny' }), pt(3, 4)];
    for (const minify of [false, true]) {
      const r = fileService.generateExportContent(feats, opts({ minify }));
      const expected = { type: 'FeatureCollection', name: 'capa', features: JSON.parse(r.content).features };
      expect(r.content).toBe(JSON.stringify(expected, null, minify ? undefined : 2));
    }
    const empty = fileService.generateExportContent([], opts({}));
    expect(empty.content).toBe(JSON.stringify({ type: 'FeatureCollection', name: 'capa', features: [] }, null, 2));
  });

  it('winds polygons by the right-hand rule: exterior counter-clockwise, holes clockwise', () => {
    const hole = [
      [0.2, 0.2],
      [0.8, 0.2],
      [0.8, 0.8],
      [0.2, 0.8],
      [0.2, 0.2],
    ]; // counter-clockwise: wrong for a hole
    const g = rewindGeometry({ type: 'Polygon', coordinates: [clockwise, hole] });
    const [outer, inner] = g!.coordinates as number[][][];
    expect(outer).toEqual([...clockwise].reverse());
    expect(inner).toEqual([...hole].reverse());
    // already correct rings are left untouched (same reference)
    const ok = { type: 'Polygon' as const, coordinates: [[...clockwise].reverse()] };
    expect((rewindGeometry(ok) as typeof ok).coordinates[0]).toBe(ok.coordinates[0]);
  });

  it('exported polygons come out counter-clockwise', () => {
    const f: GeoFeature = { type: 'Feature', id: 1, properties: {}, geometry: { type: 'Polygon', coordinates: [clockwise] } };
    const out = JSON.parse(fileService.generateExportContent([f], opts({})).content);
    expect(out.features[0].geometry.coordinates[0]).toEqual([...clockwise].reverse());
  });

  it('warns about coordinates outside the WGS84 range (wrong layer CRS) and about NaN', () => {
    expect(wgs84Issues([pt(500000, 4400000), pt(0, 0)]).outOfRange).toBe(1);
    expect(wgs84Issues([pt(NaN, 0)]).nonFinite).toBe(1);
    const r = fileService.generateExportContent([pt(500000, 4400000)], opts({}));
    expect(r.warnings.join(' ')).toMatch(/fuera del rango WGS84/);
  });

  it('warns when the layer CRS is unknown (coordinates cannot be reprojected)', () => {
    const r = fileService.generateExportContent([pt(1, 2)], opts({ sourceCrs: 'EPSG:99999' }));
    expect(r.warnings.join(' ')).toMatch(/no es conocido/);
  });

  it('TopoJSON still honours the chosen CRS', () => {
    expect(exportCrsFor('topojson', 'EPSG:4326', 'EPSG:25830')).toBe('EPSG:25830');
    expect(exportCrsFor('geojson', 'EPSG:25830', 'EPSG:25830')).toBe('EPSG:4326');
    expect(exportCrsFor('csv', 'EPSG:25830', 'EPSG:4326')).toBe('EPSG:25830');
  });

  it('crsExportNotice names the layers that will be reprojected, only for WGS84-only formats', () => {
    const src = [
      { name: 'Parcelas', crs: 'EPSG:25830' },
      { name: 'Calles', crs: 'EPSG:4326' },
    ];
    expect(crsExportNotice('geojson', src)).toMatch(/RFC 7946.*«Parcelas» \(EPSG:25830\)/);
    expect(crsExportNotice('kml', src)).toMatch(/KML/);
    expect(crsExportNotice('geojson', [src[1]])).toBeNull();
    expect(crsExportNotice('topojson', src)).toBeNull();
    expect(crsExportNotice('csv', src)).toBeNull();
    expect(crsExportNotice('geojson', [{ name: 'X', crs: 'EPSG:99999' }])).toMatch(/NO se pueden reproyectar/);
  });
});

describe('3.2 KML export', () => {
  const feats: GeoFeature[] = [
    pt(-3.7, 40.4, { name: 'A & <B>', description: 'desc', pop: 150, nulo: null, ctrl: 'a\u0001b' }),
    {
      type: 'Feature',
      id: 2,
      properties: { name: 'P' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
          [
            [0.2, 0.1],
            [0.5, 0.1],
            [0.5, 0.4],
            [0.2, 0.1],
          ],
        ],
      },
    },
    { type: 'Feature', id: 3, properties: {}, geometry: null },
  ];

  it('is well-formed XML with escaped text and no forbidden control characters', () => {
    const { content, withoutGeometry } = featuresToKml(feats, 'Mi capa');
    const doc = parse(content);
    expect(doc.documentElement.nodeName).toBe('kml');
    expect(content).toContain('<name>A &amp; &lt;B&gt;</name>');
    expect(content).not.toContain('\u0001');
    expect(content).not.toContain('nulo'); // null properties are not written
    expect(content).toContain('<innerBoundaryIs>');
    expect(withoutGeometry).toBe(1);
  });

  it('round-trips through the importer (geometry exact, attributes as text)', async () => {
    const { content } = featuresToKml(feats, 'Mi capa');
    const { features } = await featuresFromXml(content, 'kml', 'x.kml', parse);
    expect(features).toHaveLength(3);
    expect(features[0].geometry).toEqual({ type: 'Point', coordinates: [-3.7, 40.4] });
    expect(features[0].properties).toMatchObject({ name: 'A & <B>', description: 'desc', pop: '150' });
    expect(features[1].geometry).toEqual(feats[1].geometry);
    expect(features[2].geometry).toBeNull();
  });

  it('keeps altitude and writes MultiGeometry for multi types', () => {
    const f: GeoFeature = {
      type: 'Feature',
      id: 1,
      properties: {},
      geometry: {
        type: 'MultiPoint',
        coordinates: [
          [1, 2, 30],
          [3, 4],
        ],
      },
    };
    const { content } = featuresToKml([f], 'x');
    expect(content).toContain(
      '<MultiGeometry><Point><coordinates>1,2,30</coordinates></Point><Point><coordinates>3,4</coordinates></Point></MultiGeometry>',
    );
  });

  it('through generateExportContent: WGS84 forced, mime type and extension', () => {
    const r = fileService.generateExportContent(
      [pt(440000, 4474000, { name: 'M' })],
      opts({ format: 'kml', sourceCrs: 'EPSG:25830', crs: 'EPSG:25830' }),
    );
    expect(r.ext).toBe('kml');
    expect(r.mimeType).toBe('application/vnd.google-earth.kml+xml');
    const m = /<coordinates>(-?[\d.]+),(-?[\d.]+)<\/coordinates>/.exec(r.content)!;
    expect(Number(m[1])).toBeGreaterThan(-5);
    expect(Number(m[2])).toBeGreaterThan(39);
  });
});

describe('3.2 GPX export', () => {
  const line = (props: Record<string, unknown>): GeoFeature => ({
    type: 'Feature',
    id: 2,
    properties: props as GeoFeature['properties'],
    geometry: {
      type: 'LineString',
      coordinates: [
        [-3, 40, 1],
        [-3.1, 40.1, 2],
      ],
    },
  });

  it('writes waypoints, routes and tracks in GPX 1.1 order, with elevation and valid time only', () => {
    const wpt = { ...pt(-3, 40, { name: 'W', time: '2020-01-01T00:00:00Z', desc: 'd' }) };
    wpt.geometry = { type: 'Point', coordinates: [-3, 40, 10] };
    const r = featuresToGpx([line({ name: 'T' }), line({ name: 'R', _gpxType: 'rte' }), wpt, pt(1, 1, { time: 'no-fecha' })], 'doc');
    expect(r.waypoints).toBe(2);
    expect(r.routes).toBe(1);
    expect(r.tracks).toBe(1);
    parse(r.content);
    expect(r.content.indexOf('<wpt')).toBeLessThan(r.content.indexOf('<rte'));
    expect(r.content.indexOf('<rte')).toBeLessThan(r.content.indexOf('<trk'));
    expect(r.content).toContain('<wpt lat="40" lon="-3"><ele>10</ele><time>2020-01-01T00:00:00.000Z</time><name>W</name>');
    expect(r.content).not.toContain('no-fecha');
    expect(r.content).toContain('<trkpt lat="40" lon="-3"><ele>1</ele></trkpt>');
  });

  it('polygons are skipped and reported, never silently written', () => {
    const poly: GeoFeature = {
      type: 'Feature',
      id: 1,
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
    };
    const r = fileService.generateExportContent([poly, pt(1, 2)], opts({ format: 'gpx' }));
    expect(r.ext).toBe('gpx');
    expect(r.warnings.join(' ')).toMatch(/1 registro\(s\) poligonal/);
    expect(r.content).not.toContain('<trk>');
  });

  it('round-trips points and lines through the importer', async () => {
    const r = featuresToGpx([line({ name: 'T' }), pt(-3, 40, { name: 'W' })], 'doc');
    const { features } = await featuresFromXml(r.content, 'gpx', 'x.gpx', parse);
    const track = features.find((f) => f.properties?.name === 'T')!;
    expect(track.geometry).toEqual({
      type: 'LineString',
      coordinates: [
        [-3, 40, 1],
        [-3.1, 40.1, 2],
      ],
    });
    expect(features.find((f) => f.properties?.name === 'W')!.geometry).toEqual({ type: 'Point', coordinates: [-3, 40] });
  });
});

describe('3.2 KML / GPX import', () => {
  const KML = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
    <Placemark><name>P</name><TimeSpan><begin>2020-01-01</begin><end>2020-02-01</end></TimeSpan>
    <ExtendedData><Data name="pop"><value>150</value></Data></ExtendedData><Point><coordinates>-3.7,40.4,650</coordinates></Point></Placemark>
    <Placemark><name>Vacío</name></Placemark></Document></kml>`;
  const GPX = `<?xml version="1.0"?><gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>T</name><trkseg>
    <trkpt lat="40" lon="-3"><time>2020-01-01T00:00:00Z</time></trkpt><trkpt lat="40.1" lon="-3.1"><time>2020-01-01T00:01:00Z</time></trkpt></trkseg></trk></gpx>`;

  it('KML: geometry, flattened attributes and a warning for placemarks without shape', async () => {
    const { features, warnings } = await featuresFromXml(KML, 'kml', 'a.kml', parse);
    expect(features[0].geometry).toEqual({ type: 'Point', coordinates: [-3.7, 40.4, 650] });
    expect(features[0].properties).toMatchObject({ name: 'P', pop: '150', timespan_begin: '2020-01-01', timespan_end: '2020-02-01' });
    expect(features[1].geometry).toBeNull();
    expect(warnings.join(' ')).toMatch(/sin geometría/);
  });

  it('GPX: drops per-vertex times (with a warning) so the table only holds scalars', async () => {
    const { features, warnings } = await featuresFromXml(GPX, 'gpx', 'a.gpx', parse);
    expect(features[0].geometry?.type).toBe('LineString');
    expect(Object.values(features[0].properties ?? {}).every((v) => v === null || typeof v !== 'object')).toBe(true);
    expect(warnings.join(' ')).toMatch(/coordinateProperties/);
  });

  it('rejects invalid XML and a file of the wrong kind with a clear message', async () => {
    await expect(featuresFromXml('<kml><Document>', 'kml', 'rota.kml', parse)).rejects.toThrow(/rota\.kml.*no es XML válido/);
    await expect(featuresFromXml(GPX, 'kml', 'ruta.kml', parse)).rejects.toThrow(/no es un KML/);
  });

  it('sanitizeProperties stringifies unknown nested values', () => {
    const d = { coordinateProperties: 0 };
    expect(sanitizeProperties({ a: 1, b: { x: 1 }, c: null }, d)).toEqual({ a: 1, b: '{"x":1}', c: null });
  });

  it('parseImportFiles routes by extension, gives KML layers WGS84 and refuses KMZ explicitly', async () => {
    const file = (n: string, t: string) => new File([t], n);
    const layers = await fileService.parseImportFiles([file('a.kml', KML), file('b.gpx', GPX)], 0, parse);
    expect(layers.map((l) => l.name)).toEqual(['a', 'b']);
    expect(layers.every((l) => l.crs === 'EPSG:4326')).toBe(true);
    expect(layers[0].importWarnings?.length).toBeGreaterThan(0);
    await expect(fileService.parseImportFiles([file('z.kmz', 'x')])).rejects.toThrow(/KMZ/);
  });
});
