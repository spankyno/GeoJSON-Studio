import { GeoFeature } from '../../types/gis';
import { getFeatureKey } from '../../services/geospatialService';

export type BBox = [number, number, number, number]; // minX, minY, maxX, maxY

export interface IndexedFeature {
  id: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  index: number;
}

function featureBBox(feature: GeoFeature): BBox | null {
  const geom = feature.geometry;
  if (!geom || !geom.coordinates) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;

  const visit = (c: unknown): void => {
    if (typeof c === 'number') return;
    if (!Array.isArray(c)) return;
    if (c.length >= 2 && typeof c[0] === 'number' && typeof c[1] === 'number') {
      found = true;
      const x = c[0] as number;
      const y = c[1] as number;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      return;
    }
    for (const item of c) visit(item);
  };

  visit(geom.coordinates);
  if (!found) return null;
  return [minX, minY, maxX, maxY];
}

/**
 * Lightweight spatial index: uniform grid + linear candidates.
 * Good enough for hit-testing tens of thousands of features in the browser.
 */
export class FeatureSpatialIndex {
  private cells = new Map<string, IndexedFeature[]>();
  private all: IndexedFeature[] = [];
  private cellSize: number;
  private readonly autoCell: boolean;

  /**
   * `cellSize` is in layer units. When omitted it is derived from the data extent
   * (works for degrees as well as metres), aiming at roughly 64 cells along the longest side.
   */
  constructor(features: GeoFeature[], cellSize?: number) {
    this.autoCell = cellSize === undefined;
    this.cellSize = cellSize ?? 0.05;
    this.rebuild(features);
  }

  rebuild(features: GeoFeature[]): void {
    this.cells.clear();
    this.all = [];
    features.forEach((f, index) => {
      const bbox = featureBBox(f);
      if (!bbox) return;
      this.all.push({
        id: getFeatureKey(f, index),
        minX: bbox[0],
        minY: bbox[1],
        maxX: bbox[2],
        maxY: bbox[3],
        index,
      });
    });
    if (this.autoCell && this.all.length > 0) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const it of this.all) {
        if (it.minX < minX) minX = it.minX;
        if (it.minY < minY) minY = it.minY;
        if (it.maxX > maxX) maxX = it.maxX;
        if (it.maxY > maxY) maxY = it.maxY;
      }
      const side = Math.max(maxX - minX, maxY - minY);
      this.cellSize = side > 0 ? side / 64 : 1;
    }
    for (const item of this.all) {
      const x0 = Math.floor(item.minX / this.cellSize);
      const x1 = Math.floor(item.maxX / this.cellSize);
      const y0 = Math.floor(item.minY / this.cellSize);
      const y1 = Math.floor(item.maxY / this.cellSize);
      for (let gx = x0; gx <= x1; gx++) {
        for (let gy = y0; gy <= y1; gy++) {
          const key = `${gx}:${gy}`;
          const bucket = this.cells.get(key);
          if (bucket) bucket.push(item);
          else this.cells.set(key, [item]);
        }
      }
    }
  }

  search(bbox: BBox): IndexedFeature[] {
    const [minX, minY, maxX, maxY] = bbox;
    const x0 = Math.floor(minX / this.cellSize);
    const x1 = Math.floor(maxX / this.cellSize);
    const y0 = Math.floor(minY / this.cellSize);
    const y1 = Math.floor(maxY / this.cellSize);
    const seen = new Set<string>();
    const out: IndexedFeature[] = [];
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const bucket = this.cells.get(`${gx}:${gy}`);
        if (!bucket) continue;
        for (const item of bucket) {
          if (seen.has(item.id)) continue;
          if (item.maxX < minX || item.minX > maxX || item.maxY < minY || item.minY > maxY) {
            continue;
          }
          seen.add(item.id);
          out.push(item);
        }
      }
    }
    return out;
  }

  searchPoint(lon: number, lat: number, pad = 0.001): IndexedFeature[] {
    return this.search([lon - pad, lat - pad, lon + pad, lat + pad]);
  }

  size(): number {
    return this.all.length;
  }
}
