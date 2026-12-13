/**
 * Overlap between line features.
 *
 * Two lines "overlap" when stretches of them run next to each other (within a tolerance, in
 * metres) in almost the same direction, i.e. they are digitised over the same road / river / border
 * twice. Crossing at a decent angle, touching at an end point or running parallel at a distance
 * larger than the tolerance is NOT an overlap.
 *
 * For every pair of segments (one from each line) the length of the stretch of the first one that
 * lies within `tol` of the second one is measured exactly (a segment against the "capsule" of
 * radius `tol` around the other, which is convex, so the stretch is a single interval). Only
 * near-parallel pairs count (angle <= MAX_ANGLE_DEG) and each one must be at least 2 x tol long;
 * the lengths of a feature pair are added up and the pair is reported when the total reaches
 * 5 x tol. A uniform grid keeps the search close to linear in the number of segments.
 */
import type { GeoFeature, Position } from '../../types/gis';
import type { MetricFrame } from '../projections/frame';

/** Segments that meet at more than this angle are crossing, not overlapping. */
export const MAX_ANGLE_DEG = 15;

export interface OverlapPair {
  /** Indexes in the features array (a < b). */
  a: number;
  b: number;
  /** Total length (m) the two lines run together. */
  lengthM: number;
}

interface Seg {
  f: number; // feature index
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  len: number;
}

/** Interval [lo, hi] of t where  minV <= c0 + c1*t <= maxV, clipped to [lo, hi]; null if empty. */
function clipLinear(
  lo: number,
  hi: number,
  c0: number,
  c1: number,
  minV: number,
  maxV: number
): [number, number] | null {
  if (Math.abs(c1) < 1e-15) return c0 >= minV && c0 <= maxV ? [lo, hi] : null;
  let t0 = (minV - c0) / c1;
  let t1 = (maxV - c0) / c1;
  if (t0 > t1) [t0, t1] = [t1, t0];
  const a = Math.max(lo, t0);
  const b = Math.min(hi, t1);
  return a <= b ? [a, b] : null;
}

/** Interval of t in [0,1] where A(t) = a0 + t·v is inside the circle (c, r). */
function clipCircle(ax: number, ay: number, vx: number, vy: number, cx: number, cy: number, r: number): [number, number] | null {
  const px = ax - cx;
  const py = ay - cy;
  const A = vx * vx + vy * vy;
  const B = 2 * (vx * px + vy * py);
  const C = px * px + py * py - r * r;
  if (A === 0) return C <= 0 ? [0, 1] : null;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const t0 = Math.max(0, (-B - s) / (2 * A));
  const t1 = Math.min(1, (-B + s) / (2 * A));
  return t0 <= t1 ? [t0, t1] : null;
}

/**
 * Length (same unit as the coordinates, here metres) of the part of segment A that lies within
 * `tol` of segment B. Exported for tests.
 */
export function segmentWithinToleranceLength(
  ax0: number, ay0: number, ax1: number, ay1: number,
  bx0: number, by0: number, bx1: number, by1: number,
  tol: number
): number {
  const vx = ax1 - ax0;
  const vy = ay1 - ay0;
  const lenA = Math.hypot(vx, vy);
  if (lenA === 0) return 0;
  const dx = bx1 - bx0;
  const dy = by1 - by0;
  const lenB = Math.hypot(dx, dy);

  const parts: Array<[number, number]> = [];
  const c0 = clipCircle(ax0, ay0, vx, vy, bx0, by0, tol);
  const c1 = clipCircle(ax0, ay0, vx, vy, bx1, by1, tol);
  if (c0) parts.push(c0);
  if (c1) parts.push(c1);

  if (lenB > 0) {
    // Rectangle around B: perpendicular distance <= tol and projection inside B.
    // perp(t) = cross(d, A(t) - b0) / |d|  and  s(t) = dot(A(t) - b0, d) / |d|²: both linear in t.
    const rx = ax0 - bx0;
    const ry = ay0 - by0;
    const perp0 = (dx * ry - dy * rx) / lenB;
    const perp1 = (dx * vy - dy * vx) / lenB;
    const s0 = (rx * dx + ry * dy) / (lenB * lenB);
    const s1 = (vx * dx + vy * dy) / (lenB * lenB);
    const byPerp = clipLinear(0, 1, perp0, perp1, -tol, tol);
    const rect = byPerp ? clipLinear(byPerp[0], byPerp[1], s0, s1, 0, 1) : null;
    if (rect) parts.push(rect);
  }
  if (parts.length === 0) return 0;
  // The stadium is convex, so its intersection with the segment is ONE interval; the pieces above
  // are all inside it and together cover it.
  const start = Math.min(...parts.map((p) => p[0]));
  const end = Math.max(...parts.map((p) => p[1]));
  return Math.max(0, end - start) * lenA;
}

function collectSegments(features: GeoFeature[], f: MetricFrame): Seg[] {
  const out: Seg[] = [];
  const addLine = (fi: number, pts: Position[]): void => {
    for (let i = 1; i < pts.length; i++) {
      const x0 = pts[i - 1][0] * f.sx;
      const y0 = pts[i - 1][1] * f.sy;
      const x1 = pts[i][0] * f.sx;
      const y1 = pts[i][1] * f.sy;
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len > 0 && Number.isFinite(len)) out.push({ f: fi, x0, y0, x1, y1, len });
    }
  };
  features.forEach((feat, fi) => {
    const g = feat.geometry;
    if (g?.type === 'LineString') addLine(fi, g.coordinates as Position[]);
    else if (g?.type === 'MultiLineString') for (const l of g.coordinates as Position[][]) addLine(fi, l);
  });
  return out;
}

/**
 * Pairs of different line features that run along each other.
 * @param tolM  distance (m) under which two stretches count as the same line
 */
export function findOverlappingLinePairs(features: GeoFeature[], tolM: number, f: MetricFrame): OverlapPair[] {
  const segs = collectSegments(features, f);
  if (segs.length < 2) return [];

  const minSegOverlap = 2 * tolM;
  const minPairTotal = 5 * tolM;
  const cosMax = Math.cos((MAX_ANGLE_DEG * Math.PI) / 180);

  // Grid: cell >= 4 x tolerance, and about twice the mean segment length so most segments touch
  // only a couple of cells. Samples along a segment every cell/4 + a 3x3 neighbourhood guarantee that
  // two segments within `tol` of each other end up looking into a common cell.
  const meanLen = segs.reduce((s, g) => s + g.len, 0) / segs.length;
  const cell = Math.max(tolM * 4, meanLen * 2);
  const step = cell / 4;
  const cellKey = (ix: number, iy: number): string => `${ix},${iy}`;

  const grid = new Map<string, number[]>();
  const cellsOf = (s: Seg): Array<[number, number]> => {
    const n = Math.max(1, Math.ceil(s.len / step));
    const cells: Array<[number, number]> = [];
    let lastX = NaN;
    let lastY = NaN;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const ix = Math.floor((s.x0 + (s.x1 - s.x0) * t) / cell);
      const iy = Math.floor((s.y0 + (s.y1 - s.y0) * t) / cell);
      if (ix !== lastX || iy !== lastY) cells.push([ix, iy]);
      lastX = ix;
      lastY = iy;
    }
    return cells;
  };
  const segCells = segs.map(cellsOf);
  segCells.forEach((cells, i) => {
    for (const [ix, iy] of cells) {
      const k = cellKey(ix, iy);
      const bucket = grid.get(k);
      if (bucket) bucket.push(i);
      else grid.set(k, [i]);
    }
  });

  const totals = new Map<string, OverlapPair>();
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const seen = new Set<number>();
    for (const [cx, cy] of segCells[i]) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = grid.get(cellKey(cx + dx, cy + dy));
          if (!bucket) continue;
          for (const j of bucket) {
            if (j <= i || seen.has(j)) continue;
            seen.add(j);
            const t = segs[j];
            if (t.f === s.f) continue; // same feature: handled by the self-overlap check
            // near-parallel (either direction)
            const cos = Math.abs(((s.x1 - s.x0) * (t.x1 - t.x0) + (s.y1 - s.y0) * (t.y1 - t.y0)) / (s.len * t.len));
            if (cos < cosMax) continue;
            // measure along the longer segment of the two
            const len =
              s.len >= t.len
                ? segmentWithinToleranceLength(s.x0, s.y0, s.x1, s.y1, t.x0, t.y0, t.x1, t.y1, tolM)
                : segmentWithinToleranceLength(t.x0, t.y0, t.x1, t.y1, s.x0, s.y0, s.x1, s.y1, tolM);
            if (len < minSegOverlap) continue;
            const a = Math.min(s.f, t.f);
            const b = Math.max(s.f, t.f);
            const key = `${a}|${b}`;
            const hit = totals.get(key);
            if (hit) hit.lengthM += len;
            else totals.set(key, { a, b, lengthM: len });
          }
        }
      }
    }
  }
  return [...totals.values()]
    .filter((p) => p.lengthM >= minPairTotal)
    .sort((p, q) => p.a - q.a || p.b - q.b);
}
