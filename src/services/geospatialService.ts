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
import { perpendicularDistance, simplifyFeaturesDetailed } from '../core/geometry/simplify';
import { findOverlappingLinePairs } from '../core/geometry/lineOverlap';
import { partsToGeometry, polygonalParts, sharedBoundaryM, unionPair, type MultiPolygonCoords } from '../core/geometry/polygonOps';
import { t } from '../i18n';
import { formatInteger, formatNumber } from '../i18n/format';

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
  /** Like applyCleaning, plus a report: `notes` (what happened) and `warnings` (what the user should know). */
  applyCleaningDetailed(
    features: GeoFeature[],
    operationId: CleaningOperationId,
    params: CleaningParams,
    crs?: string
  ): CleaningReport;
  /** Point and tolerance are expressed in the same CRS as the feature coordinates. */
  hitTestPoint(feature: GeoFeature, x: number, y: number, tolerance: number): boolean;
  intersectsBBox(feature: GeoFeature, bbox: [number, number, number, number]): boolean;
  intersectsPolygon(feature: GeoFeature, ring: Position[]): boolean;
  computeCentroid(geometry: GeoGeometry | null): [number, number] | null;
  formatBytes(bytes: number): string;
}

export interface CleaningReport {
  features: GeoFeature[];
  /** Neutral facts about what the operation did. */
  notes: string[];
  /** Things the user should look at (e.g. data that was dropped). */
  warnings: string[];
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

/** Bounding box of polygonal parts. */
function partsBBox(parts: MultiPolygonCoords): [number, number, number, number] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of parts) {
    for (const ring of poly) {
      for (const p of ring) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
      }
    }
  }
  return [minX, minY, maxX, maxY];
}

function bboxesTouch(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/** Rings of a Polygon / MultiPolygon as a flat list (closed rings only matter for validity checks). */
function allRings(geom: GeoGeometry | null): Position[][] {
  const parts = polygonalParts(geom);
  return parts ? parts.flat() : [];
}

function isClosedRing(ring: Position[]): boolean {
  const a = ring[0];
  const b = ring[ring.length - 1];
  return !!a && !!b && a[0] === b[0] && a[1] === b[1];
}

/** True when a vertex (other than the closing one) is repeated at a non-adjacent position. */
function hasRepeatedVertex(points: Position[], closing: boolean): boolean {
  const n = closing && isClosedRing(points) ? points.length - 1 : points.length;
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const k = coordKeyOf(points[i]);
    const first = seen.get(k);
    if (first !== undefined && i - first > 1) return true;
    seen.set(k, i);
  }
  return false;
}

/** Key that two features share when they are duplicates under the chosen criteria (null = never). */
function duplicateKey(f: GeoFeature, params: CleaningParams): string | null {
  const useGeometry = params.duplicateCheckGeometry;
  const useAttributes = params.duplicateCheckAttributes;
  if (!useGeometry && !useAttributes) return null;
  // Features without geometry are "empty", not duplicates of each other (see remove-empty)
  if (useGeometry && !f.geometry) return null;
  const attrs = useAttributes
    ? JSON.stringify(Object.entries(f.properties ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : '';
  return `${useGeometry ? JSON.stringify(f.geometry) : ''}\u0001${attrs}`;
}

function coordKeyOf(p: Position): string {
  return `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
}

/** Drops the later copy of every repeated vertex (keeps the closing vertex of a ring). */
function dropRepeatedVertices(points: Position[], closing: boolean): Position[] {
  const wasClosed = closing && isClosedRing(points);
  const body = wasClosed ? points.slice(0, -1) : points;
  const seen = new Set<string>();
  const out: Position[] = [];
  for (const p of body) {
    const k = coordKeyOf(p);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(p);
    }
  }
  if (wasClosed) out.push([out[0][0], out[0][1]]);
  return out;
}

/**
 * Merge each sliver polygon into the neighbour it shares the longest border with, by a real
 * polygon union (the neighbour grows by the sliver's area). Slivers that only touch other slivers
 * are merged in later rounds, once their neighbour has been absorbed. A sliver that touches no
 * kept polygon is removed (there is nothing to merge it into).
 */
function mergeSliversIntoNeighbours(
  features: GeoFeature[],
  affectedSet: Set<string>,
  frame: MetricFrame
): { features: GeoFeature[]; mergedIds: string[]; removedIds: string[] } {
  const kept: GeoFeature[] = [];
  const mergedIds: string[] = [];
  const removedIds: string[] = [];
  let pending: GeoFeature[] = [];
  features.forEach((f, idx) => {
    if (affectedSet.has(getFeatureKey(f, idx))) pending.push(f);
    else kept.push(f);
  });

  const MIN_SHARED_M = 1e-3;
  const boxes = new Map<number, [number, number, number, number]>();
  const boxOf = (i: number): [number, number, number, number] | null => {
    const hit = boxes.get(i);
    if (hit) return hit;
    const parts = polygonalParts(kept[i].geometry);
    if (!parts) return null;
    const b = partsBBox(parts);
    boxes.set(i, b);
    return b;
  };

  let progress = true;
  while (pending.length > 0 && progress) {
    progress = false;
    const still: GeoFeature[] = [];
    for (const sliver of pending) {
      const sp = polygonalParts(sliver.geometry);
      if (!sp) {
        removedIds.push(String(sliver.id ?? sliver.properties?.id ?? '?'));
        continue; // not polygonal: nothing to merge
      }
      const sb = partsBBox(sp);
      let best = -1;
      let bestLen = MIN_SHARED_M;
      for (let i = 0; i < kept.length; i++) {
        const kb = boxOf(i);
        if (!kb || !bboxesTouch(sb, kb)) continue;
        try {
          const len = sharedBoundaryM(sp, polygonalParts(kept[i].geometry)!, frame);
          if (len > bestLen) {
            bestLen = len;
            best = i;
          }
        } catch {
          /* malformed neighbour: skip it */
        }
      }
      if (best < 0) {
        still.push(sliver);
        continue;
      }
      const target = kept[best];
      const merged = unionPair(polygonalParts(target.geometry)!, sp);
      const mergedFrom = String(sliver.properties?.name ?? sliver.id ?? 'sliver');
      kept[best] = {
        ...target,
        geometry: partsToGeometry(merged, target.geometry?.type === 'Polygon') ?? target.geometry,
        properties: {
          ...target.properties,
          _merged_slivers: String(target.properties?._merged_slivers ?? '')
            .split(',')
            .filter(Boolean)
            .concat(mergedFrom)
            .join(','),
        },
      };
      boxes.delete(best);
      mergedIds.push(mergedFrom);
      progress = true;
    }
    pending = still;
  }
  // Slivers left in `pending` touch nothing: they are dropped, and the caller is told which ones
  for (const lonely of pending) removedIds.push(String(lonely.id ?? lonely.properties?.id ?? lonely.properties?.name ?? '?'));
  return { features: kept, mergedIds, removedIds };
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
    const { features: simplifiedFeatures, snapped } = simplifyFeaturesDetailed(features, config, frame);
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
        ...((config.snapTolerance ?? 0) > 0 ? { snappedVertices: snapped } : {}),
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

    // Lines that run along other lines (needs the whole layer, so it is computed up front)
    const overlapIdx = new Set<number>();
    const pairDetails: string[] = [];
    let overlapPairs = 0;
    let selfOverlapCount = 0;
    if (operationId === 'detect-overlapping-lines') {
      const pairs = findOverlappingLinePairs(features, tol, frame);
      overlapPairs = pairs.length;
      for (const p of pairs) {
        overlapIdx.add(p.a);
        overlapIdx.add(p.b);
        pairDetails.push(
          t('geospatial.registros_y_m_en_comun', { featureKey: getFeatureKey(features[p.a], p.a), featureKey2: getFeatureKey(features[p.b], p.b), lengthM: p.lengthM.toFixed(1) })
        );
      }
    }

    // First occurrence of every geometry (one pass: duplicates are looked up, not searched for)
    const firstIndexBySerialized = new Map<string, number>();
    if (operationId === 'remove-duplicates') {
      features.forEach((f, i) => {
        const k = duplicateKey(f, params);
        if (k !== null && !firstIndexBySerialized.has(k)) firstIndexBySerialized.set(k, i);
      });
    }

    features.forEach((f, idx) => {
      const key = getFeatureKey(f, idx);
      const geom = f.geometry;

      switch (operationId) {
        case 'remove-empty': {
          const pts = extractPositions(geom);
          if (!geom || pts.length === 0) {
            affectedFeatureIds.push(key);
            details.push(t('geospatial.registro_geometria_nula_o_sin', { key }));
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
                t('geospatial.registro_area_residual_m', { key, value: String(f.properties?.name ?? t('geospatial.sin_nombre')), value2: area < 1 ? area.toExponential(2) : formatInteger(Math.round(area)) })
              );
            }
          }
          break;
        }
        case 'remove-duplicates': {
          const serialized = duplicateKey(f, params);
          const firstIdx = serialized === null ? undefined : firstIndexBySerialized.get(serialized);
          if (firstIdx !== undefined && firstIdx !== idx) {
            affectedFeatureIds.push(key);
            details.push(
              t('geospatial.registro_duplicado_de', { key, featureKey: getFeatureKey(features[firstIdx], firstIdx), value: params.duplicateCheckGeometry && params.duplicateCheckAttributes
                  ? t('geospatial.misma_geometria_y_atributos')
                  : params.duplicateCheckAttributes
                    ? t('geo.mismos_atributos')
                    : t('geospatial.misma_geometria') })
            );
          }
          break;
        }
        case 'detect-invalid':
        case 'repair-polygons': {
          if (geom?.type === 'Polygon' || geom?.type === 'MultiPolygon') {
            for (const ring of allRings(geom)) {
              if (ring.length < 4) {
                affectedFeatureIds.push(key);
                details.push(t('geospatial.registro_anillo_con_menos_de', { key }));
                break;
              }
              if (!isClosedRing(ring)) {
                affectedFeatureIds.push(key);
                details.push(t('geospatial.registro_anillo_sin_cierre_topologic', { key }));
                break;
              }
              if (operationId === 'detect-invalid' && ring.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) {
                affectedFeatureIds.push(key);
                details.push(t('geospatial.registro_coordenadas_no_numericas_na', { key }));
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
            details.push(t('geospatial.registro_vertices_consecutivos_dentr', { key }));
          }
          break;
        }
        case 'normalize-geometries': {
          if (geom && (geom.type === 'MultiPoint' || geom.type === 'MultiLineString' || geom.type === 'MultiPolygon' || geom.type === 'GeometryCollection')) {
            affectedFeatureIds.push(key);
            details.push(t('geospatial.registro_tipo_candidato_a_normalizac', { key, type: geom.type }));
          }
          break;
        }
        case 'fix-self-intersections': {
          const lines: Position[][] =
            geom?.type === 'LineString'
              ? [geom.coordinates as Position[]]
              : geom?.type === 'Polygon' || geom?.type === 'MultiPolygon'
                ? allRings(geom)
                : [];
          // Heuristic: a vertex repeated at a non-adjacent position means the path touches or
          // crosses itself there. The closing vertex of a ring (or closed line) is not a repetition.
          if (lines.some((l) => hasRepeatedVertex(l, true))) {
            affectedFeatureIds.push(key);
            details.push(t('geospatial.registro_posible_auto_interseccion_v', { key }));
          }
          break;
        }
        case 'detect-overlapping-lines': {
          // A line that doubles back over itself. Each part of a MultiLineString is checked on its
          // own (flattening them would join the end of one part with the start of the next).
          let selfOverlap = false;
          const parts: Position[][] =
            geom?.type === 'LineString'
              ? [geom.coordinates as Position[]]
              : geom?.type === 'MultiLineString'
                ? (geom.coordinates as Position[][])
                : [];
          for (const pts of parts) {
            for (let i = 2; i < pts.length && !selfOverlap; i++) {
              if (perpendicularDistance(pts[i], pts[i - 2], pts[i - 1], frame) < tol) selfOverlap = true;
            }
            if (selfOverlap) break;
          }
          if (selfOverlap || overlapIdx.has(idx)) {
            affectedFeatureIds.push(key);
            if (selfOverlap) {
              selfOverlapCount++;
              details.push(t('geospatial.registro_tramo_que_retrocede_sobre', { key }));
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
                details.push(t('geospatial.registro_extremo_conectado_a_otro', { key }));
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
      'remove-slivers': t('geospatial.fragmentos_pequenos_slivers_detectad', { affectedFeatureIdsCount: affectedFeatureIds.length }),
      'fix-self-intersections': t('geospatial.auto_intersecciones_vertices_repetid', { affectedFeatureIdsCount: affectedFeatureIds.length }),
      'detect-invalid': t('geospatial.geometrias_invalidas_identificadas', { affectedFeatureIdsCount: affectedFeatureIds.length }),
      'repair-polygons': t('geospatial.poligonos_reparables_cierre_orientac', { affectedFeatureIdsCount: affectedFeatureIds.length }),
      'remove-empty': t('geospatial.geometrias_vacias_detectadas', { affectedFeatureIdsCount: affectedFeatureIds.length }),
      'remove-duplicates': t('geo.duplicados_encontrados', { count: affectedFeatureIds.length }),
      'detect-overlapping-lines': t('geospatial.linea_s_con_tramos_superpuestos', { affectedFeatureIdsCount: affectedFeatureIds.length, overlapPairs, value: selfOverlapCount > 0 ? t('geospatial.con_tramos_que_retroceden_sobre', { selfOverlapCount }) : '' }),
      'merge-segments': t('geospatial.segmentos_candidatos_para_union_topo', { affectedFeatureIdsCount: affectedFeatureIds.length }),
      'remove-redundant-vertices': t('geospatial.geometrias_con_vertices_redundantes', { affectedFeatureIdsCount: affectedFeatureIds.length }),
      'normalize-geometries': t('geospatial.geometrias_multipart_candidatas_a_no', { affectedFeatureIdsCount: affectedFeatureIds.length }),
    };

    // Pair lines first (they are the most useful), then per-record details
    const allDetails = [...pairDetails, ...details];
    if (operationId === 'remove-slivers' && affectedFeatureIds.length > 0) {
      allDetails.unshift(
        t('geospatial.cada_sliver_se_une_al')
      );
    }
    return {
      operationId,
      affectedCount: affectedFeatureIds.length,
      affectedFeatureIds,
      summary: summaryMap[operationId],
      details: allDetails.slice(0, 12),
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

    // Slivers: merged (polygon union) into the neighbour with the longest shared border
    if (operationId === 'remove-slivers') {
      return mergeSliversIntoNeighbours(features, affectedSet, frame).features;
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

    // Fix self-intersections (heuristic): drop the repeated copy of a vertex, ring by ring
    // (holes and the other parts of a MultiPolygon are kept).
    if (operationId === 'fix-self-intersections') {
      const fixRing = (ring: Position[]): Position[] => {
        const out = dropRepeatedVertices(ring, true);
        return out.length >= 4 ? out : ring; // never turn a ring into a degenerate one
      };
      return features.map((f, idx) => {
        if (!affectedSet.has(getFeatureKey(f, idx)) || !f.geometry) return f;
        const g = f.geometry;
        if (g.type === 'LineString') {
          const out = dropRepeatedVertices(g.coordinates as Position[], true);
          return out.length >= 2 ? { ...f, geometry: { ...g, coordinates: out } } : f;
        }
        if (g.type === 'Polygon') {
          return { ...f, geometry: { ...g, coordinates: (g.coordinates as Position[][]).map(fixRing) } };
        }
        if (g.type === 'MultiPolygon') {
          return {
            ...f,
            geometry: { ...g, coordinates: (g.coordinates as Position[][][]).map((poly) => poly.map(fixRing)) },
          };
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

  applyCleaningDetailed(
    features: GeoFeature[],
    operationId: CleaningOperationId,
    params: CleaningParams,
    crs = 'EPSG:4326'
  ): CleaningReport {
    if (operationId !== 'remove-slivers') {
      return { features: this.applyCleaning(features, operationId, params, crs), notes: [], warnings: [] };
    }
    const preview = this.previewCleaning(features, operationId, params, crs);
    const frame = getMetricFrame(features, crs);
    const { features: out, mergedIds, removedIds } = mergeSliversIntoNeighbours(
      features,
      new Set(preview.affectedFeatureIds),
      frame
    );
    const notes: string[] = [];
    const warnings: string[] = [];
    if (mergedIds.length > 0) notes.push(t('geospatial.sliver_s_fusionado_s_con', { mergedIdsCount: mergedIds.length }));
    if (removedIds.length > 0) {
      const shown = removedIds.slice(0, 10).map((id) => `#${id}`).join(', ');
      const more = removedIds.length > 10 ? t('common.y_mas', { value: removedIds.length - 10 }) : '';
      warnings.push(
        t('geospatial.sliver_s_eliminado_s_sin', { removedIdsCount: removedIds.length, shown, more })
      );
    }
    return { features: out, notes, warnings };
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
    if (bytes < 1024) return `${formatInteger(bytes)} B`;
    if (bytes < 1024 * 1024) return `${formatNumber(bytes / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} KB`;
    return `${formatNumber(bytes / (1024 * 1024), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MB`;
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
