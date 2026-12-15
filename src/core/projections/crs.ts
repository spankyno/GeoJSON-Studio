/**
 * CRS registry and transforms (proj4).
 *
 * Every supported CRS is declared once in CRS_REGISTRY. To add one, add an entry:
 * nothing else in the app needs to change (selectors, export, reprojection and the
 * metric frame used by the tools are all derived from the registry).
 */
import { msg, t, type MessageKey } from '../../i18n';
import proj4 from 'proj4';

export type CrsKind = 'geographic' | 'projected';

export interface CrsDefinition {
  code: string; // 'EPSG:25830'
  label: string;
  /** Translated name, for the labels that contain words (the others are just code names). */
  labelKey?: MessageKey;
  kind: CrsKind;
  /** Linear unit of the axes ('degree' for geographic CRS). */
  unit: 'degree' | 'metre';
  proj4: string;
  /** Rough area of use, used only to guess the CRS of files that do not declare it. */
  note?: string;
}

const ETRS = '+ellps=GRS80 +towgs84=0,0,0,0,0,0,0';

export const CRS_REGISTRY: readonly CrsDefinition[] = [
  {
    code: 'EPSG:4326',
    label: 'WGS 84 (geográficas)',
    labelKey: msg('crs.wgs84_geograficas'),
    kind: 'geographic',
    unit: 'degree',
    proj4: '+proj=longlat +datum=WGS84 +no_defs',
  },
  {
    code: 'EPSG:4258',
    label: 'ETRS89 (geográficas)',
    labelKey: msg('crs.etrs89_geograficas'),
    kind: 'geographic',
    unit: 'degree',
    proj4: `+proj=longlat ${ETRS} +no_defs`,
  },
  {
    code: 'EPSG:4081',
    label: 'REGCAN95 (geográficas, Canarias)',
    labelKey: msg('crs.regcan95_geograficas'),
    kind: 'geographic',
    unit: 'degree',
    proj4: `+proj=longlat ${ETRS} +no_defs`,
  },
  {
    code: 'EPSG:3857',
    label: 'Web Mercator',
    kind: 'projected',
    unit: 'metre',
    proj4: '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs',
  },
  {
    code: 'EPSG:25829',
    label: 'ETRS89 / UTM 29N',
    kind: 'projected',
    unit: 'metre',
    proj4: `+proj=utm +zone=29 ${ETRS} +units=m +no_defs`,
  },
  {
    code: 'EPSG:25830',
    label: 'ETRS89 / UTM 30N',
    kind: 'projected',
    unit: 'metre',
    proj4: `+proj=utm +zone=30 ${ETRS} +units=m +no_defs`,
  },
  {
    code: 'EPSG:25831',
    label: 'ETRS89 / UTM 31N',
    kind: 'projected',
    unit: 'metre',
    proj4: `+proj=utm +zone=31 ${ETRS} +units=m +no_defs`,
  },
  // EPSG:3042 is UTM 30N with authority axis order N,E. GIS files and GeoJSON use X=easting, Y=northing,
  // so it is handled like 25830 (same numbers).
  {
    code: 'EPSG:3042',
    label: 'ETRS89 / UTM 30N (N-E)',
    kind: 'projected',
    unit: 'metre',
    proj4: `+proj=utm +zone=30 ${ETRS} +units=m +no_defs`,
  },
  {
    code: 'EPSG:4082',
    label: 'REGCAN95 / UTM 27N',
    kind: 'projected',
    unit: 'metre',
    proj4: `+proj=utm +zone=27 ${ETRS} +units=m +no_defs`,
  },
  {
    code: 'EPSG:4083',
    label: 'REGCAN95 / UTM 28N',
    kind: 'projected',
    unit: 'metre',
    proj4: `+proj=utm +zone=28 ${ETRS} +units=m +no_defs`,
  },
  {
    code: 'EPSG:32628',
    label: 'WGS 84 / UTM 28N',
    kind: 'projected',
    unit: 'metre',
    proj4: '+proj=utm +zone=28 +datum=WGS84 +units=m +no_defs',
  },
  {
    code: 'EPSG:3035',
    label: 'ETRS89-LAEA Europa',
    labelKey: msg('crs.etrs89_laea_europa'),
    kind: 'projected',
    unit: 'metre',
    proj4: `+proj=laea +lat_0=52 +lon_0=10 +x_0=4321000 +y_0=3210000 ${ETRS} +units=m +no_defs`,
  },
];

const BY_CODE = new Map(CRS_REGISTRY.map((c) => [c.code, c]));
for (const c of CRS_REGISTRY) proj4.defs(c.code, c.proj4);

export const SUPPORTED_EXPORT_CRS: readonly string[] = CRS_REGISTRY.map((c) => c.code);

/** Display name of a CRS in the active language (falls back to the code for unknown CRS). */
export function crsLabel(code: string): string {
  const def = CRS_REGISTRY.find((c) => c.code === code);
  return def ? (def.labelKey ? t(def.labelKey) : def.label) : code;
}

/** Normalise any CRS spelling (EPSG:25830, urn:ogc:def:crs:EPSG::25830, CRS84, WGS84, 900913...) to 'EPSG:n'. */
export function normalizeCrs(crs: string): string {
  const u = (crs ?? '').toUpperCase().replace(/\s/g, '');
  if (!u) return 'EPSG:4326';
  if (u.includes('CRS84') || u === 'WGS84') return 'EPSG:4326';
  if (u.includes('900913') || u.includes('WEBMERCATOR')) return 'EPSG:3857';
  const utm = u.match(/^UTM(29|30|31)$/);
  if (utm) return `EPSG:258${utm[1]}`;
  // EPSG:4326 · EPSG::4326 · .../crs/EPSG/0/4326 · urn:ogc:def:crs:EPSG:6.6:4326
  const epsg = u.match(/EPSG(?:[:/]\d{1,3}(?:\.\d+)*(?=[:/]))?[^0-9]*(\d{4,6})/) ?? u.match(/^(\d{4,6})$/);
  if (epsg) return `EPSG:${epsg[1]}`;
  return crs;
}

/** UTM CRS offered when the zone of a file cannot be deduced (EPSG:3042 is a duplicate of 25830). */
export function utmCandidates(): CrsDefinition[] {
  return CRS_REGISTRY.filter((c) => c.proj4.includes('+proj=utm') && c.code !== 'EPSG:3042');
}

export function getCrsDefinition(crs: string): CrsDefinition | null {
  return BY_CODE.get(normalizeCrs(crs)) ?? null;
}

export function isSupportedCrs(crs: string): boolean {
  return getCrsDefinition(crs) !== null;
}

export function isGeographicCrs(crs: string): boolean {
  return (getCrsDefinition(crs)?.kind ?? 'geographic') === 'geographic';
}

type Converter = { forward: (p: number[]) => number[] };
const converters = new Map<string, Converter>();

function getConverter(from: string, to: string): Converter {
  const key = `${from}>${to}`;
  let c = converters.get(key);
  if (!c) {
    c = proj4(from, to) as unknown as Converter;
    converters.set(key, c);
  }
  return c;
}

export function transformPosition(pos: number[], fromCrs: string, toCrs: string): number[] {
  const from = normalizeCrs(fromCrs);
  const to = normalizeCrs(toCrs);
  if (from === to || !BY_CODE.has(from) || !BY_CODE.has(to)) return pos;
  const [x, y] = getConverter(from, to).forward([pos[0], pos[1]]);
  return [x, y, ...pos.slice(2)];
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

/** Any supported CRS position -> WGS84 lon/lat */
export function toWgs84(pos: number[], fromCrs: string): [number, number] {
  const [x, y] = transformPosition(pos, fromCrs, 'EPSG:4326');
  return [x, y];
}

/** WGS84 lon/lat -> target CRS */
export function fromWgs84(lon: number, lat: number, toCrs: string): [number, number] {
  const [x, y] = transformPosition([lon, lat], 'EPSG:4326', toCrs);
  return [x, y];
}

export function lonLatToWebMercator(lon: number, lat: number): [number, number] {
  return fromWgs84(lon, lat, 'EPSG:3857');
}

export function webMercatorToLonLat(x: number, y: number): [number, number] {
  return toWgs84([x, y], 'EPSG:3857');
}

export function reprojectGeometry(
  geometry: { type: string; coordinates?: unknown; geometries?: unknown[] } | null,
  fromCrs: string,
  toCrs: string,
): typeof geometry {
  if (!geometry) return geometry;
  if (normalizeCrs(fromCrs) === normalizeCrs(toCrs)) return geometry;
  if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
    return {
      ...geometry,
      geometries: geometry.geometries.map((g) => reprojectGeometry(g as typeof geometry, fromCrs, toCrs)),
    };
  }
  if (geometry.coordinates != null) {
    return { ...geometry, coordinates: transformCoords(geometry.coordinates, fromCrs, toCrs) };
  }
  return geometry;
}

// ---------------------------------------------------------------------------
// CRS detection for files that do not declare one
// ---------------------------------------------------------------------------

export interface CrsGuess {
  crs: string;
  /** true when the CRS was inferred from the coordinate values, not declared by the file. */
  assumed: boolean;
  warning?: string;
  /** true when the guess is a UTM zone: the zone cannot be deduced, so the user should confirm it. */
  needsConfirmation?: boolean;
}

/** Collect min/max of the first positions found (cheap sampling, enough to classify magnitudes). */
function sampleExtent(features: Array<{ geometry?: { coordinates?: unknown } | null }>) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  let seen = 0;
  const visit = (c: unknown): void => {
    if (seen > 5000 || !Array.isArray(c)) return;
    if (typeof c[0] === 'number' && typeof c[1] === 'number') {
      seen++;
      if (c[0] < minX) minX = c[0];
      if (c[0] > maxX) maxX = c[0];
      if (c[1] < minY) minY = c[1];
      if (c[1] > maxY) maxY = c[1];
      return;
    }
    for (const x of c) visit(x);
  };
  for (const f of features) if (f.geometry?.coordinates) visit(f.geometry.coordinates);
  return seen === 0 ? null : { minX, minY, maxX, maxY };
}

/**
 * Decide the CRS of an imported layer.
 * - A declared, supported CRS wins.
 * - A declared but unsupported CRS is kept as text and reported (it cannot be transformed).
 * - With no declaration, coordinates inside ±180/±90 are WGS84; otherwise the magnitudes
 *   suggest a projected CRS and the layer is flagged as "assumed" so the user can fix it.
 */
export function detectCrs(features: Array<{ geometry?: { coordinates?: unknown } | null }>, declared?: string): CrsGuess {
  if (declared) {
    const norm = normalizeCrs(declared);
    if (isSupportedCrs(norm)) return { crs: norm, assumed: false };
    return {
      crs: norm,
      assumed: false,
      warning: t('crs.warn_no_soportado', { declared }),
    };
  }
  const ext = sampleExtent(features);
  if (!ext) return { crs: 'EPSG:4326', assumed: false };
  const inDegrees = ext.minX >= -180 && ext.maxX <= 180 && ext.minY >= -90 && ext.maxY <= 90;
  if (inDegrees) return { crs: 'EPSG:4326', assumed: false };

  if (Math.abs(ext.minX) <= 20037509 && Math.abs(ext.maxX) <= 20037509 && (ext.minX < 0 || ext.maxX > 1_000_000)) {
    return {
      crs: 'EPSG:3857',
      assumed: true,
      warning: t('crs.warn_web_mercator'),
    };
  }
  if (ext.minX >= 100_000 && ext.maxX <= 900_000 && ext.minY >= 0 && ext.maxY <= 10_000_000) {
    const canarias = ext.minY >= 2_900_000 && ext.maxY <= 3_400_000;
    const crs = canarias ? 'EPSG:4083' : 'EPSG:25830';
    return {
      crs,
      assumed: true,
      needsConfirmation: true,
      warning: t('crs.warn_utm', { crs, label: crsLabel(crs) }),
    };
  }
  return {
    crs: 'EPSG:4326',
    assumed: true,
    warning: t('crs.warn_desconocido'),
  };
}
