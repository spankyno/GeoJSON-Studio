import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStudioStore } from '../../store/useStudioStore';
import {
  MAX_HISTORY_ENTRIES,
  makeFullSnapshot,
  makeLayerFeaturesSnapshot,
  retainedSlots,
  trimHistory,
  type HistorySnapshot,
} from '../history/snapshot';
import { dataOperationsService } from '../../services/dataOperationsService';
import { geospatialService } from '../../services/geospatialService';
import { bufferFeatures, dissolveFeatures } from '../../services/geometryOpsService';
import type { GeoFeature, GeoLayer } from '../../types/gis';

const store = () => useStudioStore.getState();

function mkLayer(id: string, n = 5, over: Partial<GeoLayer> = {}): GeoLayer {
  return {
    id,
    name: `Capa ${id}`,
    visible: true,
    locked: false,
    color: '#ff0000',
    opacity: 0.7,
    crs: 'EPSG:25830',
    features: Array.from({ length: n }, (_, i) => ({
      type: 'Feature' as const,
      id: `f${i}`,
      properties: { name: `n${i}`, v: i },
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [500000 + i * 100, 4400000],
            [500000 + i * 100 + 50, 4400000],
            [500000 + i * 100 + 50, 4400050],
            [500000 + i * 100, 4400000],
          ],
        ],
      },
    })),
    geometryType: 'Polygon',
    createdAt: '2026-12-01T00:00:00.000Z',
    ...over,
  };
}

function reset(layers: GeoLayer[]) {
  useStudioStore.setState({
    layers,
    activeLayerId: layers[0]?.id ?? null,
    past: [],
    future: [],
    changelog: [],
    toasts: [],
    selectedFeatureIds: [],
    filteredFeatureIds: null,
    isDirty: false,
    hydrated: true,
  });
}

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

const layerOf = (id: string) => store().layers.find((l) => l.id === id)!;

describe('undo / redo of data changes', () => {
  beforeEach(() => reset([mkLayer('a'), mkLayer('b')]));

  it('undoes and redoes an attribute edit, several levels deep', () => {
    store().updateFeatureProperty('f1', 'name', 'uno');
    store().updateFeatureProperty('f1', 'name', 'dos');
    store().updateFeatureProperty('f2', 'name', 'tres');
    expect(layerOf('a').features[1].properties?.name).toBe('dos');
    store().undo();
    expect(layerOf('a').features[2].properties?.name).toBe('n2');
    store().undo();
    expect(layerOf('a').features[1].properties?.name).toBe('uno');
    store().undo();
    expect(layerOf('a').features[1].properties?.name).toBe('n1');
    expect(store().past).toHaveLength(0);
    store().redo();
    store().redo();
    store().redo();
    expect(layerOf('a').features[1].properties?.name).toBe('dos');
    expect(layerOf('a').features[2].properties?.name).toBe('tres');
  });

  it('a new change after an undo clears the redo stack', () => {
    store().updateFeatureProperty('f0', 'name', 'x');
    store().undo();
    expect(store().future).toHaveLength(1);
    store().updateFeatureProperty('f0', 'name', 'y');
    expect(store().future).toHaveLength(0);
  });

  it('undoing a feature edit does not touch other layers or unrelated layer settings', () => {
    store().updateFeatureProperty('f0', 'name', 'cambio');
    store().toggleLayerVisibility('a'); // not part of the history
    store().toggleLayerLock('b');
    store().undo();
    expect(layerOf('a').features[0].properties?.name).toBe('n0');
    expect(layerOf('a').visible).toBe(false); // stays as the user left it
    expect(layerOf('b').locked).toBe(true);
  });

  it('works when the user switched the active layer in between', () => {
    store().updateFeatureProperty('f0', 'name', 'cambio'); // layer a
    store().setActiveLayer('b');
    store().undo();
    expect(layerOf('a').features[0].properties?.name).toBe('n0');
    store().redo();
    expect(layerOf('a').features[0].properties?.name).toBe('cambio');
  });

  it('undoing after the layer was deleted does nothing harmful', () => {
    store().updateFeatureProperty('f0', 'name', 'cambio'); // snapshot of layer a
    useStudioStore.setState({ layers: store().layers.filter((l) => l.id !== 'a'), activeLayerId: 'b' });
    expect(() => store().undo()).not.toThrow();
    expect(store().layers.map((l) => l.id)).toEqual(['b']);
  });

  it('adding, duplicating and deleting layers are undoable (full snapshots)', () => {
    store().duplicateLayer('a');
    expect(store().layers).toHaveLength(3);
    store().undo();
    expect(store().layers.map((l) => l.id)).toEqual(['a', 'b']);
    store().redo();
    expect(store().layers).toHaveLength(3);
  });
});

describe('layer properties are undoable now', () => {
  beforeEach(() => reset([mkLayer('a'), mkLayer('b')]));
  afterEach(() => vi.useRealTimers());

  it('renaming (it used not to be reverted)', () => {
    store().renameLayer('a', 'Nuevo nombre');
    expect(layerOf('a').name).toBe('Nuevo nombre');
    store().undo();
    expect(layerOf('a').name).toBe('Capa a');
    store().redo();
    expect(layerOf('a').name).toBe('Nuevo nombre');
  });

  it('colour, opacity and symbology (style changes were never in the history)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));
    store().setLayerColor('a', '#00ff00');
    vi.advanceTimersByTime(2000);
    store().setLayerOpacity('a', 0.2);
    vi.advanceTimersByTime(2000);
    const style = { mode: 'single' } as unknown as GeoLayer['style'];
    store().setLayerStyle('a', style);
    expect(layerOf('a')).toMatchObject({ color: '#00ff00', opacity: 0.2, style });
    store().undo();
    expect(layerOf('a').style).toBeUndefined();
    expect(layerOf('a').opacity).toBe(0.2);
    store().undo();
    expect(layerOf('a').opacity).toBe(0.7);
    expect(layerOf('a').color).toBe('#00ff00');
    store().undo();
    expect(layerOf('a').color).toBe('#ff0000');
    store().redo();
    store().redo();
    store().redo();
    expect(layerOf('a')).toMatchObject({ color: '#00ff00', opacity: 0.2, style });
  });

  it('a burst of the same change (slider drag) is a single undo step', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));
    for (let i = 1; i <= 30; i++) {
      store().setLayerOpacity('a', 0.7 - i * 0.01);
      vi.advanceTimersByTime(20); // 30 changes in 600 ms
    }
    expect(store().past).toHaveLength(1);
    expect(store().changelog.filter((c) => c.action === 'Cambiar opacidad')).toHaveLength(1);
    store().undo();
    expect(layerOf('a').opacity).toBe(0.7); // back to the value before the whole drag
  });

  it('a pause longer than the window starts a new step; another layer or property does not merge', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));
    store().setLayerOpacity('a', 0.5);
    vi.advanceTimersByTime(1500);
    store().setLayerOpacity('a', 0.4);
    expect(store().past).toHaveLength(2);
    store().setLayerOpacity('b', 0.4); // other layer
    store().setLayerColor('a', '#123456'); // other property
    expect(store().past).toHaveLength(4);
  });

  it('setting the same value again records nothing', () => {
    store().setLayerColor('a', '#ff0000');
    store().setLayerOpacity('a', 0.7);
    store().renameLayer('a', 'Capa a');
    expect(store().past).toHaveLength(0);
    expect(store().isDirty).toBe(false);
  });

  it('undoing a style change leaves earlier data edits alone, and vice versa', () => {
    store().updateFeatureProperty('f0', 'name', 'editado');
    store().setLayerColor('a', '#00ff00');
    store().undo(); // only the colour
    expect(layerOf('a').color).toBe('#ff0000');
    expect(layerOf('a').features[0].properties?.name).toBe('editado');
    store().setLayerColor('a', '#0000ff');
    store().undo();
    store().undo(); // the edit
    expect(layerOf('a').features[0].properties?.name).toBe('n0');
    expect(layerOf('a').color).toBe('#ff0000');
  });

  it('"Definir CRS" is undoable', () => {
    store().updateLayerCrs('a', 'EPSG:25829');
    store().undo();
    expect(layerOf('a').crs).toBe('EPSG:25830');
  });

  it('undoing a reprojection restores the coordinates AND the CRS together (one step)', () => {
    const before = layerOf('a').features;
    const moved = before.map((f) => ({
      ...f,
      geometry: {
        ...f.geometry!,
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
    }));
    store().replaceActiveLayerFeatures(moved, 'Reproyectar', 'x');
    store().updateLayerCrs('a', 'EPSG:4326', { recordHistory: false });
    expect(store().past).toHaveLength(1); // no extra step for the CRS label
    expect(layerOf('a').crs).toBe('EPSG:4326');
    store().undo();
    expect(layerOf('a').features).toBe(before);
    expect(layerOf('a').crs).toBe('EPSG:25830'); // used to stay "EPSG:4326" with the old coordinates
    store().redo();
    expect(layerOf('a').crs).toBe('EPSG:4326');
    expect(layerOf('a').features).toBe(moved);
  });
});

describe('snapshots are references, not copies', () => {
  it('share every unchanged feature with the current state', () => {
    reset([mkLayer('a', 1000)]);
    store().updateFeatureProperty('f10', 'name', 'x');
    const snap = store().past[0];
    expect(snap.kind).toBe('layer-features');
    const before = (snap as Extract<HistorySnapshot, { kind: 'layer-features' }>).features;
    const now = layerOf('a').features;
    expect(before[10]).not.toBe(now[10]); // the edited one differs
    let shared = 0;
    for (let i = 0; i < before.length; i++) if (before[i] === now[i]) shared++;
    expect(shared).toBe(999); // all the others are the very same objects: nothing was copied
  });

  it('taking a snapshot of a very large layer is instantaneous', () => {
    const layer = mkLayer('big', 200_000);
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) makeLayerFeaturesSnapshot(layer, 'big', 'x');
    expect(performance.now() - t0).toBeLessThan(50);
    const t1 = performance.now();
    for (let i = 0; i < 50; i++) makeFullSnapshot([layer], 'big', 'x');
    expect(performance.now() - t1).toBeLessThan(50);
  });

  it('20 edits on a 50 000-feature layer stay fast (a deep copy per edit would not)', () => {
    reset([mkLayer('a', 50_000)]);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) store().updateFeatureProperty(`f${i}`, 'name', `x${i}`);
    expect(performance.now() - t0).toBeLessThan(2500);
    expect(store().past).toHaveLength(20);
    for (let i = 0; i < 20; i++) store().undo();
    expect(layerOf('a').features[3].properties?.name).toBe('n3');
  });
});

describe('history limits', () => {
  it('keeps at most MAX_HISTORY_ENTRIES steps (the oldest are dropped)', () => {
    reset([mkLayer('a', 3)]);
    for (let i = 0; i < MAX_HISTORY_ENTRIES + 15; i++) store().updateFeatureProperty('f0', 'v', i);
    expect(store().past).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(store().past[MAX_HISTORY_ENTRIES - 1].label).toBe('Editar atributo');
  });

  it('also caps the feature slots the history keeps reachable, never dropping the newest', () => {
    const big = mkLayer('a', 600);
    const snaps = Array.from({ length: 6 }, (_, i) => makeLayerFeaturesSnapshot(big, 'a', `s${i}`));
    expect(retainedSlots(snaps[0])).toBe(600);
    const trimmed = trimHistory(snaps, 50, 1500); // room for 2 of 600
    expect(trimmed.map((s) => s.label)).toEqual(['s4', 's5']);
    expect(trimHistory(snaps, 50, 10).map((s) => s.label)).toEqual(['s5']); // newest always kept
  });

  it('"future" is also bounded', () => {
    reset([mkLayer('a', 3)]);
    for (let i = 0; i < 40; i++) store().updateFeatureProperty('f0', 'v', i);
    for (let i = 0; i < 40; i++) store().undo();
    expect(store().future.length).toBeLessThanOrEqual(50);
    expect(store().future).toHaveLength(40);
  });
});

/**
 * THE CONTRACT that makes snapshots-by-reference safe: nothing mutates the state in place.
 * The whole state is deep-frozen first, so any in-place write throws a TypeError.
 */
describe('nothing mutates layers or features in place (state is deep-frozen)', () => {
  const frozenState = () => {
    reset([mkLayer('a', 8), mkLayer('b', 8)]);
    deepFreeze(store().layers);
  };

  it('the freeze really catches an in-place write (so this suite cannot pass by accident)', () => {
    frozenState();
    const f = store().layers[0].features[0];
    expect(() => {
      (f.properties as Record<string, unknown>).x = 1;
    }).toThrow(TypeError);
    expect(() => {
      (store().layers[0].features as GeoFeature[]).push(f);
    }).toThrow(TypeError);
  });

  it('every store action that changes layers', async () => {
    frozenState();
    const s = store();
    const run: Array<[string, () => void]> = [
      ['updateFeatureProperty', () => s.updateFeatureProperty('f1', 'name', 'x')],
      ['replaceActiveLayerFeatures', () => store().replaceActiveLayerFeatures(layerOf('a').features.slice(0, 5), 'Op', 'resumen')],
      ['setSelectedFeatureIds', () => store().setSelectedFeatureIds(['f0', 'f1'])],
      ['duplicateSelectedFeatures', () => store().duplicateSelectedFeatures()],
      ['setSelectedFeatureIds2', () => store().setSelectedFeatureIds(['f2'])],
      ['deleteSelectedFeatures', () => store().deleteSelectedFeatures()],
      ['deleteFeatureByKey', () => store().deleteFeatureByKey('f3')],
      ['renameLayer', () => store().renameLayer('a', 'Otro')],
      ['setLayerColor', () => store().setLayerColor('a', '#00ff00')],
      ['setLayerOpacity', () => store().setLayerOpacity('a', 0.1)],
      ['setLayerStyle', () => store().setLayerStyle('a', undefined)],
      ['updateLayerCrs', () => store().updateLayerCrs('a', 'EPSG:25829')],
      ['toggleLayerVisibility', () => store().toggleLayerVisibility('a')],
      ['toggleLayerLock', () => store().toggleLayerLock('a')],
      ['moveLayerOrder', () => store().moveLayerOrder('b', 'up')],
      ['duplicateLayer', () => store().duplicateLayer('a')],
      ['addEmptyLayer', () => store().addEmptyLayer('nueva')],
      ['importLayers', () => store().importLayers([mkLayer('c', 3)])],
      [
        'undo x3',
        () => {
          store().undo();
          store().undo();
          store().undo();
        },
      ],
      [
        'redo x2',
        () => {
          store().redo();
          store().redo();
        },
      ],
      ['deleteLayer', () => store().deleteLayer('b')],
    ];
    for (const [name, fn] of run) {
      expect(fn, name).not.toThrow();
      deepFreeze(store().layers); // whatever the action produced must be frozen again before the next one
    }
  });

  it('the data services the tools call (calculator, SQL, filter, truncation)', () => {
    const features = deepFreeze(mkLayer('a', 20).features);
    const sel = new Set(['f1', 'f2']);
    expect(() =>
      dataOperationsService.applyFieldCalculation(
        features,
        { mode: 'create', fieldName: 'doble', expression: 'properties.v * 2', scope: 'all' },
        sel,
      ),
    ).not.toThrow();
    expect(() =>
      dataOperationsService.applyFieldCalculation(
        features,
        { mode: 'update', fieldName: 'v', expression: 'properties.v + 1', scope: 'selected' },
        sel,
      ),
    ).not.toThrow();
    expect(() =>
      dataOperationsService.applyFieldCalculation(features, { mode: 'rename', fieldName: 'name', targetName: 'nombre', scope: 'all' }, sel),
    ).not.toThrow();
    expect(() =>
      dataOperationsService.applyFieldCalculation(features, { mode: 'delete', fieldName: 'name', scope: 'all' }, sel),
    ).not.toThrow();
    expect(() =>
      dataOperationsService.applyFieldCalculation(features, { mode: 'cast', fieldName: 'v', targetType: 'string', scope: 'all' }, sel),
    ).not.toThrow();
    expect(() =>
      dataOperationsService.applyDecimalTruncation(features, { fieldName: 'v', decimals: 1, method: 'round', scope: 'all' }, sel),
    ).not.toThrow();
    expect(() =>
      dataOperationsService.executeSql("UPDATE features SET properties.name = 'z' WHERE properties.v > 3", features),
    ).not.toThrow();
    expect(() => dataOperationsService.executeSql('DELETE FROM features WHERE properties.v > 3', features)).not.toThrow();
    expect(() => dataOperationsService.executeSql('SELECT * FROM features ORDER BY properties.v DESC LIMIT 3', features)).not.toThrow();
    expect(() => dataOperationsService.evaluateFilterExpression(features, 'properties.v > 3')).not.toThrow();
  });

  it('the geometry services the tools call (simplify, clean, buffer, dissolve)', async () => {
    const features = deepFreeze(mkLayer('a', 30).features);
    const cfg = {
      algorithm: 'douglas-peucker' as const,
      tolerance: 10,
      preserveTopology: true,
      preserveBorders: false,
      previewActive: false,
      snapTolerance: 0.1,
    };
    expect(() => geospatialService.previewSimplification(features, cfg, 'EPSG:25830')).not.toThrow();
    expect(() => geospatialService.previewSimplification(features, { ...cfg, preserveTopology: false }, 'EPSG:25830')).not.toThrow();
    const p = {
      sliverAreaThreshold: 0.5,
      snapTolerance: 0.2,
      duplicateCheckGeometry: true,
      duplicateCheckAttributes: false,
      mergeMaxGap: 1,
    };
    for (const op of [
      'remove-slivers',
      'fix-self-intersections',
      'repair-polygons',
      'remove-empty',
      'remove-duplicates',
      'merge-segments',
      'remove-redundant-vertices',
      'normalize-geometries',
    ] as const) {
      expect(() => geospatialService.applyCleaningDetailed(features, op, p, 'EPSG:25830'), op).not.toThrow();
    }
    expect(() => dissolveFeatures(features, 'name')).not.toThrow();
    await expect(bufferFeatures(features as GeoFeature[], 'EPSG:25830', { distanceM: 20, dissolve: true })).resolves.toBeDefined();
  });
});
