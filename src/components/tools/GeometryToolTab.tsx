import { useState } from 'react';
import { Compass, Crosshair, Layers, ShieldCheck } from 'lucide-react';
import { StylePanel } from './StylePanel';
import { CRS_LABELS, normalizeCrs, reprojectGeometry, SUPPORTED_EXPORT_CRS } from '../../core/projections/crs';
import { geospatialService } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { GeoFeature } from '../../types/gis';

export function GeometryToolTab() {
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const importLayers = useStudioStore((s) => s.importLayers);
  const replaceActiveLayerFeatures = useStudioStore((s) => s.replaceActiveLayerFeatures);
  const updateLayerCrs = useStudioStore((s) => s.updateLayerCrs);
  const triggerFitBounds = useStudioStore((s) => s.triggerFitBounds);
  const startTaskWithProgress = useStudioStore((s) => s.startTaskWithProgress);
  const addOperationLog = useStudioStore((s) => s.addOperationLog);
  const addToast = useStudioStore((s) => s.addToast);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const [bufferRadius, setBufferRadius] = useState(250);
  const [targetCrs, setTargetCrs] = useState('EPSG:3857');

  if (!activeLayer) return null;

  const handleExtractCentroids = () => {
    startTaskWithProgress('Calculando centroides de capa', () => {
      const centroidFeatures: GeoFeature[] = activeLayer.features
        .map((f, idx) => {
          const c = geospatialService.computeCentroid(f.geometry);
          if (!c) return null;
          return {
            type: 'Feature' as const,
            id: `centroid_${f.id ?? idx}`,
            properties: { ...f.properties, source_geom: f.geometry?.type ?? 'Unknown' },
            geometry: { type: 'Point' as const, coordinates: c },
          };
        })
        .filter(Boolean) as GeoFeature[];

      importLayers([
        {
          id: `layer-centroids-${Date.now()}`,
          name: `${activeLayer.name}_Centroides`,
          visible: true,
          locked: false,
          color: '#ec4899',
          opacity: 0.95,
          crs: activeLayer.crs,
          features: centroidFeatures,
          geometryType: 'Point',
          createdAt: new Date().toISOString(),
        },
      ]);
    });
  };

  const handleCreateBBoxLayer = () => {
    const bbox = geospatialService.computeBoundingBox(activeLayer.features);
    if (!bbox) return;
    const [minX, minY, maxX, maxY] = bbox;
    const poly: GeoFeature = {
      type: 'Feature',
      id: 'bbox_envelope',
      properties: {
        layer: activeLayer.name,
        min_lon: Number(minX.toFixed(6)),
        min_lat: Number(minY.toFixed(6)),
        max_lon: Number(maxX.toFixed(6)),
        max_lat: Number(maxY.toFixed(6)),
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [minX, minY],
            [maxX, minY],
            [maxX, maxY],
            [minX, maxY],
            [minX, minY],
          ],
        ],
      },
    };
    importLayers([
      {
        id: `layer-bbox-${Date.now()}`,
        name: `${activeLayer.name}_Envelope`,
        visible: true,
        locked: false,
        color: '#8b5cf6',
        opacity: 0.45,
        crs: activeLayer.crs,
        features: [poly],
        geometryType: 'Polygon',
        createdAt: new Date().toISOString(),
      },
    ]);
  };

  const handleEnginePreviewAction = (title: string, detail: string) => {
    startTaskWithProgress(title, () => {
      addOperationLog({
        category: 'data',
        title,
        detail,
        status: 'success',
        affectedRecords: activeLayer.features.length,
      });
      addToast({
        type: 'info',
        title,
        message: `${detail} (preparado para motor Turf.js)`,
      });
    });
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Centroids & Envelopes */}
      <section className="space-y-2 pb-3 border-b border-zinc-200 dark:border-white/[0.07]">
        <div className="flex items-center gap-1.5">
          <Crosshair className="w-3.5 h-3.5 text-sky-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
            Derivación geométrica
          </h3>
        </div>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
          Genera nuevas capas derivadas a partir de las geometrías de la capa activa.
        </p>

        <div className="grid grid-cols-1 gap-1.5">
          <button
            type="button"
            onClick={handleExtractCentroids}
            className="w-full flex items-center justify-between px-3 py-2 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-zinc-800 dark:text-zinc-200 transition-colors"
          >
            <span>Extraer centroides</span>
            <span className="text-[10px] font-mono text-sky-500">Nueva capa</span>
          </button>

          <button
            type="button"
            onClick={handleCreateBBoxLayer}
            className="w-full flex items-center justify-between px-3 py-2 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-zinc-800 dark:text-zinc-200 transition-colors"
          >
            <span>Envolvente (Bounding Box)</span>
            <span className="text-[10px] font-mono text-sky-500">Polígono</span>
          </button>
        </div>
      </section>

      {/* Buffer & Proximity */}
      <section className="space-y-2.5 pb-3 border-b border-zinc-200 dark:border-white/[0.07]">
        <div className="flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-teal-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
            Área de influencia (Buffer)
          </h3>
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
            <span>Radio de influencia</span>
            <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
              {bufferRadius} m
            </span>
          </div>
          <input
            type="range"
            min={25}
            max={5000}
            step={25}
            value={bufferRadius}
            onChange={(e) => setBufferRadius(Number(e.target.value))}
            className="w-full gis-slider bg-zinc-300 dark:bg-zinc-700"
          />
        </div>
        <button
          type="button"
          onClick={() =>
            handleEnginePreviewAction(
              'Cálculo de Buffer',
              `Buffer de ${bufferRadius}m configurado sobre ${activeLayer.features.length} elementos.`
            )
          }
          className="w-full py-1.5 rounded-md bg-zinc-200/80 dark:bg-white/[0.08] hover:bg-zinc-300 dark:hover:bg-white/[0.12] text-zinc-900 dark:text-zinc-100 font-medium transition-colors"
        >
          Generar zona Buffer
        </button>
      </section>

      {/* CRS Reprojection */}
      <section className="space-y-2 pb-3 border-b border-zinc-200 dark:border-white/[0.07]">
        <div className="flex items-center gap-1.5">
          <Compass className="w-3.5 h-3.5 text-sky-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
            Transformación de proyección
          </h3>
        </div>
        <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
          <span>CRS origen:</span>
          <span className="font-mono text-zinc-800 dark:text-zinc-200">{activeLayer.crs}</span>
        </div>
        <select
          value={targetCrs}
          onChange={(e) => setTargetCrs(e.target.value)}
          className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-zinc-800 dark:text-zinc-200 text-xs outline-none"
        >
          <option value="EPSG:4326">EPSG:4326 — WGS 84 (Geográficas)</option>
          <option value="EPSG:3857">EPSG:3857 — Web Mercator</option>
          <option value="EPSG:25829">EPSG:25829 — ETRS89 / UTM 29N</option>
          <option value="EPSG:25830">EPSG:25830 — ETRS89 / UTM 30N</option>
          <option value="EPSG:25831">EPSG:25831 — ETRS89 / UTM 31N</option>
        </select>
        <button
          type="button"
          onClick={() => {
            if (activeLayer.locked) {
              addToast({ type: 'warning', title: 'Capa bloqueada' });
              return;
            }
            const from = normalizeCrs(activeLayer.crs || 'EPSG:4326');
            const to = normalizeCrs(targetCrs);
            if (from === to) {
              addToast({ type: 'info', title: 'Misma CRS', message: 'No hay transformación que aplicar.' });
              return;
            }
            startTaskWithProgress(`Reproyectando → ${to}`, () => {
              const next = activeLayer.features.map((f) => ({
                ...f,
                geometry: reprojectGeometry(f.geometry as never, from, to) as typeof f.geometry,
              }));
              replaceActiveLayerFeatures(
                next,
                `Reproyección ${from} → ${to}`,
                `${next.length} geometrías transformadas.`
              );
              updateLayerCrs(activeLayer.id, to);
              triggerFitBounds('active');
              addOperationLog({
                category: 'layer',
                title: 'Reproyección CRS',
                detail: `${from} → ${to} · ${next.length} features`,
                status: 'success',
                affectedRecords: next.length,
              });
              addToast({
                type: 'success',
                title: 'Capa reproyectada',
                message: `${CRS_LABELS[to] ?? to}`,
              });
            });
          }}
          className="w-full py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-zinc-800 dark:text-zinc-200 font-medium transition-colors"
        >
          Reproyectar capa
        </button>
      </section>

      {/* Topology validation */}
      <section className="space-y-2">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-teal-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
            Estructura Multipart
          </h3>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() =>
              handleEnginePreviewAction(
                'Explosión Multipart → Singlepart',
                `Conversión preparada para ${activeLayer.features.length} elementos.`
              )
            }
            className="py-1.5 px-2 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-[11px] font-medium"
          >
            Separar Multipart
          </button>
          <button
            type="button"
            onClick={() =>
              handleEnginePreviewAction(
                'Disolver geometrías',
                `Unión topológica preparada sobre "${activeLayer.name}".`
              )
            }
            className="py-1.5 px-2 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-[11px] font-medium"
          >
            Disolver / Unir
          </button>
        </div>
      </section>

      <StylePanel />
    </div>
  );
}
