/**
 * Line / polygon simplification.
 *
 *  - `douglasPeucker` and `visvalingamWhyatt` work on one polyline. Distances and areas are
 *    computed on coordinates scaled to metres with a MetricFrame, so tolerances are metres
 *    whatever the layer CRS. Vertices are never moved, only selected.
 *  - `simplifyFeatures` applies them to a whole layer. Two modes:
 *      * independent: every geometry is simplified on its own (neighbours can drift apart);
 *      * topological: the layer is split into arcs (`topojson-server`), every arc shared by
 *        several polygons is simplified ONCE and reused by all of them, so adjacent polygons keep
 *        sharing exactly the same border (no gaps, no overlaps).
 */
import { topology } from 'topojson-server';
import type { GeoFeature, GeoGeometry, Position, SimplificationAlgorithm, SimplificationConfig } from '../../types/gis';
import type { MetricFrame } from '../projections/frame';

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export function perpendicularDistance(pt: Position, a: Position, b: Position, f: MetricFrame): number {
  const dx = (b[0] - a[0]) * f.sx;
  const dy = (b[1] - a[1]) * f.sy;
  const px = (pt[0] - a[0]) * f.sx;
  const py = (pt[1] - a[1]) * f.sy;
  if (dx === 0 && dy === 0) return Math.hypot(px, py);
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - t * dx, py - t * dy);
}

/** Effective triangle area in m² (differences from `a` keep it accurate for large UTM values). */
export function triangleArea(a: Position, b: Position, c: Position, f: MetricFrame): number {
  const raw = Math.abs(((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2);
  return raw * f.sx * f.sy;
}

/**
 * Douglas-Peucker (iterative: no recursion limit, no array copies). End points are always kept.
 * On a closed ring the first step splits at the vertex farthest from the start.
 */
export function douglasPeucker(points: Position[], tolerance: number, f: MetricFrame): Position[] {
  const n = points.length;
  if (n <= 2 || tolerance <= 0) return points;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length > 0) {
    const [s, e] = stack.pop()!;
    let maxD = 0;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = perpendicularDistance(points[i], points[s], points[e], f);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx >= 0 && maxD > tolerance) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

interface HeapItem {
  area: number;
  idx: number;
  ver: number;
}

/** Min-heap ordered by (area, index): ties resolve to the lowest vertex index. */
class MinHeap {
  private a: HeapItem[] = [];
  get size(): number {
    return this.a.length;
  }
  private less(x: HeapItem, y: HeapItem): boolean {
    return x.area < y.area || (x.area === y.area && x.idx < y.idx);
  }
  push(item: HeapItem): void {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(a[i], a[p])) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop(): HeapItem | undefined {
    const a = this.a;
    if (a.length === 0) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.less(a[l], a[m])) m = l;
        if (r < a.length && this.less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
  peek(): HeapItem | undefined {
    return this.a[0];
  }
}

/**
 * Visvalingam-Whyatt in O(n log n): a min-heap of effective areas over a doubly linked list.
 * Removes the vertex with the smallest effective area while it is below `areaThreshold` (m²) and
 * more than `minPoints` vertices remain. End points are always kept.
 * (Stale heap entries are skipped with a per-vertex version counter instead of being deleted.)
 */
export function visvalingamWhyatt(
  points: Position[],
  areaThreshold: number,
  minPoints: number,
  f: MetricFrame
): Position[] {
  const n = points.length;
  if (n <= minPoints || areaThreshold <= 0) return points.slice();

  const prev = new Int32Array(n);
  const next = new Int32Array(n);
  const ver = new Uint32Array(n);
  const removed = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    prev[i] = i - 1;
    next[i] = i + 1;
  }
  const heap = new MinHeap();
  for (let i = 1; i < n - 1; i++) {
    heap.push({ area: triangleArea(points[i - 1], points[i], points[i + 1], f), idx: i, ver: 0 });
  }

  let remaining = n;
  const refresh = (i: number): void => {
    if (i <= 0 || i >= n - 1 || removed[i]) return; // end points have no effective area
    ver[i]++;
    heap.push({ area: triangleArea(points[prev[i]], points[i], points[next[i]], f), idx: i, ver: ver[i] });
  };

  while (remaining > minPoints) {
    const top = heap.peek();
    if (!top) break;
    if (removed[top.idx] || top.ver !== ver[top.idx]) {
      heap.pop();
      continue;
    }
    if (top.area >= areaThreshold) break;
    heap.pop();
    const i = top.idx;
    removed[i] = 1;
    remaining--;
    next[prev[i]] = next[i];
    prev[next[i]] = prev[i];
    refresh(prev[i]);
    refresh(next[i]);
  }

  const out: Position[] = [];
  for (let i = 0; i < n; i++) if (!removed[i]) out.push(points[i]);
  return out;
}

function isClosed(points: Position[]): boolean {
  const a = points[0];
  const b = points[points.length - 1];
  return points.length >= 4 && a[0] === b[0] && a[1] === b[1];
}

/** Simplify one polyline or ring (closed when first === last). */
export function simplifyPolyline(
  points: Position[],
  tolerance: number,
  algorithm: SimplificationAlgorithm,
  f: MetricFrame
): Position[] {
  if (points.length <= 2) return points;
  const closed = isClosed(points);
  if (algorithm === 'visvalingam-whyatt') {
    return visvalingamWhyatt(points, tolerance * tolerance * 0.5, closed ? 4 : 2, f);
  }
  return douglasPeucker(points, tolerance, f);
}

/** A polygon ring that no longer encloses an area (fewer than 4 vertices or zero area). */
function ringCollapsed(ring: Position[], f: MetricFrame): boolean {
  if (ring.length < 4) return true;
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j][0] - ring[0][0]) * (ring[i][1] - ring[0][1]) - (ring[i][0] - ring[0][0]) * (ring[j][1] - ring[0][1]);
  }
  return Math.abs(a / 2) * f.sx * f.sy < 1e-6;
}

// ---------------------------------------------------------------------------
// Independent mode: each geometry on its own
// ---------------------------------------------------------------------------

function simplifyRingSafe(ring: Position[], cfg: SimplificationConfig, f: MetricFrame): Position[] {
  const out = simplifyPolyline(ring, cfg.tolerance, cfg.algorithm, f);
  // A ring that collapses is kept as it was rather than turned into a degenerate shape.
  return ringCollapsed(out, f) && !ringCollapsed(ring, f) ? ring : out;
}

export function simplifyGeometryIndependent(
  geometry: GeoGeometry | null,
  cfg: SimplificationConfig,
  f: MetricFrame
): GeoGeometry | null {
  if (!geometry) return null;
  switch (geometry.type) {
    case 'LineString':
      return { ...geometry, coordinates: simplifyPolyline(geometry.coordinates as Position[], cfg.tolerance, cfg.algorithm, f) };
    case 'MultiLineString':
      return {
        ...geometry,
        coordinates: (geometry.coordinates as Position[][]).map((l) => simplifyPolyline(l, cfg.tolerance, cfg.algorithm, f)),
      };
    case 'Polygon':
      return { ...geometry, coordinates: (geometry.coordinates as Position[][]).map((r) => simplifyRingSafe(r, cfg, f)) };
    case 'MultiPolygon':
      return {
        ...geometry,
        coordinates: (geometry.coordinates as Position[][][]).map((p) => p.map((r) => simplifyRingSafe(r, cfg, f))),
      };
    case 'GeometryCollection':
      return {
        ...geometry,
        geometries: (geometry.geometries ?? []).map((g) => simplifyGeometryIndependent(g, cfg, f)!),
      };
    default:
      return geometry;
  }
}

// ---------------------------------------------------------------------------
// Snapping: make almost-identical vertices exactly identical
// ---------------------------------------------------------------------------

function isArcGeometry(g: GeoGeometry | null): boolean {
  return !!g && !!g.coordinates && ARC_TYPES.has(g.type);
}

/**
 * Topological simplification only shares a border between neighbours when their vertices are
 * EXACTLY equal. Data that comes from different sources (or went through different rounding)
 * often has vertices that differ by 1e-9 or a few millimetres, so the "same" border is treated as
 * two borders. This snaps every vertex to an earlier vertex that lies within `tolerance` metres
 * of it, which makes them identical.
 *
 * Vertices are only ever moved onto an EXISTING vertex (no averaging), so nothing moves farther
 * than `tolerance`, and a vertex that is already alone stays where it is. Lines and rings that
 * would collapse (fewer than 2 / 4 distinct vertices) keep their original coordinates.
 * A uniform grid (cell = tolerance) makes it linear in the number of vertices.
 */
export function snapVertices(
  features: GeoFeature[],
  tolerance: number,
  f: MetricFrame
): { features: GeoFeature[]; snapped: number } {
  if (!(tolerance > 0)) return { features, snapped: 0 };

  const grid = new Map<string, Position[]>();
  const keyOf = (ix: number, iy: number): string => `${ix},${iy}`;
  let snapped = 0;

  const snapPoint = (p: Position): Position => {
    const x = p[0] * f.sx;
    const y = p[1] * f.sy;
    const ix = Math.floor(x / tolerance);
    const iy = Math.floor(y / tolerance);
    let best: Position | null = null;
    let bestD = tolerance * tolerance;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(keyOf(ix + dx, iy + dy));
        if (!bucket) continue;
        for (const c of bucket) {
          const d = (c[0] * f.sx - x) ** 2 + (c[1] * f.sy - y) ** 2;
          if (d <= bestD) {
            bestD = d;
            best = c;
          }
        }
      }
    }
    if (best) {
      if (best[0] === p[0] && best[1] === p[1]) return p;
      snapped++;
      return [best[0], best[1], ...p.slice(2)];
    }
    const k = keyOf(ix, iy);
    const bucket = grid.get(k);
    if (bucket) bucket.push(p);
    else grid.set(k, [p]);
    return p;
  };

  const snapLine = (pts: Position[], minDistinct: number): Position[] => {
    const before = snapped;
    const out: Position[] = [];
    for (const p of pts) {
      const q = snapPoint(p);
      const last = out[out.length - 1];
      if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
    }
    // A ring must still close on its first vertex
    if (minDistinct === 4 && out.length > 0) {
      const a = out[0];
      const b = out[out.length - 1];
      if (a[0] !== b[0] || a[1] !== b[1]) out.push(a);
    }
    if (out.length < minDistinct) {
      snapped = before; // collapsed: keep the original coordinates
      return pts;
    }
    return out;
  };

  const result = features.map((feat) => {
    const g = feat.geometry;
    if (!g || !isArcGeometry(g)) return feat;
    let geometry: GeoGeometry = g;
    switch (g.type) {
      case 'LineString':
        geometry = { ...g, coordinates: snapLine(g.coordinates as Position[], 2) };
        break;
      case 'MultiLineString':
        geometry = { ...g, coordinates: (g.coordinates as Position[][]).map((l) => snapLine(l, 2)) };
        break;
      case 'Polygon':
        geometry = { ...g, coordinates: (g.coordinates as Position[][]).map((r) => snapLine(r, 4)) };
        break;
      case 'MultiPolygon':
        geometry = {
          ...g,
          coordinates: (g.coordinates as Position[][][]).map((poly) => poly.map((r) => snapLine(r, 4))),
        };
        break;
    }
    return { ...feat, geometry };
  });
  return { features: result, snapped };
}

// ---------------------------------------------------------------------------
// Topological mode: shared arcs are simplified once
// ---------------------------------------------------------------------------

interface TopoGeometry {
  type: string | null;
  arcs?: unknown;
}

const ARC_TYPES = new Set(['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']);

function forEachRef(arcs: unknown, cb: (ref: number) => void): void {
  if (!Array.isArray(arcs)) return;
  for (const x of arcs) {
    if (typeof x === 'number') cb(x);
    else forEachRef(x, cb);
  }
}

/** Rings (as lists of arc references) of a Polygon / MultiPolygon topology geometry. */
function polygonRings(g: TopoGeometry): number[][] {
  if (g.type === 'Polygon') return g.arcs as number[][];
  if (g.type === 'MultiPolygon') return (g.arcs as number[][][]).flat();
  return [];
}

function simplifyTopological(
  features: GeoFeature[],
  cfg: SimplificationConfig,
  f: MetricFrame
): GeoFeature[] {
  const arcable: number[] = [];
  features.forEach((feat, i) => {
    const t = feat.geometry?.type;
    if (t && ARC_TYPES.has(t) && feat.geometry?.coordinates) arcable.push(i);
  });
  if (arcable.length === 0) return features.map((x) => ({ ...x, geometry: simplifyGeometryIndependent(x.geometry, cfg, f) }));

  const collection = {
    type: 'FeatureCollection',
    features: arcable.map((i) => ({ type: 'Feature', properties: null, geometry: features[i].geometry })),
  };
  const topo = topology({ layer: collection } as never) as unknown as {
    arcs: Position[][];
    objects: { layer: { geometries: TopoGeometry[] } };
  };
  const geoms = topo.objects.layer.geometries;
  if (geoms.length !== arcable.length) throw new Error('topology: unexpected geometry count');

  // How many rings use each arc: 1 = exterior border, >= 2 = shared border
  const usage = new Int32Array(topo.arcs.length);
  for (const g of geoms) forEachRef(g.arcs, (r) => usage[r < 0 ? ~r : r]++);

  const simplifiedArcs: Position[][] = topo.arcs.map((arc, i) =>
    cfg.preserveBorders && usage[i] === 1 ? arc : simplifyPolyline(arc, cfg.tolerance, cfg.algorithm, f)
  );

  const decode = (refs: number[], arcs: Position[][]): Position[] => {
    const out: Position[] = [];
    for (const r of refs) {
      const a = r < 0 ? arcs[~r].slice().reverse() : arcs[r];
      for (let k = out.length > 0 ? 1 : 0; k < a.length; k++) out.push(a[k]);
    }
    return out;
  };

  // A polygon ring that collapses gets the original arcs back (this can only add vertices, so a
  // single pass is enough and it cannot collapse other rings).
  const restore = new Set<number>();
  for (const g of geoms) {
    for (const ring of polygonRings(g)) {
      if (ringCollapsed(decode(ring, simplifiedArcs), f) && !ringCollapsed(decode(ring, topo.arcs), f)) {
        for (const r of ring) restore.add(r < 0 ? ~r : r);
      }
    }
  }
  for (const a of restore) simplifiedArcs[a] = topo.arcs[a];

  const rebuild = (g: TopoGeometry): GeoGeometry | null => {
    switch (g.type) {
      case 'LineString':
        return { type: 'LineString', coordinates: decode(g.arcs as number[], simplifiedArcs) };
      case 'MultiLineString':
        return { type: 'MultiLineString', coordinates: (g.arcs as number[][]).map((l) => decode(l, simplifiedArcs)) };
      case 'Polygon':
        return { type: 'Polygon', coordinates: (g.arcs as number[][]).map((r) => decode(r, simplifiedArcs)) };
      case 'MultiPolygon':
        return {
          type: 'MultiPolygon',
          coordinates: (g.arcs as number[][][]).map((p) => p.map((r) => decode(r, simplifiedArcs))),
        };
      default:
        return null;
    }
  };

  const byFeature = new Map<number, GeoGeometry | null>();
  arcable.forEach((fi, k) => byFeature.set(fi, rebuild(geoms[k])));

  return features.map((feat, i) => {
    if (byFeature.has(i)) return { ...feat, geometry: byFeature.get(i) ?? feat.geometry };
    return { ...feat, geometry: simplifyGeometryIndependent(feat.geometry, cfg, f) };
  });
}

/**
 * Simplify a layer. Topological mode is used when "preserve topology" or "preserve borders" is on;
 * it falls back to independent mode if the arc decomposition fails (malformed geometry).
 * With `snapTolerance` > 0 the vertices are snapped first (topological mode only, where shared
 * borders matter); `snapped` is how many vertices moved.
 */
export function simplifyFeaturesDetailed(
  features: GeoFeature[],
  cfg: SimplificationConfig,
  f: MetricFrame
): { features: GeoFeature[]; snapped: number } {
  if (cfg.preserveTopology || cfg.preserveBorders) {
    try {
      const pre = snapVertices(features, cfg.snapTolerance ?? 0, f);
      return { features: simplifyTopological(pre.features, cfg, f), snapped: pre.snapped };
    } catch {
      /* fall through to independent mode */
    }
  }
  return {
    features: features.map((feat) => ({ ...feat, geometry: simplifyGeometryIndependent(feat.geometry, cfg, f) })),
    snapped: 0,
  };
}

export function simplifyFeatures(features: GeoFeature[], cfg: SimplificationConfig, f: MetricFrame): GeoFeature[] {
  return simplifyFeaturesDetailed(features, cfg, f).features;
}
