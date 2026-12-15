/**
 * Large layers (50 000 - 100 000 features). The limits are deliberately generous (several times
 * what a normal machine needs) so that slow CI does not make them flaky; they are there to catch
 * accidental O(n²) behaviour, which would be minutes, not seconds.
 * For real figures run `npm run bench`.
 */
import { describe, expect, it } from 'vitest';
import { dataOperationsService } from '../../services/dataOperationsService';
import { geospatialService } from '../../services/geospatialService';
import { dissolveFeatures } from '../../services/geometryOpsService';
import { useStudioStore } from '../../store/useStudioStore';
import type { GeoFeature, GeoLayer } from '../../types/gis';

const SIDE = 316;
const make = (n: number): GeoFeature[] =>
  Array.from({ length: n }, (_, i) => {
    const cx = 500000 + (i % SIDE) * 60;
    const cy = 4400000 + Math.floor(i / SIDE) * 60;
    return {
      type: 'Feature' as const,
      id: i,
      properties: { name: `n${i}`, v: i, zona: `Z${i % 50}`, tipo: i % 3 === 0 ? 'a' : 'b' },
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [cx, cy],
            [cx + 50, cy],
            [cx + 50, cy + 25],
            [cx + 50, cy + 50],
            [cx + 25, cy + 50],
            [cx, cy + 50],
            [cx, cy + 25],
            [cx, cy],
          ],
        ],
      },
    };
  });

const time = <T>(fn: () => T): [T, number] => {
  const t = performance.now();
  const r = fn();
  return [r, performance.now() - t];
};

describe('50 000 features', () => {
  const features = make(50_000);

  it('filter by expression', () => {
    const [r, ms] = time(() => dataOperationsService.evaluateFilterExpression(features, "properties.v > 100 && properties.tipo == 'a'"));
    expect(r.error).toBeUndefined();
    expect(r.matchingIds.length).toBe(features.filter((f) => (f.properties!.v as number) > 100 && f.properties!.tipo === 'a').length);
    expect(ms).toBeLessThan(2000);
  });

  it('SQL SELECT / UPDATE / DELETE give the right counts', () => {
    const [sel, ms1] = time(() =>
      dataOperationsService.executeSql("SELECT * FROM features WHERE properties.tipo = 'a' ORDER BY properties.v DESC LIMIT 10", features),
    );
    expect(sel.result.error).toBeUndefined();
    expect(ms1).toBeLessThan(3000);

    const expected = features.filter((f) => (f.properties!.v as number) > 100).length;
    const [upd, ms2] = time(() =>
      dataOperationsService.executeSql("UPDATE features SET properties.tipo = 'z' WHERE properties.v > 100", features),
    );
    expect(upd.updatedFeatures!.filter((f) => f.properties!.tipo === 'z')).toHaveLength(expected);
    expect(ms2).toBeLessThan(3000);

    const [del, ms3] = time(() => dataOperationsService.executeSql('DELETE FROM features WHERE properties.v > 100', features));
    expect(del.updatedFeatures).toHaveLength(features.length - expected);
    expect(ms3).toBeLessThan(3000);
  });

  it('the field calculator', () => {
    const [r, ms] = time(() =>
      dataOperationsService.applyFieldCalculation(
        features,
        { mode: 'create', fieldName: 'doble', expression: 'properties.v * 2', scope: 'all' },
        new Set(),
      ),
    );
    expect(r.error).toBeUndefined();
    expect(r.updatedFeatures[1234].properties!.doble).toBe(2468);
    expect(ms).toBeLessThan(3000);
  });

  it('topological simplification keeps every feature and reduces vertices', () => {
    const [r, ms] = time(() =>
      geospatialService.previewSimplification(
        features,
        { algorithm: 'douglas-peucker', tolerance: 10, preserveTopology: true, preserveBorders: false, previewActive: false },
        'EPSG:25830',
      ),
    );
    expect(r.simplifiedFeatures).toHaveLength(features.length);
    expect(r.metrics.simplifiedVertices).toBeLessThan(r.metrics.originalVertices);
    expect(ms).toBeLessThan(15_000);
  });

  it('visvalingam on the same layer (heap version)', () => {
    const [r, ms] = time(() =>
      geospatialService.previewSimplification(
        features,
        { algorithm: 'visvalingam-whyatt', tolerance: 20, preserveTopology: true, preserveBorders: false, previewActive: false },
        'EPSG:25830',
      ),
    );
    expect(r.metrics.simplifiedVertices).toBeLessThan(r.metrics.originalVertices);
    expect(ms).toBeLessThan(15_000);
  });

  it('cleaning: duplicates (hash lookup, not pairs) and slivers detection', () => {
    const withDup = [...features, { ...features[10], id: 'dup' }];
    const p = {
      sliverAreaThreshold: 0.001,
      snapTolerance: 0.2,
      duplicateCheckGeometry: true,
      duplicateCheckAttributes: false,
      mergeMaxGap: 1,
    };
    const [d, ms1] = time(() => geospatialService.previewCleaning(withDup, 'remove-duplicates', p, 'EPSG:25830'));
    expect(d.affectedFeatureIds).toEqual(['dup']);
    expect(ms1).toBeLessThan(5000);
    const [, ms2] = time(() => geospatialService.previewCleaning(features, 'remove-slivers', p, 'EPSG:25830'));
    expect(ms2).toBeLessThan(5000);
  });

  it('history: 20 edits are cheap and every step can be undone', () => {
    const layer: GeoLayer = {
      id: 'big',
      name: 'big',
      visible: true,
      locked: false,
      color: '#fff',
      opacity: 1,
      crs: 'EPSG:25830',
      features,
      geometryType: 'Polygon',
      createdAt: '',
    };
    useStudioStore.setState({ layers: [layer], activeLayerId: 'big', past: [], future: [], changelog: [], toasts: [], hydrated: true });
    const [, ms] = time(() => {
      for (let i = 0; i < 20; i++) useStudioStore.getState().updateFeatureProperty(String(i), 'name', `x${i}`);
    });
    expect(ms).toBeLessThan(4000);
    for (let i = 0; i < 20; i++) useStudioStore.getState().undo();
    expect(useStudioStore.getState().layers[0].features[5].properties!.name).toBe('n5');
    expect(useStudioStore.getState().layers[0].features).toBe(features); // the very same array: nothing was copied
  });
});

describe('dissolve at scale', () => {
  it('3 000 separate cells in 50 groups: one feature per group, every cell kept as a part', () => {
    const cells = make(3000); // cells are 50 m wide with 10 m gaps: nothing touches, so nothing may be lost
    const [r, ms] = time(() => dissolveFeatures(cells, 'zona'));
    expect(r.features).toHaveLength(50);
    expect(r.merged).toBe(3000);
    expect(r.failedGroups).toBe(0);
    expect(r.features.reduce((n, f) => n + (f.properties!._count as number), 0)).toBe(3000);
    for (const f of r.features) {
      expect(f.geometry!.type).toBe('MultiPolygon');
      expect((f.geometry!.coordinates as unknown[]).length).toBe(f.properties!._count);
    }
    expect(ms).toBeLessThan(30_000);
  });
});
