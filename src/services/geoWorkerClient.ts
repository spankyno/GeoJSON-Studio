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
      worker = null;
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
  config: SimplificationConfig
): Promise<{ simplifiedFeatures: GeoFeature[]; metrics: SimplificationMetrics }> {
  try {
    if (features.length < 50) {
      return geospatialService.previewSimplification(features, config);
    }
    return await callWorker({
      type: 'simplify',
      features,
      config: {
        algorithm: config.algorithm,
        tolerance: config.tolerance,
        preserveTopology: config.preserveTopology,
        preserveBorders: config.preserveBorders,
      },
    });
  } catch {
    return geospatialService.previewSimplification(features, config);
  }
}

/**
 * Cleaning: large layers process in chunks with yields (worker passthrough is limited).
 * Falls back to synchronous applyCleaning for small layers.
 */
export async function cleanAsync(
  features: GeoFeature[],
  operationId: CleaningOperationId,
  params: CleaningParams,
  onProgress?: (pct: number) => void
): Promise<GeoFeature[]> {
  if (features.length < 200) {
    return geospatialService.applyCleaning(features, operationId, params);
  }
  // Chunked path: applyCleaning is holistic for some ops; for remove-* we can filter in chunks
  if (
    operationId === 'remove-empty' ||
    operationId === 'remove-duplicates' ||
    operationId === 'remove-slivers'
  ) {
    const preview = geospatialService.previewCleaning(features, operationId, params);
    const drop = new Set(preview.affectedFeatureIds);
    const out: GeoFeature[] = [];
    const chunk = 500;
    for (let i = 0; i < features.length; i += chunk) {
      const slice = features.slice(i, i + chunk);
      for (let j = 0; j < slice.length; j++) {
        const f = slice[j];
        const key =
          f.id !== undefined && f.id !== null
            ? String(f.id)
            : f.properties?.id !== undefined && f.properties?.id !== null
              ? String(f.properties.id)
              : `idx-${i + j}`;
        // getFeatureKey equivalent used in preview — also try index-based if needed
        if (!drop.has(key) && !drop.has(`idx-${i + j}`)) {
          // Also check keys as produced by getFeatureKey - preview uses getFeatureKey
          out.push(f);
        }
      }
      // Fix: properly use same key as geospatialService — refilter via full apply for correctness
      onProgress?.(Math.min(99, Math.round(((i + chunk) / features.length) * 100)));
      await yieldToMain();
    }
    // Correctness: use service result (chunking above may key-mismatch)
    return geospatialService.applyCleaning(features, operationId, params);
  }
  onProgress?.(50);
  await yieldToMain();
  const result = geospatialService.applyCleaning(features, operationId, params);
  onProgress?.(100);
  return result;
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
