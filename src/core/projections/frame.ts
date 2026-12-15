/**
 * Metric frame: converts coordinate differences expressed in a layer's CRS into metres.
 *
 * Tools (simplification, cleaning, selection...) take their parameters in metres. A frame is just
 * a pair of per-axis scale factors (metres per coordinate unit) valid around the layer's centre,
 * so vertices are never modified: distances/areas are computed on scaled differences.
 *
 *  - geographic CRS: metres per degree of longitude/latitude at the layer's latitude
 *  - Web Mercator: scale of the projection at the layer's latitude (cos φ)
 *  - other projected CRS (UTM, LAEA...): 1 (units are metres)
 */
import { getCrsDefinition, normalizeCrs, toWgs84 } from './crs';

export interface MetricFrame {
  /** metres per unit along X */
  sx: number;
  /** metres per unit along Y */
  sy: number;
}

export const IDENTITY_FRAME: MetricFrame = { sx: 1, sy: 1 };

/** WGS84 metres per degree (series expansion, error < 1 cm per degree). */
export function metersPerDegree(latDeg: number): MetricFrame {
  const p = (latDeg * Math.PI) / 180;
  const sy = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p) - 0.0023 * Math.cos(6 * p);
  const sx = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p);
  return { sx, sy };
}

function centre(features: Array<{ geometry?: { coordinates?: unknown } | null }>): [number, number] | null {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  let any = false;
  const visit = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number' && typeof c[1] === 'number') {
      any = true;
      if (c[0] < minX) minX = c[0];
      if (c[0] > maxX) maxX = c[0];
      if (c[1] < minY) minY = c[1];
      if (c[1] > maxY) maxY = c[1];
      return;
    }
    for (const x of c) visit(x);
  };
  for (const f of features) if (f.geometry?.coordinates) visit(f.geometry.coordinates);
  return any ? [(minX + maxX) / 2, (minY + maxY) / 2] : null;
}

export function getMetricFrame(features: Array<{ geometry?: { coordinates?: unknown } | null }>, crs: string): MetricFrame {
  const def = getCrsDefinition(crs);
  const c = centre(features);
  if (!def || !c) return IDENTITY_FRAME;
  if (def.kind === 'geographic') {
    const lat = Math.max(-89, Math.min(89, c[1]));
    return metersPerDegree(lat);
  }
  if (normalizeCrs(crs) === 'EPSG:3857') {
    const [, lat] = toWgs84(c, 'EPSG:3857');
    const k = Math.cos((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
    return { sx: k, sy: k };
  }
  return IDENTITY_FRAME;
}

export function distanceM(a: number[], b: number[], f: MetricFrame): number {
  return Math.hypot((a[0] - b[0]) * f.sx, (a[1] - b[1]) * f.sy);
}

/** Convert an area computed in coordinate units² into m². */
export function areaToM2(area: number, f: MetricFrame): number {
  return area * f.sx * f.sy;
}
