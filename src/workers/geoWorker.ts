/**
 * Geospatial worker: simplification + cleaning off the main thread.
 * Message protocol:
 *   { id, type: 'simplify', features, config }
 *   { id, type: 'clean', features, operationId, params }
 * Response:
 *   { id, ok: true, result } | { id, ok: false, error }
 */

export type WorkerIn =
  | {
      id: string;
      type: 'simplify';
      features: unknown[];
      config: {
        algorithm: 'douglas-peucker' | 'visvalingam-whyatt';
        tolerance: number;
        preserveTopology?: boolean;
        preserveBorders?: boolean;
      };
    }
  | {
      id: string;
      type: 'clean';
      features: unknown[];
      operationId: string;
      params: Record<string, unknown>;
    };

type Pos = number[];

function perpendicularDistance(pt: Pos, a: Pos, b: Pos): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return Math.hypot(pt[0] - a[0], pt[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(pt[0] - (a[0] + t * dx), pt[1] - (a[1] + t * dy));
}

function douglasPeucker(points: Pos[], tolerance: number): Pos[] {
  if (points.length <= 2 || tolerance <= 0) return points;
  let maxDist = 0;
  let index = 0;
  const end = points.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpendicularDistance(points[i], points[0], points[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > tolerance) {
    const left = douglasPeucker(points.slice(0, index + 1), tolerance);
    const right = douglasPeucker(points.slice(index), tolerance);
    return [...left.slice(0, -1), ...right];
  }
  return [points[0], points[end]];
}

function triangleArea(a: Pos, b: Pos, c: Pos): number {
  return Math.abs((a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])) / 2);
}

function visvalingamWhyatt(points: Pos[], areaThreshold: number, minPoints: number): Pos[] {
  if (points.length <= minPoints || areaThreshold <= 0) return points.slice();
  const pts = points.map((p) => [p[0], p[1]] as Pos);
  const areas: number[] = new Array(pts.length).fill(Infinity);
  for (let i = 1; i < pts.length - 1; i++) {
    areas[i] = triangleArea(pts[i - 1], pts[i], pts[i + 1]);
  }
  let remaining = pts.length;
  while (remaining > minPoints) {
    let minArea = Infinity;
    let minIdx = -1;
    for (let i = 1; i < pts.length - 1; i++) {
      if (areas[i] < minArea) {
        minArea = areas[i];
        minIdx = i;
      }
    }
    if (minIdx < 0 || minArea >= areaThreshold) break;
    pts.splice(minIdx, 1);
    areas.splice(minIdx, 1);
    remaining--;
    if (minIdx - 1 >= 1 && minIdx - 1 < pts.length - 1) {
      areas[minIdx - 1] = triangleArea(pts[minIdx - 2], pts[minIdx - 1], pts[minIdx]);
    }
    if (minIdx >= 1 && minIdx < pts.length - 1) {
      areas[minIdx] = triangleArea(pts[minIdx - 1], pts[minIdx], pts[minIdx + 1]);
    }
  }
  return pts;
}

function simplifyRing(
  ring: Pos[],
  tolerance: number,
  isClosed: boolean,
  algorithm: 'douglas-peucker' | 'visvalingam-whyatt'
): Pos[] {
  const minPts = isClosed ? 4 : 2;
  if (ring.length <= minPts) return ring;
  let simplified: Pos[];
  if (algorithm === 'visvalingam-whyatt') {
    simplified = visvalingamWhyatt(ring, tolerance * tolerance * 0.5, minPts);
  } else {
    simplified = douglasPeucker(ring, tolerance);
  }
  if (isClosed && simplified.length < 4) return ring.slice(0, Math.min(4, ring.length));
  if (isClosed && simplified.length >= 4) {
    const first = simplified[0];
    const last = simplified[simplified.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      simplified = [...simplified, [first[0], first[1]]];
    }
  }
  return simplified;
}

function simplifyGeometry(geometry: any, config: WorkerIn extends { type: 'simplify' } ? WorkerIn['config'] : never): any {
  if (!geometry) return null;
  const algo = config.algorithm;
  const tol = config.tolerance;
  switch (geometry.type) {
    case 'Point':
    case 'MultiPoint':
      return geometry;
    case 'LineString':
      return { ...geometry, coordinates: simplifyRing(geometry.coordinates, tol, false, algo) };
    case 'MultiLineString':
      return {
        ...geometry,
        coordinates: geometry.coordinates.map((l: Pos[]) => simplifyRing(l, tol, false, algo)),
      };
    case 'Polygon':
      return {
        ...geometry,
        coordinates: geometry.coordinates.map((r: Pos[]) => simplifyRing(r, tol, true, algo)),
      };
    case 'MultiPolygon':
      return {
        ...geometry,
        coordinates: geometry.coordinates.map((p: Pos[][]) =>
          p.map((r: Pos[]) => simplifyRing(r, tol, true, algo))
        ),
      };
    default:
      return geometry;
  }
}

function countVertices(geometry: any): number {
  if (!geometry?.coordinates) return 0;
  let n = 0;
  const visit = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      n++;
      return;
    }
    for (const x of c) visit(x);
  };
  visit(geometry.coordinates);
  return n;
}

self.onmessage = (ev: MessageEvent<WorkerIn>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'simplify') {
      const simplifiedFeatures = (msg.features as any[]).map((f) => ({
        ...f,
        geometry: simplifyGeometry(f.geometry, msg.config),
      }));
      let originalVertices = 0;
      let simplifiedVertices = 0;
      for (const f of msg.features as any[]) originalVertices += countVertices(f.geometry);
      for (const f of simplifiedFeatures) simplifiedVertices += countVertices(f.geometry);
      const originalBytes = new Blob([JSON.stringify({ type: 'FeatureCollection', features: msg.features })]).size;
      const estimatedBytes = new Blob([
        JSON.stringify({ type: 'FeatureCollection', features: simplifiedFeatures }),
      ]).size;
      (self as unknown as Worker).postMessage({
        id: msg.id,
        ok: true,
        result: {
          simplifiedFeatures,
          metrics: {
            originalVertices,
            simplifiedVertices,
            removedVerticesPercent:
              originalVertices > 0
                ? Math.round(((originalVertices - simplifiedVertices) / originalVertices) * 1000) / 10
                : 0,
            originalBytes,
            estimatedBytes,
            reductionPercent:
              originalBytes > 0
                ? Math.round(((originalBytes - estimatedBytes) / originalBytes) * 1000) / 10
                : 0,
          },
        },
      });
      return;
    }
    if (msg.type === 'clean') {
      // Cleaning stays on main for now (shared service); worker acknowledges passthrough
      (self as unknown as Worker).postMessage({
        id: msg.id,
        ok: true,
        result: { features: msg.features, passthrough: true },
      });
      return;
    }
    (self as unknown as Worker).postMessage({ id: (msg as any).id, ok: false, error: 'Unknown message type' });
  } catch (err) {
    (self as unknown as Worker).postMessage({
      id: (msg as any).id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};

export {};
