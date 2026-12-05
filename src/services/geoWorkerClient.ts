import { CleaningOperationId, CleaningParams, GeoFeature, SimplificationConfig, SimplificationMetrics } from '../types/gis';
import { geospatialService } from './geospatialService';
import { dataOperationsService } from './dataOperationsService';

type Pending = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
};

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<string, Pending>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('../workers/geoWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent) => {
      const { id, ok, result, error } = ev.data ?? {};
      const p = pending.get(id);
      if (!p) return;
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

function callWorker<T>(payload: Record<string, unknown>, timeoutMs = 60000): Promise<T> {
  const w = getWorker();
  if (!w) return Promise.reject(new Error('Worker unavailable'));
  const id = `w-${++seq}-${Date.now()}`;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Worker timeout'));
    }, timeoutMs);
    pending.set(id, {
      resolve: (v) => {
        clearTimeout(timer);
        resolve(v as T);
      },
      reject: (e) => {
        clearTimeout(timer);
        reject(e);
      },
    });
    w.postMessage({ ...payload, id });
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
  crs = 'EPSG:4326'
): Promise<{ simplifiedFeatures: GeoFeature[]; metrics: SimplificationMetrics }> {
  try {
    if (features.length < 50) {
      return geospatialService.previewSimplification(features, config, crs);
    }
    return await callWorker({
      type: 'simplify',
      features,
      config: {
        algorithm: config.algorithm,
        tolerance: config.tolerance,
        preserveTopology: config.preserveTopology,
        preserveBorders: config.preserveBorders,
        previewActive: config.previewActive,
      },
      crs,
    });
  } catch {
    return geospatialService.previewSimplification(features, config, crs);
  }
}

/**
 * Cleaning: large layers run in the worker; small ones (or a failing worker) run on the main thread.
 */
export async function cleanAsync(
  features: GeoFeature[],
  operationId: CleaningOperationId,
  params: CleaningParams,
  onProgress?: (pct: number) => void,
  crs = 'EPSG:4326'
): Promise<GeoFeature[]> {
  if (features.length < 200) {
    return geospatialService.applyCleaning(features, operationId, params, crs);
  }
  onProgress?.(10);
  try {
    const res = await callWorker<{ features: GeoFeature[] }>({
      type: 'clean',
      features,
      operationId,
      params,
      crs,
    });
    onProgress?.(100);
    return res.features;
  } catch {
    // Worker unavailable or failed: same code on the main thread
    await yieldToMain();
    const result = geospatialService.applyCleaning(features, operationId, params, crs);
    onProgress?.(100);
    return result;
  }
}

/**
 * Evaluate filter expression without blocking: process in batches.
 */
export async function filterAsync(
  features: GeoFeature[],
  expression: string,
  onProgress?: (pct: number) => void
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

export function cancelAllWorkerJobs(): void {
  for (const [id, p] of pending) {
    p.reject(new Error('cancelled'));
    pending.delete(id);
  }
}
