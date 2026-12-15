/**
 * The whole export, as one function that runs identically in the worker and (as a fallback) on the
 * main thread: reproject layers to WGS84 when several are merged, build the text, encode it as UTF-8.
 *
 * Why this lives in the worker (2.8): turning 50 000+ features into text takes seconds, more than the
 * time `postMessage` needs to copy them, and the result is handed back as a transferred ArrayBuffer
 * (no copy, and no giant string on the main thread).
 */
import { normalizeCrs, reprojectGeometry } from '../projections/crs';
import { generateExportContent } from './generate';
import type { ExportOptions, GeoFeature } from '../../types/gis';

/** Features that share a CRS. `scope: 'all'` exports one group per layer. */
export interface ExportGroup {
  crs: string;
  features: GeoFeature[];
}

export interface ExportFileData {
  /** The file, UTF-8 encoded. */
  buffer: ArrayBuffer;
  mimeType: string;
  ext: string;
  warnings: string[];
  featureCount: number;
}

const encoder = new TextEncoder();

/** `scope: 'all'` merges layers of different CRS: every one is converted to WGS84 first. */
export function mergeGroups(groups: ExportGroup[], onProgress?: (fraction: number) => void): GeoFeature[] {
  const total = Math.max(
    1,
    groups.reduce((n, g) => n + g.features.length, 0),
  );
  let done = 0;
  const out: GeoFeature[] = [];
  for (const g of groups) {
    const needs = normalizeCrs(g.crs) !== 'EPSG:4326';
    for (const f of g.features) {
      out.push(needs ? { ...f, geometry: reprojectGeometry(f.geometry, g.crs, 'EPSG:4326') as GeoFeature['geometry'] } : f);
      if (onProgress && ++done % 2000 === 0) onProgress(done / total);
    }
  }
  return out;
}

/**
 * @param onProgress 0..1 over the whole job
 */
export function buildExportFile(groups: ExportGroup[], options: ExportOptions, onProgress?: (fraction: number) => void): ExportFileData {
  const merge = options.scope === 'all';
  // merging takes the first 10 % of the job when it is needed
  const mergeShare = merge && groups.some((g) => normalizeCrs(g.crs) !== 'EPSG:4326') ? 0.1 : 0;
  const features = merge
    ? mergeGroups(groups, mergeShare ? (p) => onProgress?.(p * mergeShare) : undefined)
    : groups.flatMap((g) => g.features);
  const sourceCrs = merge ? 'EPSG:4326' : normalizeCrs(groups[0]?.crs ?? 'EPSG:4326');
  const res = generateExportContent(
    features,
    { ...options, sourceCrs },
    onProgress ? (p) => onProgress(mergeShare + p * (0.97 - mergeShare)) : undefined,
  );
  const bytes = encoder.encode(res.content);
  onProgress?.(1);
  // `.buffer` of a fresh Uint8Array is exactly its bytes
  return {
    buffer: bytes.buffer as ArrayBuffer,
    mimeType: res.mimeType,
    ext: res.ext,
    warnings: res.warnings,
    featureCount: features.length,
  };
}
