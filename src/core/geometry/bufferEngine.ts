/**
 * Buffer engine: JSTS (a port of the JTS/GEOS buffer algorithm) run in a LOCAL metric projection.
 *
 * Each geometry is moved from WGS84 to an azimuthal-equidistant projection on the WGS84 ellipsoid
 * centred on the geometry (proj4 `aeqd`). Distances from the centre are exact there and the
 * distortion stays negligible over the extent of a typical feature, so a buffer of N metres really
 * is N metres (unlike a spherical model, which is off by up to ±0.15 %, or UTM, which depends on
 * the distance to the central meridian). JSTS is large, so it is loaded on first use.
 */
import proj4 from 'proj4';
import type { GeoGeometry, Position } from '../../types/gis';
import { partsToGeometry, polygonalParts, unionMany, type MultiPolygonCoords } from './polygonOps';

type Jsts = (typeof import('@turf/jsts'))['default'];

let jstsPromise: Promise<Jsts> | null = null;
function loadJsts(): Promise<Jsts> {
  jstsPromise ??= import('@turf/jsts').then((m) => m.default);
  return jstsPromise;
}

const WGS84 = '+proj=longlat +datum=WGS84 +no_defs';

function mapCoords(coords: unknown, fn: (p: Position) => Position): unknown {
  if (!Array.isArray(coords)) return coords;
  if (typeof coords[0] === 'number') return fn(coords as Position);
  return coords.map((c) => mapCoords(c, fn));
}

function boundsCentre(coords: unknown): [number, number] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const visit = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      if (c[0] < minX) minX = c[0];
      if (c[0] > maxX) maxX = c[0];
      if (c[1] < minY) minY = c[1];
      if (c[1] > maxY) maxY = c[1];
      return;
    }
    for (const x of c) visit(x);
  };
  visit(coords);
  return Number.isFinite(minX) ? [(minX + maxX) / 2, (minY + maxY) / 2] : null;
}

function hasNaN(coords: unknown): boolean {
  if (!Array.isArray(coords)) return false;
  if (typeof coords[0] === 'number') return coords.some((v) => Number.isNaN(v));
  return coords.some(hasNaN);
}

/**
 * Buffer a WGS84 geometry by `distanceM` metres. Returns Polygon / MultiPolygon in WGS84, or null
 * when the buffer is empty (e.g. a negative buffer that swallows the polygon).
 */
export async function bufferWgs84Geometry(
  geometry: GeoGeometry,
  distanceM: number,
  steps: number
): Promise<GeoGeometry | null> {
  if (geometry.type === 'GeometryCollection') {
    const parts: MultiPolygonCoords[] = [];
    for (const g of geometry.geometries ?? []) {
      const b = await bufferWgs84Geometry(g, distanceM, steps);
      const p = polygonalParts(b);
      if (p) parts.push(p);
    }
    return partsToGeometry(unionMany(parts), true);
  }
  if (!geometry.coordinates) return null;
  const centre = boundsCentre(geometry.coordinates);
  if (!centre) return null;

  const jsts = await loadJsts();
  const local = proj4(
    WGS84,
    `+proj=aeqd +lat_0=${centre[1]} +lon_0=${centre[0]} +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs`
  );
  const projected = {
    type: geometry.type,
    coordinates: mapCoords(geometry.coordinates, (p) => local.forward([p[0], p[1]]) as Position),
  };
  const g = new jsts.GeoJSONReader().read(projected);
  const buffered = jsts.BufferOp.bufferOp(g, distanceM, steps);
  if (buffered.isEmpty()) return null;
  const out = new jsts.GeoJSONWriter().write(buffered);
  if (hasNaN(out.coordinates)) return null;
  return {
    type: out.type as GeoGeometry['type'],
    coordinates: mapCoords(out.coordinates, (p) => local.inverse([p[0], p[1]]) as Position),
  };
}
