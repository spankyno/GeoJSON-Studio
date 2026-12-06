import { fromWgs84, normalizeCrs, toWgs84 } from '../../core/projections/crs';
import { geospatialService } from '../../services/geospatialService';
import type { GeoFeature, Position } from '../../types/gis';

// Web Mercator helpers (tileSize = 256)
export const TILE_SIZE = 256;
export const MIN_ZOOM = 2;
export const MAX_ZOOM = 18;

export interface Size {
  width: number;
  height: number;
}

export function lonToX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
}

export function latToY(lat: number, zoom: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * TILE_SIZE * Math.pow(2, zoom)
  );
}

export function xToLon(x: number, zoom: number): number {
  return (x / (TILE_SIZE * Math.pow(2, zoom))) * 360 - 180;
}

export function yToLat(y: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * y) / (TILE_SIZE * Math.pow(2, zoom));
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

/**
 * Pre-computed transform for one frame. The centre's world position is resolved once, so
 * projecting a vertex costs one log/tan instead of three.
 */
export interface MapView extends Size {
  zoom: number;
  /** World size in px at this zoom */
  world: number;
  /** World px of the viewport's top-left corner */
  left: number;
  top: number;
}

export function makeView(center: [number, number], zoom: number, size: Size): MapView {
  return {
    ...size,
    zoom,
    world: TILE_SIZE * Math.pow(2, zoom),
    left: lonToX(center[0], zoom) - size.width / 2,
    top: latToY(center[1], zoom) - size.height / 2,
  };
}

export function viewX(v: MapView, lon: number): number {
  return ((lon + 180) / 360) * v.world - v.left;
}

export function viewY(v: MapView, lat: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * v.world - v.top;
}

export function lonLatToScreen(v: MapView, lon: number, lat: number): [number, number] {
  return [viewX(v, lon), viewY(v, lat)];
}

export function screenToLonLat(v: MapView, sx: number, sy: number): [number, number] {
  return [xToLon(v.left + sx, v.zoom), yToLat(v.top + sy, v.zoom)];
}

/** Tiles covering the viewport (shared by the painter and by the image export). */
export function tileRange(mapZoom: number, mapCenter: [number, number], size: Size) {
  const z = Math.max(1, Math.min(17, Math.round(mapZoom)));
  const scale = Math.pow(2, mapZoom - z);
  const cxWorld = lonToX(mapCenter[0], mapZoom);
  const cyWorld = latToY(mapCenter[1], mapZoom);
  const topLeftX = cxWorld - size.width / 2;
  const topLeftY = cyWorld - size.height / 2;
  const tileScreenSize = TILE_SIZE * scale;
  return {
    z,
    topLeftX,
    topLeftY,
    tileScreenSize,
    maxTile: Math.pow(2, z),
    startCol: Math.floor(topLeftX / tileScreenSize),
    endCol: Math.floor((topLeftX + size.width) / tileScreenSize),
    startRow: Math.floor(topLeftY / tileScreenSize),
    endRow: Math.floor((topLeftY + size.height) / tileScreenSize),
  };
}

/** WGS84 lon/lat -> coordinates of a layer CRS (identity for EPSG:4326). */
export function fromLayerPoint(p: [number, number] | Position, crs: string): Position {
  return fromWgs84(p[0], p[1], crs);
}

const rgbaCache = new Map<string, string>();

/** Memoised: the renderer asks for the same few colours for every feature of every frame. */
export function hexToRgba(hex: string, alpha: number): string {
  const key = `${hex}|${alpha}`;
  const hit = rgbaCache.get(key);
  if (hit) return hit;
  const clean = hex.replace('#', '');
  const bigint = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  const out = `rgba(${r}, ${g}, ${b}, ${alpha})`;
  if (rgbaCache.size > 2000) rgbaCache.clear();
  rgbaCache.set(key, out);
  return out;
}

export function computeScaleBar(center: [number, number], zoom: number) {
  const metersPerPixel = (156543.03392 * Math.cos((center[1] * Math.PI) / 180)) / Math.pow(2, zoom);
  const targetMeters = metersPerPixel * 110;
  const niceSteps = [10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 500000];
  let chosen = niceSteps[0];
  for (const s of niceSteps) {
    if (s <= targetMeters * 1.3) chosen = s;
  }
  const widthPx = Math.max(36, Math.min(160, chosen / metersPerPixel));
  const label = chosen >= 1000 ? `${chosen / 1000} km` : `${chosen} m`;
  return { widthPx, label };
}

export type LayerBBox = [number, number, number, number];

/**
 * Bounding box of the visible viewport expressed in a layer's own CRS, used to skip features
 * that cannot be on screen. Returns null when it cannot be computed safely (draw everything).
 *
 * In projected CRSs the screen rectangle is not axis-aligned, so its edges are sampled rather
 * than just its four corners.
 */
export function viewportBBoxInLayerCrs(view: MapView, layerCrs: string, marginPx = 16): LayerBBox | null {
  const crs = normalizeCrs(layerCrs || 'EPSG:4326');
  const x0 = -marginPx;
  const y0 = -marginPx;
  const x1 = view.width + marginPx;
  const y1 = view.height + marginPx;
  const steps = crs === 'EPSG:4326' ? 1 : 8;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (sx: number, sy: number) => {
    const [lon, lat] = screenToLonLat(view, sx, sy);
    const [x, y] = crs === 'EPSG:4326' ? [lon, lat] : fromLayerPoint([lon, lat], crs);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const sx = x0 + (x1 - x0) * t;
    const sy = y0 + (y1 - y0) * t;
    add(sx, y0);
    add(sx, y1);
    add(x0, sy);
    add(x1, sy);
  }
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null;
  if (crs !== 'EPSG:4326') {
    // Safety margin for curvature between sampled points
    const padX = (maxX - minX) * 0.05;
    const padY = (maxY - minY) * 0.05;
    return [minX - padX, minY - padY, maxX + padX, maxY + padY];
  }
  return [minX, minY, maxX, maxY];
}

/** Centre/zoom that frames the given features (coordinates in `sourceCrs`) inside `size`. */
export function computeFitView(
  features: GeoFeature[],
  sourceCrs: string,
  size: Size
): { center: [number, number]; zoom: number } | null {
  let bbox = geospatialService.computeBoundingBox(features);
  if (normalizeCrs(sourceCrs) !== 'EPSG:4326' && features.length > 0) {
    // Projected layers: convert vertices to WGS84 before computing the geographic bbox
    const visit = (c: unknown): unknown => {
      if (Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number') {
        return toWgs84(c as number[], sourceCrs);
      }
      if (Array.isArray(c)) return c.map(visit);
      return c;
    };
    const converted = features.map((f) =>
      f.geometry?.coordinates
        ? { ...f, geometry: { ...f.geometry, coordinates: visit(f.geometry.coordinates) } }
        : f
    ) as GeoFeature[];
    bbox = geospatialService.computeBoundingBox(converted);
  }
  if (!bbox) return null;

  const [minLon, minLat, maxLon, maxLat] = bbox;
  // Point layers / tiny bbox: pad slightly
  const padLon = maxLon - minLon < 1e-8 ? 0.01 : 0;
  const padLat = maxLat - minLat < 1e-8 ? 0.01 : 0;
  const minLonP = minLon - padLon;
  const maxLonP = maxLon + padLon;
  const minLatP = minLat - padLat;
  const maxLatP = maxLat + padLat;

  let bestZoom = 14;
  for (let z = 17; z >= 2; z -= 0.25) {
    const dx = Math.abs(lonToX(maxLonP, z) - lonToX(minLonP, z));
    const dy = Math.abs(latToY(minLatP, z) - latToY(maxLatP, z));
    if (dx < size.width * 0.72 && dy < size.height * 0.72) {
      bestZoom = z;
      break;
    }
  }
  return { center: [(minLonP + maxLonP) / 2, (minLatP + maxLatP) / 2], zoom: bestZoom };
}
