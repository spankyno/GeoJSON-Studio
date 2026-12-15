import { getLocale } from '../i18n';
import { CleaningOperationId, CleaningParams, ExportOptions, GeoFeature, SimplificationConfig, SimplificationMetrics } from '../types/gis';
import { geospatialService, type CleaningReport } from './geospatialService';
import { dataOperationsService } from './dataOperationsService';
import { bufferFeatures, dissolveFeatures, type BufferResult, type DissolveResult } from './geometryOpsService';
import { loadClipper } from '../core/geometry/clipper';
import { buildExportFile, type ExportFileData, type ExportGroup } from '../core/export/exportJob';

type Pending = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  onProgress?: (percent: number) => void;
};

/** Error thrown by a job that was cancelled with cancelAllWorkerJobs (callers must NOT fall back to the main thread). */
export const CANCELLED_MESSAGE = 'cancelled';
export function isCancelled(e: unknown): boolean {
  return e instanceof Error && e.message === CANCELLED_MESSAGE;
}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<string, Pending>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('../workers/geoWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent) => {
      const { id, ok, result, error, progress } = ev.data ?? {};
      const p = pending.get(id);
      if (!p) return;
      if (typeof progress === 'number') {
        p.onProgress?.(progress); // intermediate message: the job is still running
        return;
      }
      pending.delete(id);
      if (ok) p.resolve(result);
      else p.reject(new Error(error || 'Worker error'));
    };
    worker.onerror = () => {
      // Fail every in-flight job right away (instead of waiting for the 60 s timeout)
      // so callers can fall back to the main-thread implementation.
      worker?.terminate();
      worker = null;
      for (const [id, p] of pending) {
        p.reject(new Error('Worker crashed'));
        pending.delete(id);
      }
    };
    return worker;
  } catch {
    worker = null;
    return null;
  }
}

function callWorker<T>(
  payload: Record<string, unknown>,
  opts: { timeoutMs?: number; onProgress?: (percent: number) => void } = {},
): Promise<T> {
  const w = getWorker();
  if (!w) return Promise.reject(new Error('Worker unavailable'));
  const id = `w-${++seq}-${Date.now()}`;
  const timeoutMs = opts.timeoutMs ?? 60000;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      restartWorker(); // the job is still running in there: stop it, do not leave it eating CPU
      reject(new Error('Worker timeout'));
    }, timeoutMs);
    pending.set(id, {
      onProgress: opts.onProgress,
      resolve: (v) => {
        clearTimeout(timer);
        resolve(v as T);
      },
      reject: (e) => {
        clearTimeout(timer);
        reject(e);
      },
    });
    w.postMessage({ ...payload, id, locale: getLocale() });
  });
}

/** Yield to the browser so the UI stays responsive during heavy main-thread work. */
export function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

export async function simplifyInWorker(
  features: GeoFeature[],
  config: SimplificationConfig,
  crs = 'EPSG:4326',
): Promise<{ simplifiedFeatures: GeoFeature[]; metrics: SimplificationMetrics }> {
  try {
    if (features.length < 50) {
      return geospatialService.previewSimplification(features, config, crs);
    }
    return await callWorker({
      type: 'simplify',
      features,
      config: { ...config }, // the whole config: a field list here would silently drop new options
      crs,
    });
  } catch (e) {
    if (isCancelled(e)) throw e;
    return geospatialService.previewSimplification(features, config, crs);
  }
}

/**
 * Cleaning: large layers run in the worker; small ones (or a failing worker) run on the main thread.
 * Returns the cleaned features plus a report (`notes` / `warnings`) of what happened to the data.
 */
export async function cleanAsyncDetailed(
  features: GeoFeature[],
  operationId: CleaningOperationId,
  params: CleaningParams,
  onProgress?: (pct: number) => void,
  crs = 'EPSG:4326',
): Promise<CleaningReport> {
  if (features.length < 200) {
    if (operationId === 'remove-slivers') await loadClipper(); // merging slivers is a union
    return geospatialService.applyCleaningDetailed(features, operationId, params, crs);
  }
  onProgress?.(10);
  try {
    const res = await callWorker<CleaningReport>({
      type: 'clean',
      features,
      operationId,
      params,
      crs,
    });
    onProgress?.(100);
    return res;
  } catch (e) {
    if (isCancelled(e)) throw e;
    // Worker unavailable or failed: same code on the main thread
    if (operationId === 'remove-slivers') await loadClipper();
    await yieldToMain();
    const result = geospatialService.applyCleaningDetailed(features, operationId, params, crs);
    onProgress?.(100);
    return result;
  }
}

/** Same as cleanAsyncDetailed, features only. */
export async function cleanAsync(
  features: GeoFeature[],
  operationId: CleaningOperationId,
  params: CleaningParams,
  onProgress?: (pct: number) => void,
  crs = 'EPSG:4326',
): Promise<GeoFeature[]> {
  return (await cleanAsyncDetailed(features, operationId, params, onProgress, crs)).features;
}

/**
 * Evaluate filter expression without blocking: process in batches.
 */
export async function filterAsync(
  features: GeoFeature[],
  expression: string,
  onProgress?: (pct: number) => void,
): Promise<{ matchingIds: string[]; error?: string }> {
  if (features.length < 300) {
    return dataOperationsService.evaluateFilterExpression(features, expression);
  }
  // Full evaluate still needed for correctness of compile once
  onProgress?.(10);
  await yieldToMain();
  const result = dataOperationsService.evaluateFilterExpression(features, expression);
  onProgress?.(100);
  return result;
}

/** Stops the worker (and with it any job it is running). A new one is created on the next call. */
function restartWorker(): void {
  const w = worker;
  worker = null;
  w?.terminate();
  for (const [id, p] of pending) {
    p.reject(new Error('Worker restarted'));
    pending.delete(id);
  }
}

/**
 * Cancels everything in flight. A job that is computing cannot be interrupted from outside, so the
 * worker is terminated; the callers get `isCancelled(error) === true` and must not retry.
 */
export function cancelAllWorkerJobs(): void {
  const w = worker;
  worker = null;
  w?.terminate();
  for (const [id, p] of pending) {
    p.reject(new Error(CANCELLED_MESSAGE));
    pending.delete(id);
  }
}

/** Jobs that can legitimately take minutes (buffer / dissolve of a big layer). */
const LONG_JOB_TIMEOUT_MS = 20 * 60 * 1000;
/** Below these sizes the copy into the worker costs more than just doing the work. */
export const BUFFER_WORKER_MIN_FEATURES = 100;
export const DISSOLVE_WORKER_MIN_FEATURES = 200;

/** Errors that mean "the worker is not usable": the work is done on the main thread instead. */
function workerUnusable(e: unknown): boolean {
  return e instanceof Error && (e.message === 'Worker unavailable' || e.message === 'Worker crashed' || e.message === 'Worker restarted');
}

/**
 * Buffer in the worker (progress 0..100, cancellable). Without a usable worker it runs on the main
 * thread, handing control back to the browser every 50 ms so the page stays responsive.
 */
export async function bufferAsync(
  features: GeoFeature[],
  crs: string,
  opts: { distanceM: number; dissolve: boolean },
  onProgress?: (percent: number) => void,
): Promise<BufferResult> {
  if (features.length >= BUFFER_WORKER_MIN_FEATURES) {
    try {
      return await callWorker<BufferResult>(
        { type: 'buffer', features, crs, distanceM: opts.distanceM, dissolve: opts.dissolve },
        { timeoutMs: LONG_JOB_TIMEOUT_MS, onProgress },
      );
    } catch (e) {
      if (!workerUnusable(e)) throw e; // cancelled, timed out, or a real error (e.g. invalid distance)
    }
  }
  await loadClipper(); // main-thread path: a merged buffer needs the union engine
  return bufferFeatures(features, crs, {
    ...opts,
    onProgress: (f) => onProgress?.(Math.floor(f * 100)),
    yieldMs: 50,
  });
}

/** Dissolve in the worker (progress 0..100, cancellable); main thread when there is no worker. */
export async function dissolveAsync(
  features: GeoFeature[],
  field: string | null,
  onProgress?: (percent: number) => void,
): Promise<DissolveResult> {
  if (features.length >= DISSOLVE_WORKER_MIN_FEATURES) {
    try {
      return await callWorker<DissolveResult>({ type: 'dissolve', features, field }, { timeoutMs: LONG_JOB_TIMEOUT_MS, onProgress });
    } catch (e) {
      if (!workerUnusable(e)) throw e;
    }
  }
  await loadClipper();
  return dissolveFeatures(features, field, (f) => onProgress?.(Math.floor(f * 100)));
}

/**
 * Below this many features the copy into the worker and the extra round trip cost more than
 * generating the file directly (a few tens of ms), so it is not worth a job with progress.
 */
export const EXPORT_WORKER_MIN_FEATURES = 5000;

export interface ExportFileResult {
  blob: Blob;
  ext: string;
  mimeType: string;
  warnings: string[];
  featureCount: number;
}

/**
 * Builds the export file. Big exports run in the worker (progress 0..100, cancellable, see 2.8) and
 * the file comes back as a transferred ArrayBuffer; small ones, or a missing worker, run here.
 * A cancelled job rejects with `isCancelled(e) === true`.
 */
export async function exportFileAsync(
  groups: ExportGroup[],
  options: ExportOptions,
  onProgress?: (percent: number) => void,
): Promise<ExportFileResult> {
  const count = groups.reduce((n, g) => n + g.features.length, 0);
  const toResult = (d: ExportFileData): ExportFileResult => ({
    blob: new Blob([d.buffer], { type: d.mimeType }),
    ext: d.ext,
    mimeType: d.mimeType,
    warnings: d.warnings,
    featureCount: d.featureCount,
  });
  if (count >= EXPORT_WORKER_MIN_FEATURES) {
    try {
      return toResult(
        await callWorker<ExportFileData>({ type: 'export', groups, options }, { timeoutMs: LONG_JOB_TIMEOUT_MS, onProgress }),
      );
    } catch (e) {
      if (!workerUnusable(e)) throw e; // cancelled, timed out, or a real error
    }
  }
  await yieldToMain(); // let the button repaint before the synchronous work
  return toResult(buildExportFile(groups, options, onProgress ? (f) => onProgress(Math.floor(f * 100)) : undefined));
}
