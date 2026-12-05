import { normalizeCrs, toWgs84 } from '../../core/projections/crs';
import { resolveFeatureColor } from '../../core/style/classifier';
import type { BasemapDef } from '../../core/basemaps';
import type { GeoFeature, GeoLayer, Position } from '../../types/gis';
import { getLayerIndex } from './layerIndex';
import {
  MapView,
  Size,
  hexToRgba,
  screenToLonLat,
  tileRange,
  viewX,
  viewY,
  viewportBBoxInLayerCrs,
} from './mapMath';
import { RasterTileCache } from './rasterTiles';

type Ctx = CanvasRenderingContext2D;

export function paintBackground(
  ctx: Ctx,
  size: Size,
  bm: BasemapDef,
  useBasemap: boolean,
  theme: 'dark' | 'light'
) {
  if (useBasemap && bm.kind === 'vector') {
    // The MapLibre map lives under this canvas: leave it transparent
    ctx.clearRect(0, 0, size.width, size.height);
    return;
  }
  ctx.fillStyle = useBasemap ? (bm.background ?? '#11141b') : theme === 'dark' ? '#101216' : '#f4f4f5';
  ctx.fillRect(0, 0, size.width, size.height);
}

export function paintRasterTiles(
  ctx: Ctx,
  bm: BasemapDef,
  center: [number, number],
  zoom: number,
  size: Size,
  cache: RasterTileCache,
  onTileSettled: () => void
) {
  if (bm.kind !== 'raster' || !bm.tileUrl) return;
  const { z, startCol, endCol, startRow, endRow, maxTile, tileScreenSize, topLeftX, topLeftY } = tileRange(
    zoom,
    center,
    size
  );
  for (let col = startCol; col <= endCol; col++) {
    for (let row = startRow; row <= endRow; row++) {
      if (row < 0 || row >= maxTile) continue;
      const normCol = ((col % maxTile) + maxTile) % maxTile;
      const key = RasterTileCache.key(bm.id, z, normCol, row);
      const img = cache.getReady(key);
      if (img) {
        ctx.globalAlpha = bm.tileAlpha ?? 1;
        ctx.drawImage(
          img,
          col * tileScreenSize - topLeftX,
          row * tileScreenSize - topLeftY,
          tileScreenSize + 0.5,
          tileScreenSize + 0.5
        );
        ctx.globalAlpha = 1;
      } else if (!cache.has(key)) {
        cache.request(key, bm.tileUrl(z, normCol, row), onTileSettled);
      }
    }
  }
}

export function paintGraticule(ctx: Ctx, view: MapView, bm: BasemapDef, isLight: boolean) {
  const [minLon, maxLat] = screenToLonLat(view, 0, 0);
  const [maxLon, minLat] = screenToLonLat(view, view.width, view.height);
  const span = Math.max(0.001, maxLon - minLon);
  const rawStep = span / 6;
  const steps = [0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10];
  const step = steps.find((s) => s >= rawStep) ?? 10;

  ctx.lineWidth = 1;
  ctx.strokeStyle =
    bm.id === 'topo-grid'
      ? 'rgba(20, 184, 166, 0.16)'
      : isLight
        ? 'rgba(15, 23, 42, 0.08)'
        : 'rgba(255, 255, 255, 0.055)';
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.fillStyle = isLight ? 'rgba(71, 85, 105, 0.7)' : 'rgba(148, 163, 184, 0.45)';

  for (let lon = Math.floor(minLon / step) * step; lon <= maxLon; lon += step) {
    const sx = viewX(view, lon);
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, view.height);
    ctx.stroke();
    ctx.fillText(`${lon.toFixed(step < 0.1 ? 2 : 1)}°`, sx + 4, 14);
  }
  for (let lat = Math.floor(minLat / step) * step; lat <= maxLat; lat += step) {
    const sy = viewY(view, lat);
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(view.width, sy);
    ctx.stroke();
    ctx.fillText(`${lat.toFixed(step < 0.1 ? 2 : 1)}°`, 6, sy - 4);
  }
}

interface GeomStyle {
  stroke: string;
  fill: string;
  lineWidth: number;
  dashed: boolean;
  vertices: boolean;
  pointRadius: number;
}

/** Sub-pixel vertices are skipped: invisible at the current zoom, but a big saving on dense lines. */
const MIN_STEP_PX = 0.4;

function drawGeometry(ctx: Ctx, view: MapView, feature: GeoFeature, crs: string, st: GeomStyle) {
  const geom = feature.geometry;
  if (!geom) return;
  const c = normalizeCrs(crs || 'EPSG:4326');
  const geographic = c === 'EPSG:4326';
  const out: [number, number] = [0, 0];
  const project = (pt: Position) => {
    if (geographic) {
      out[0] = viewX(view, pt[0]);
      out[1] = viewY(view, pt[1]);
    } else {
      const [lon, lat] = toWgs84(pt, c);
      out[0] = viewX(view, lon);
      out[1] = viewY(view, lat);
    }
  };

  ctx.strokeStyle = st.stroke;
  ctx.fillStyle = st.fill;
  ctx.lineWidth = st.lineWidth;

  const tracePath = (ring: Position[]) => {
    let lx = 0;
    let ly = 0;
    const last = ring.length - 1;
    for (let i = 0; i <= last; i++) {
      project(ring[i]);
      const sx = out[0];
      const sy = out[1];
      if (i === 0) {
        ctx.moveTo(sx, sy);
      } else if (i === last || Math.abs(sx - lx) >= MIN_STEP_PX || Math.abs(sy - ly) >= MIN_STEP_PX) {
        ctx.lineTo(sx, sy);
      } else {
        continue;
      }
      lx = sx;
      ly = sy;
    }
  };

  const dots = (pts: Position[]) => {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = st.stroke;
    ctx.lineWidth = 1.5;
    for (const pt of pts) {
      project(pt);
      ctx.beginPath();
      ctx.arc(out[0], out[1], 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  };

  const point = (pt: Position) => {
    project(pt);
    ctx.beginPath();
    ctx.arc(out[0], out[1], st.pointRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };

  switch (geom.type) {
    case 'Point':
      point(geom.coordinates as Position);
      break;
    case 'MultiPoint':
      for (const pt of geom.coordinates as Position[]) point(pt);
      break;
    case 'LineString': {
      const pts = geom.coordinates as Position[];
      ctx.beginPath();
      tracePath(pts);
      ctx.stroke();
      if (st.vertices) dots(pts);
      break;
    }
    case 'MultiLineString':
      for (const line of geom.coordinates as Position[][]) {
        ctx.beginPath();
        tracePath(line);
        ctx.stroke();
        if (st.vertices) dots(line);
      }
      break;
    case 'Polygon': {
      const rings = geom.coordinates as Position[][];
      ctx.beginPath();
      for (const ring of rings) {
        tracePath(ring);
        ctx.closePath();
      }
      ctx.fill('evenodd');
      ctx.stroke();
      if (st.vertices && rings[0]) dots(rings[0]);
      break;
    }
    case 'MultiPolygon':
      for (const poly of geom.coordinates as Position[][][]) {
        ctx.beginPath();
        for (const ring of poly) {
          tracePath(ring);
          ctx.closePath();
        }
        ctx.fill('evenodd');
        ctx.stroke();
      }
      break;
  }
}

export interface LayerPaintParams {
  view: MapView;
  layers: GeoLayer[];
  activeLayerId: string | null;
  selectedIds: Set<string>;
  filteredIds: Set<string> | null;
  cleaningIds: Set<string> | null;
  simplifyPreviewActive: boolean;
  simplifiedFeatures: GeoFeature[] | null;
  showVertexHandles: boolean;
}

export function paintLayers(ctx: Ctx, p: LayerPaintParams) {
  const { view } = p;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  let dashed = false;
  const setDash = (on: boolean) => {
    if (on !== dashed) {
      ctx.setLineDash(on ? [5, 4] : []);
      dashed = on;
    }
  };
  const style: GeomStyle = { stroke: '', fill: '', lineWidth: 1, dashed: false, vertices: false, pointRadius: 5 };

  // Reverse order so the top layer of the explorer renders on top
  for (let li = p.layers.length - 1; li >= 0; li--) {
    const layer = p.layers[li];
    if (!layer.visible) continue;
    const isActive = layer.id === p.activeLayerId;

    // Only features whose bbox touches the viewport are drawn (document order preserved)
    const index = getLayerIndex(layer.features);
    const bbox = viewportBBoxInLayerCrs(view, layer.crs);
    const items = bbox ? index.search(bbox).sort((a, b) => a.index - b.index) : index.items();

    for (const item of items) {
      const feature = layer.features[item.index];
      if (!feature) continue;

      if (isActive && p.simplifyPreviewActive) {
        // Original geometry, dashed, under the simplified preview
        setDash(true);
        style.stroke = 'rgba(245, 158, 11, 0.55)';
        style.fill = 'rgba(245, 158, 11, 0.08)';
        style.lineWidth = 1.5;
        style.vertices = false;
        style.pointRadius = 4;
        drawGeometry(ctx, view, feature, layer.crs, style);
        continue;
      }
      setDash(false);

      const isSelected = isActive && p.selectedIds.has(item.id);
      const isDimmed = isActive && p.filteredIds !== null && !p.filteredIds.has(item.id);
      const isCleaningHit = isActive && p.cleaningIds !== null && p.cleaningIds.has(item.id);
      const baseAlpha = isDimmed ? 0.14 : layer.opacity;
      const themed = resolveFeatureColor(feature, layer.style, layer.color);

      style.stroke = isCleaningHit ? '#f43f5e' : isSelected ? '#38bdf8' : hexToRgba(themed, Math.min(1, baseAlpha + 0.25));
      style.fill = isCleaningHit
        ? 'rgba(244, 63, 94, 0.35)'
        : isSelected
          ? 'rgba(56, 189, 248, 0.42)'
          : hexToRgba(themed, baseAlpha * 0.45);
      style.lineWidth = isSelected || isCleaningHit ? 2.8 : 1.6;
      style.vertices = isSelected && p.showVertexHandles;
      style.pointRadius = isSelected ? 7 : 5.5;
      drawGeometry(ctx, view, feature, layer.crs, style);
    }
  }
  setDash(false);

  // Simplification preview overlay (features are in the active layer's CRS)
  if (p.simplifiedFeatures) {
    const active = p.layers.find((l) => l.id === p.activeLayerId);
    if (active?.visible) {
      style.stroke = '#14b8a6';
      style.fill = 'rgba(20, 184, 166, 0.28)';
      style.lineWidth = 2.2;
      style.vertices = true;
      style.pointRadius = 5;
      for (const f of p.simplifiedFeatures) drawGeometry(ctx, view, f, active.crs, style);
    }
  }
}

export interface OverlayState {
  rect: { x1: number; y1: number; x2: number; y2: number } | null;
  poly: Array<[number, number]>;
  hover: [number, number] | null;
}

/** Selection rubber-bands. Cheap, so it can repaint on every pointer move without touching the data canvas. */
export function paintOverlay(ctx: Ctx, size: Size, o: OverlayState) {
  ctx.clearRect(0, 0, size.width, size.height);

  if (o.rect) {
    const rx = Math.min(o.rect.x1, o.rect.x2);
    const ry = Math.min(o.rect.y1, o.rect.y2);
    const rw = Math.abs(o.rect.x2 - o.rect.x1);
    const rh = Math.abs(o.rect.y2 - o.rect.y1);
    ctx.save();
    ctx.fillStyle = 'rgba(0, 122, 255, 0.14)';
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  }

  if (o.poly.length > 0) {
    ctx.save();
    ctx.beginPath();
    o.poly.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    if (o.hover) ctx.lineTo(o.hover[0], o.hover[1]);
    ctx.fillStyle = 'rgba(20, 184, 166, 0.14)';
    ctx.strokeStyle = '#14b8a6';
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    for (const [px, py] of o.poly) {
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#14b8a6';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }
}
