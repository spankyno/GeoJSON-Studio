import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleWorkerMessageAsync, type WorkerIn, type WorkerProgress } from '../../workers/geoWorker';
import {
  BUFFER_WORKER_MIN_FEATURES,
  bufferAsync,
  cancelAllWorkerJobs,
  cleanAsyncDetailed,
  dissolveAsync,
  isCancelled,
  simplifyInWorker,
} from '../../services/geoWorkerClient';
import { bufferFeatures, dissolveFeatures } from '../../services/geometryOpsService';
import type { CleaningParams, GeoFeature, SimplificationConfig } from '../../types/gis';

const X = 500000;
const Y = 4400000;
const CRS = 'EPSG:25830';

const polys = (n: number): GeoFeature[] =>
  Array.from({ length: n }, (_, i) => {
    const cx = X + (i % 40) * 60;
    const cy = Y + Math.floor(i / 40) * 60;
    return {
      type: 'Feature' as const,
      id: i,
      properties: { name: `n${i}`, zona: `Z${i % 4}` },
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [cx, cy],
            [cx + 60, cy],
            [cx + 60, cy + 60],
            [cx, cy + 60],
            [cx, cy],
          ],
        ],
      },
    };
  });

/** Behaves like a real Worker: messages are COPIED, delivery is asynchronous, terminate() stops it. */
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

describe('worker message handler (buffer and dissolve)', () => {
  it('buffer: same result as calling the service directly, with progress up to 100', async () => {
    const features = polys(40);
    const progress: number[] = [];
    const out = await handleWorkerMessageAsync(
      { id: 'a', type: 'buffer', features, crs: CRS, distanceM: 15, dissolve: false },
      (p: WorkerProgress) => progress.push(p.progress),
    );
    expect(out.ok).toBe(true);
    const direct = await bufferFeatures(features, CRS, { distanceM: 15, dissolve: false });
    expect((out as { result: typeof direct }).result).toEqual(direct);
    expect(progress.length).toBeGreaterThan(5);
    expect(progress).toEqual([...progress].sort((a, b) => a - b)); // never goes backwards
    expect(new Set(progress).size).toBe(progress.length); // at most one message per percent point
    expect(progress[progress.length - 1]).toBe(100);
    expect(progress.every((p) => Number.isInteger(p) && p >= 0 && p <= 100)).toBe(true);
  });

  it('buffer with "merge overlaps": the union is part of the progress', async () => {
    const progress: number[] = [];
    const out = await handleWorkerMessageAsync(
      { id: 'a', type: 'buffer', features: polys(30), crs: CRS, distanceM: 10, dissolve: true },
      (p) => progress.push(p.progress),
    );
    expect(out.ok).toBe(true);
    expect((out as { result: { features: unknown[] } }).result.features).toHaveLength(1);
    expect(progress[progress.length - 1]).toBe(100);
    expect(progress.some((p) => p >= 70)).toBe(true);
  });

  it('dissolve: same result as the service, with progress', async () => {
    const features = polys(120);
    const progress: number[] = [];
    const out = await handleWorkerMessageAsync({ id: 'd', type: 'dissolve', features, field: 'zona' }, (p) => progress.push(p.progress));
    expect((out as { result: unknown }).result).toEqual(dissolveFeatures(features, 'zona'));
    expect(progress[progress.length - 1]).toBe(100);
  });

  it('errors come back as { ok: false } instead of throwing', async () => {
    const bad = await handleWorkerMessageAsync({ id: 'x', type: 'buffer', features: polys(3), crs: CRS, distanceM: -5, dissolve: false });
    expect(bad).toMatchObject({ id: 'x', ok: false });
    expect((bad as { error: string }).error).toMatch(/distancia/i);
    const unknown = await handleWorkerMessageAsync({ id: 'y', type: 'nope' } as unknown as WorkerIn);
    expect(unknown).toMatchObject({ id: 'y', ok: false });
  });
});

describe('client: buffer and dissolve run in the worker', () => {
  it('a big layer goes through the worker, reports progress and returns the result', async () => {
    const features = polys(BUFFER_WORKER_MIN_FEATURES + 20);
    const seen: number[] = [];
    const res = await bufferAsync(features, CRS, { distanceM: 12, dissolve: false }, (p) => seen.push(p));
    expect(FakeWorker.instances).toHaveLength(1);
    expect(res.features).toHaveLength(features.length);
    expect(seen.length).toBeGreaterThan(3);
    expect(seen[seen.length - 1]).toBe(100);
  });

  it('a small layer is done on the main thread (copying it would cost more)', async () => {
    const res = await bufferAsync(polys(BUFFER_WORKER_MIN_FEATURES - 1), CRS, { distanceM: 12, dissolve: false });
    expect(FakeWorker.instances).toHaveLength(0);
    expect(res.features).toHaveLength(BUFFER_WORKER_MIN_FEATURES - 1);
  });

  it('dissolve through the worker equals the direct result', async () => {
    const features = polys(300);
    const seen: number[] = [];
    const res = await dissolveAsync(features, 'zona', (p) => seen.push(p));
    expect(FakeWorker.instances).toHaveLength(1);
    expect(res).toEqual(dissolveFeatures(features, 'zona'));
    expect(seen[seen.length - 1]).toBe(100);
  });

  it('the layer is copied to the worker, never shared or modified', async () => {
    const features = polys(150);
    const snap = JSON.parse(JSON.stringify(features));
    await bufferAsync(features, CRS, { distanceM: 12, dissolve: true });
    expect(features).toEqual(snap);
  });

  it('a real error (invalid distance) is reported, not retried on the main thread', async () => {
    await expect(bufferAsync(polys(150), CRS, { distanceM: 0, dissolve: false })).rejects.toThrow(/distancia/i);
    expect(FakeWorker.instances).toHaveLength(1);
  });
});

describe('client: cancelling', () => {
  it('cancelAllWorkerJobs terminates the worker and the job rejects as cancelled (no silent fallback)', async () => {
    const p = bufferAsync(polys(500), CRS, { distanceM: 12, dissolve: false });
    cancelAllWorkerJobs(); // the job has been posted but has not started yet
    await expect(p).rejects.toSatisfy(isCancelled);
    expect(FakeWorker.instances[0].terminated).toBe(true);
  });

  it('the next job after a cancel gets a fresh worker and works', async () => {
    const p = dissolveAsync(polys(300), 'zona');
    cancelAllWorkerJobs();
    await expect(p).rejects.toSatisfy(isCancelled);
    const res = await dissolveAsync(polys(300), 'zona');
    expect(FakeWorker.instances).toHaveLength(2);
    expect(res.features.length).toBeGreaterThan(0);
  });

  it('simplify and clean also report a cancellation instead of redoing the work', async () => {
    const cfg: SimplificationConfig = {
      algorithm: 'douglas-peucker',
      tolerance: 5,
      preserveTopology: true,
      preserveBorders: false,
      previewActive: false,
    };
    const s = simplifyInWorker(polys(80), cfg, CRS);
    cancelAllWorkerJobs();
    await expect(s).rejects.toSatisfy(isCancelled);

    const params: CleaningParams = {
      sliverAreaThreshold: 0.5,
      snapTolerance: 0.2,
      duplicateCheckGeometry: true,
      duplicateCheckAttributes: false,
      mergeMaxGap: 1,
    };
    const c = cleanAsyncDetailed(polys(300), 'remove-duplicates', params, undefined, CRS);
    cancelAllWorkerJobs();
    await expect(c).rejects.toSatisfy(isCancelled);
  });

  it('cancelling with nothing running is harmless', () => {
    expect(() => cancelAllWorkerJobs()).not.toThrow();
  });
});

describe('client: when the worker misbehaves', () => {
  it('a crashed worker falls back to the main thread and still gives the right answer', async () => {
    vi.stubGlobal('Worker', CrashingWorker);
    const features = polys(150);
    const res = await bufferAsync(features, CRS, { distanceM: 12, dissolve: false });
    expect(res).toEqual(await bufferFeatures(features, CRS, { distanceM: 12, dissolve: false }));
  });

  it('no Worker in the browser at all: main thread', async () => {
    vi.stubGlobal('Worker', undefined);
    const res = await dissolveAsync(polys(300), 'zona');
    expect(res.features.length).toBeGreaterThan(0);
  });

  it('a worker that never answers times out, is terminated, and the error is NOT retried locally', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', SilentWorker);
    const p = bufferAsync(polys(150), CRS, { distanceM: 12, dissolve: false });
    const assertion = expect(p).rejects.toThrow('Worker timeout');
    await vi.advanceTimersByTimeAsync(20 * 60 * 1000 + 1000);
    await assertion;
    expect(FakeWorker.instances[0].terminated).toBe(true);
  });
});

describe('the running job lives in the store (so it survives switching tabs)', () => {
  it('only one job at a time; progress updates; finishing clears it', async () => {
    const { useStudioStore } = await import('../../store/useStudioStore');
    const s = () => useStudioStore.getState();
    useStudioStore.setState({ activeJob: null });
    expect(s().startJob('buffer', 'Buffer de 10 m')).toBe(true);
    expect(s().startJob('dissolve', 'otro')).toBe(false); // a second one is refused...
    expect(s().activeJob).toEqual({ kind: 'buffer', label: 'Buffer de 10 m', progress: 0 }); // ...and the first is untouched
    s().setJobProgress(42);
    expect(s().activeJob?.progress).toBe(42);
    s().finishJob();
    expect(s().activeJob).toBeNull();
    s().setJobProgress(10); // progress after the end is ignored
    expect(s().activeJob).toBeNull();
    expect(s().startJob('dissolve', 'ahora sí')).toBe(true);
    s().finishJob();
  });
});
