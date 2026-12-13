/**
 * Derived-geometry operations: buffer and dissolve. Both return NEW features in the layer CRS and
 * never modify their input.
 *
 *  - Buffer distance is always in real metres, whatever the layer CRS. Each feature is moved to
 *    WGS84, buffered in a local ellipsoidal metric projection (see core/geometry/bufferEngine.ts)
 *    and moved back. The buffer engine (JSTS, heavy) is loaded on demand the first time it is used.
 *  - Dissolve merges polygons into one geometry per group with a polygon union.
 */
import type { GeoFeature, GeoGeometry, PropertyValue } from '../types/gis';
import { normalizeCrs, reprojectGeometry } from '../core/projections/crs';
import { partsToGeometry, polygonalParts, unionMany, type MultiPolygonCoords } from '../core/geometry/polygonOps';
import { bufferWgs84Geometry } from '../core/geometry/bufferEngine';
import { t } from '../i18n';
import { formatInteger } from '../i18n/format';

export const MAX_BUFFER_M = 1_000_000;

export interface BufferOptions {
  /** Buffer distance in metres (> 0). */
  distanceM: number;
  /** Merge all the buffers into a single geometry (overlaps dissolved). */
  dissolve: boolean;
  /** Segments per quarter circle (default 16). */
  steps?: number;
  /** Called with a fraction in [0, 1] as the work advances. */
  onProgress?: (fraction: number) => void;
  /**
   * Hand control back to the browser at least this often (ms). Only useful on the main thread,
   * where a long loop would freeze the page; a worker does not need it. 0 / undefined = never.
   */
  yieldMs?: number;
}

export interface BufferResult {
  features: GeoFeature[];
  /** Features without geometry. */
  skipped: number;
  /** Features whose buffer could not be computed. */
  failed: number;
}

/** Lets the event loop run (paint, input) without the 4 ms clamp of nested setTimeout hurting much. */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function bufferFeatures(
  features: GeoFeature[],
  layerCrs: string,
  options: BufferOptions
): Promise<BufferResult> {
  const { distanceM, dissolve } = options;
  if (!Number.isFinite(distanceM) || distanceM <= 0 || distanceM > MAX_BUFFER_M) {
    throw new Error(t('geometryOps.la_distancia_del_buffer_debe', { MAX_BUFFER_M: formatInteger(MAX_BUFFER_M) }));
  }
  const steps = options.steps ?? 16;
  const crs = normalizeCrs(layerCrs || 'EPSG:4326');

  const out: GeoFeature[] = [];
  let skipped = 0;
  let failed = 0;

  // With "merge overlaps" the final union is a share of the work: per-feature work is 0..0.7, union 0.7..1
  const featureShare = dissolve ? 0.7 : 1;
  let lastYield = performance.now();

  for (let idx = 0; idx < features.length; idx++) {
    const f = features[idx];
    options.onProgress?.((idx / Math.max(1, features.length)) * featureShare);
    if (options.yieldMs && performance.now() - lastYield >= options.yieldMs) {
      await yieldToEventLoop();
      lastYield = performance.now();
    }
    if (!f.geometry) {
      skipped++;
      continue;
    }
    try {
      const wgs = reprojectGeometry(f.geometry as never, crs, 'EPSG:4326') as GeoGeometry;
      const buffered = await bufferWgs84Geometry(wgs, distanceM, steps);
      if (!buffered) {
        failed++;
        continue;
      }
      out.push({
        type: 'Feature',
        id: `buffer_${f.id ?? idx + 1}`,
        properties: { ...f.properties, buffer_m: distanceM },
        geometry: reprojectGeometry(buffered as never, 'EPSG:4326', crs) as GeoGeometry,
      });
    } catch {
      failed++;
    }
  }

  options.onProgress?.(dissolve ? 0.7 : 1);
  if (!dissolve || out.length === 0) return { features: out, skipped, failed };

  const parts = out
    .map((f) => polygonalParts(f.geometry))
    .filter((p): p is MultiPolygonCoords => p !== null);
  const merged = unionMany(parts, (fr) => options.onProgress?.(0.7 + 0.3 * fr));
  const geometry = partsToGeometry(merged, true);
  if (!geometry) return { features: [], skipped, failed: failed + out.length };
  return {
    features: [
      {
        type: 'Feature',
        id: 'buffer_dissolved',
        properties: { buffer_m: distanceM, source_features: out.length },
        geometry,
      },
    ],
    skipped,
    failed,
  };
}

export interface DissolveResult {
  features: GeoFeature[];
  /** Polygonal features that went into the result. */
  merged: number;
  /** Features that are not polygons (they cannot be dissolved). */
  skippedNonPolygon: number;
  /** Groups whose union failed (malformed geometry). */
  failedGroups: number;
}

/**
 * Dissolve polygon features. With `field`, one output feature per distinct value of that
 * attribute (missing values form their own group); without it, a single feature with everything.
 * Output attributes: the grouping field (if any) and `_count`, the number of merged features.
 */
export function dissolveFeatures(
  features: GeoFeature[],
  field: string | null,
  onProgress?: (fraction: number) => void
): DissolveResult {
  const groups = new Map<string, { value: PropertyValue; parts: MultiPolygonCoords[]; count: number }>();
  let skippedNonPolygon = 0;
  let merged = 0;

  for (const f of features) {
    const parts = polygonalParts(f.geometry);
    if (!parts) {
      if (f.geometry) skippedNonPolygon++;
      continue;
    }
    const raw = field ? f.properties?.[field] : null;
    const key = field ? (raw === null || raw === undefined ? '\u0000null' : `${typeof raw}:${String(raw)}`) : 'all';
    let g = groups.get(key);
    if (!g) {
      g = { value: field ? (raw as PropertyValue) ?? null : null, parts: [], count: 0 };
      groups.set(key, g);
    }
    g.parts.push(parts);
    g.count++;
    merged++;
  }

  const out: GeoFeature[] = [];
  let failedGroups = 0;
  let n = 0;
  let doneWeight = 0; // polygons in the groups already finished: progress is weighted by size
  for (const g of groups.values()) {
    try {
      const geometry = partsToGeometry(
        unionMany(g.parts, (fr) => onProgress?.((doneWeight + g.count * fr) / Math.max(1, merged))),
        true
      );
      if (!geometry) {
        failedGroups++;
        continue;
      }
      n++;
      out.push({
        type: 'Feature',
        id: `dissolved_${n}`,
        properties: field ? { [field]: g.value, _count: g.count } : { _count: g.count },
        geometry,
      });
    } catch {
      failedGroups++;
    }
    doneWeight += g.count;
    onProgress?.(doneWeight / Math.max(1, merged));
  }
  return { features: out, merged, skippedNonPolygon, failedGroups };
}
