import { useState } from 'react';
import { Compass, Crosshair, Layers, ShieldCheck } from 'lucide-react';
import { StylePanel } from './StylePanel';
import { CRS_REGISTRY, CRS_LABELS, normalizeCrs, reprojectGeometry } from '../../core/projections/crs';
import { geospatialService, getFeatureKey } from '../../services/geospatialService';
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
        crs: activeLayer.crs,
        min_x: Number(minX.toFixed(6)),
        min_y: Number(minY.toFixed(6)),
        max_x: Number(maxX.toFixed(6)),
        max_y: Number(maxY.toFixed(6)),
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

  /** Multi* -> single-part features (pure restructuring: no coordinates change, CRS-independent). */
  const handleExplodeMultipart = () => {
    if (activeLayer.locked) {
      addToast({ type: 'warning', title: 'Capa bloqueada' });
      return;
    }
    let exploded = 0;
    const out: GeoFeature[] = [];
    activeLayer.features.forEach((f, idx) => {
      const g = f.geometry;
      let parts: NonNullable<GeoFeature['geometry']>[] | null = null;
      if (g?.type === 'MultiPolygon') {
        parts = (g.coordinates as number[][][][]).map((c) => ({ type: 'Polygon', coordinates: c }));
      } else if (g?.type === 'MultiLineString') {
        parts = (g.coordinates as number[][][]).map((c) => ({ type: 'LineString', coordinates: c }));
      } else if (g?.type === 'MultiPoint') {
        parts = (g.coordinates as number[][]).map((c) => ({ type: 'Point', coordinates: c }));
      }
      if (!parts || parts.length <= 1) {
        out.push(f);
        return;
      }
      exploded++;
      const base = getFeatureKey(f, idx);
      parts.forEach((geometry, i) =>
        out.push({ ...f, id: `${base}_${i + 1}`, properties: { ...f.properties }, geometry })
      );
    });
    if (exploded === 0) {
      addToast({ type: 'info', title: 'Sin geometrías multipart', message: 'Todas las geometrías ya son simples.' });
      return;
    }
    replaceActiveLayerFeatures(
      out,
      'Separar multipart',
      `${exploded} registros multipart → ${out.length - activeLayer.features.length + exploded} partes.`
    );
    addOperationLog({
      category: 'data',
      title: 'Separar multipart',
      detail: `${exploded} registros separados; la capa pasa de ${activeLayer.features.length} a ${out.length} registros.`,
      status: 'success',
      affectedRecords: exploded,
    });
    addToast({ type: 'success', title: 'Multipart separado', message: `${out.length} registros en la capa.` });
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
          disabled
          title="Requiere un motor geométrico (pendiente en la hoja de ruta)"
          className="w-full py-1.5 rounded-md bg-zinc-200/60 dark:bg-white/[0.05] text-zinc-400 dark:text-zinc-500 font-medium cursor-not-allowed"
        >
          Generar zona Buffer · próximamente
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
          {CRS_REGISTRY.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} — {c.label}
            </option>
          ))}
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
        <button
          type="button"
          title="Solo cambia la etiqueta del CRS, sin tocar las coordenadas. Úsalo cuando el CRS asignado al importar es incorrecto."
          onClick={() => {
            const to = normalizeCrs(targetCrs);
            if (normalizeCrs(activeLayer.crs) === to) {
              addToast({ type: 'info', title: 'Misma CRS' });
              return;
            }
            updateLayerCrs(activeLayer.id, to);
            triggerFitBounds('active');
            addOperationLog({
              category: 'layer',
              title: 'CRS redefinido',
              detail: `${activeLayer.crs} → ${to} (sin transformar coordenadas)`,
              status: 'success',
            });
            addToast({ type: 'success', title: 'CRS definido', message: `${CRS_LABELS[to] ?? to}. Las coordenadas no se han modificado.` });
          }}
          className="w-full py-1.5 rounded-md border border-dashed border-zinc-300 dark:border-white/15 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
        >
          Definir CRS (sin transformar)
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
            onClick={handleExplodeMultipart}
            className="py-1.5 px-2 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-[11px] font-medium"
          >
            Separar Multipart
          </button>
          <button
            type="button"
            disabled
            title="Requiere un motor geométrico (pendiente en la hoja de ruta)"
            className="py-1.5 px-2 rounded-md border border-zinc-200 dark:border-white/10 text-[11px] font-medium text-zinc-400 dark:text-zinc-500 cursor-not-allowed"
          >
            Disolver · próximamente
          </button>
        </div>
      </section>

      <StylePanel />
    </div>
  );
}
