import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleWorkerMessageAsync, type WorkerIn, type WorkerProgress } from '../../workers/geoWorker';
import { cancelAllWorkerJobs, EXPORT_WORKER_MIN_FEATURES, exportFileAsync, isCancelled } from '../../services/geoWorkerClient';
import { buildExportFile, type ExportFileData, type ExportGroup } from '../export/exportJob';
import { fileService } from '../../services/fileService';
import type { ExportOptions, GeoFeature } from '../../types/gis';

const pts = (n: number, x0 = 440000, y0 = 4474000): GeoFeature[] =>
  Array.from({ length: n }, (_, i) => ({
    type: 'Feature' as const,
    id: i,
    properties: { name: `n${i}`, zona: `Z${i % 4}` },
    geometry: { type: 'Point' as const, coordinates: [x0 + (i % 100) * 10, y0 + Math.floor(i / 100) * 10] },
  }));
const opts = (o: Partial<ExportOptions> = {}): ExportOptions => ({
  format: 'geojson',
  scope: 'active',
  crs: 'EPSG:4326',
  sourceCrs: 'EPSG:25830',
  precision: 6,
  selectedProperties: [],
  fileName: 'capa',
  minify: false,
  ...o,
});
const text = (d: { buffer: ArrayBuffer }) => new TextDecoder().decode(d.buffer);

/** Like a real Worker: messages are copied, delivery is asynchronous, terminate() stops it. Transfers are honoured by copying. */
class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  constructor() {
    FakeWorker.instances.push(this);
  }
  postMessage(msg: unknown): void {
    const copy = structuredClone(msg) as WorkerIn;
    setTimeout(() => {
      if (this.terminated) return;
      const deliver = (d: unknown) => {
        if (!this.terminated) this.onmessage?.({ data: structuredClone(d) });
      };
      void handleWorkerMessageAsync(copy, (p) => deliver(p)).then(deliver);
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}
class CrashingWorker extends FakeWorker {
  postMessage(): void {
    setTimeout(() => this.onerror?.(), 0);
  }
}
class SilentWorker extends FakeWorker {
  postMessage(): void {
    /* never answers */
  }
}

beforeEach(() => {
  FakeWorker.instances = [];
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => {
  cancelAllWorkerJobs();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('2.8 buildExportFile', () => {
  it('encodes the same text generateExportContent produces, as UTF-8 bytes', () => {
    const groups: ExportGroup[] = [{ crs: 'EPSG:25830', features: pts(50) }];
    const d = buildExportFile(groups, opts());
    expect(text(d)).toBe(fileService.generateExportContent(groups[0].features, opts()).content);
    expect(d.ext).toBe('geojson');
    expect(d.featureCount).toBe(50);
  });

  it('keeps the CSV BOM and non-ASCII text', () => {
    const f = pts(1);
    f[0].properties = { name: 'Ñandú' };
    const d = buildExportFile([{ crs: 'EPSG:25830', features: f }], opts({ format: 'csv' }));
    expect(new Uint8Array(d.buffer).slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
    expect(text(d)).toContain('Ñandú');
  });

  it('scope "all": every layer is reprojected from its own CRS to WGS84 before being merged', () => {
    const a = pts(2); // UTM 30N
    const b: GeoFeature[] = [{ type: 'Feature', id: 9, properties: {}, geometry: { type: 'Point', coordinates: [-3.7, 40.4] } }]; // already WGS84
    const d = buildExportFile(
      [
        { crs: 'EPSG:25830', features: a },
        { crs: 'EPSG:4326', features: b },
      ],
      opts({ scope: 'all', sourceCrs: 'EPSG:4326' }),
    );
    const fc = JSON.parse(text(d));
    expect(fc.features).toHaveLength(3);
    for (const f of fc.features) {
      expect(f.geometry.coordinates[0]).toBeGreaterThan(-5);
      expect(f.geometry.coordinates[0]).toBeLessThan(-3);
    }
    expect(d.warnings).toEqual([]);
  });

  it('progress only goes forward and ends at 1', () => {
    const seen: number[] = [];
    buildExportFile([{ crs: 'EPSG:25830', features: pts(6000) }], opts(), (p) => seen.push(p));
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.every((p, i) => i === 0 || p >= seen[i - 1])).toBe(true);
    expect(seen.every((p) => p >= 0 && p <= 1)).toBe(true);
    expect(seen[seen.length - 1]).toBe(1);
  });
});

describe('2.8 worker message', () => {
  it('"export" answers with the file and reports progress up to 100', async () => {
    const progress: number[] = [];
    const out = await handleWorkerMessageAsync(
      { id: 'e1', type: 'export', groups: [{ crs: 'EPSG:25830', features: pts(3000) }], options: opts({ format: 'kml' }) },
      (p: WorkerProgress) => progress.push(p.progress),
    );
    expect(out.ok).toBe(true);
    const d = (out as { result: ExportFileData }).result;
    expect(d.ext).toBe('kml');
    expect(text(d)).toContain('<kml');
    expect(Math.max(...progress)).toBeGreaterThan(0);
  });

  it('a failure comes back as { ok: false }', async () => {
    const out = await handleWorkerMessageAsync({ id: 'e2', type: 'export', groups: null as never, options: opts() }, () => {});
    expect(out.ok).toBe(false);
  });
});

describe('2.8 client: exportFileAsync', () => {
  const N = EXPORT_WORKER_MIN_FEATURES;

  it('a big export goes through the worker, reports progress and gives a Blob with the right bytes', async () => {
    const feats = pts(N);
    const seen: number[] = [];
    const r = await exportFileAsync([{ crs: 'EPSG:25830', features: feats }], opts(), (p) => seen.push(p));
    expect(FakeWorker.instances).toHaveLength(1);
    expect(r.ext).toBe('geojson');
    expect(r.featureCount).toBe(N);
    expect(await r.blob.text()).toBe(fileService.generateExportContent(feats, opts()).content);
    expect(Math.max(...seen)).toBeGreaterThan(0);
  });

  it('a small export is done on the main thread (no worker is created)', async () => {
    const seen: number[] = [];
    const r = await exportFileAsync([{ crs: 'EPSG:25830', features: pts(10) }], opts(), (p) => seen.push(p));
    expect(FakeWorker.instances).toHaveLength(0);
    expect(seen[seen.length - 1]).toBe(100); // progress, if asked for, still ends at 100
    expect(r.blob.size).toBeGreaterThan(0);
  });

  it('the layer is copied to the worker and never modified', async () => {
    const feats = pts(N);
    const before = JSON.stringify(feats);
    await exportFileAsync([{ crs: 'EPSG:25830', features: feats }], opts());
    expect(JSON.stringify(feats)).toBe(before);
  });

  it('cancelling rejects as cancelled and nothing is retried on the main thread', async () => {
    const p = exportFileAsync([{ crs: 'EPSG:25830', features: pts(N) }], opts());
    const caught = p.catch((e) => e);
    cancelAllWorkerJobs();
    expect(isCancelled(await caught)).toBe(true);
    expect(FakeWorker.instances[0].terminated).toBe(true);
    // the next export gets a fresh worker and works
    const r = await exportFileAsync([{ crs: 'EPSG:25830', features: pts(N) }], opts());
    expect(r.blob.size).toBeGreaterThan(0);
    expect(FakeWorker.instances).toHaveLength(2);
  });

  it('a crashed worker falls back to the main thread and still gives the right file', async () => {
    vi.stubGlobal('Worker', CrashingWorker);
    const feats = pts(N);
    const r = await exportFileAsync([{ crs: 'EPSG:25830', features: feats }], opts());
    expect(await r.blob.text()).toBe(fileService.generateExportContent(feats, opts()).content);
  });

  it('no Worker at all: main thread', async () => {
    vi.stubGlobal('Worker', undefined);
    const r = await exportFileAsync([{ crs: 'EPSG:25830', features: pts(N) }], opts({ format: 'csv' }));
    expect(r.ext).toBe('csv');
  });

  it('a worker that never answers times out and the error is NOT retried locally', async () => {
    vi.stubGlobal('Worker', SilentWorker);
    vi.useFakeTimers();
    const p = exportFileAsync([{ crs: 'EPSG:25830', features: pts(N) }], opts());
    const assertion = expect(p).rejects.toThrow('Worker timeout');
    await vi.advanceTimersByTimeAsync(20 * 60 * 1000 + 1000);
    await assertion;
    expect(FakeWorker.instances[0].terminated).toBe(true);
  });

  it('the export job lives in the store like the other jobs', async () => {
    const { useStudioStore } = await import('../../store/useStudioStore');
    useStudioStore.setState({ activeJob: null });
    expect(useStudioStore.getState().startJob('export', 'Exportar GEOJSON')).toBe(true);
    expect(useStudioStore.getState().activeJob?.kind).toBe('export');
    useStudioStore.getState().finishJob();
  });
});
