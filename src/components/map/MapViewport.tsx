import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Hand,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minus,
  MousePointerClick,
  Pentagon,
  Plus,
  SquareDashedMousePointer,
  Upload,
  X,
} from 'lucide-react';
import { fileService } from '../../services/fileService';
import { MapLegend } from './MapLegend';
import { FeatureSpatialIndex } from '../../core/spatial/featureIndex';
import { resolveFeatureColor } from '../../core/style/classifier';
import { fromWgs84, normalizeCrs, toWgs84 } from '../../core/projections/crs';
import { geospatialService, getFeatureKey } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { BasemapStyle, GeoFeature, MapTool, Position } from '../../types/gis';
import { BASEMAPS, getBasemap } from '../../core/basemaps';
import { registerMapCapture, MapCaptureOptions } from '../../services/mapCapture';
import { VectorBasemap, vectorBasemapHandle } from './VectorBasemap';

// Web Mercator helpers (tileSize = 256)
const TILE_SIZE = 256;

function lonToX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
}

function latToY(lat: number, zoom: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    TILE_SIZE *
    Math.pow(2, zoom)
  );
}

function xToLon(x: number, zoom: number): number {
  return (x / (TILE_SIZE * Math.pow(2, zoom))) * 360 - 180;
}

function yToLat(y: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * y) / (TILE_SIZE * Math.pow(2, zoom));
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

/** Tiles covering the viewport (shared by the painter and by the image export). */
function tileRange(
  mapZoom: number,
  mapCenter: [number, number],
  size: { width: number; height: number }
) {
  const z = Math.max(1, Math.min(17, Math.round(mapZoom)));
  const scale = Math.pow(2, mapZoom - z);
  const cxWorld = lonToX(mapCenter[0], mapZoom);
  const cyWorld = latToY(mapCenter[1], mapZoom);
  const topLeftX = cxWorld - size.width / 2;
  const topLeftY = cyWorld - size.height / 2;
  const tileScreenSize = TILE_SIZE * scale;
  return {
    z,
    topLeftX,
    topLeftY,
    tileScreenSize,
    maxTile: Math.pow(2, z),
    startCol: Math.floor(topLeftX / tileScreenSize),
    endCol: Math.floor((topLeftX + size.width) / tileScreenSize),
    startRow: Math.floor(topLeftY / tileScreenSize),
    endRow: Math.floor((topLeftY + size.height) / tileScreenSize),
  };
}

/** WGS84 lon/lat -> coordinates of a layer CRS (identity for EPSG:4326). */
function fromLayerPoint(p: [number, number] | Position, crs: string): Position {
  return fromWgs84(p[0], p[1], crs);
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const bigint = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function MapViewport() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const tileCacheRef = useRef<Map<string, HTMLImageElement | 'error'>>(new Map());

  const theme = useStudioStore((s) => s.theme);
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const selectedFeatureIds = useStudioStore((s) => s.selectedFeatureIds);
  const inspectedFeatureKey = useStudioStore((s) => s.inspectedFeatureKey);
  const filteredFeatureIds = useStudioStore((s) => s.filteredFeatureIds);
  const activeTool = useStudioStore((s) => s.activeTool);
  const basemap = useStudioStore((s) => s.basemap);
  const showBasemap = useStudioStore((s) => s.showBasemap);
  const cursorCoords = useStudioStore((s) => s.cursorCoords);
  const mapCenter = useStudioStore((s) => s.mapCenter);
  const mapZoom = useStudioStore((s) => s.mapZoom);
  const fitBoundsTick = useStudioStore((s) => s.fitBoundsTick);
  const fitBoundsMode = useStudioStore((s) => s.fitBoundsMode);
  const zoomStepDelta = useStudioStore((s) => s.zoomStepDelta);
  const simplificationConfig = useStudioStore((s) => s.simplificationConfig);
  const cleaningPreview = useStudioStore((s) => s.cleaningPreview);
  const preferences = useStudioStore((s) => s.preferences);

  const setActiveTool = useStudioStore((s) => s.setActiveTool);
  const setBasemap = useStudioStore((s) => s.setBasemap);
  const setShowBasemap = useStudioStore((s) => s.setShowBasemap);
  const setCursorCoords = useStudioStore((s) => s.setCursorCoords);
  const setMapView = useStudioStore((s) => s.setMapView);
  const setSelectedFeatureIds = useStudioStore((s) => s.setSelectedFeatureIds);
  const toggleFeatureSelection = useStudioStore((s) => s.toggleFeatureSelection);
  const setInspectedFeatureKey = useStudioStore((s) => s.setInspectedFeatureKey);
  const clearSelection = useStudioStore((s) => s.clearSelection);
  const importLayers = useStudioStore((s) => s.importLayers);
  const addToast = useStudioStore((s) => s.addToast);

  const [size, setSize] = useState({ width: 900, height: 550 });
  const [basemapMenuOpen, setBasemapMenuOpen] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [tileRenderTick, setTileRenderTick] = useState(0);

  // Interactive gestures state
  const panDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startCenter: [number, number];
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, startCenter: mapCenter, moved: false });

  const [rectBox, setRectBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(
    null
  );
  const [polyPoints, setPolyPoints] = useState<Array<[number, number]>>([]);
  const [hoverScreenPos, setHoverScreenPos] = useState<[number, number] | null>(null);

  const activeLayer = useMemo(
    () => layers.find((l) => l.id === activeLayerId),
    [layers, activeLayerId]
  );

  const spatialIndex = useMemo(() => {
    if (!activeLayer) return null;
    return new FeatureSpatialIndex(activeLayer.features);
  }, [activeLayer]);

  // Compute simplification preview features when active
  const simplificationPreviewData = useMemo(() => {
    if (!simplificationConfig.previewActive || !activeLayer) return null;
    return geospatialService.previewSimplification(activeLayer.features, simplificationConfig, activeLayer.crs);
  }, [activeLayer, simplificationConfig]);

  // Inspected feature object
  const inspectedFeature = useMemo(() => {
    if (!inspectedFeatureKey || !activeLayer) return null;
    return (
      activeLayer.features.find((f, idx) => getFeatureKey(f, idx) === inspectedFeatureKey) ?? null
    );
  }, [inspectedFeatureKey, activeLayer]);

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setSize({ width: Math.floor(width), height: Math.floor(height) });
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Screen <-> LonLat conversions
  const lonLatToScreen = useCallback(
    (lon: number, lat: number): [number, number] => {
      const cx = lonToX(mapCenter[0], mapZoom);
      const cy = latToY(mapCenter[1], mapZoom);
      const px = lonToX(lon, mapZoom) - cx + size.width / 2;
      const py = latToY(lat, mapZoom) - cy + size.height / 2;
      return [px, py];
    },
    [mapCenter, mapZoom, size]
  );

  const screenToLonLat = useCallback(
    (sx: number, sy: number): [number, number] => {
      const cx = lonToX(mapCenter[0], mapZoom);
      const cy = latToY(mapCenter[1], mapZoom);
      const wx = cx + (sx - size.width / 2);
      const wy = cy + (sy - size.height / 2);
      return [xToLon(wx, mapZoom), yToLat(wy, mapZoom)];
    },
    [mapCenter, mapZoom, size]
  );

  // Fit bounds: all visible layers, or only the active layer
  const fitToFeatures = useCallback(
    (features: typeof layers[0]['features'], sourceCrs = 'EPSG:4326') => {
      // Projected layers: convert vertices to WGS84 before computing geographic bbox
      let bbox = geospatialService.computeBoundingBox(features);
      if (normalizeCrs(sourceCrs) !== 'EPSG:4326' && features.length > 0) {
        const converted = features.map((f) => {
          if (!f.geometry?.coordinates) return f;
          const visit = (c: unknown): unknown => {
            if (Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number') {
              return toWgs84(c as number[], sourceCrs);
            }
            if (Array.isArray(c)) return c.map(visit);
            return c;
          };
          return {
            ...f,
            geometry: f.geometry
              ? { ...f.geometry, coordinates: visit(f.geometry.coordinates) }
              : null,
          };
        });
        bbox = geospatialService.computeBoundingBox(converted);
      }
      if (!bbox) return;

      const [minLon, minLat, maxLon, maxLat] = bbox;
      // Point layers / tiny bbox: pad slightly
      const padLon = maxLon - minLon < 1e-8 ? 0.01 : 0;
      const padLat = maxLat - minLat < 1e-8 ? 0.01 : 0;
      const minLonP = minLon - padLon;
      const maxLonP = maxLon + padLon;
      const minLatP = minLat - padLat;
      const maxLatP = maxLat + padLat;
      const centerLon = (minLonP + maxLonP) / 2;
      const centerLat = (minLatP + maxLatP) / 2;

      let bestZoom = 14;
      for (let z = 17; z >= 2; z -= 0.25) {
        const dx = Math.abs(lonToX(maxLonP, z) - lonToX(minLonP, z));
        const dy = Math.abs(latToY(minLatP, z) - latToY(maxLatP, z));
        if (dx < size.width * 0.72 && dy < size.height * 0.72) {
          bestZoom = z;
          break;
        }
      }
      setMapView([centerLon, centerLat], bestZoom);
    },
    [size, setMapView]
  );

  const fitAllLayers = useCallback(() => {
    const visibleFeatures = layers.filter((l) => l.visible).flatMap((l) => l.features);
    const target = visibleFeatures.length > 0 ? visibleFeatures : layers.flatMap((l) => l.features);
    fitToFeatures(target);
  }, [layers, fitToFeatures]);

  const fitActiveLayer = useCallback(() => {
    const layer = layers.find((l) => l.id === activeLayerId);
    if (layer && layer.features.length > 0) {
      fitToFeatures(layer.features, layer.crs);
    } else {
      fitAllLayers();
    }
  }, [layers, activeLayerId, fitToFeatures, fitAllLayers]);

  useEffect(() => {
    if (fitBoundsTick > 0) {
      if (fitBoundsMode === 'active') fitActiveLayer();
      else fitAllLayers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitBoundsTick]);

  useEffect(() => {
    if (zoomStepDelta.tick > 0) {
      const nextZoom = Math.max(2, Math.min(18, mapZoom + zoomStepDelta.delta));
      setMapView(mapCenter, nextZoom);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomStepDelta.tick]);

  // Graphic scale bar computation
  const scaleBar = useMemo(() => {
    const metersPerPixel =
      (156543.03392 * Math.cos((mapCenter[1] * Math.PI) / 180)) / Math.pow(2, mapZoom);
    const targetMeters = metersPerPixel * 110;
    const niceSteps = [10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 500000];
    let chosen = niceSteps[0];
    for (const s of niceSteps) {
      if (s <= targetMeters * 1.3) chosen = s;
    }
    const widthPx = Math.max(36, Math.min(160, chosen / metersPerPixel));
    const label = chosen >= 1000 ? `${chosen / 1000} km` : `${chosen} m`;
    return { widthPx, label };
  }, [mapCenter, mapZoom]);

  // --- Image export: the wizard asks the map to render its current view -----------------------
  const captureImplRef = useRef<(o: MapCaptureOptions) => Promise<Blob>>(async () => {
    throw new Error('Mapa no disponible');
  });

  captureImplRef.current = async (opts) => {
    const canvas = canvasRef.current;
    if (!canvas) throw new Error('El mapa no está disponible.');
    const bm = getBasemap(basemap);
    const useBasemap = showBasemap && bm.id !== 'none';
    const nextFrame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
    const sleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

    // Let any pending view change (e.g. "fit to layer") reach the canvas
    await nextFrame();
    await nextFrame();

    // Wait for the raster tiles of the current view (up to 8 s) so the image has no holes
    if (useBasemap && bm.kind === 'raster') {
      const { z, startCol, endCol, startRow, endRow, maxTile } = tileRange(mapZoom, mapCenter, size);
      const pending = () => {
        for (let col = startCol; col <= endCol; col++) {
          for (let row = startRow; row <= endRow; row++) {
            if (row < 0 || row >= maxTile) continue;
            const key = `${bm.id}/${z}/${((col % maxTile) + maxTile) % maxTile}/${row}`;
            const c = tileCacheRef.current.get(key);
            if (!c || (c !== 'error' && !c.complete)) return true;
          }
        }
        return false;
      };
      const t0 = Date.now();
      while (pending() && Date.now() - t0 < 8000) await sleep(100);
      await nextFrame();
      await nextFrame();
    }

    const W = canvas.width;
    const H = canvas.height;
    const dpr = W / size.width;
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const ctx = out.getContext('2d');
    if (!ctx) throw new Error('No se pudo crear el lienzo de exportación.');

    ctx.fillStyle = (useBasemap ? bm.background : undefined) ?? (theme === 'dark' ? '#101216' : '#f4f4f5');
    ctx.fillRect(0, 0, W, H);

    if (useBasemap && bm.kind === 'vector') {
      const map = vectorBasemapHandle.map;
      if (!map) throw new Error('El mapa vectorial aún no se ha cargado.');
      await new Promise<void>((res) => {
        const timer = setTimeout(res, 8000);
        const done = () => {
          clearTimeout(timer);
          res();
        };
        if (map.loaded() && map.areTilesLoaded()) done();
        else map.once('idle', done);
        map.triggerRepaint();
      });
      ctx.drawImage(map.getCanvas(), 0, 0, W, H);
    }

    ctx.drawImage(canvas, 0, 0);

    if (opts.decorations) {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.font = '11px "Inter", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      // Scale bar (bottom-left)
      const barW = scaleBar.widthPx;
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.fillRect(10, size.height - 34, barW + 24 + ctx.measureText(scaleBar.label).width, 24);
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(18, size.height - 17);
      ctx.lineTo(18, size.height - 14);
      ctx.lineTo(18 + barW, size.height - 14);
      ctx.lineTo(18 + barW, size.height - 17);
      ctx.stroke();
      ctx.fillStyle = '#18181b';
      ctx.fillText(scaleBar.label, 18 + barW + 6, size.height - 22);
      // Attribution (bottom-right)
      if (useBasemap && bm.attribution) {
        ctx.font = '10px "Inter", system-ui, sans-serif';
        const w = ctx.measureText(bm.attribution).width + 12;
        ctx.fillStyle = 'rgba(255,255,255,0.88)';
        ctx.fillRect(size.width - w - 6, size.height - 22, w, 16);
        ctx.fillStyle = '#3f3f46';
        ctx.fillText(bm.attribution, size.width - w, size.height - 14);
      }
      ctx.restore();
    }

    const mime = opts.format === 'png' ? 'image/png' : 'image/jpeg';
    try {
      return await new Promise<Blob>((resolve, reject) => {
        out.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('No se pudo codificar la imagen.'))),
          mime,
          opts.quality
        );
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'SecurityError') {
        throw new Error(
          'El navegador bloqueó la exportación: el proveedor de teselas no permite copiar su imagen (CORS). Prueba con otro mapa base.'
        );
      }
      throw err;
    }
  };

  useEffect(() => registerMapCapture((o) => captureImplRef.current(o)), []);

  // Draw Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Background
    const bm = getBasemap(basemap);
    const isLight = bm.id === 'none' ? theme === 'light' : bm.light;
    const useBasemap = showBasemap && bm.id !== 'none';

    if (useBasemap && bm.kind === 'vector') {
      // The MapLibre map lives under this canvas: leave it transparent
      ctx.clearRect(0, 0, size.width, size.height);
    } else {
      ctx.fillStyle = useBasemap
        ? (bm.background ?? '#11141b')
        : theme === 'dark'
          ? '#101216'
          : '#f4f4f5';
      ctx.fillRect(0, 0, size.width, size.height);
    }

    // 2. Raster tile layer (OpenStreetMap, Geoapify...)
    if (useBasemap && bm.kind === 'raster' && bm.tileUrl) {
      const range = tileRange(mapZoom, mapCenter, size);
      const { z, startCol, endCol, startRow, endRow, maxTile, tileScreenSize, topLeftX, topLeftY } = range;

      for (let col = startCol; col <= endCol; col++) {
        for (let row = startRow; row <= endRow; row++) {
          if (row < 0 || row >= maxTile) continue;
          const normCol = ((col % maxTile) + maxTile) % maxTile;
          const key = `${bm.id}/${z}/${normCol}/${row}`;
          const cached = tileCacheRef.current.get(key);
          const dx = col * tileScreenSize - topLeftX;
          const dy = row * tileScreenSize - topLeftY;

          if (cached && cached !== 'error' && cached.complete) {
            ctx.globalAlpha = bm.tileAlpha ?? 1;
            ctx.drawImage(cached, dx, dy, tileScreenSize + 0.5, tileScreenSize + 0.5);
            ctx.globalAlpha = 1;
          } else if (!cached) {
            const img = new Image();
            img.crossOrigin = 'anonymous'; // required to export the map as an image
            img.onload = () => {
              tileCacheRef.current.set(key, img);
              setTileRenderTick((t) => t + 1);
            };
            img.onerror = () => {
              tileCacheRef.current.set(key, 'error');
              setTileRenderTick((t) => t + 1);
            };
            img.src = bm.tileUrl(z, normCol, row);
            tileCacheRef.current.set(key, img);
          }
        }
      }
    }

    // 3. Vector Graticule / Coordinate Grid (when basemap visible and not none)
    if (useBasemap && bm.kind !== 'vector') {
      const [minLon, maxLat] = screenToLonLat(0, 0);
      const [maxLon, minLat] = screenToLonLat(size.width, size.height);
      const span = Math.max(0.001, maxLon - minLon);
      const rawStep = span / 6;
      const steps = [0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10];
      const step = steps.find((s) => s >= rawStep) ?? 10;

      ctx.lineWidth = 1;
      ctx.strokeStyle =
        basemap === 'topo-grid'
          ? 'rgba(20, 184, 166, 0.16)'
          : isLight
            ? 'rgba(15, 23, 42, 0.08)'
            : 'rgba(255, 255, 255, 0.055)';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillStyle = isLight ? 'rgba(71, 85, 105, 0.7)' : 'rgba(148, 163, 184, 0.45)';

      const startLon = Math.floor(minLon / step) * step;
      for (let lon = startLon; lon <= maxLon; lon += step) {
        const [sx] = lonLatToScreen(lon, mapCenter[1]);
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, size.height);
        ctx.stroke();
        ctx.fillText(`${lon.toFixed(step < 0.1 ? 2 : 1)}°`, sx + 4, 14);
      }

      const startLat = Math.floor(minLat / step) * step;
      for (let lat = startLat; lat <= maxLat; lat += step) {
        const [, sy] = lonLatToScreen(mapCenter[0], lat);
        ctx.beginPath();
        ctx.moveTo(0, sy);
        ctx.lineTo(size.width, sy);
        ctx.stroke();
        ctx.fillText(`${lat.toFixed(step < 0.1 ? 2 : 1)}°`, 6, sy - 4);
      }
    }

    // Helper to draw a GeoFeature (coordinates may be in layer CRS)
    const drawFeature = (
      feature: GeoFeature,
      strokeColor: string,
      fillColor: string,
      lineWidth: number,
      dashed = false,
      drawVertices = false,
      pointRadius = 5,
      sourceCrs = 'EPSG:4326'
    ) => {
      const geom = feature.geometry;
      if (!geom) return;
      const crs = normalizeCrs(sourceCrs || 'EPSG:4326');
      const toLonLat = (pt: Position): [number, number] => {
        if (crs === 'EPSG:4326') return [pt[0], pt[1]];
        return toWgs84(pt, crs);
      };

      ctx.save();
      if (dashed) ctx.setLineDash([5, 4]);
      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = fillColor;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      const drawRingPath = (ring: Position[]) => {
        ring.forEach((pt, i) => {
          const [lon, lat] = toLonLat(pt);
          const [sx, sy] = lonLatToScreen(lon, lat);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
      };

      const drawVerticesDots = (pts: Position[]) => {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.5;
        for (const pt of pts) {
          const [lon, lat] = toLonLat(pt);
          const [sx, sy] = lonLatToScreen(lon, lat);
          ctx.beginPath();
          ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      };

      switch (geom.type) {
        case 'Point': {
          const [lon, lat] = toLonLat(geom.coordinates as Position);
          const [sx, sy] = lonLatToScreen(lon, lat);
          ctx.beginPath();
          ctx.arc(sx, sy, pointRadius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          break;
        }
        case 'MultiPoint': {
          for (const [lon, lat] of geom.coordinates as Position[]) {
            const [sx, sy] = lonLatToScreen(lon, lat);
            ctx.beginPath();
            ctx.arc(sx, sy, pointRadius, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          break;
        }
        case 'LineString': {
          const pts = geom.coordinates as Position[];
          ctx.beginPath();
          drawRingPath(pts);
          ctx.stroke();
          if (drawVertices) drawVerticesDots(pts);
          break;
        }
        case 'MultiLineString': {
          for (const line of geom.coordinates as Position[][]) {
            ctx.beginPath();
            drawRingPath(line);
            ctx.stroke();
            if (drawVertices) drawVerticesDots(line);
          }
          break;
        }
        case 'Polygon': {
          const rings = geom.coordinates as Position[][];
          ctx.beginPath();
          rings.forEach((ring) => {
            drawRingPath(ring);
            ctx.closePath();
          });
          ctx.fill('evenodd');
          ctx.stroke();
          if (drawVertices && rings[0]) drawVerticesDots(rings[0]);
          break;
        }
        case 'MultiPolygon': {
          for (const poly of geom.coordinates as Position[][][]) {
            ctx.beginPath();
            poly.forEach((ring) => {
              drawRingPath(ring);
              ctx.closePath();
            });
            ctx.fill('evenodd');
            ctx.stroke();
          }
          break;
        }
      }
      ctx.restore();
    };

    // 4. Render layers in reverse order so top layer in explorer renders on top
    const selectedSet = new Set(selectedFeatureIds);
    const filteredSet = filteredFeatureIds ? new Set(filteredFeatureIds) : null;
    const cleaningSet = cleaningPreview ? new Set(cleaningPreview.affectedFeatureIds) : null;

    const ordered = [...layers].reverse();
    for (const layer of ordered) {
      if (!layer.visible) continue;
      const isLayerActive = layer.id === activeLayerId;

      layer.features.forEach((feature, idx) => {
        const fKey = getFeatureKey(feature, idx);
        const isSelected = isLayerActive && selectedSet.has(fKey);
        const isDimmedByFilter = isLayerActive && filteredSet !== null && !filteredSet.has(fKey);
        const isCleaningHit = isLayerActive && cleaningSet !== null && cleaningSet.has(fKey);

        const baseAlpha = isDimmedByFilter ? 0.14 : layer.opacity;

        // If simplification preview is active on active layer, draw original dashed
        if (isLayerActive && simplificationConfig.previewActive) {
          drawFeature(
            feature,
            'rgba(245, 158, 11, 0.55)',
            'rgba(245, 158, 11, 0.08)',
            1.5,
            true,
            false,
            4,
            layer.crs
          );
          return;
        }

        const themed = resolveFeatureColor(feature, layer.style, layer.color);
        drawFeature(
          feature,
          isCleaningHit
            ? '#f43f5e'
            : isSelected
              ? '#38bdf8'
              : hexToRgba(themed, Math.min(1, baseAlpha + 0.25)),
          isCleaningHit
            ? 'rgba(244, 63, 94, 0.35)'
            : isSelected
              ? 'rgba(56, 189, 248, 0.42)'
              : hexToRgba(themed, baseAlpha * 0.45),
          isSelected || isCleaningHit ? 2.8 : 1.6,
          false,
          isSelected && preferences.showVertexHandles,
          isSelected ? 7 : 5.5,
          layer.crs
        );
      });
    }

    // 5. Draw simplification preview overlay
    if (simplificationPreviewData && activeLayer?.visible) {
      simplificationPreviewData.simplifiedFeatures.forEach((feature) => {
        drawFeature(
          feature,
          '#14b8a6',
          'rgba(20, 184, 166, 0.28)',
          2.2,
          false,
          true,
          5
        );
      });
    }

    // 6. Draw active Rectangle selection box
    if (rectBox) {
      const rx = Math.min(rectBox.x1, rectBox.x2);
      const ry = Math.min(rectBox.y1, rectBox.y2);
      const rw = Math.abs(rectBox.x2 - rectBox.x1);
      const rh = Math.abs(rectBox.y2 - rectBox.y1);
      ctx.save();
      ctx.fillStyle = 'rgba(0, 122, 255, 0.14)';
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    // 7. Draw active Polygon lasso selection
    if (polyPoints.length > 0) {
      ctx.save();
      ctx.beginPath();
      polyPoints.forEach(([px, py], i) => {
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      if (hoverScreenPos) {
        ctx.lineTo(hoverScreenPos[0], hoverScreenPos[1]);
      }
      ctx.fillStyle = 'rgba(20, 184, 166, 0.14)';
      ctx.strokeStyle = '#14b8a6';
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();

      for (const [px, py] of polyPoints) {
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
  }, [
    size,
    theme,
    basemap,
    showBasemap,
    mapCenter,
    mapZoom,
    layers,
    activeLayerId,
    activeLayer,
    selectedFeatureIds,
    filteredFeatureIds,
    simplificationConfig.previewActive,
    simplificationPreviewData,
    cleaningPreview,
    rectBox,
    polyPoints,
    hoverScreenPos,
    preferences.showVertexHandles,
    lonLatToScreen,
    screenToLonLat,
    tileRenderTick,
  ]);

  // Mouse handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.button === 1 || activeTool === 'pan' || activeTool === 'identify') {
      panDragRef.current = {
        active: true,
        startX: sx,
        startY: sy,
        startCenter: mapCenter,
        moved: false,
      };
    }

    if (activeTool === 'rectangle' && e.button === 0) {
      setRectBox({ x1: sx, y1: sy, x2: sx, y2: sy });
    }

    if (activeTool === 'polygon' && e.button === 0) {
      if (polyPoints.length >= 3) {
        const [fx, fy] = polyPoints[0];
        if (Math.hypot(sx - fx, sy - fy) < 12) {
          finishPolygonSelection(polyPoints);
          return;
        }
      }
      setPolyPoints((prev) => [...prev, [sx, sy]]);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const [lon, lat] = screenToLonLat(sx, sy);
    setCursorCoords([lon, lat]);
    setHoverScreenPos([sx, sy]);

    if (panDragRef.current.active) {
      const dx = sx - panDragRef.current.startX;
      const dy = sy - panDragRef.current.startY;
      if (Math.hypot(dx, dy) > 3) {
        panDragRef.current.moved = true;
      }
      if (activeTool === 'pan' || panDragRef.current.moved) {
        const startWx = lonToX(panDragRef.current.startCenter[0], mapZoom);
        const startWy = latToY(panDragRef.current.startCenter[1], mapZoom);
        const nextLon = xToLon(startWx - dx, mapZoom);
        const nextLat = yToLat(startWy - dy, mapZoom);
        setMapView([nextLon, nextLat], mapZoom);
      }
    }

    if (rectBox) {
      setRectBox((prev) => (prev ? { ...prev, x2: sx, y2: sy } : null));
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const wasMoved = panDragRef.current.moved;
    panDragRef.current.active = false;

    if (activeTool === 'identify' && !wasMoved && e.button === 0) {
      if (!activeLayer || !activeLayer.visible) return;
      // Screen -> WGS84 -> layer CRS: hit-testing runs in the layer's own coordinates
      const layerCrs = activeLayer.crs;
      const [lon, lat] = fromLayerPoint(screenToLonLat(sx, sy), layerCrs);
      const [lonTol, latTol] = fromLayerPoint(screenToLonLat(sx + 8, sy), layerCrs);
      const tolDeg = Math.hypot(lonTol - lon, latTol - lat) || 1e-6; // 8 px, in layer units

      // Spatial index narrows candidates; precise hit-test only on those
      let hitKey: string | null = null;
      const candidates = spatialIndex
        ? spatialIndex.searchPoint(lon, lat, tolDeg * 2)
        : activeLayer.features.map((_, i) => ({ id: getFeatureKey(activeLayer.features[i], i), index: i }));
      // Topmost first
      const ordered = [...candidates].sort((a, b) => b.index - a.index);
      for (const c of ordered) {
        const f = activeLayer.features[c.index];
        if (f && geospatialService.hitTestPoint(f, lon, lat, tolDeg)) {
          hitKey = c.id;
          break;
        }
      }

      if (hitKey) {
        toggleFeatureSelection(hitKey, e.shiftKey || e.ctrlKey || e.metaKey);
        setInspectedFeatureKey(hitKey);
      } else if (!e.shiftKey) {
        clearSelection();
      }
    }

    if (rectBox && activeTool === 'rectangle') {
      const minX = Math.min(rectBox.x1, rectBox.x2);
      const maxX = Math.max(rectBox.x1, rectBox.x2);
      const minY = Math.min(rectBox.y1, rectBox.y2);
      const maxY = Math.max(rectBox.y1, rectBox.y2);

      if (Math.abs(maxX - minX) > 4 && Math.abs(maxY - minY) > 4 && activeLayer) {
        // The screen rectangle becomes a quadrilateral in the layer CRS (it is no longer
        // axis-aligned in UTM/LAEA), so it is tested as a polygon.
        const ring: Position[] = [
          [minX, minY],
          [maxX, minY],
          [maxX, maxY],
          [minX, maxY],
        ].map(([px, py]) => fromLayerPoint(screenToLonLat(px, py), activeLayer.crs));
        const xs = ring.map((p) => p[0]);
        const ys = ring.map((p) => p[1]);
        const bbox: [number, number, number, number] = [
          Math.min(...xs),
          Math.min(...ys),
          Math.max(...xs),
          Math.max(...ys),
        ];
        const candidates = spatialIndex
          ? spatialIndex.search(bbox)
          : activeLayer.features.map((_, i) => ({ id: getFeatureKey(activeLayer.features[i], i), index: i }));
        const matched = candidates
          .filter((c) => {
            const f = activeLayer.features[c.index];
            return f && geospatialService.intersectsPolygon(f, ring);
          })
          .map((c) => c.id);
        setSelectedFeatureIds(matched);
      }
      setRectBox(null);
    }
  };

  const finishPolygonSelection = (pts: Array<[number, number]>) => {
    if (pts.length >= 3 && activeLayer) {
      const ring: Position[] = pts.map(([px, py]) => fromLayerPoint(screenToLonLat(px, py), activeLayer.crs));
      const matched = activeLayer.features
        .map((f, i) => ({ f, key: getFeatureKey(f, i) }))
        .filter(({ f }) => geospatialService.intersectsPolygon(f, ring))
        .map(({ key }) => key);
      setSelectedFeatureIds(matched);
    }
    setPolyPoints([]);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.55 : -0.55;
    const nextZoom = Math.max(2, Math.min(18, mapZoom + delta));
    setMapView(mapCenter, nextZoom);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    if (e.dataTransfer.files?.length) {
      try {
        const imported = await fileService.parseImportFiles(e.dataTransfer.files, layers.length);
        importLayers(imported);
      } catch (err) {
        addToast({
          type: 'error',
          title: 'Error al importar archivo',
          message: err instanceof Error ? err.message : 'GeoJSON inválido.',
        });
      }
    }
  };

  const toolButtons: Array<{ id: MapTool; label: string; icon: React.ReactNode }> = [
    { id: 'pan', label: 'Desplazar (H)', icon: <Hand className="w-4 h-4" /> },
    { id: 'identify', label: 'Identificar / Clic (V)', icon: <MousePointerClick className="w-4 h-4" /> },
    {
      id: 'rectangle',
      label: 'Selección por rectángulo (R)',
      icon: <SquareDashedMousePointer className="w-4 h-4" />,
    },
    { id: 'polygon', label: 'Selección por polígono (P)', icon: <Pentagon className="w-4 h-4" /> },
  ];

  const basemapOptions = BASEMAPS;
  const activeBasemap = getBasemap(basemap);

  return (
    <div
      ref={containerRef}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={handleDrop}
      className="relative flex-1 w-full h-full overflow-hidden bg-zinc-100 dark:bg-[#101216] select-none"
    >
      {showBasemap && activeBasemap.kind === 'vector' && activeBasemap.styleUrl && (
        <VectorBasemap
          key={activeBasemap.id}
          styleUrl={activeBasemap.styleUrl}
          center={mapCenter}
          zoom={mapZoom}
          onError={(m) => addToast({ type: 'warning', title: 'Mapa base', message: m })}
        />
      )}
      <MapLegend />
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onDoubleClick={() => {
          if (activeTool === 'polygon' && polyPoints.length >= 3) {
            finishPolygonSelection(polyPoints);
          }
        }}
        onWheel={handleWheel}
        className={`block w-full h-full ${
          activeTool === 'pan'
            ? 'cursor-grab active:cursor-grabbing'
            : activeTool === 'rectangle' || activeTool === 'polygon'
              ? 'cursor-crosshair'
              : 'cursor-default'
        }`}
      />

      {/* Left Floating Map Toolbar */}
      <div className="absolute top-3 left-3 flex flex-col gap-1.5 z-10">
        <div className="flex flex-col p-1 rounded-lg border border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-[#171a21]/95 backdrop-blur-sm shadow-md">
          {toolButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => {
                setActiveTool(btn.id);
                setPolyPoints([]);
                setRectBox(null);
              }}
              title={btn.label}
              className={`p-2 rounded-md transition-colors ${
                activeTool === btn.id
                  ? 'bg-[#007AFF] text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.08]'
              }`}
            >
              {btn.icon}
            </button>
          ))}
        </div>

        <div className="flex flex-col p-1 rounded-lg border border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-[#171a21]/95 backdrop-blur-sm shadow-md">
          <button
            type="button"
            onClick={() => setMapView(mapCenter, Math.min(18, mapZoom + 0.8))}
            title="Acercar zoom"
            className="p-2 rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.08] transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setMapView(mapCenter, Math.max(2, mapZoom - 0.8))}
            title="Alejar zoom"
            className="p-2 rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.08] transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={fitAllLayers}
            title="Ajustar vista a todos los elementos"
            className="p-2 rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.08] transition-colors"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>

        {selectedFeatureIds.length > 0 && (
          <button
            type="button"
            onClick={clearSelection}
            title="Limpiar selección actual"
            className="flex items-center justify-center p-2 rounded-lg border border-sky-500/40 bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 shadow-md transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Top-Right Basemap Switcher */}
      <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
        <button
          type="button"
          onClick={() => setShowBasemap(!showBasemap)}
          title={showBasemap ? 'Ocultar mapa base' : 'Mostrar mapa base'}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-[#171a21]/95 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-[#1d212a] shadow-md transition-colors whitespace-nowrap"
        >
          {showBasemap ? <Eye className="w-3.5 h-3.5 text-teal-400" /> : <EyeOff className="w-3.5 h-3.5 text-zinc-400" />}
          <span className="hidden sm:inline">{showBasemap ? 'Mapa base' : 'Base oculta'}</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setBasemapMenuOpen((v) => !v)}
            title="Seleccionar estilo de mapa base"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-[#171a21]/95 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-[#1d212a] shadow-md transition-colors whitespace-nowrap"
          >
            <MapIcon className="w-3.5 h-3.5 text-sky-500" />
            <span className="hidden sm:inline">
              {basemapOptions.find((b) => b.id === basemap)?.label ?? 'Mapa base'}
            </span>
          </button>

          {basemapMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-64 py-1 rounded-lg border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#1c2029] shadow-xl text-xs z-30">
              {basemapOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={!!opt.unavailableReason}
                  title={opt.unavailableReason}
                  onClick={() => {
                    setBasemap(opt.id);
                    if (opt.id !== 'none' && !showBasemap) setShowBasemap(true);
                    setBasemapMenuOpen(false);
                  }}
                  className={`w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-40 disabled:cursor-not-allowed ${
                    basemap === opt.id
                      ? 'text-sky-600 dark:text-sky-400 font-medium'
                      : 'text-zinc-700 dark:text-zinc-200'
                  }`}
                >
                  <span>{opt.label}</span>
                  {basemap === opt.id && <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Polygon drawing hint */}
      {activeTool === 'polygon' && polyPoints.length > 0 && (
        <div className="absolute top-3 left-16 px-3 py-1.5 rounded-lg border border-teal-500/40 bg-[#171a21]/95 text-xs text-teal-300 shadow-md flex items-center gap-2 z-10">
          <span>Haz doble clic o pulsa el primer vértice para cerrar el polígono ({polyPoints.length} vértices).</span>
          <button
            type="button"
            onClick={() => setPolyPoints([])}
            className="text-zinc-400 hover:text-white"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Simplification active indicator banner */}
      {simplificationConfig.previewActive && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg border border-teal-500/40 bg-white/95 dark:bg-[#171a21]/95 text-xs text-zinc-800 dark:text-zinc-100 shadow-lg flex items-center gap-3 z-10 whitespace-nowrap">
          <span className="text-teal-500 font-medium">Vista previa de simplificación activa</span>
          <span className="text-zinc-400">·</span>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Naranja: original / Turquesa: simplificado
          </span>
        </div>
      )}

      {/* Floating Feature Identification Popup */}
      {inspectedFeature && (
        <div className="absolute bottom-11 left-3 w-72 max-h-64 flex flex-col rounded-lg border border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-[#171a21]/95 backdrop-blur-sm shadow-xl z-10 overflow-hidden">
          <div className="px-3 py-2 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between">
            <div className="flex items-center gap-1.5 min-w-0">
              <Layers className="w-3.5 h-3.5 text-sky-500 shrink-0" />
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                {String(inspectedFeature.properties?.name ?? inspectedFeature.properties?.corridor ?? `Elemento #${getFeatureKey(inspectedFeature)}`)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setInspectedFeatureKey(null)}
              className="p-0.5 text-zinc-400 hover:text-zinc-800 dark:hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="p-2.5 overflow-y-auto text-[11px] space-y-1">
            <div className="flex justify-between text-zinc-500 dark:text-zinc-400 pb-1 border-b border-zinc-100 dark:border-white/[0.05]">
              <span>Geometría</span>
              <span className="font-mono text-sky-500">
                {inspectedFeature.geometry?.type ?? 'Null'} · {geospatialService.countVertices(inspectedFeature.geometry)} vért.
              </span>
            </div>
            {Object.entries(inspectedFeature.properties ?? {}).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-2 py-0.5">
                <span className="text-zinc-500 dark:text-zinc-400 truncate">{k}</span>
                <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200 truncate max-w-[140px]">
                  {v === null || v === undefined ? <em className="text-zinc-400">null</em> : String(v)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Basemap attribution is mandatory for OSM / Geoapify / OpenMapTiles */}
      {showBasemap && activeBasemap.attribution && (
        <a
          href={activeBasemap.attributionUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="absolute bottom-9 left-3 max-w-[70%] px-1.5 py-0.5 rounded bg-white/85 dark:bg-[#171a21]/85 text-[10px] text-zinc-600 dark:text-zinc-300 hover:underline"
        >
          {activeBasemap.attribution}
        </a>
      )}

      {/* Bottom-Left: Graphic Scale Bar */}
      <div className="absolute bottom-2.5 left-3 flex items-center gap-2 px-2.5 py-1 rounded bg-white/85 dark:bg-[#171a21]/85 border border-zinc-200/80 dark:border-white/[0.08] text-[10px] font-mono tabular-nums text-zinc-700 dark:text-zinc-300 pointer-events-none">
        <div
          className="h-1.5 border-x border-b border-zinc-700 dark:border-zinc-300"
          style={{ width: `${scaleBar.widthPx}px` }}
        />
        <span>{scaleBar.label}</span>
      </div>

      {/* Bottom-Right: Cursor Coordinates & Zoom */}
      <div className="absolute bottom-2.5 right-3 flex items-center gap-2.5 px-2.5 py-1 rounded bg-white/85 dark:bg-[#171a21]/85 border border-zinc-200/80 dark:border-white/[0.08] text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-300 pointer-events-none">
        <span>
          Lon: {cursorCoords[0].toFixed(preferences.coordinatePrecision)}°
        </span>
        <span className="text-zinc-400">·</span>
        <span>
          Lat: {cursorCoords[1].toFixed(preferences.coordinatePrecision)}°
        </span>
        <span className="text-zinc-400 hidden sm:inline">·</span>
        <span className="hidden sm:inline text-sky-600 dark:text-sky-400">
          Z {mapZoom.toFixed(1)}
        </span>
        <span className="text-zinc-400 hidden md:inline">·</span>
        <span className="hidden md:inline text-zinc-500 dark:text-zinc-400">
          {activeLayer?.crs ?? 'EPSG:4326'}
        </span>
      </div>

      {/* Drag & Drop File Overlay */}
      {isDraggingFile && (
        <div className="absolute inset-0 bg-sky-500/15 backdrop-blur-xs border-2 border-dashed border-sky-400 flex flex-col items-center justify-center z-30 pointer-events-none">
          <Upload className="w-10 h-10 text-sky-400 mb-2" />
          <p className="text-sm font-semibold text-white bg-[#171a21]/90 px-4 py-2 rounded-lg">
            Suelta archivos GeoJSON o JSON para importarlos como capas
          </p>
        </div>
      )}
    </div>
  );
}
