/**
 * Geospatial worker: runs the SAME code as the main thread (geospatialService) off the UI thread,
 * so results never depend on whether a layer happened to be processed here or not.
 *
 * Protocol:
 *   { id, type: 'simplify', features, config }
 *   { id, type: 'clean', features, operationId, params }
 *   { id, type: 'buffer', features, crs, distanceM, dissolve }
 *   { id, type: 'dissolve', features, field }
 *   { id, type: 'export', groups, options }   -> result: ExportFileData (the file as a transferred ArrayBuffer)
 * Responses (any number of progress messages, then exactly one final one):
 *   { id, progress }                      progress in 0..100
 *   { id, ok: true, result } | { id, ok: false, error }
 *
 * Only work whose compute time is much larger than the cost of copying the layer into the worker
 * lives here (simplify, clean, buffer, dissolve, export-to-file). Filter, SQL and the field calculator take
 * 35-125 ms on 50-100 thousand features, less than the ~0.4-1.2 s that postMessage needs to copy
 * those features, so they stay on the main thread.
 *
 * A running job is cancelled by terminating the worker (see geoWorkerClient.cancelAllWorkerJobs).
 */
import { geospatialService } from '../services/geospatialService';
import { bufferFeatures, dissolveFeatures } from '../services/geometryOpsService';
import { loadClipper } from '../core/geometry/clipper';
import { buildExportFile, type ExportGroup } from '../core/export/exportJob';
import { getLocale, setLocale, type Locale } from '../i18n';
import type {
  CleaningOperationId,
  CleaningParams,
  ExportOptions,
  GeoFeature,
  SimplificationConfig,
} from '../types/gis';

/** Every message carries the UI language so warnings produced here come back already translated. */
export type WorkerIn = WorkerJob & { locale?: Locale };

type WorkerJob =
  | { id: string; type: 'simplify'; features: GeoFeature[]; config: SimplificationConfig; crs?: string }
  | {
      id: string;
      type: 'clean';
      features: GeoFeature[];
      operationId: CleaningOperationId;
      params: CleaningParams;
      crs?: string;
    }
  | { id: string; type: 'buffer'; features: GeoFeature[]; crs: string; distanceM: number; dissolve: boolean }
  | { id: string; type: 'dissolve'; features: GeoFeature[]; field: string | null }
  | { id: string; type: 'export'; groups: ExportGroup[]; options: ExportOptions };

export type WorkerOut =
  | { id: string; ok: true; result: unknown }
  | { id: string; ok: false; error: string };

/** A progress message (percent 0..100). */
export type WorkerProgress = { id: string; progress: number };

/** Pure message handler (exported so it can be unit-tested without a Worker). */
export function handleWorkerMessage(msg: WorkerIn): WorkerOut {
  try {
    if (msg.type === 'simplify') {
      return { id: msg.id, ok: true, result: geospatialService.previewSimplification(msg.features, msg.config, msg.crs) };
    }
    if (msg.type === 'clean') {
      const report = geospatialService.applyCleaningDetailed(msg.features, msg.operationId, msg.params, msg.crs);
      return { id: msg.id, ok: true, result: report };
    }
    return { id: (msg as { id: string }).id, ok: false, error: 'Unknown message type' };
  } catch (err) {
    return {
      id: (msg as { id: string }).id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Handler for every message type. `post` receives progress messages (at most one per percent point).
 * Never rejects: failures come back as `{ ok: false, error }`.
 */
export async function handleWorkerMessageAsync(msg: WorkerIn, post: (p: WorkerProgress) => void = () => undefined): Promise<WorkerOut> {
  const id = (msg as { id: string }).id;
  let lastPct = -1;
  const report = (fraction: number): void => {
    const pct = Math.max(0, Math.min(100, Math.floor(fraction * 100)));
    if (pct > lastPct) {
      lastPct = pct;
      post({ id, progress: pct });
    }
  };
  try {
    if (msg.locale && msg.locale !== getLocale()) await setLocale(msg.locale);
    if (msg.type === 'export') {
      return { id, ok: true, result: buildExportFile(msg.groups, msg.options, report) };
    }
    await loadClipper(); // unions (dissolve, slivers, merged buffers) need it; a no-op after the first message
    if (msg.type === 'buffer') {
      const result = await bufferFeatures(msg.features, msg.crs, {
        distanceM: msg.distanceM,
        dissolve: msg.dissolve,
        onProgress: report,
      });
      return { id, ok: true, result };
    }
    if (msg.type === 'dissolve') {
      return { id, ok: true, result: dissolveFeatures(msg.features, msg.field, report) };
    }
    return handleWorkerMessage(msg);
  } catch (err) {
    return { id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

if (typeof self !== 'undefined' && typeof (self as { postMessage?: unknown }).postMessage === 'function' && typeof window === 'undefined') {
  self.onmessage = (ev: MessageEvent<WorkerIn>) => {
    void handleWorkerMessageAsync(ev.data, (p) => (self as unknown as Worker).postMessage(p)).then((out) => {
      // an exported file travels as a transferred ArrayBuffer: moved, not copied
      const buf = out.ok ? (out.result as { buffer?: unknown } | null)?.buffer : undefined;
      (self as unknown as Worker).postMessage(out, buf instanceof ArrayBuffer ? [buf] : []);
    });
  };
}
