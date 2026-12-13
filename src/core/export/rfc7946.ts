/**
 * Helpers for a strict RFC 7946 GeoJSON export:
 *  - WGS84 only, no `crs` member (removed from the standard);
 *  - polygon rings follow the right-hand rule (§3.1.6): exterior counter-clockwise, holes clockwise;
 *  - coordinates are finite and inside the WGS84 range, otherwise the caller is told.
 */
import type { GeoFeature, GeoGeometry } from '../../types/gis';
import { t } from '../../i18n';

/** Shoelace signed area: > 0 for a counter-clockwise ring. */
function signedArea(ring: number[][]): number {
  let s = 0;
  for (let i = 0, n = ring.length - 1; i < n; i++) s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return s / 2;
}

function orientRing(ring: number[][], ccw: boolean): number[][] {
  if (ring.length < 4) return ring;
  const a = signedArea(ring);
  if (a === 0 || a > 0 === ccw) return ring;
  return ring.slice().reverse();
}

function orientPolygon(rings: number[][][]): number[][][] {
  return rings.map((r, i) => orientRing(r, i === 0));
}

/** Same geometry with every polygon wound by the right-hand rule. Other types are returned as they are. */
export function rewindGeometry(g: GeoGeometry | null): GeoGeometry | null {
  if (!g) return g;
  if (g.type === 'Polygon' && Array.isArray(g.coordinates)) {
    return { ...g, coordinates: orientPolygon(g.coordinates as number[][][]) };
  }
  if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) {
    return { ...g, coordinates: (g.coordinates as number[][][][]).map(orientPolygon) };
  }
  if (g.type === 'GeometryCollection' && g.geometries) {
    return { ...g, geometries: g.geometries.map((x) => rewindGeometry(x) as GeoGeometry) };
  }
  return g;
}

export interface Wgs84Issues {
  /** Features with a NaN / Infinity coordinate (JSON would write them as null). */
  nonFinite: number;
  /** Features with a longitude outside ±180 or a latitude outside ±90. */
  outOfRange: number;
}

function scan(coords: unknown, state: { bad: boolean; range: boolean }): void {
  if (!Array.isArray(coords) || state.bad) return;
  if (typeof coords[0] === 'number') {
    const [x, y] = coords as number[];
    if (!Number.isFinite(x) || !Number.isFinite(y)) state.bad = true;
    else if (Math.abs(x) > 180 || Math.abs(y) > 90) state.range = true;
    return;
  }
  for (const c of coords) scan(c, state);
}

function scanGeometry(g: GeoGeometry | null, state: { bad: boolean; range: boolean }): void {
  if (!g) return;
  if (g.type === 'GeometryCollection') g.geometries?.forEach((x) => scanGeometry(x, state));
  else scan(g.coordinates, state);
}

export function wgs84Issues(features: GeoFeature[]): Wgs84Issues {
  let nonFinite = 0;
  let outOfRange = 0;
  for (const f of features) {
    const s = { bad: false, range: false };
    scanGeometry(f.geometry, s);
    if (s.bad) nonFinite++;
    else if (s.range) outOfRange++;
  }
  return { nonFinite, outOfRange };
}

export function wgs84Warnings(issues: Wgs84Issues): string[] {
  const out: string[] = [];
  if (issues.nonFinite) out.push(t('rfc7946.registro_s_con_coordenadas_no', { nonFinite: issues.nonFinite }));
  if (issues.outOfRange) {
    out.push(
      t('rfc7946.registro_s_con_coordenadas_fuera', { outOfRange: issues.outOfRange })
    );
  }
  return out;
}
