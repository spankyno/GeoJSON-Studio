import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Minimize2, Play } from 'lucide-react';
import { geospatialService } from '../../services/geospatialService';
import { simplifyInWorker } from '../../services/geoWorkerClient';
import { useStudioStore } from '../../store/useStudioStore';
import { SimplificationAlgorithm, SimplificationMetrics, GeoFeature } from '../../types/gis';

const emptyMetrics: SimplificationMetrics = {
  originalVertices: 0,
  simplifiedVertices: 0,
  removedVerticesPercent: 0,
  originalBytes: 0,
  estimatedBytes: 0,
  reductionPercent: 0,
};

export function SimplificationToolTab() {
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
      addToast({ type: 'warning', title: 'Capa bloqueada', message: 'Desbloquea la capa para simplificar.' });
      return;
    }

    startTaskWithProgress(`Simplificando "${activeLayer.name}"`, () => {
      void (async () => {
        const result = await simplifyInWorker(activeLayer.features, simplificationConfig, activeLayer.crs);
        replaceActiveLayerFeatures(
          result.simplifiedFeatures,
          `Simplificación (${simplificationConfig.algorithm})`,
          `Tolerancia ${simplificationConfig.tolerance} m · -${result.metrics.removedVerticesPercent}% vértices.`
        );
        setSimplificationConfig({ previewActive: false });
        addOperationLog({
          category: 'simplification',
          title: `Simplificación ${simplificationConfig.algorithm}`,
          detail: `${result.metrics.originalVertices} → ${result.metrics.simplifiedVertices} vértices (-${result.metrics.removedVerticesPercent}%).`,
          status: 'success',
          affectedRecords: activeLayer.features.length,
        });
        addToast({
          type: 'success',
          title: 'Geometrías simplificadas',
          message: `Reducción del ${result.metrics.reductionPercent}% en peso estimado.`,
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
            Simplificación geométrica
          </h3>
        </div>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
          Reduce la densidad de vértices manteniendo la forma esencial de polígonos y líneas.
        </p>
      </div>

      {/* Algorithm Selector */}
      <div className="space-y-1.5">
        <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
          Algoritmo
        </label>
        <div className="grid grid-cols-1 gap-1.5">
          {(
            [
              {
                id: 'douglas-peucker',
                name: 'Douglas-Peucker',
                desc: 'Basado en distancia perpendicular máxima.',
              },
              {
                id: 'visvalingam-whyatt',
                name: 'Visvalingam-Whyatt',
                desc: 'Basado en área efectiva de triángulos.',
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
            Tolerancia (metros)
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
          <span>0 m (Original)</span>
          <span>2000 m (Agresivo)</span>
        </div>
      </div>

      {/* Preservation Toggles */}
      <div className="space-y-2 pt-1">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="text-zinc-700 dark:text-zinc-300">Preservar topología compartida</span>
          <input
            type="checkbox"
            checked={simplificationConfig.preserveTopology}
            onChange={(e) => setSimplificationConfig({ preserveTopology: e.target.checked })}
            className="rounded accent-sky-500"
          />
        </label>
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="text-zinc-700 dark:text-zinc-300">Preservar bordes exteriores</span>
          <input
            type="checkbox"
            checked={simplificationConfig.preserveBorders}
            onChange={(e) => setSimplificationConfig({ preserveBorders: e.target.checked })}
            className="rounded accent-sky-500"
          />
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
            ? 'Ocultar vista previa en mapa'
            : 'Vista previa inmediata en mapa'}
        </span>
      </button>

      {/* Before / After Comparison Metrics */}
      <div className="p-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#12151b] space-y-2">
        <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 pb-1 border-b border-zinc-100 dark:border-white/[0.06]">
          Comparación antes / después
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div>
            <div className="text-zinc-400">Vértices originales</div>
            <div className="font-mono tabular-nums font-semibold text-zinc-800 dark:text-zinc-200">
              {metrics.originalVertices.toLocaleString('es-ES')}
            </div>
          </div>
          <div>
            <div className="text-zinc-400">Vértices resultado</div>
            <div className="font-mono tabular-nums font-semibold text-teal-500">
              {metrics.simplifiedVertices.toLocaleString('es-ES')}
            </div>
          </div>
          <div>
            <div className="text-zinc-400">Peso original</div>
            <div className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
              {geospatialService.formatBytes(metrics.originalBytes)}
            </div>
          </div>
          <div>
            <div className="text-zinc-400">Peso estimado</div>
            <div className="font-mono tabular-nums text-sky-500">
              {geospatialService.formatBytes(metrics.estimatedBytes)}
            </div>
          </div>
        </div>

        <div className="pt-1.5 border-t border-zinc-100 dark:border-white/[0.06] flex items-center justify-between text-[11px]">
          <span className="text-zinc-500 dark:text-zinc-400">
            Vértices eliminados:{' '}
            <strong className="font-mono tabular-nums text-teal-500">
              -{metrics.removedVerticesPercent}%
            </strong>
          </span>
          <span className="text-zinc-500 dark:text-zinc-400">
            Ahorro:{' '}
            <strong className="font-mono tabular-nums text-sky-500">
              -{metrics.reductionPercent}%
            </strong>
          </span>
        </div>
      </div>

      {/* Execute Button */}
      <button
        type="button"
        disabled={activeLayer.locked}
        onClick={handleApply}
        className="w-full flex items-center justify-center gap-2 py-2 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white font-medium disabled:opacity-40 transition-colors shadow-sm"
      >
        <Play className="w-3.5 h-3.5" />
        <span>Aplicar simplificación</span>
      </button>
    </div>
  );
}
