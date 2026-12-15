import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { fileService } from '../../services/fileService';
import { MapLegend } from './MapLegend';
import { getBasemap } from '../../core/basemaps';
import { geospatialService, getFeatureKey } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import type { GeoFeature, Position } from '../../types/gis';
import { registerMapCapture } from '../../services/mapCapture';
import { VectorBasemap } from './VectorBasemap';
import { BasemapSwitcher } from './BasemapSwitcher';
import { CursorReadout } from './CursorReadout';
import { FeaturePopup } from './FeaturePopup';
import { MapToolbar } from './MapToolbar';
import { ScaleBarBadge } from './ScaleBarBadge';
import { getLayerIndex } from './layerIndex';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  Size,
  computeFitView,
  fromLayerPoint,
  lonToX,
  latToY,
  makeView,
  screenToLonLat,
  xToLon,
  yToLat,
} from './mapMath';
import { OverlayState, paintBackground, paintGraticule, paintLayers, paintOverlay, paintRasterTiles } from './paintMap';
import { RasterTileCache } from './rasterTiles';
import { renderMapImage } from './exportMapImage';
import { useFrameScheduler } from './useFrameScheduler';
import { useT } from '../../i18n/react';

const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

/** Sizes a canvas for the current device pixel ratio (only touches it when it changed) and resets the transform. */
function prepareCanvas(canvas: HTMLCanvasElement, size: Size): CanvasRenderingContext2D | null {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(size.width * dpr);
  const h = Math.round(size.height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/**
 * Map orchestrator. Rendering is split in two stacked canvases:
 *  - data canvas: basemap tiles, graticule and layers. Repainted (once per frame) only when the
 *    view, the data or the selection change.
 *  - overlay canvas: selection rectangle / lasso. Repainted on pointer moves without touching the
 *    data canvas, and it is the one that receives the pointer events.
 * Cursor coordinates, toolbar, basemap menu, scale bar and popup live in their own components, so
 * moving the mouse does not re-render this one.
 */
export function MapViewport() {
  const { t } = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const dataCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const tilesRef = useRef<RasterTileCache>(null as unknown as RasterTileCache);
  tilesRef.current ??= new RasterTileCache();

  const theme = useStudioStore((s) => s.theme);
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const selectedFeatureIds = useStudioStore((s) => s.selectedFeatureIds);
  const inspectedFeatureKey = useStudioStore((s) => s.inspectedFeatureKey);
  const filteredFeatureIds = useStudioStore((s) => s.filteredFeatureIds);
  const activeTool = useStudioStore((s) => s.activeTool);
  const basemap = useStudioStore((s) => s.basemap);
  const showBasemap = useStudioStore((s) => s.showBasemap);
  const mapCenter = useStudioStore((s) => s.mapCenter);
  const mapZoom = useStudioStore((s) => s.mapZoom);
  const fitBoundsTick = useStudioStore((s) => s.fitBoundsTick);
  const zoomStepDelta = useStudioStore((s) => s.zoomStepDelta);
  const simplificationConfig = useStudioStore((s) => s.simplificationConfig);
  const cleaningPreview = useStudioStore((s) => s.cleaningPreview);
  const showVertexHandles = useStudioStore((s) => s.preferences.showVertexHandles);

  const setSelectedFeatureIds = useStudioStore((s) => s.setSelectedFeatureIds);
  const toggleFeatureSelection = useStudioStore((s) => s.toggleFeatureSelection);
  const setInspectedFeatureKey = useStudioStore((s) => s.setInspectedFeatureKey);
  const clearSelection = useStudioStore((s) => s.clearSelection);
  const importLayers = useStudioStore((s) => s.importLayers);
  const addToast = useStudioStore((s) => s.addToast);

  const [size, setSize] = useState<Size>({ width: 900, height: 550 });
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [polyPoints, setPolyPoints] = useState<Array<[number, number]>>([]);

  // Gesture state that only the overlay needs lives in refs: no React re-render per pointer move
  const polyRef = useRef(polyPoints);
  polyRef.current = polyPoints;
  const rectRef = useRef<OverlayState['rect']>(null);
  const hoverRef = useRef<[number, number] | null>(null);
  const panRef = useRef({ active: false, startX: 0, startY: 0, startCenter: mapCenter, moved: false });
  const pendingRef = useRef<{ pan: [number, number] | null; cursor: [number, number] | null }>({
    pan: null,
    cursor: null,
  });

  const activeLayer = useMemo(() => layers.find((l) => l.id === activeLayerId), [layers, activeLayerId]);

  const simplificationPreviewData = useMemo(() => {
    if (!simplificationConfig.previewActive || !activeLayer) return null;
    return geospatialService.previewSimplification(activeLayer.features, simplificationConfig, activeLayer.crs);
  }, [activeLayer, simplificationConfig]);

  const inspectedFeature = useMemo(() => {
    if (!inspectedFeatureKey || !activeLayer) return null;
    return activeLayer.features.find((f, idx) => getFeatureKey(f, idx) === inspectedFeatureKey) ?? null;
  }, [inspectedFeatureKey, activeLayer]);

  const selectedSet = useMemo(() => new Set(selectedFeatureIds), [selectedFeatureIds]);
  const filteredSet = useMemo(() => (filteredFeatureIds ? new Set(filteredFeatureIds) : null), [filteredFeatureIds]);
  const cleaningSet = useMemo(() => (cleaningPreview ? new Set(cleaningPreview.affectedFeatureIds) : null), [cleaningPreview]);

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) setSize({ width: Math.floor(width), height: Math.floor(height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- Painting ---------------------------------------------------------------------------

  /**
   * Everything that is drawn on top of the basemap tiles: graticule, layers, selection. It only
   * uses the CSS-pixel view, so it works at any canvas scale: the image export calls it through
   * `paintDataRef` after setting its own transform.
   */
  const paintDataLayers = (ctx: CanvasRenderingContext2D) => {
    const bm = getBasemap(basemap);
    const isLight = bm.id === 'none' ? theme === 'light' : bm.light;
    const useBasemap = showBasemap && bm.id !== 'none';
    const view = makeView(mapCenter, mapZoom, size);
    if (useBasemap && bm.kind !== 'vector') paintGraticule(ctx, view, bm, isLight);
    paintLayers(ctx, {
      view,
      layers,
      activeLayerId,
      selectedIds: selectedSet,
      filteredIds: filteredSet,
      cleaningIds: cleaningSet,
      simplifyPreviewActive: simplificationConfig.previewActive,
      simplifiedFeatures: simplificationPreviewData && activeLayer?.visible ? simplificationPreviewData.simplifiedFeatures : null,
      showVertexHandles,
    });
  };
  const paintDataRef = useRef(paintDataLayers);
  paintDataRef.current = paintDataLayers; // always the closure of the latest render

  const dataScheduler = useFrameScheduler(() => {
    const canvas = dataCanvasRef.current;
    if (!canvas) return;
    const ctx = prepareCanvas(canvas, size);
    if (!ctx) return;

    const bm = getBasemap(basemap);
    const useBasemap = showBasemap && bm.id !== 'none';

    paintBackground(ctx, size, bm, useBasemap, theme);
    if (useBasemap) {
      paintRasterTiles(ctx, bm, mapCenter, mapZoom, size, tilesRef.current, dataScheduler.schedule);
    }
    paintDataLayers(ctx);
  });

  useEffect(() => {
    dataScheduler.schedule();
  }, [
    dataScheduler,
    size,
    theme,
    basemap,
    showBasemap,
    mapCenter,
    mapZoom,
    layers,
    activeLayerId,
    activeLayer,
    selectedSet,
    filteredSet,
    cleaningSet,
    simplificationConfig.previewActive,
    simplificationPreviewData,
    showVertexHandles,
  ]);

  const overlayScheduler = useFrameScheduler(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = prepareCanvas(canvas, sizeRef.current);
    if (!ctx) return;
    paintOverlay(ctx, sizeRef.current, {
      rect: rectRef.current,
      poly: polyRef.current,
      hover: hoverRef.current,
    });
  });

  useEffect(() => {
    overlayScheduler.schedule();
  }, [overlayScheduler, size, polyPoints]);

  // Pointer-driven store updates (pan, cursor coordinates) are applied once per frame
  const pointerScheduler = useFrameScheduler(() => {
    const pending = pendingRef.current;
    const st = useStudioStore.getState();
    let center = st.mapCenter;
    if (pending.pan) {
      center = pending.pan;
      st.setMapView(center, st.mapZoom);
      pending.pan = null;
    }
    if (pending.cursor) {
      const view = makeView(center, st.mapZoom, sizeRef.current);
      st.setCursorCoords(screenToLonLat(view, pending.cursor[0], pending.cursor[1]));
      pending.cursor = null;
    }
  });

  const getView = () => {
    const st = useStudioStore.getState();
    return makeView(st.mapCenter, st.mapZoom, sizeRef.current);
  };

  // ---- Fit / zoom commands ----------------------------------------------------------------

  const fitFeatures = useCallback((features: GeoFeature[], crs = 'EPSG:4326') => {
    const fit = computeFitView(features, crs, sizeRef.current);
    if (fit) useStudioStore.getState().setMapView(fit.center, fit.zoom);
  }, []);

  const fitAllLayers = useCallback(() => {
    const { layers: ls } = useStudioStore.getState();
    const visible = ls.filter((l) => l.visible).flatMap((l) => l.features);
    fitFeatures(visible.length > 0 ? visible : ls.flatMap((l) => l.features));
  }, [fitFeatures]);

  const fitActiveLayer = useCallback(() => {
    const { layers: ls, activeLayerId: id } = useStudioStore.getState();
    const layer = ls.find((l) => l.id === id);
    if (layer && layer.features.length > 0) fitFeatures(layer.features, layer.crs);
    else fitAllLayers();
  }, [fitFeatures, fitAllLayers]);

  useEffect(() => {
    if (fitBoundsTick > 0) {
      if (useStudioStore.getState().fitBoundsMode === 'active') fitActiveLayer();
      else fitAllLayers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitBoundsTick]);

  useEffect(() => {
    if (zoomStepDelta.tick > 0) {
      const st = useStudioStore.getState();
      st.setMapView(st.mapCenter, clampZoom(st.mapZoom + zoomStepDelta.delta));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomStepDelta.tick]);

  // Wheel needs a non-passive native listener: React attaches `onWheel` as passive, so
  // preventDefault() was ignored (and the browser warned) while scrolling over the map.
  useEffect(() => {
    const el = overlayCanvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const st = useStudioStore.getState();
      st.setMapView(st.mapCenter, clampZoom(st.mapZoom + (e.deltaY < 0 ? 0.55 : -0.55)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ---- Image export -----------------------------------------------------------------------

  useEffect(
    () =>
      registerMapCapture(
        async (opts) => {
          if (!dataCanvasRef.current) throw new Error(t('mapViewport.el_mapa_no_esta_disponible'));
          const st = useStudioStore.getState();
          const bm = getBasemap(st.basemap);
          return renderMapImage({
            bm,
            useBasemap: st.showBasemap && bm.id !== 'none',
            theme: st.theme,
            size: sizeRef.current,
            center: st.mapCenter,
            zoom: st.mapZoom,
            tiles: tilesRef.current,
            paintData: (ctx) => paintDataRef.current(ctx),
            opts,
          });
        },
        () => sizeRef.current,
      ),
    // `t` is a stable module function (useT only subscribes to the language), so it is not a dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // ---- Pointer handling -------------------------------------------------------------------

  const resetGestures = useCallback(() => {
    setPolyPoints([]);
    rectRef.current = null;
    overlayScheduler.schedule();
  }, [overlayScheduler]);

  const pointerPos = (e: React.MouseEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  const finishPolygonSelection = (pts: Array<[number, number]>) => {
    if (pts.length >= 3 && activeLayer) {
      const view = getView();
      const ring: Position[] = pts.map(([px, py]) => fromLayerPoint(screenToLonLat(view, px, py), activeLayer.crs));
      const matched = activeLayer.features
        .map((f, i) => ({ f, key: getFeatureKey(f, i) }))
        .filter(({ f }) => geospatialService.intersectsPolygon(f, ring))
        .map(({ key }) => key);
      setSelectedFeatureIds(matched);
    }
    resetGestures();
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const [sx, sy] = pointerPos(e);
    const st = useStudioStore.getState();

    if (e.button === 1 || activeTool === 'pan' || activeTool === 'identify') {
      panRef.current = { active: true, startX: sx, startY: sy, startCenter: st.mapCenter, moved: false };
    }
    if (activeTool === 'rectangle' && e.button === 0) {
      rectRef.current = { x1: sx, y1: sy, x2: sx, y2: sy };
      overlayScheduler.schedule();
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
    const [sx, sy] = pointerPos(e);
    hoverRef.current = [sx, sy];
    pendingRef.current.cursor = [sx, sy];

    const pan = panRef.current;
    if (pan.active) {
      const dx = sx - pan.startX;
      const dy = sy - pan.startY;
      if (Math.hypot(dx, dy) > 3) pan.moved = true;
      if (activeTool === 'pan' || pan.moved) {
        const zoom = useStudioStore.getState().mapZoom;
        pendingRef.current.pan = [xToLon(lonToX(pan.startCenter[0], zoom) - dx, zoom), yToLat(latToY(pan.startCenter[1], zoom) - dy, zoom)];
      }
    }

    if (rectRef.current) {
      rectRef.current = { ...rectRef.current, x2: sx, y2: sy };
      overlayScheduler.schedule();
    } else if (polyRef.current.length > 0) {
      overlayScheduler.schedule();
    }
    pointerScheduler.schedule();
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const [sx, sy] = pointerPos(e);
    const view = getView();

    const wasMoved = panRef.current.moved;
    panRef.current.active = false;

    if (activeTool === 'identify' && !wasMoved && e.button === 0) {
      if (!activeLayer || !activeLayer.visible) return;
      // Screen -> WGS84 -> layer CRS: hit-testing runs in the layer's own coordinates
      const layerCrs = activeLayer.crs;
      const [lon, lat] = fromLayerPoint(screenToLonLat(view, sx, sy), layerCrs);
      const [lonTol, latTol] = fromLayerPoint(screenToLonLat(view, sx + 8, sy), layerCrs);
      const tolDeg = Math.hypot(lonTol - lon, latTol - lat) || 1e-6; // 8 px, in layer units

      // Spatial index narrows candidates; precise hit-test only on those. Topmost first.
      const candidates = [...getLayerIndex(activeLayer.features).searchPoint(lon, lat, tolDeg * 2)].sort((a, b) => b.index - a.index);
      let hitKey: string | null = null;
      for (const c of candidates) {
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

    const box = rectRef.current;
    if (box && activeTool === 'rectangle') {
      const minX = Math.min(box.x1, box.x2);
      const maxX = Math.max(box.x1, box.x2);
      const minY = Math.min(box.y1, box.y2);
      const maxY = Math.max(box.y1, box.y2);

      if (Math.abs(maxX - minX) > 4 && Math.abs(maxY - minY) > 4 && activeLayer) {
        // The screen rectangle becomes a quadrilateral in the layer CRS (no longer axis-aligned
        // in UTM/LAEA), so it is tested as a polygon.
        const ring: Position[] = [
          [minX, minY],
          [maxX, minY],
          [maxX, maxY],
          [minX, maxY],
        ].map(([px, py]) => fromLayerPoint(screenToLonLat(view, px, py), activeLayer.crs));
        const xs = ring.map((p) => p[0]);
        const ys = ring.map((p) => p[1]);
        const bbox: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const matched = getLayerIndex(activeLayer.features)
          .search(bbox)
          .filter((c) => {
            const f = activeLayer.features[c.index];
            return f && geospatialService.intersectsPolygon(f, ring);
          })
          .map((c) => c.id);
        setSelectedFeatureIds(matched);
      }
      rectRef.current = null;
      overlayScheduler.schedule();
    }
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
          title: t('mapViewport.error_al_importar_archivo'),
          message: err instanceof Error ? err.message : t('mapViewport.geojson_invalido'),
        });
      }
    }
  };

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
      {/* Stacking: basemap (z-0) < data canvas (z-1) < interaction overlay (z-2) < controls (z-10+) */}
      {showBasemap && activeBasemap.kind === 'vector' && activeBasemap.styleUrl && (
        <VectorBasemap
          key={activeBasemap.id}
          styleUrl={activeBasemap.styleUrl}
          center={mapCenter}
          zoom={mapZoom}
          onError={(m) => addToast({ type: 'warning', title: t('common.mapa_base'), message: m })}
        />
      )}
      <canvas ref={dataCanvasRef} className="absolute inset-0 z-[1] block w-full h-full pointer-events-none" />
      <canvas
        ref={overlayCanvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onDoubleClick={() => {
          if (activeTool === 'polygon' && polyPoints.length >= 3) finishPolygonSelection(polyPoints);
        }}
        className={`absolute inset-0 z-[2] block w-full h-full ${
          activeTool === 'pan'
            ? 'cursor-grab active:cursor-grabbing'
            : activeTool === 'rectangle' || activeTool === 'polygon'
              ? 'cursor-crosshair'
              : 'cursor-default'
        }`}
      />

      <MapLegend />
      <MapToolbar onToolChange={resetGestures} onFitAll={fitAllLayers} />
      <BasemapSwitcher />

      {activeTool === 'polygon' && polyPoints.length > 0 && (
        <div className="absolute top-3 left-16 px-3 py-1.5 rounded-lg border border-teal-500/40 bg-[#171a21]/95 text-xs text-teal-300 shadow-md flex items-center gap-2 z-10">
          <span>{t('mapViewport.haz_doble_clic_o_pulsa', { polyPointsCount: polyPoints.length })}</span>
          <button type="button" onClick={resetGestures} className="text-zinc-400 hover:text-white">
            {t('common.cancelar')}
          </button>
        </div>
      )}

      {simplificationConfig.previewActive && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg border border-teal-500/40 bg-white/95 dark:bg-[#171a21]/95 text-xs text-zinc-800 dark:text-zinc-100 shadow-lg flex items-center gap-3 z-10 whitespace-nowrap">
          <span className="text-teal-500 font-medium">{t('mapViewport.vista_previa_de_simplificacion_activ')}</span>
          <span className="text-zinc-400">·</span>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{t('mapViewport.naranja_original_turquesa_simplifica')}</span>
        </div>
      )}

      {inspectedFeature && inspectedFeatureKey && (
        <FeaturePopup feature={inspectedFeature} featureKey={inspectedFeatureKey} onClose={() => setInspectedFeatureKey(null)} />
      )}

      {/* Basemap attribution is mandatory for OSM / Geoapify / OpenMapTiles */}
      {showBasemap && activeBasemap.attribution && (
        <a
          href={activeBasemap.attributionUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="absolute bottom-9 left-3 z-10 max-w-[70%] px-1.5 py-0.5 rounded bg-white/85 dark:bg-[#171a21]/85 text-[10px] text-zinc-600 dark:text-zinc-300 hover:underline"
        >
          {activeBasemap.attribution}
        </a>
      )}

      <ScaleBarBadge />
      <CursorReadout />

      {isDraggingFile && (
        <div className="absolute inset-0 bg-sky-500/15 backdrop-blur-xs border-2 border-dashed border-sky-400 flex flex-col items-center justify-center z-30 pointer-events-none">
          <Upload className="w-10 h-10 text-sky-400 mb-2" />
          <p className="text-sm font-semibold text-white bg-[#171a21]/90 px-4 py-2 rounded-lg">
            {t('mapViewport.suelta_archivos_geojson_o_json')}
          </p>
        </div>
      )}
    </div>
  );
}
