import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Minimize2, Play } from 'lucide-react';
import { geospatialService } from '../../services/geospatialService';
import { simplifyInWorker } from '../../services/geoWorkerClient';
import { useStudioStore } from '../../store/useStudioStore';
import { SimplificationAlgorithm, SimplificationMetrics, GeoFeature } from '../../types/gis';
import { useT } from '../../i18n/react';
import { formatInteger } from '../../i18n/format';

const emptyMetrics: SimplificationMetrics = {
  originalVertices: 0,
  simplifiedVertices: 0,
  removedVerticesPercent: 0,
  originalBytes: 0,
  estimatedBytes: 0,
  reductionPercent: 0,
};

export function SimplificationToolTab() {
  const { t } = useT();
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const simplificationConfig = useStudioStore((s) => s.simplificationConfig);
  const setSimplificationConfig = useStudioStore((s) => s.setSimplificationConfig);
  const replaceActiveLayerFeatures = useStudioStore((s) => s.replaceActiveLayerFeatures);
  const startTaskWithProgress = useStudioStore((s) => s.startTaskWithProgress);
  const addOperationLog = useStudioStore((s) => s.addOperationLog);
  const addToast = useStudioStore((s) => s.addToast);

  const activeLayer = layers.find((l) => l.id === activeLayerId);

  const [debouncedConfig, setDebouncedConfig] = useState(simplificationConfig);
  const [previewResult, setPreviewResult] = useState<{
    simplifiedFeatures: GeoFeature[];
    metrics: SimplificationMetrics;
  } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const genRef = useRef(0);

  // Debounce slider / config changes (180ms)
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedConfig(simplificationConfig), 180);
    return () => window.clearTimeout(t);
  }, [simplificationConfig]);

  // Async preview (worker for large layers)
  useEffect(() => {
    if (!activeLayer) {
      setPreviewResult(null);
      return;
    }
    const gen = ++genRef.current;
    setPreviewing(true);
    let cancelled = false;

    const run = async () => {
      try {
        const result = await simplifyInWorker(activeLayer.features, debouncedConfig, activeLayer.crs);
        if (!cancelled && gen === genRef.current) {
          setPreviewResult(result);
        }
      } catch {
        if (!cancelled && gen === genRef.current) {
          setPreviewResult(
            geospatialService.previewSimplification(activeLayer.features, debouncedConfig, activeLayer.crs)
          );
        }
      } finally {
        if (!cancelled && gen === genRef.current) setPreviewing(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [activeLayer, debouncedConfig]);

  if (!activeLayer) return null;

  const metrics = previewResult?.metrics ?? emptyMetrics;
  const simplifiedFeatures = previewResult?.simplifiedFeatures ?? activeLayer.features;

  const handleApply = () => {
    if (activeLayer.locked) {
      addToast({ type: 'warning', title: t('common.capa_bloqueada'), message: t('simplification.desbloquea_la_capa_para_simplificar') });
      return;
    }

    startTaskWithProgress(t('simplification.simplificando', { name: activeLayer.name }), () => {
      void (async () => {
        const result = await simplifyInWorker(activeLayer.features, simplificationConfig, activeLayer.crs);
        const snapped = result.metrics.snappedVertices ?? 0;
        const snapNote = snapped > 0 ? t('simplification.vertice_s_ajustado_s_m', { snapped: formatInteger(snapped), snapTolerance: simplificationConfig.snapTolerance ?? 0 }) : '';
        replaceActiveLayerFeatures(
          result.simplifiedFeatures,
          t('simplification.simplificacion', { algorithm: simplificationConfig.algorithm }),
          t('simplification.tolerancia_m_vertices', { tolerance: simplificationConfig.tolerance, removedVerticesPercent: result.metrics.removedVerticesPercent, snapNote })
        );
        setSimplificationConfig({ previewActive: false });
        addOperationLog({
          category: 'simplification',
          title: t('simplification.simplificacion_2', { algorithm: simplificationConfig.algorithm }),
          detail: t('simplification.vertices', { originalVertices: result.metrics.originalVertices, simplifiedVertices: result.metrics.simplifiedVertices, removedVerticesPercent: result.metrics.removedVerticesPercent, snapNote }),
          status: 'success',
          affectedRecords: activeLayer.features.length,
        });
        addToast({
          type: 'success',
          title: t('simplification.geometrias_simplificadas'),
          message: t('simplification.reduccion_del_en_peso_estimado', { reductionPercent: result.metrics.reductionPercent }),
        });
      })();
    });
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <Minimize2 className="w-3.5 h-3.5 text-teal-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
            {t('simplification.simplificacion_geometrica')}
          </h3>
        </div>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
          {t('simplification.reduce_la_densidad_de_vertices')}
        </p>
      </div>

      {/* Algorithm Selector */}
      <div className="space-y-1.5">
        <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
          {t('simplification.algoritmo')}
        </label>
        <div className="grid grid-cols-1 gap-1.5">
          {(
            [
              {
                id: 'douglas-peucker',
                name: 'Douglas-Peucker',
                desc: t('simplification.basado_en_distancia_perpendicular_ma'),
              },
              {
                id: 'visvalingam-whyatt',
                name: 'Visvalingam-Whyatt',
                desc: t('simplification.basado_en_area_efectiva_de'),
              },
            ] as Array<{ id: SimplificationAlgorithm; name: string; desc: string }>
          ).map((alg) => {
            const active = simplificationConfig.algorithm === alg.id;
            return (
              <button
                key={alg.id}
                type="button"
                onClick={() => setSimplificationConfig({ algorithm: alg.id })}
                className={`p-2 rounded-md border text-left transition-colors ${
                  active
                    ? 'border-sky-500/50 bg-sky-500/10 text-zinc-900 dark:text-white'
                    : 'border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-white/[0.02] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.05]'
                }`}
              >
                <div className="font-medium">{alg.name}</div>
                <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {alg.desc}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tolerance Slider + Numeric Input */}
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
            {t('simplification.tolerancia_metros')}
          </label>
          <input
            type="number"
            min={0}
            max={10000}
            step={5}
            value={simplificationConfig.tolerance}
            onChange={(e) =>
              setSimplificationConfig({
                tolerance: Math.max(0, Math.min(10000, Number(e.target.value) || 0)),
              })
            }
            className="w-20 px-2 py-0.5 text-right font-mono tabular-nums text-[11px] rounded border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-zinc-900 dark:text-zinc-100 outline-none"
          />
        </div>

        <input
          type="range"
          min={0}
          max={2000}
          step={5}
          value={simplificationConfig.tolerance}
          onChange={(e) => setSimplificationConfig({ tolerance: Number(e.target.value) })}
          className="w-full gis-slider bg-zinc-300 dark:bg-zinc-700"
        />
        <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
          <span>{t('simplification.original_0m')}</span>
          <span>{t('simplification.agresivo_2000m')}</span>
        </div>
      </div>

      {/* Preservation Toggles */}
      <div className="space-y-2 pt-1">
        <label
          className="flex items-center justify-between gap-2 cursor-pointer"
          title={t('simplification.los_bordes_que_comparten_varios')}
        >
          <span className="text-zinc-700 dark:text-zinc-300">{t('simplification.preservar_topologia_compartida')}</span>
          <input
            type="checkbox"
            checked={simplificationConfig.preserveTopology}
            onChange={(e) => setSimplificationConfig({ preserveTopology: e.target.checked })}
            className="rounded accent-sky-500"
          />
        </label>
        <label
          className="flex items-center justify-between gap-2 cursor-pointer"
          title={t('simplification.el_contorno_exterior_los_bordes')}
        >
          <span className="text-zinc-700 dark:text-zinc-300">{t('simplification.preservar_bordes_exteriores')}</span>
          <input
            type="checkbox"
            checked={simplificationConfig.preserveBorders}
            onChange={(e) => setSimplificationConfig({ preserveBorders: e.target.checked })}
            className="rounded accent-sky-500"
          />
        </label>
        <label
          className="flex items-center justify-between gap-2"
          title={t('simplification.antes_de_simplificar_los_vertices')}
        >
          <span
            className={`text-zinc-700 dark:text-zinc-300 ${
              simplificationConfig.preserveTopology || simplificationConfig.preserveBorders ? '' : 'opacity-50'
            }`}
          >
            {t('simplification.ajustar_vertices_casi_coincidentes')}
          </span>
          <span className="flex items-center gap-1">
            <input
              type="number"
              min={0}
              max={100}
              step={0.01}
              value={simplificationConfig.snapTolerance ?? 0}
              disabled={!(simplificationConfig.preserveTopology || simplificationConfig.preserveBorders)}
              onChange={(e) =>
                setSimplificationConfig({ snapTolerance: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })
              }
              aria-label={t('simplification.distancia_de_ajuste_de_vertices')}
              className="w-16 px-1.5 py-0.5 rounded border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-right font-mono tabular-nums text-zinc-800 dark:text-zinc-200 outline-none disabled:opacity-50"
            />
            <span className="font-mono text-zinc-500">m</span>
          </span>
        </label>
      </div>

      {/* Immediate Preview Toggle */}
      <button
        type="button"
        onClick={() =>
          setSimplificationConfig({ previewActive: !simplificationConfig.previewActive })
        }
        className={`w-full flex items-center justify-center gap-2 py-2 rounded-md border font-medium transition-colors ${
          simplificationConfig.previewActive
            ? 'border-teal-500/50 bg-teal-500/15 text-teal-600 dark:text-teal-300'
            : 'border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.07]'
        }`}
      >
        <Eye className="w-3.5 h-3.5" />
        <span>
          {simplificationConfig.previewActive
            ? t('simplification.ocultar_vista_previa_en_mapa')
            : t('simplification.vista_previa_inmediata_en_mapa')}
        </span>
      </button>

      {/* Before / After Comparison Metrics */}
      <div className="p-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#12151b] space-y-2">
        <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 pb-1 border-b border-zinc-100 dark:border-white/[0.06]">
          {t('simplification.comparacion_antes_despues')}
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div>
            <div className="text-zinc-400">{t('simplification.vertices_originales')}</div>
            <div className="font-mono tabular-nums font-semibold text-zinc-800 dark:text-zinc-200">
              {formatInteger(metrics.originalVertices)}
            </div>
          </div>
          <div>
            <div className="text-zinc-400">{t('simplification.vertices_resultado')}</div>
            <div className="font-mono tabular-nums font-semibold text-teal-500">
              {formatInteger(metrics.simplifiedVertices)}
            </div>
          </div>
          <div>
            <div className="text-zinc-400">{t('simplification.peso_original')}</div>
            <div className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
              {geospatialService.formatBytes(metrics.originalBytes)}
            </div>
          </div>
          <div>
            <div className="text-zinc-400">{t('simplification.peso_estimado')}</div>
            <div className="font-mono tabular-nums text-sky-500">
              {geospatialService.formatBytes(metrics.estimatedBytes)}
            </div>
          </div>
        </div>

        <div className="pt-1.5 border-t border-zinc-100 dark:border-white/[0.06] flex items-center justify-between text-[11px]">
          <span className="text-zinc-500 dark:text-zinc-400">
            {t('simplification.vertices_eliminados')}{' '}
            <strong className="font-mono tabular-nums text-teal-500">
              -{metrics.removedVerticesPercent}%
            </strong>
          </span>
          <span className="text-zinc-500 dark:text-zinc-400">
            {t('simplification.ahorro')}{' '}
            <strong className="font-mono tabular-nums text-sky-500">
              -{metrics.reductionPercent}%
            </strong>
          </span>
        </div>
        {(metrics.snappedVertices ?? 0) > 0 && (
          <div className="text-[11px] text-amber-600 dark:text-amber-400">{t('simplification.vertice_s_ajustado_s_a', { value: formatInteger(metrics.snappedVertices!), snapTolerance: simplificationConfig.snapTolerance ?? 0 })}</div>
        )}
      </div>

      {/* Execute Button */}
      <button
        type="button"
        disabled={activeLayer.locked}
        onClick={handleApply}
        className="w-full flex items-center justify-center gap-2 py-2 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white font-medium disabled:opacity-40 transition-colors shadow-sm"
      >
        <Play className="w-3.5 h-3.5" />
        <span>{t('simplification.aplicar_simplificacion')}</span>
      </button>
    </div>
  );
}
