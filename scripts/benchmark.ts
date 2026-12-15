/**
 * Timing and memory of the heavy operations on big layers.
 *
 *   npm run bench                      # 50 000 and 100 000 features
 *   BENCH_SIZES=20000,200000 npm run bench
 *
 * Memory figures need the garbage collector exposed (the npm script does it with
 * NODE_OPTIONS=--expose-gc). Times are for ONE run in Node, so the first operations include
 * JIT warm-up; use them to compare orders of magnitude, not to quote exact numbers.
 */
import { dataOperationsService } from '../src/services/dataOperationsService';
import { geospatialService } from '../src/services/geospatialService';
import { bufferFeatures, dissolveFeatures } from '../src/services/geometryOpsService';
import { makeLayerFeaturesSnapshot } from '../src/core/history/snapshot';
import { buildExportFile } from '../src/core/export/exportJob';
import type { GeoFeature, GeoLayer } from '../src/types/gis';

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

const gc = (globalThis as { gc?: () => void }).gc;
const heapMB = (): number => {
  gc?.();
  return process.memoryUsage().heapUsed / 1048576;
};
const row = (label: string, ms: number, extra = ''): void => console.log(`  ${label.padEnd(52)} ${ms.toFixed(0).padStart(8)} ms  ${extra}`);
async function time<T>(label: string, fn: () => T | Promise<T>, extra?: (r: T) => string): Promise<T> {
  const t = performance.now();
  const r = await fn();
  row(label, performance.now() - t, extra ? extra(r) : '');
  return r;
}

const sizes = (process.env.BENCH_SIZES ?? '50000,100000').split(',').map(Number);
console.log(`Node ${process.version}${gc ? '' : '  (no --expose-gc: memory figures are approximate)'}`);

for (const n of sizes) {
  console.log(`\n=== ${n.toLocaleString('en')} polygons (8 vertices each) ===`);
  const base = heapMB();
  const features = make(n);
  console.log(`  heap used by the layer itself: ${(heapMB() - base).toFixed(0)} MB`);

  console.log('\n  -- what it costs to hand the layer to a worker (postMessage copies it) --');
  await time('structuredClone of the whole layer', () => structuredClone(features));

  console.log('\n  -- main thread (cheaper than the copy above, so NOT moved to the worker) --');
  await time('filter by expression', () =>
    dataOperationsService.evaluateFilterExpression(features, "properties.v > 100 && properties.tipo == 'a'"),
  );
  await time('SQL SELECT .. WHERE .. ORDER BY .. LIMIT', () =>
    dataOperationsService.executeSql("SELECT * FROM features WHERE properties.tipo = 'a' ORDER BY properties.v DESC LIMIT 100", features),
  );
  await time('SQL UPDATE .. WHERE', () =>
    dataOperationsService.executeSql("UPDATE features SET properties.tipo = 'z' WHERE properties.v > 100", features),
  );
  await time('SQL DELETE .. WHERE', () => dataOperationsService.executeSql('DELETE FROM features WHERE properties.v > 100', features));
  await time('field calculator (create a field, all rows)', () =>
    dataOperationsService.applyFieldCalculation(
      features,
      { mode: 'create', fieldName: 'x', expression: 'properties.v * 2', scope: 'all' },
      new Set(),
    ),
  );

  console.log('\n  -- worker jobs (compute time >> copy time) --');
  const cfg = {
    algorithm: 'douglas-peucker' as const,
    tolerance: 10,
    preserveTopology: true,
    preserveBorders: false,
    previewActive: false,
  };
  await time(
    'simplify, Douglas-Peucker, topological',
    () => geospatialService.previewSimplification(features, cfg, 'EPSG:25830'),
    (r) => `${r.metrics.originalVertices} -> ${r.metrics.simplifiedVertices} vertices`,
  );
  await time('simplify, Visvalingam (heap), topological', () =>
    geospatialService.previewSimplification(features, { ...cfg, algorithm: 'visvalingam-whyatt', tolerance: 20 }, 'EPSG:25830'),
  );
  const p = {
    sliverAreaThreshold: 0.001,
    snapTolerance: 0.2,
    duplicateCheckGeometry: true,
    duplicateCheckAttributes: false,
    mergeMaxGap: 1,
  };
  await time('clean: remove duplicates (detect)', () => geospatialService.previewCleaning(features, 'remove-duplicates', p, 'EPSG:25830'));
  await time('clean: detect overlapping lines (lines only: none here)', () =>
    geospatialService.previewCleaning(features, 'detect-overlapping-lines', p, 'EPSG:25830'),
  );
  const tenth = features.slice(0, Math.floor(n / 10));
  await time(`dissolve ${tenth.length.toLocaleString('en')} polygons by 50 groups`, () => dissolveFeatures(tenth, 'zona'));
  await time(`dissolve ${tenth.length.toLocaleString('en')} polygons, all in one`, () => dissolveFeatures(tenth, null));
  await time(
    `buffer 20 m of ${tenth.length.toLocaleString('en')} polygons`,
    () => bufferFeatures(tenth, 'EPSG:25830', { distanceM: 20, dissolve: false }),
    (r) => `${r.features.length} buffers`,
  );

  console.log('\n  -- export to file (2.8: runs in the worker; the file comes back as a transferred buffer) --');
  for (const format of ['geojson', 'csv', 'kml', 'gpx', 'topojson'] as const) {
    const opts = {
      format,
      scope: 'active' as const,
      crs: 'EPSG:4326',
      sourceCrs: 'EPSG:25830',
      precision: 6,
      selectedProperties: [],
      fileName: 'bench',
      minify: false,
    };
    await time(
      `export ${format} (reproject + serialise + UTF-8)`,
      () => buildExportFile([{ crs: 'EPSG:25830', features }], opts),
      (r) => `${(r.buffer.byteLength / 1048576).toFixed(0)} MB, ${r.warnings.length} warning(s)`,
    );
  }

  console.log('\n  -- history: memory of 20 undo steps --');
  const layer: GeoLayer = {
    id: 'l',
    name: 'l',
    visible: true,
    locked: false,
    color: '#fff',
    opacity: 1,
    crs: 'EPSG:25830',
    features,
    geometryType: 'Polygon',
    createdAt: '',
  };
  let current = layer;
  const before = heapMB();
  const refs: unknown[] = [];
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) {
    refs.push(makeLayerFeaturesSnapshot(current, 'l', 'edit')); // by reference (current design)
    current = {
      ...current,
      features: current.features.map((f, k) => (k === i ? { ...f, properties: { ...f.properties, name: `x${i}` } } : f)),
    };
  }
  row('20 edits, snapshots by reference', performance.now() - t0, `+${(heapMB() - before).toFixed(0)} MB`);
  refs.length = 0;
  // The previous design copied the layer at every step. 20 steps of a big layer can exhaust the heap
  // (it did at 100 000 polygons), so measure 3 steps and extrapolate.
  const STEPS = 3;
  current = layer;
  const before2 = heapMB();
  const copies: unknown[] = [];
  const t1 = performance.now();
  for (let i = 0; i < STEPS; i++) {
    copies.push(structuredClone(current.features)); // what the old design did per step
    current = {
      ...current,
      features: current.features.map((f, k) => (k === i ? { ...f, properties: { ...f.properties, name: `x${i}` } } : f)),
    };
  }
  const ms3 = performance.now() - t1;
  const mb3 = heapMB() - before2;
  row(
    `${STEPS} edits, deep copy per step (the previous design)`,
    ms3,
    `+${mb3.toFixed(0)} MB   => 20 steps ~ ${(((ms3 / STEPS) * 20) / 1000).toFixed(1)} s and ~${((mb3 / STEPS) * 20).toFixed(0)} MB (extrapolated)`,
  );
  copies.length = 0;
}
