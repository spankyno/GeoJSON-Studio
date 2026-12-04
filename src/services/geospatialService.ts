import {
  CleaningOperationId,
  CleaningParams,
  CleaningPreviewResult,
  GeoFeature,
  GeoGeometry,
  GeoLayer,
  LayerGeometryCategory,
  Position,
  SimplificationConfig,
  SimplificationMetrics,
} from '../types/gis';
import { getMetricFrame, distanceM, areaToM2, type MetricFrame } from '../core/projections/frame';

/**
 * Decoupled TypeScript contract for the Geospatial Engine (Phase 2 ready for Turf.js / TopoJSON / GEOS).
 */
export interface IGeospatialEngine {
  computeBoundingBox(features: GeoFeature[]): [number, number, number, number] | null;
  countVertices(geometry: GeoGeometry | null): number;
  countLayerVertices(features: GeoFeature[]): number;
  estimateLayerBytes(features: GeoFeature[]): number;
  inferGeometryCategory(features: GeoFeature[]): LayerGeometryCategory;
  /**
   * `crs` is the CRS of the feature coordinates. Tolerances and thresholds are always metres
   * (area thresholds in hectares) and are converted internally, so results do not depend on
   * whether the layer is in degrees, UTM, Web Mercator...
   */
  previewSimplification(
    features: GeoFeature[],
    config: SimplificationConfig,
    crs?: string
  ): { simplifiedFeatures: GeoFeature[]; metrics: SimplificationMetrics };
  previewCleaning(
    features: GeoFeature[],
    operationId: CleaningOperationId,
    params: CleaningParams,
    crs?: string
  ): CleaningPreviewResult;
  applyCleaning(
    features: GeoFeature[],
    operationId: CleaningOperationId,
    params: CleaningParams,
    crs?: string
  ): GeoFeature[];
  /** Point and tolerance are expressed in the same CRS as the feature coordinates. */
  hitTestPoint(feature: GeoFeature, x: number, y: number, tolerance: number): boolean;
  intersectsBBox(feature: GeoFeature, bbox: [number, number, number, number]): boolean;
  intersectsPolygon(feature: GeoFeature, ring: Position[]): boolean;
  computeCentroid(geometry: GeoGeometry | null): [number, number] | null;
  formatBytes(bytes: number): string;
}

export function getFeatureKey(feature: GeoFeature, fallbackIndex?: number): string {
  if (feature.id !== undefined && feature.id !== null) {
    return String(feature.id);
  }
  if (feature.properties && feature.properties.id !== undefined && feature.properties.id !== null) {
    return String(feature.properties.id);
  }
  return `idx-${fallbackIndex ?? 0}`;
}

function extractPositions(geometry: GeoGeometry | null, out: Position[] = []): Position[] {
  if (!geometry) return out;
  if (geometry.type === 'GeometryCollection' && geometry.geometries) {
    for (const g of geometry.geometries) {
      extractPositions(g, out);
    }
    return out;
  }
  const coords = geometry.coordinates;
  if (!coords) return out;

  switch (geometry.type) {
    case 'Point':
      out.push(coords as Position);
      break;
    case 'MultiPoint':
    case 'LineString':
      for (const p of coords as Position[]) out.push(p);
      break;
    case 'MultiLineString':
    case 'Polygon':
      for (const ring of coords as Position[][]) {
        for (const p of ring) out.push(p);
      }
      break;
    case 'MultiPolygon':
      for (const poly of coords as Position[][][]) {
        for (const ring of poly) {
          for (const p of ring) out.push(p);
        }
      }
      break;
  }
  return out;
}

/**
 * All distances/areas below are computed on coordinates scaled to metres with a MetricFrame,
 * so tolerances are metres whatever the layer CRS (degrees, UTM, Web Mercator...).
 * Vertices are never modified, only selected.
 */
function perpendicularDistance(pt: Position, a: Position, b: Position, f: MetricFrame): number {
  const dx = (b[0] - a[0]) * f.sx;
  const dy = (b[1] - a[1]) * f.sy;
  const px = (pt[0] - a[0]) * f.sx;
  const py = (pt[1] - a[1]) * f.sy;
  if (dx === 0 && dy === 0) return Math.hypot(px, py);
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - t * dx, py - t * dy);
}

function douglasPeucker(points: Position[], tolerance: number, f: MetricFrame): Position[] {
  if (points.length <= 2 || tolerance <= 0) return points;
  let maxDist = 0;
  let index = 0;
  const end = points.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpendicularDistance(points[i], points[0], points[end], f);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > tolerance) {
    const left = douglasPeucker(points.slice(0, index + 1), tolerance, f);
    const right = douglasPeucker(points.slice(index), tolerance, f);
    return [...left.slice(0, -1), ...right];
  }
  return [points[0], points[end]];
}

/** Effective triangle area in m² for Visvalingam-Whyatt. */
function triangleArea(a: Position, b: Position, c: Position, f: MetricFrame): number {
  const raw = Math.abs((a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])) / 2);
  return raw * f.sx * f.sy;
}

/**
 * Visvalingam-Whyatt simplification.
 * Removes vertices with the smallest effective area until the remaining ones exceed
 * `areaThreshold` (m²).
 */
function visvalingamWhyatt(points: Position[], areaThreshold: number, minPoints: number, f: MetricFrame): Position[] {
  if (points.length <= minPoints || areaThreshold <= 0) return points.slice();

  const pts = points.map((p) => [p[0], p[1]] as Position);
  const n = pts.length;
  const areas: number[] = new Array(n).fill(Infinity);
  for (let i = 1; i < n - 1; i++) {
    areas[i] = triangleArea(pts[i - 1], pts[i], pts[i + 1], f);
  }

  // Simple iterative removal (O(n²) – acceptable for typical GIS rings)
  let remaining = n;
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
      areas[minIdx - 1] = triangleArea(pts[minIdx - 2], pts[minIdx - 1], pts[minIdx], f);
    }
    if (minIdx >= 1 && minIdx < pts.length - 1) {
      areas[minIdx] = triangleArea(pts[minIdx - 1], pts[minIdx], pts[minIdx + 1], f);
    }
  }

  return pts;
}

function coordKey(p: Position): string {
  return `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
}

/** Build set of vertices shared by 2+ features (approximate topology anchors). */
function buildSharedVertexKeys(features: GeoFeature[]): Set<string> {
  const counts = new Map<string, number>();
  const visit = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number' && typeof c[1] === 'number') {
      const k = coordKey(c as Position);
      counts.set(k, (counts.get(k) ?? 0) + 1);
      return;
    }
    for (const x of c) visit(x);
  };
  for (const f of features) {
    if (f.geometry?.coordinates) visit(f.geometry.coordinates);
  }
  const shared = new Set<string>();
  for (const [k, n] of counts) {
    if (n >= 2) shared.add(k);
  }
  return shared;
}

function douglasPeuckerAnchored(
  points: Position[],
  tolerance: number,
  locked: Set<string>,
  f: MetricFrame
): Position[] {
  if (points.length <= 2 || tolerance <= 0) return points;

  // Split at locked interior vertices so each segment simplifies independently
  const anchors: number[] = [0];
  for (let i = 1; i < points.length - 1; i++) {
    if (locked.has(coordKey(points[i]))) anchors.push(i);
  }
  anchors.push(points.length - 1);

  if (anchors.length === 2) {
    return douglasPeucker(points, tolerance, f);
  }

  const out: Position[] = [];
  for (let a = 0; a < anchors.length - 1; a++) {
    const slice = points.slice(anchors[a], anchors[a + 1] + 1);
    const simplified = douglasPeucker(slice, tolerance, f);
    if (a === 0) out.push(...simplified);
    else out.push(...simplified.slice(1));
  }
  return out;
}

function simplifyRing(
  ring: Position[],
  tolerance: number,
  isClosedPolygon: boolean,
  algorithm: 'douglas-peucker' | 'visvalingam-whyatt',
  locked: Set<string>,
  f: MetricFrame
): Position[] {
  const minPts = isClosedPolygon ? 4 : 2;
  if (ring.length <= minPts) return ring;

  let simplified: Position[];
  if (algorithm === 'visvalingam-whyatt') {
    const areaThresh = tolerance * tolerance * 0.5; // m²
    simplified = visvalingamWhyatt(ring, areaThresh, minPts, f);
    // Re-inject locked vertices that were dropped
    if (locked.size > 0) {
      const kept = new Set(simplified.map(coordKey));
      for (let i = 1; i < ring.length - 1; i++) {
        const k = coordKey(ring[i]);
        if (locked.has(k) && !kept.has(k)) {
          simplified.splice(Math.min(i, simplified.length - 1), 0, ring[i]);
          kept.add(k);
        }
      }
    }
  } else if (locked.size > 0) {
    simplified = douglasPeuckerAnchored(ring, tolerance, locked, f);
  } else {
    simplified = douglasPeucker(ring, tolerance, f);
  }

  if (isClosedPolygon && simplified.length < 4) {
    return ring.slice(0, Math.min(4, ring.length));
  }
  if (isClosedPolygon && simplified.length >= 4) {
    const first = simplified[0];
    const last = simplified[simplified.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      simplified = [...simplified, [first[0], first[1]]];
    }
  }
  return simplified;
}

function simplifyGeometry(
  geometry: GeoGeometry | null,
  config: SimplificationConfig,
  locked: Set<string>,
  f: MetricFrame
): GeoGeometry | null {
  if (!geometry) return null;
  const algo = config.algorithm;
  const tol = config.tolerance; // metres

  switch (geometry.type) {
    case 'Point':
    case 'MultiPoint':
      return geometry;
    case 'LineString': {
      const coords = geometry.coordinates as Position[];
      return { ...geometry, coordinates: simplifyRing(coords, tol, false, algo, locked, f) };
    }
    case 'MultiLineString': {
      const lines = geometry.coordinates as Position[][];
      return { ...geometry, coordinates: lines.map((l) => simplifyRing(l, tol, false, algo, locked, f)) };
    }
    case 'Polygon': {
      const rings = geometry.coordinates as Position[][];
      return { ...geometry, coordinates: rings.map((r) => simplifyRing(r, tol, true, algo, locked, f)) };
    }
    case 'MultiPolygon': {
      const polys = geometry.coordinates as Position[][][];
      return {
        ...geometry,
        coordinates: polys.map((p) => p.map((r) => simplifyRing(r, tol, true, algo, locked, f))),
      };
    }
    case 'GeometryCollection': {
      return {
        ...geometry,
        geometries: (geometry.geometries ?? []).map((g) => simplifyGeometry(g, config, locked, f)!),
      };
    }
    default:
      return geometry;
  }
}

function pointInRing(lon: number, lat: number, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0],
      yi = ring[i][1];
    const xj = ring[j][0],
      yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (dx === 0 && dy === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function ringAreaApprox(ring: Position[]): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return Math.abs(area / 2);
}

export const geospatialService: IGeospatialEngine = {
  computeBoundingBox(features: GeoFeature[]): [number, number, number, number] | null {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    let found = false;

    for (const f of features) {
      const pts = extractPositions(f.geometry);
      for (const [x, y] of pts) {
        if (Number.isFinite(x) && Number.isFinite(y)) {
          found = true;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    return found ? [minX, minY, maxX, maxY] : null;
  },

  countVertices(geometry: GeoGeometry | null): number {
    return extractPositions(geometry).length;
  },

  countLayerVertices(features: GeoFeature[]): number {
    return features.reduce((acc, f) => acc + extractPositions(f.geometry).length, 0);
  },

  estimateLayerBytes(features: GeoFeature[]): number {
    try {
      return new Blob([JSON.stringify({ type: 'FeatureCollection', features })]).size;
    } catch {
      return features.length * 512;
    }
  },

  inferGeometryCategory(features: GeoFeature[]): LayerGeometryCategory {
    if (features.length === 0) return 'Empty';
    const categories = new Set<string>();
    for (const f of features) {
      const t = f.geometry?.type;
      if (!t) continue;
      if (t === 'Point' || t === 'MultiPoint') categories.add('Point');
      else if (t === 'LineString' || t === 'MultiLineString') categories.add('LineString');
      else if (t === 'Polygon' || t === 'MultiPolygon') categories.add('Polygon');
      else categories.add('Mixed');
    }
    if (categories.size === 0) return 'Empty';
    if (categories.size === 1) return Array.from(categories)[0] as LayerGeometryCategory;
    return 'Mixed';
  },

  previewSimplification(features: GeoFeature[], config: SimplificationConfig, crs = 'EPSG:4326') {
    const frame = getMetricFrame(features, crs);
    const originalVertices = this.countLayerVertices(features);
    const originalBytes = this.estimateLayerBytes(features);
    const locked =
      config.preserveTopology || config.preserveBorders
        ? buildSharedVertexKeys(features)
        : new Set<string>();
    const simplifiedFeatures = features.map((f) => ({
      ...f,
      geometry: simplifyGeometry(f.geometry, config, locked, frame),
    }));
    const simplifiedVertices = this.countLayerVertices(simplifiedFeatures);
    const estimatedBytes = this.estimateLayerBytes(simplifiedFeatures);
    const removedVerticesPercent =
      originalVertices > 0
        ? Math.max(0, Math.round(((originalVertices - simplifiedVertices) / originalVertices) * 1000) / 10)
        : 0;
    const reductionPercent =
      originalBytes > 0
        ? Math.max(0, Math.round(((originalBytes - estimatedBytes) / originalBytes) * 1000) / 10)
        : 0;

    return {
      simplifiedFeatures,
      metrics: {
        originalVertices,
        simplifiedVertices,
        removedVerticesPercent,
        originalBytes,
        estimatedBytes,
        reductionPercent,
      },
    };
  },

  previewCleaning(
    features: GeoFeature[],
    operationId: CleaningOperationId,
    params: CleaningParams,
    crs = 'EPSG:4326'
  ): CleaningPreviewResult {
    const affectedFeatureIds: string[] = [];
    const details: string[] = [];
    const frame = getMetricFrame(features, crs);
    const tol = Math.max(params.snapTolerance, 1e-6); // metres

    features.forEach((f, idx) => {
      const key = getFeatureKey(f, idx);
      const geom = f.geometry;

      switch (operationId) {
        case 'remove-empty': {
          const pts = extractPositions(geom);
          if (!geom || pts.length === 0) {
            affectedFeatureIds.push(key);
            details.push(`Registro #${key}: geometría nula o sin vértices.`);
          }
          break;
        }
        case 'remove-slivers': {
          if (geom?.type === 'Polygon' || geom?.type === 'MultiPolygon') {
            const area = areaToM2(
              geom.type === 'Polygon'
                ? ringAreaApprox((geom.coordinates as Position[][])[0] ?? [])
                : (geom.coordinates as Position[][][]).reduce(
                    (acc, poly) => acc + ringAreaApprox(poly[0] ?? []),
                    0
                  ),
              frame
            );
            // Threshold is expressed in hectares (1 ha = 10 000 m²)
            if (area < params.sliverAreaThreshold * 10_000) {
              affectedFeatureIds.push(key);
              details.push(
                `Registro #${key} (${String(f.properties?.name ?? 'Sin nombre')}): área residual ${area < 1 ? area.toExponential(2) : Math.round(area).toLocaleString('es-ES')} m².`
              );
            }
          }
          break;
        }
        case 'remove-duplicates': {
          const serialized = JSON.stringify(geom);
          const firstIdx = features.findIndex((other) => JSON.stringify(other.geometry) === serialized);
          if (firstIdx !== -1 && firstIdx !== idx) {
            affectedFeatureIds.push(key);
            details.push(
              `Registro #${key}: geometría duplicada de #${getFeatureKey(features[firstIdx], firstIdx)}.`
            );
          }
          break;
        }
        case 'detect-invalid':
        case 'repair-polygons': {
          if (geom?.type === 'Polygon' || geom?.type === 'MultiPolygon') {
            const polys =
              geom.type === 'Polygon'
                ? [geom.coordinates as Position[][]]
                : (geom.coordinates as Position[][][]);
            for (const rings of polys) {
              const outer = rings[0];
              if (!outer || outer.length < 4) {
                affectedFeatureIds.push(key);
                details.push(`Registro #${key}: anillo con menos de 4 vértices.`);
                break;
              }
              const first = outer[0];
              const last = outer[outer.length - 1];
              if (first[0] !== last[0] || first[1] !== last[1]) {
                affectedFeatureIds.push(key);
                details.push(`Registro #${key}: anillo sin cierre topológico.`);
                break;
              }
            }
          }
          break;
        }
        case 'remove-redundant-vertices': {
          const pts = extractPositions(geom);
          let hasRedundant = false;
          for (let i = 1; i < pts.length; i++) {
            if (distanceM(pts[i], pts[i - 1], frame) < tol) {
              hasRedundant = true;
              break;
            }
          }
          if (hasRedundant) {
            affectedFeatureIds.push(key);
            details.push(`Registro #${key}: vértices consecutivos dentro de tolerancia.`);
          }
          break;
        }
        case 'normalize-geometries': {
          if (geom && (geom.type === 'MultiPoint' || geom.type === 'MultiLineString' || geom.type === 'MultiPolygon' || geom.type === 'GeometryCollection')) {
            affectedFeatureIds.push(key);
            details.push(`Registro #${key}: tipo ${geom.type} candidato a normalización.`);
          }
          break;
        }
        case 'fix-self-intersections': {
          if (geom?.type === 'Polygon' || geom?.type === 'LineString') {
            const pts = extractPositions(geom);
            // Heuristic: repeated non-adjacent vertices suggest self-touch/cross
            const seen = new Map<string, number>();
            for (let i = 0; i < pts.length; i++) {
              const k = `${pts[i][0].toFixed(7)},${pts[i][1].toFixed(7)}`;
              if (seen.has(k) && Math.abs((seen.get(k) ?? 0) - i) > 1) {
                affectedFeatureIds.push(key);
                details.push(`Registro #${key}: posible auto-intersección / vértice repetido.`);
                break;
              }
              seen.set(k, i);
            }
          }
          break;
        }
        case 'detect-overlapping-lines': {
          if (geom?.type === 'LineString' || geom?.type === 'MultiLineString') {
            const pts = extractPositions(geom);
            for (let i = 2; i < pts.length; i++) {
              const d = perpendicularDistance(pts[i], pts[i - 2], pts[i - 1], frame);
              if (d < tol) {
                affectedFeatureIds.push(key);
                details.push(`Registro #${key}: tramo colineal / superpuesto detectado.`);
                break;
              }
            }
          }
          break;
        }
        case 'merge-segments': {
          if (geom?.type === 'LineString') {
            const pts = geom.coordinates as Position[];
            if (pts.length >= 2) {
              // Mark lines that share endpoints with others (candidates)
              const start = pts[0];
              const end = pts[pts.length - 1];
              const shares = features.some((other, j) => {
                if (j === idx || other.geometry?.type !== 'LineString') return false;
                const opts = other.geometry.coordinates as Position[];
                if (!opts || opts.length < 2) return false;
                const oStart = opts[0];
                const oEnd = opts[opts.length - 1];
                return (
                  distanceM(start, oEnd, frame) < params.mergeMaxGap ||
                  distanceM(end, oStart, frame) < params.mergeMaxGap
                );
              });
              if (shares) {
                affectedFeatureIds.push(key);
                details.push(`Registro #${key}: extremo conectado a otro segmento (candidato a fusión).`);
              }
            }
          }
          break;
        }
        default:
          break;
      }
    });

    const summaryMap: Record<CleaningOperationId, string> = {
      'remove-slivers': `${affectedFeatureIds.length} fragmentos pequeños (slivers) detectados por debajo del umbral.`,
      'fix-self-intersections': `${affectedFeatureIds.length} auto-intersecciones / vértices repetidos detectados.`,
      'detect-invalid': `${affectedFeatureIds.length} geometrías inválidas identificadas.`,
      'repair-polygons': `${affectedFeatureIds.length} polígonos reparables (cierre/orientación).`,
      'remove-empty': `${affectedFeatureIds.length} geometrías vacías detectadas.`,
      'remove-duplicates': `${affectedFeatureIds.length} registros geométricos duplicados encontrados.`,
      'detect-overlapping-lines': `${affectedFeatureIds.length} segmentos lineales superpuestos detectados.`,
      'merge-segments': `${affectedFeatureIds.length} segmentos candidatos para unión topológica.`,
      'remove-redundant-vertices': `${affectedFeatureIds.length} geometrías con vértices redundantes.`,
      'normalize-geometries': `${affectedFeatureIds.length} geometrías multipart candidatas a normalización.`,
    };

    return {
      operationId,
      affectedCount: affectedFeatureIds.length,
      affectedFeatureIds,
      summary: summaryMap[operationId],
      details: details.slice(0, 12),
    };
  },

  applyCleaning(
    features: GeoFeature[],
    operationId: CleaningOperationId,
    params: CleaningParams,
    crs = 'EPSG:4326'
  ): GeoFeature[] {
    const preview = this.previewCleaning(features, operationId, params, crs);
    const affectedSet = new Set(preview.affectedFeatureIds);
    const frame = getMetricFrame(features, crs);
    const tol = Math.max(params.snapTolerance, 1e-6); // metres

    // Destructive removals (slivers: try merge into nearest larger polygon first)
    if (operationId === 'remove-slivers') {
      const kept: GeoFeature[] = [];
      const slivers: { f: GeoFeature; idx: number }[] = [];
      features.forEach((f, idx) => {
        const key = getFeatureKey(f, idx);
        if (affectedSet.has(key)) slivers.push({ f, idx });
        else kept.push(f);
      });

      // For each sliver polygon, attach properties note; geometry merge is approximate (bbox neighbor)
      const bboxOf = (f: GeoFeature): [number, number, number, number] | null => {
        const pts: number[][] = [];
        const visit = (c: unknown): void => {
          if (!Array.isArray(c)) return;
          if (typeof c[0] === 'number') {
            pts.push(c as number[]);
            return;
          }
          for (const x of c) visit(x);
        };
        if (f.geometry?.coordinates) visit(f.geometry.coordinates);
        if (!pts.length) return null;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const [x, y] of pts) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
        return [minX, minY, maxX, maxY];
      };
      const center = (b: [number, number, number, number]) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] as [number, number];

      for (const { f: sliver } of slivers) {
        if (sliver.geometry?.type !== 'Polygon' && sliver.geometry?.type !== 'MultiPolygon') {
          continue; // drop non-polygon slivers
        }
        const sb = bboxOf(sliver);
        if (!sb) continue;
        const [sx, sy] = center(sb);
        let bestIdx = -1;
        let bestDist = Infinity;
        for (let ki = 0; ki < kept.length; ki++) {
          const k = kept[ki];
          if (k.geometry?.type !== 'Polygon' && k.geometry?.type !== 'MultiPolygon') continue;
          const kb = bboxOf(k);
          if (!kb) continue;
          const [kx, ky] = center(kb);
          const d = Math.hypot(sx - kx, sy - ky);
          // Prefer nearby larger polygons (by bbox area)
          const area = (kb[2] - kb[0]) * (kb[3] - kb[1]);
          const score = d / Math.max(area, 1e-12);
          if (score < bestDist) {
            bestDist = score;
            bestIdx = ki;
          }
        }
        if (bestIdx >= 0) {
          const best = kept[bestIdx];
          // Tag neighbor with merge metadata (geometry of neighbor unchanged — full topological
          // dissolve needs JSTS; we record the merge in properties for traceability)
          const mergedFrom = String(sliver.properties?.name ?? sliver.id ?? 'sliver');
          kept[bestIdx] = {
            ...best,
            properties: {
            ...best.properties,
            _merged_slivers: String(best.properties?._merged_slivers ?? '')
              .split(',')
              .filter(Boolean)
              .concat(mergedFrom)
              .join(','),
            },
          };
        }
        // Sliver itself is dropped (not kept)
      }
      return kept;
    }

    if (operationId === 'remove-empty' || operationId === 'remove-duplicates') {
      return features.filter((f, idx) => !affectedSet.has(getFeatureKey(f, idx)));
    }

    // Repair open rings
    if (operationId === 'repair-polygons') {
      return features.map((f) => {
        if (!f.geometry) return f;
        if (f.geometry.type === 'Polygon') {
          const rings = (f.geometry.coordinates as Position[][]).map((ring) => {
            if (ring.length === 0) return ring;
            const first = ring[0];
            const last = ring[ring.length - 1];
            if (first[0] !== last[0] || first[1] !== last[1]) {
              return [...ring, [first[0], first[1]] as Position];
            }
            return ring;
          });
          return { ...f, geometry: { ...f.geometry, coordinates: rings } };
        }
        if (f.geometry.type === 'MultiPolygon') {
          const polys = (f.geometry.coordinates as Position[][][]).map((poly) =>
            poly.map((ring) => {
              if (ring.length === 0) return ring;
              const first = ring[0];
              const last = ring[ring.length - 1];
              if (first[0] !== last[0] || first[1] !== last[1]) {
                return [...ring, [first[0], first[1]] as Position];
              }
              return ring;
            })
          );
          return { ...f, geometry: { ...f.geometry, coordinates: polys } };
        }
        return f;
      });
    }

    // Remove consecutive near-duplicate vertices
    if (operationId === 'remove-redundant-vertices') {
      const dedupeRing = (ring: Position[], isClosed: boolean): Position[] => {
        if (ring.length <= 2) return ring;
        const out: Position[] = [ring[0]];
        for (let i = 1; i < ring.length; i++) {
          const prev = out[out.length - 1];
          if (distanceM(ring[i], prev, frame) >= tol) {
            out.push(ring[i]);
          }
        }
        if (isClosed && out.length >= 3) {
          const first = out[0];
          const last = out[out.length - 1];
          if (first[0] !== last[0] || first[1] !== last[1]) {
            out.push([first[0], first[1]]);
          }
        }
        return out;
      };

      return features.map((f) => {
        if (!f.geometry) return f;
        const g = f.geometry;
        switch (g.type) {
          case 'LineString':
            return {
              ...f,
              geometry: { ...g, coordinates: dedupeRing(g.coordinates as Position[], false) },
            };
          case 'MultiLineString':
            return {
              ...f,
              geometry: {
                ...g,
                coordinates: (g.coordinates as Position[][]).map((r) => dedupeRing(r, false)),
              },
            };
          case 'Polygon':
            return {
              ...f,
              geometry: {
                ...g,
                coordinates: (g.coordinates as Position[][]).map((r) => dedupeRing(r, true)),
              },
            };
          case 'MultiPolygon':
            return {
              ...f,
              geometry: {
                ...g,
                coordinates: (g.coordinates as Position[][][]).map((poly) =>
                  poly.map((r) => dedupeRing(r, true))
                ),
              },
            };
          default:
            return f;
        }
      });
    }

    // Normalize: explode GeometryCollection into separate features is too invasive;
    // instead drop empty parts and ensure closed rings for polygons.
    if (operationId === 'normalize-geometries') {
      return features.map((f) => {
        if (!f.geometry) return f;
        if (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon') {
          // Reuse ring-closing logic
          const closed = this.applyCleaning([f], 'repair-polygons', params)[0];
          return closed;
        }
        return f;
      });
    }

    // Fix self-intersections (heuristic): drop duplicate non-adjacent vertices
    if (operationId === 'fix-self-intersections') {
      return features.map((f, idx) => {
        if (!affectedSet.has(getFeatureKey(f, idx)) || !f.geometry) return f;
        const pts = extractPositions(f.geometry);
        const seen = new Set<string>();
        const cleaned: Position[] = [];
        for (const p of pts) {
          const k = `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
          if (!seen.has(k)) {
            seen.add(k);
            cleaned.push(p);
          }
        }
        if (f.geometry.type === 'LineString' && cleaned.length >= 2) {
          return { ...f, geometry: { type: 'LineString', coordinates: cleaned } };
        }
        if (f.geometry.type === 'Polygon' && cleaned.length >= 4) {
          const first = cleaned[0];
          const last = cleaned[cleaned.length - 1];
          if (first[0] !== last[0] || first[1] !== last[1]) cleaned.push([first[0], first[1]]);
          return { ...f, geometry: { type: 'Polygon', coordinates: [cleaned] } };
        }
        return f;
      });
    }

    // Merge connected line segments (simple pairwise merge by endpoint proximity)
    if (operationId === 'merge-segments') {
      const lines: { feature: GeoFeature; pts: Position[]; used: boolean }[] = [];
      const others: GeoFeature[] = [];
      features.forEach((f) => {
        if (f.geometry?.type === 'LineString') {
          lines.push({ feature: f, pts: f.geometry.coordinates as Position[], used: false });
        } else {
          others.push(f);
        }
      });

      const gap = params.mergeMaxGap; // metres
      const merged: GeoFeature[] = [];
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].used) continue;
        let pts = [...lines[i].pts];
        lines[i].used = true;
        let grew = true;
        while (grew) {
          grew = false;
          for (let j = 0; j < lines.length; j++) {
            if (lines[j].used) continue;
            const other = lines[j].pts;
            const end = pts[pts.length - 1];
            const start = pts[0];
            if (distanceM(end, other[0], frame) < gap) {
              pts = pts.concat(other.slice(1));
              lines[j].used = true;
              grew = true;
            } else if (
              distanceM(end, other[other.length - 1], frame) < gap
            ) {
              pts = pts.concat([...other].reverse().slice(1));
              lines[j].used = true;
              grew = true;
            } else if (distanceM(start, other[other.length - 1], frame) < gap) {
              pts = other.slice(0, -1).concat(pts);
              lines[j].used = true;
              grew = true;
            } else if (distanceM(start, other[0], frame) < gap) {
              pts = [...other].reverse().slice(0, -1).concat(pts);
              lines[j].used = true;
              grew = true;
            }
          }
        }
        merged.push({
          ...lines[i].feature,
          geometry: { type: 'LineString', coordinates: pts },
        });
      }
      return [...others, ...merged];
    }

    // detect-invalid / detect-overlapping-lines: diagnostic only — no geometry change
    return features;
  },

  hitTestPoint(feature: GeoFeature, lon: number, lat: number, tolerance: number): boolean {
    const geom = feature.geometry;
    if (!geom) return false;

    switch (geom.type) {
      case 'Point': {
        const [px, py] = geom.coordinates as Position;
        return Math.hypot(px - lon, py - lat) <= tolerance * 1.4;
      }
      case 'MultiPoint': {
        return (geom.coordinates as Position[]).some(
          ([px, py]) => Math.hypot(px - lon, py - lat) <= tolerance * 1.4
        );
      }
      case 'LineString': {
        const pts = geom.coordinates as Position[];
        for (let i = 0; i < pts.length - 1; i++) {
          if (
            pointToSegmentDist(lon, lat, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <=
            tolerance
          ) {
            return true;
          }
        }
        return false;
      }
      case 'MultiLineString': {
        return (geom.coordinates as Position[][]).some((pts) => {
          for (let i = 0; i < pts.length - 1; i++) {
            if (
              pointToSegmentDist(lon, lat, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <=
              tolerance
            ) {
              return true;
            }
          }
          return false;
        });
      }
      case 'Polygon': {
        const rings = geom.coordinates as Position[][];
        if (!rings[0]) return false;
        if (!pointInRing(lon, lat, rings[0])) return false;
        for (let h = 1; h < rings.length; h++) {
          if (pointInRing(lon, lat, rings[h])) return false;
        }
        return true;
      }
      case 'MultiPolygon': {
        return (geom.coordinates as Position[][][]).some((rings) => {
          if (!rings[0] || !pointInRing(lon, lat, rings[0])) return false;
          for (let h = 1; h < rings.length; h++) {
            if (pointInRing(lon, lat, rings[h])) return false;
          }
          return true;
        });
      }
      default:
        return false;
    }
  },

  intersectsBBox(feature: GeoFeature, bbox: [number, number, number, number]): boolean {
    const pts = extractPositions(feature.geometry);
    const [minX, minY, maxX, maxY] = bbox;
    return pts.some(([x, y]) => x >= minX && x <= maxX && y >= minY && y <= maxY);
  },

  intersectsPolygon(feature: GeoFeature, ring: Position[]): boolean {
    if (ring.length < 3) return false;
    const pts = extractPositions(feature.geometry);
    return pts.some(([x, y]) => pointInRing(x, y, ring));
  },

  computeCentroid(geometry: GeoGeometry | null): [number, number] | null {
    const pts = extractPositions(geometry);
    if (pts.length === 0) return null;
    let sx = 0,
      sy = 0;
    for (const [x, y] of pts) {
      sx += x;
      sy += y;
    }
    return [sx / pts.length, sy / pts.length];
  },

  formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  },
};

export function collectLayerPropertyKeys(layer: GeoLayer | undefined): string[] {
  if (!layer) return [];
  const keys = new Set<string>();
  for (const f of layer.features) {
    if (f.properties) {
      Object.keys(f.properties).forEach((k) => keys.add(k));
    }
  }
  return Array.from(keys);
}
