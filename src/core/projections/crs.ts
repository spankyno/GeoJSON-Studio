/**
 * Lightweight CRS transforms for browser use.
 * Built-in: EPSG:4326 <-> EPSG:3857 and approx UTM/ETRS89 zones 29–31 (WGS84 ellipsoid).
 */

const WEB_MERCATOR_MAX = 20037508.34;

export function lonLatToWebMercator(lon: number, lat: number): [number, number] {
  const x = (lon * WEB_MERCATOR_MAX) / 180;
  let y = Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) / (Math.PI / 180);
  y = (y * WEB_MERCATOR_MAX) / 180;
  return [x, y];
}

export function webMercatorToLonLat(x: number, y: number): [number, number] {
  const lon = (x / WEB_MERCATOR_MAX) * 180;
  let lat = (y / WEB_MERCATOR_MAX) * 180;
  lat = (180 / Math.PI) * (2 * Math.atan(Math.exp((lat * Math.PI) / 180)) - Math.PI / 2);
  return [lon, lat];
}

export function normalizeCrs(crs: string): string {
  const u = crs.toUpperCase().replace(/\s/g, '');
  if (u.includes('4326') || u.includes('WGS84') || u.includes('CRS84')) return 'EPSG:4326';
  if (u.includes('3857') || u.includes('900913') || u.includes('WEBMERCATOR')) return 'EPSG:3857';
  if (u.includes('25830') || u.includes('UTM30')) return 'EPSG:25830';
  if (u.includes('25829') || u.includes('UTM29')) return 'EPSG:25829';
  if (u.includes('25831') || u.includes('UTM31')) return 'EPSG:25831';
  return crs;
}

function utmZone(crs: string): number | null {
  const n = normalizeCrs(crs);
  if (n === 'EPSG:25829') return 29;
  if (n === 'EPSG:25830') return 30;
  if (n === 'EPSG:25831') return 31;
  return null;
}

/** Forward: lon/lat degrees → UTM (easting, northing) */
function lonLatToUtm(lon: number, lat: number, zone: number): [number, number] {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const latR = (lat * Math.PI) / 180;
  const lonR = (lon * Math.PI) / 180;
  const lon0 = (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(latR) ** 2);
  const T = Math.tan(latR) ** 2;
  const C = (e2 / (1 - e2)) * Math.cos(latR) ** 2;
  const A = Math.cos(latR) * (lonR - lon0);
  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * latR -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * latR) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * latR) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * latR));
  const ePrime2 = e2 / (1 - e2);
  const x =
    k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ePrime2) * A ** 5) / 120) +
    500000;
  const y =
    k0 *
    (M +
      N *
        Math.tan(latR) *
        (A ** 2 / 2 +
          ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 +
          ((61 - 58 * T + T ** 2 + 600 * C - 330 * ePrime2) * A ** 6) / 720));
  return [x, y];
}

/** Inverse UTM → lon/lat (WGS84 ellipsoid approximation) */
function utmToLonLat(easting: number, northing: number, zone: number): [number, number] {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const x = easting - 500000;
  const y = northing;
  const lon0 = ((zone - 1) * 6 - 180 + 3) * (Math.PI / 180);
  const M = y / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu);
  const ePrime2 = e2 / (1 - e2);
  const N1 = a / Math.sqrt(1 - e2 * Math.sin(phi1) ** 2);
  const T1 = Math.tan(phi1) ** 2;
  const C1 = ePrime2 * Math.cos(phi1) ** 2;
  const R1 = (a * (1 - e2)) / Math.pow(1 - e2 * Math.sin(phi1) ** 2, 1.5);
  const D = x / (N1 * k0);
  const lat =
    phi1 -
    ((N1 * Math.tan(phi1)) / R1) *
      (D ** 2 / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ePrime2) * D ** 4) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ePrime2 - 3 * C1 ** 2) * D ** 6) / 720);
  const lon =
    lon0 +
    (D -
      ((1 + 2 * T1 + C1) * D ** 3) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ePrime2 + 24 * T1 ** 2) * D ** 5) / 120) /
      Math.cos(phi1);
  return [(lon * 180) / Math.PI, (lat * 180) / Math.PI];
}

/** Convert any supported CRS position to WGS84 lon/lat */
export function toWgs84(pos: number[], fromCrs: string): [number, number] {
  const from = normalizeCrs(fromCrs);
  const x = pos[0];
  const y = pos[1];
  if (from === 'EPSG:4326') return [x, y];
  if (from === 'EPSG:3857') return webMercatorToLonLat(x, y);
  const zone = utmZone(from);
  if (zone) return utmToLonLat(x, y, zone);
  return [x, y];
}

/** Convert WGS84 lon/lat to target CRS */
export function fromWgs84(lon: number, lat: number, toCrs: string): [number, number] {
  const to = normalizeCrs(toCrs);
  if (to === 'EPSG:4326') return [lon, lat];
  if (to === 'EPSG:3857') return lonLatToWebMercator(lon, lat);
  const zone = utmZone(to);
  if (zone) return lonLatToUtm(lon, lat, zone);
  return [lon, lat];
}

export function transformPosition(pos: number[], fromCrs: string, toCrs: string): number[] {
  const from = normalizeCrs(fromCrs);
  const to = normalizeCrs(toCrs);
  if (from === to) return pos;
  const rest = pos.slice(2);
  const [lon, lat] = toWgs84(pos, from);
  const [x, y] = fromWgs84(lon, lat, to);
  return [x, y, ...rest];
}

export function transformCoords(coords: unknown, fromCrs: string, toCrs: string): unknown {
  if (typeof coords === 'number') return coords;
  if (Array.isArray(coords)) {
    if (coords.length >= 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      return transformPosition(coords as number[], fromCrs, toCrs);
    }
    return coords.map((c) => transformCoords(c, fromCrs, toCrs));
  }
  return coords;
}

export function reprojectGeometry(
  geometry: { type: string; coordinates?: unknown; geometries?: unknown[] } | null,
  fromCrs: string,
  toCrs: string
): typeof geometry {
  if (!geometry) return geometry;
  if (normalizeCrs(fromCrs) === normalizeCrs(toCrs)) return geometry;
  if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
    return {
      ...geometry,
      geometries: geometry.geometries.map((g) =>
        reprojectGeometry(g as typeof geometry, fromCrs, toCrs)
      ),
    };
  }
  if (geometry.coordinates != null) {
    return {
      ...geometry,
      coordinates: transformCoords(geometry.coordinates, fromCrs, toCrs),
    };
  }
  return geometry;
}

export const SUPPORTED_EXPORT_CRS = [
  'EPSG:4326',
  'EPSG:3857',
  'EPSG:25829',
  'EPSG:25830',
  'EPSG:25831',
] as const;

export const CRS_LABELS: Record<string, string> = {
  'EPSG:4326': 'WGS 84 (geográficas)',
  'EPSG:3857': 'Web Mercator',
  'EPSG:25829': 'ETRS89 / UTM 29N',
  'EPSG:25830': 'ETRS89 / UTM 30N',
  'EPSG:25831': 'ETRS89 / UTM 31N',
};
