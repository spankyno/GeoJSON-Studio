/**
 * Polygon boolean operations (union / dissolve) on top of `polyclip-ts`.
 *
 * Everything here works on plain GeoJSON-style coordinate arrays in the coordinates of the layer
 * (planar operations: valid in any CRS because union is a topological operation). Metric
 * quantities (perimeter, shared border) take a MetricFrame so they come out in metres.
 */
import { clipper } from './clipper';
import type { GeoGeometry, Position } from '../../types/gis';
import { distanceM, type MetricFrame } from '../projections/frame';

export type Ring = Position[];
export type PolygonCoords = Ring[];
export type MultiPolygonCoords = PolygonCoords[];

type Pair = [number, number];
type ClipMulti = Pair[][][];

/** polyclip-ts union, loaded on demand (see clipper.ts). */
const clipUnion = (first: ClipMulti, ...rest: ClipMulti[]): ClipMulti => clipper().union(first, ...rest) as ClipMulti;

/** Polygon / MultiPolygon geometry -> MultiPolygon coordinates (null for any other type). */
export function polygonalParts(geometry: GeoGeometry | null | undefined): MultiPolygonCoords | null {
  if (!geometry || !geometry.coordinates) return null;
  if (geometry.type === 'Polygon') return [geometry.coordinates as PolygonCoords];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates as MultiPolygonCoords;
  return null;
}

/** Drop Z/M so polyclip-ts only sees [x, y] pairs. */
function to2D(parts: MultiPolygonCoords): ClipMulti {
  return parts.map((poly) => poly.map((ring) => ring.map((p) => [p[0], p[1]] as Pair)));
}

/** Union of two MultiPolygons. */
export function unionPair(a: MultiPolygonCoords, b: MultiPolygonCoords): MultiPolygonCoords {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  return clipUnion(to2D(a), to2D(b)) as MultiPolygonCoords;
}

/** How many shapes one clipper call merges at a time (measured: 3-5x faster than merging in pairs). */
const UNION_CHUNK = 64;

/**
 * Union of many MultiPolygons.
 *
 * The shapes are merged in blocks of UNION_CHUNK in ONE sweep per block (polyclip-ts takes any
 * number of inputs), and the blocks are merged the same way, level by level. That is much faster
 * than merging pairs when a group has hundreds or thousands of polygons.
 *
 * @param onProgress  called with a fraction in (0, 1] as blocks finish
 */
export function unionMany(items: MultiPolygonCoords[], onProgress?: (fraction: number) => void): MultiPolygonCoords {
  let level = items.filter((m) => m.length > 0);
  if (level.length === 0) return [];
  // A single input still goes through the clipper once, so overlapping parts inside it are merged.
  if (level.length === 1) {
    const only = clipUnion(to2D(level[0])) as MultiPolygonCoords;
    onProgress?.(1);
    return only;
  }

  // Work to do = every item consumed at every level (n + n/64 + ...), used to report progress
  let total = 0;
  for (let n = level.length; n > 1; n = Math.ceil(n / UNION_CHUNK)) total += n;
  let done = 0;

  while (level.length > 1) {
    const next: MultiPolygonCoords[] = [];
    for (let i = 0; i < level.length; i += UNION_CHUNK) {
      const block = level.slice(i, i + UNION_CHUNK);
      if (block.length === 1) {
        next.push(block[0]);
      } else {
        const [first, ...rest] = block.map(to2D);
        next.push(clipUnion(first, ...rest) as MultiPolygonCoords);
      }
      done += block.length;
      onProgress?.(Math.min(1, done / total));
    }
    level = next;
  }
  return level[0];
}

/** MultiPolygon coordinates -> geometry. Returns null when empty. */
export function partsToGeometry(parts: MultiPolygonCoords, preferPolygon = false): GeoGeometry | null {
  if (parts.length === 0) return null;
  if (parts.length === 1 && preferPolygon) return { type: 'Polygon', coordinates: parts[0] };
  return { type: 'MultiPolygon', coordinates: parts };
}

export function ringLengthM(ring: Ring, f: MetricFrame): number {
  let len = 0;
  for (let i = 1; i < ring.length; i++) len += distanceM(ring[i], ring[i - 1], f);
  return len;
}

/** Total boundary length (exterior rings + holes) in metres. */
export function perimeterM(parts: MultiPolygonCoords, f: MetricFrame): number {
  let total = 0;
  for (const poly of parts) for (const ring of poly) total += ringLengthM(ring, f);
  return total;
}

/**
 * Length (m) of the boundary two polygonal shapes have in common.
 *
 * It is derived from the union: every metre of shared border disappears from the boundary of the
 * union twice (once per shape), so shared = (P(a) + P(b) - P(a ∪ b)) / 2. It is 0 for shapes that
 * are apart or touch at a single point.
 */
export function sharedBoundaryM(a: MultiPolygonCoords, b: MultiPolygonCoords, f: MetricFrame): number {
  const u = unionPair(a, b);
  const shared = (perimeterM(a, f) + perimeterM(b, f) - perimeterM(u, f)) / 2;
  return shared > 0 ? shared : 0;
}
