/**
 * Resolution choices for the image export.
 *
 * `scale` is a multiple of the map's size on screen in CSS pixels (1x = as many pixels as the map
 * has on screen, 2x = twice as wide and tall...). Browsers limit canvas memory (iOS Safari: about
 * 16.7 megapixels), so scales that would exceed it are not offered instead of failing at export.
 */
import { tileRange, type Size } from './mapMath';

export const EXPORT_SCALES = [1, 2, 3] as const;
export type ExportScale = (typeof EXPORT_SCALES)[number];

/** 4096 x 4096: the smallest area limit among current browsers (iOS Safari). */
export const MAX_EXPORT_PIXELS = 16_777_216;
export const MAX_EXPORT_SIDE = 8192;
/** At most this many raster tiles are downloaded for one export (OSM asks not to bulk-download). */
export const EXPORT_TILE_BUDGET = 120;

export function exportPixelSize(size: Size, scale: number): Size {
  return { width: Math.round(size.width * scale), height: Math.round(size.height * scale) };
}

export function scaleAllowed(size: Size, scale: number): boolean {
  const { width, height } = exportPixelSize(size, scale);
  return width * height <= MAX_EXPORT_PIXELS && width <= MAX_EXPORT_SIDE && height <= MAX_EXPORT_SIDE;
}

/** The scale offered at first: what the screen's pixel density suggests, if it is allowed. */
export function defaultExportScale(devicePixelRatio: number, size: Size): ExportScale {
  const wanted: ExportScale = devicePixelRatio >= 1.5 ? 2 : 1;
  return scaleAllowed(size, wanted) ? wanted : 1;
}

function tileCount(zoom: number, center: [number, number], size: Size): number {
  const r = tileRange(zoom, center, size);
  return (r.endCol - r.startCol + 1) * (r.endRow - r.startRow + 1);
}

/**
 * How many zoom levels MORE than the screen to fetch raster tiles at. Ideally log2(scale) (sharp
 * tiles at any scale), reduced in half steps if that would need more than `budget` tiles; the
 * tiles are then drawn enlarged. 0 = the same tiles as on screen.
 */
export function tileZoomOffset(
  zoom: number,
  center: [number, number],
  size: Size,
  scale: number,
  budget = EXPORT_TILE_BUDGET
): number {
  let e = Math.log2(Math.max(1, scale));
  while (e > 0) {
    const f = 2 ** e;
    if (tileCount(zoom + e, center, { width: size.width * f, height: size.height * f }) <= budget) return e;
    e = Math.max(0, e - 0.5);
  }
  return 0;
}
