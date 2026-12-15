import { tileRange } from './mapMath';

type Tile = HTMLImageElement | 'error';

/**
 * Raster tile cache with a size cap. The previous cache was an unbounded Map that kept every tile
 * of every visited area (and of every basemap) for the whole session.
 */
export class RasterTileCache {
  private tiles = new Map<string, Tile>();

  constructor(private maxEntries = 400) {}

  /** Raises the cap (never lowers it) so a large export does not evict tiles it is still painting. */
  ensureCapacity(entries: number): void {
    this.maxEntries = Math.max(this.maxEntries, entries);
  }

  static key(basemapId: string, z: number, x: number, y: number): string {
    return `${basemapId}/${z}/${x}/${y}`;
  }

  /** Returns a ready image, or null (not loaded / failed). Marks the tile as recently used. */
  getReady(key: string): HTMLImageElement | null {
    const t = this.tiles.get(key);
    if (!t || t === 'error' || !t.complete || t.naturalWidth === 0) return null;
    this.tiles.delete(key);
    this.tiles.set(key, t);
    return t;
  }

  has(key: string): boolean {
    return this.tiles.has(key);
  }

  /** Starts loading a tile; `onSettled` fires once it loaded or failed. */
  request(key: string, url: string, onSettled: () => void): void {
    if (this.tiles.has(key)) return;
    const img = new Image();
    img.crossOrigin = 'anonymous'; // required to export the map as an image
    img.onload = onSettled;
    img.onerror = () => {
      this.tiles.set(key, 'error');
      onSettled();
    };
    img.src = url;
    this.tiles.set(key, img);
    this.evict();
  }

  /** True while some tile of the current view is still loading. */
  hasPending(basemapId: string, range: ReturnType<typeof tileRange>): boolean {
    const { z, startCol, endCol, startRow, endRow, maxTile } = range;
    for (let col = startCol; col <= endCol; col++) {
      for (let row = startRow; row <= endRow; row++) {
        if (row < 0 || row >= maxTile) continue;
        const key = RasterTileCache.key(basemapId, z, ((col % maxTile) + maxTile) % maxTile, row);
        const t = this.tiles.get(key);
        if (!t || (t !== 'error' && !t.complete)) return true;
      }
    }
    return false;
  }

  get size(): number {
    return this.tiles.size;
  }

  private evict(): void {
    // Map iterates in insertion order and getReady() re-inserts, so the first keys are the LRU ones
    for (const key of this.tiles.keys()) {
      if (this.tiles.size <= this.maxEntries) break;
      this.tiles.delete(key);
    }
  }
}
