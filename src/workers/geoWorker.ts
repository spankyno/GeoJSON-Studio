/**
 * Geospatial worker: runs the SAME code as the main thread (geospatialService) off the UI thread,
 * so results never depend on whether a layer happened to be processed here or not.
 *
 * Protocol:
 *   { id, type: 'simplify', features, config }
 *   { id, type: 'clean', features, operationId, params }
 * Response:
 *   { id, ok: true, result } | { id, ok: false, error }
 */
import { geospatialService } from '../services/geospatialService';
import type {
  CleaningOperationId,
  CleaningParams,
  GeoFeature,
  SimplificationConfig,
} from '../types/gis';

export type WorkerIn =
  | { id: string; type: 'simplify'; features: GeoFeature[]; config: SimplificationConfig; crs?: string }
  | {
      id: string;
      type: 'clean';
      features: GeoFeature[];
      operationId: CleaningOperationId;
      params: CleaningParams;
      crs?: string;
    };

export type WorkerOut =
  | { id: string; ok: true; result: unknown }
  | { id: string; ok: false; error: string };

/** Pure message handler (exported so it can be unit-tested without a Worker). */
export function handleWorkerMessage(msg: WorkerIn): WorkerOut {
  try {
    if (msg.type === 'simplify') {
      return { id: msg.id, ok: true, result: geospatialService.previewSimplification(msg.features, msg.config, msg.crs) };
    }
    if (msg.type === 'clean') {
      const features = geospatialService.applyCleaning(msg.features, msg.operationId, msg.params, msg.crs);
      return { id: msg.id, ok: true, result: { features } };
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

if (typeof self !== 'undefined' && typeof (self as { postMessage?: unknown }).postMessage === 'function' && typeof window === 'undefined') {
  self.onmessage = (ev: MessageEvent<WorkerIn>) => {
    (self as unknown as Worker).postMessage(handleWorkerMessage(ev.data));
  };
}
