import { beforeEach, describe, expect, it } from 'vitest';
import { detectCrs, toWgs84, utmCandidates } from '../projections/crs';
import { fileService } from '../../services/fileService';
import { useStudioStore } from '../../store/useStudioStore';
import type { GeoFeature, GeoLayer } from '../../types/gis';

const pt = (x: number, y: number): GeoFeature[] => [
  { type: 'Feature', id: 1, properties: {}, geometry: { type: 'Point', coordinates: [x, y] } },
];

describe('UTM zone confirmation (detectCrs)', () => {
  it('asks for confirmation when the CRS is a guessed UTM zone', () => {
    const g = detectCrs(pt(440000, 4474000));
    expect(g).toMatchObject({ crs: 'EPSG:25830', assumed: true, needsConfirmation: true });
  });

  it('also for the Canary Islands guess', () => {
    const g = detectCrs(pt(450000, 3100000));
    expect(g).toMatchObject({ crs: 'EPSG:4083', assumed: true, needsConfirmation: true });
  });

  it('does not ask when the CRS is declared, geographic, Web Mercator or unknown', () => {
    expect(detectCrs(pt(440000, 4474000), 'EPSG:25831').needsConfirmation).toBeUndefined();
    expect(detectCrs(pt(-3.7, 40.4)).needsConfirmation).toBeUndefined();
    expect(detectCrs(pt(-411000, 4929000)).needsConfirmation).toBeUndefined(); // Web Mercator
    expect(detectCrs(pt(50_000_000, 50_000_000)).needsConfirmation).toBeUndefined(); // fallback, not UTM
  });

  it('offers the registered UTM zones (without the duplicate EPSG:3042)', () => {
    const codes = utmCandidates().map((c) => c.code);
    expect(codes).toEqual(expect.arrayContaining(['EPSG:25829', 'EPSG:25830', 'EPSG:25831', 'EPSG:4082', 'EPSG:4083', 'EPSG:32628']));
    expect(codes).not.toContain('EPSG:3042');
    expect(codes).not.toContain('EPSG:3857');
    expect(codes).not.toContain('EPSG:4326');
  });

  it('the same coordinates land ~6° of longitude apart in adjacent zones (what the dialog shows)', () => {
    const p = [440000, 4474000];
    const [lon29] = toWgs84(p, 'EPSG:25829');
    const [lon30] = toWgs84(p, 'EPSG:25830');
    const [lon31] = toWgs84(p, 'EPSG:25831');
    expect(lon30 - lon29).toBeCloseTo(6, 0);
    expect(lon31 - lon30).toBeCloseTo(6, 0);
  });
});

describe('import flags the layer', () => {
  const csv = (text: string) => [new File([text], 'utm.csv', { type: 'text/csv' })];

  it('a CSV with UTM-looking WKT coordinates needs confirmation', async () => {
    const [layer] = await fileService.parseCsvFiles(csv('id;wkt\n1;POINT (440000 4474000)\n2;POINT (441000 4475000)\n'));
    expect(layer.crs).toBe('EPSG:25830');
    expect(layer.crsNeedsConfirmation).toBe(true);
  });

  it('a CSV in degrees does not', async () => {
    const [layer] = await fileService.parseCsvFiles(csv('id;wkt\n1;POINT (-3.7 40.4)\n'));
    expect(layer.crsNeedsConfirmation).toBeUndefined();
  });

  it('a GeoJSON that declares its CRS does not', async () => {
    const gj = JSON.stringify({
      type: 'FeatureCollection',
      crs: { type: 'name', properties: { name: 'EPSG:25831' } },
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [440000, 4474000] } }],
    });
    const [layer] = await fileService.parseGeoJsonFiles([new File([gj], 'a.geojson')]);
    expect(layer.crs).toBe('EPSG:25831');
    expect(layer.crsNeedsConfirmation).toBeUndefined();
  });
});

describe('confirmation flow in the store', () => {
  const layer = (id: string, crs = 'EPSG:25830', needs = true): GeoLayer => ({
    id,
    name: id,
    visible: true,
    locked: false,
    color: '#fff',
    opacity: 1,
    crs,
    features: pt(440000, 4474000),
    geometryType: 'Point',
    createdAt: new Date().toISOString(),
    crsNeedsConfirmation: needs || undefined,
  });

  beforeEach(() => useStudioStore.setState({ crsPromptQueue: [], activeModal: null, layers: [] }));

  it('opens the dialog for flagged layers and never stores the transient flag', () => {
    useStudioStore.getState().importLayers([layer('a'), layer('b', 'EPSG:4326', false)]);
    const s = useStudioStore.getState();
    expect(s.activeModal).toBe('crs-select');
    expect(s.crsPromptQueue).toEqual(['a']);
    expect(s.layers.every((l) => !('crsNeedsConfirmation' in l))).toBe(true);
  });

  it('does not open anything when no layer needs confirmation', () => {
    useStudioStore.getState().importLayers([layer('a', 'EPSG:4326', false)]);
    expect(useStudioStore.getState().activeModal).toBeNull();
    expect(useStudioStore.getState().crsPromptQueue).toEqual([]);
  });

  it('applying a zone changes the label only, logs it, and closes the dialog', () => {
    useStudioStore.getState().importLayers([layer('a')]);
    useStudioStore.getState().resolveCrsPrompt('a', 'EPSG:25829');
    const s = useStudioStore.getState();
    const l = s.layers.find((x) => x.id === 'a')!;
    expect(l.crs).toBe('EPSG:25829');
    expect(l.features[0].geometry?.coordinates).toEqual([440000, 4474000]); // untouched
    expect(s.activeModal).toBeNull();
    expect(s.crsPromptQueue).toEqual([]);
    expect(s.operationsLog.some((e) => e.title.includes('CRS confirmado'))).toBe(true);
  });

  it('keeping the guess leaves the CRS alone', () => {
    useStudioStore.getState().importLayers([layer('a')]);
    useStudioStore.getState().resolveCrsPrompt('a', null);
    expect(useStudioStore.getState().layers.find((x) => x.id === 'a')!.crs).toBe('EPSG:25830');
    expect(useStudioStore.getState().activeModal).toBeNull();
  });

  it('walks through several layers one after another', () => {
    useStudioStore.getState().importLayers([layer('a'), layer('b')]);
    expect(useStudioStore.getState().crsPromptQueue).toEqual(['a', 'b']);
    useStudioStore.getState().resolveCrsPrompt('a', 'EPSG:25831');
    expect(useStudioStore.getState().activeModal).toBe('crs-select');
    expect(useStudioStore.getState().crsPromptQueue).toEqual(['b']);
    useStudioStore.getState().resolveCrsPrompt('b', null);
    expect(useStudioStore.getState().activeModal).toBeNull();
  });
});
