import { useState } from 'react';
import { Eye, Play, Sparkles, X } from 'lucide-react';
import { cleanAsync } from '../../services/geoWorkerClient';
import { geospatialService } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { CleaningOperationId } from '../../types/gis';

interface CleaningToolMeta {
  id: CleaningOperationId;
  label: string;
  desc: string;
  paramType?: 'sliver' | 'snap' | 'duplicate' | 'gap';
}

const CLEANING_TOOLS: CleaningToolMeta[] = [
  {
    id: 'remove-slivers',
    label: 'Eliminar fragmentos pequeños (slivers)',
    desc: 'Detecta y elimina polígonos residuales por debajo del umbral de área.',
    paramType: 'sliver',
  },
  {
    id: 'fix-self-intersections',
    label: 'Corregir auto-intersecciones',
    desc: 'Resuelve cruces en anillos de polígonos mediante división topológica.',
    paramType: 'snap',
  },
  {
    id: 'detect-invalid',
    label: 'Detectar geometrías inválidas',
    desc: 'Inspecciona anillos abiertos, coordenadas NaN o topología errónea.',
  },
  {
    id: 'repair-polygons',
    label: 'Reparar polígonos',
    desc: 'Cierra anillos abiertos y corrige orientación de vértices.',
  },
  {
    id: 'remove-empty',
    label: 'Eliminar geometrías vacías',
    desc: 'Purga registros con geometría nula o sin coordenadas.',
  },
  {
    id: 'remove-duplicates',
    label: 'Eliminar duplicados',
    desc: 'Suprime geometrías idénticas manteniendo la primera ocurrencia.',
    paramType: 'duplicate',
  },
  {
    id: 'detect-overlapping-lines',
    label: 'Detectar líneas superpuestas',
    desc: 'Localiza tramos lineales colineales o superpuestos.',
    paramType: 'snap',
  },
  {
    id: 'merge-segments',
    label: 'Unir segmentos',
    desc: 'Fusiona líneas conectadas dentro de una distancia máxima.',
    paramType: 'gap',
  },
  {
    id: 'remove-redundant-vertices',
    label: 'Eliminar vértices redundantes',
    desc: 'Suprime vértices consecutivos duplicados o colineales.',
    paramType: 'snap',
  },
  {
    id: 'normalize-geometries',
    label: 'Normalizar geometrías',
    desc: 'Estandariza orden de anillos (regla mano derecha) y tipos.',
  },
];

export function CleaningToolTab() {
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const cleaningParams = useStudioStore((s) => s.cleaningParams);
  const cleaningPreview = useStudioStore((s) => s.cleaningPreview);
  const setCleaningParams = useStudioStore((s) => s.setCleaningParams);
  const setCleaningPreview = useStudioStore((s) => s.setCleaningPreview);
  const replaceActiveLayerFeatures = useStudioStore((s) => s.replaceActiveLayerFeatures);
  const startTaskWithProgress = useStudioStore((s) => s.startTaskWithProgress);
  const addOperationLog = useStudioStore((s) => s.addOperationLog);
  const addToast = useStudioStore((s) => s.addToast);

  const [selectedOp, setSelectedOp] = useState<CleaningOperationId>('remove-slivers');
  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const activeMeta = CLEANING_TOOLS.find((t) => t.id === selectedOp)!;

  if (!activeLayer) return null;

  const handlePreview = () => {
    const res = geospatialService.previewCleaning(activeLayer.features, selectedOp, cleaningParams, activeLayer.crs);
    setCleaningPreview(res);
    addToast({
      type: 'info',
      title: 'Diagnóstico completado',
      message: res.summary,
    });
  };

  const handleApply = () => {
    if (activeLayer.locked) {
      addToast({ type: 'warning', title: 'Capa bloqueada' });
      return;
    }
    startTaskWithProgress(`Ejecutando: ${activeMeta.label}`, () => {
      void (async () => {
        const preview = geospatialService.previewCleaning(
          activeLayer.features,
          selectedOp,
          cleaningParams,
          activeLayer.crs
        );
        const next = await cleanAsync(
          activeLayer.features,
          selectedOp,
          cleaningParams,
          undefined,
          activeLayer.crs
        );
        replaceActiveLayerFeatures(next, activeMeta.label, preview.summary);
        setCleaningPreview(null);
        addOperationLog({
          category: 'cleaning',
          title: activeMeta.label,
          detail: preview.summary,
          status: 'success',
          affectedRecords: preview.affectedCount,
        });
        addToast({
          type: 'success',
          title: 'Limpieza aplicada',
          message: preview.summary,
        });
      })();
    });
  };

  return (
    <div className="space-y-3.5 text-xs">
      <div className="flex items-center gap-1.5">
        <Sparkles className="w-3.5 h-3.5 text-teal-500" />
        <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
          Limpieza geométrica y topología
        </h3>
      </div>

      {/* Tool Selector List */}
      <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
        {CLEANING_TOOLS.map((tool) => {
          const isSelected = selectedOp === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => {
                setSelectedOp(tool.id);
                setCleaningPreview(null);
              }}
              className={`w-full text-left px-2.5 py-2 rounded-md border transition-colors ${
                isSelected
                  ? 'border-sky-500/45 bg-sky-500/10 text-zinc-950 dark:text-white'
                  : 'border-zinc-200/80 dark:border-white/[0.06] bg-white/60 dark:bg-white/[0.02] text-zinc-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-white/[0.05]'
              }`}
            >
              <div className="font-medium leading-snug">{tool.label}</div>
              {isSelected && (
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 leading-snug">
                  {tool.desc}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Contextual Parameters */}
      <div className="p-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#12151b] space-y-2.5">
        <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
          Parámetros de operación
        </div>

        {activeMeta.paramType === 'sliver' && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
              <span>Umbral de área mínima (ha)</span>
              <span className="font-mono tabular-nums text-sky-500">
                {cleaningParams.sliverAreaThreshold} ha
              </span>
            </div>
            <input
              type="range"
              min={0.05}
              max={5}
              step={0.05}
              value={cleaningParams.sliverAreaThreshold}
              onChange={(e) => setCleaningParams({ sliverAreaThreshold: Number(e.target.value) })}
              className="w-full gis-slider bg-zinc-300 dark:bg-zinc-700"
            />
          </div>
        )}

        {activeMeta.paramType === 'snap' && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
              <span>Tolerancia de ajuste (m)</span>
              <span className="font-mono tabular-nums text-sky-500">
                {cleaningParams.snapTolerance} m
              </span>
            </div>
            <input
              type="range"
              min={0.05}
              max={10}
              step={0.05}
              value={cleaningParams.snapTolerance}
              onChange={(e) => setCleaningParams({ snapTolerance: Number(e.target.value) })}
              className="w-full gis-slider bg-zinc-300 dark:bg-zinc-700"
            />
          </div>
        )}

        {activeMeta.paramType === 'gap' && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
              <span>Distancia máx. de unión (m)</span>
              <span className="font-mono tabular-nums text-sky-500">
                {cleaningParams.mergeMaxGap} m
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={50}
              step={0.5}
              value={cleaningParams.mergeMaxGap}
              onChange={(e) => setCleaningParams({ mergeMaxGap: Number(e.target.value) })}
              className="w-full gis-slider bg-zinc-300 dark:bg-zinc-700"
            />
          </div>
        )}

        {activeMeta.paramType === 'duplicate' && (
          <div className="space-y-1.5 text-[11px]">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-zinc-600 dark:text-zinc-300">Comparar geometría</span>
              <input
                type="checkbox"
                checked={cleaningParams.duplicateCheckGeometry}
                onChange={(e) => setCleaningParams({ duplicateCheckGeometry: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-zinc-600 dark:text-zinc-300">Comparar atributos exactos</span>
              <input
                type="checkbox"
                checked={cleaningParams.duplicateCheckAttributes}
                onChange={(e) =>
                  setCleaningParams({ duplicateCheckAttributes: e.target.checked })
                }
                className="accent-sky-500"
              />
            </label>
          </div>
        )}

        {!activeMeta.paramType && (
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Validación topológica automática según especificación RFC 7946.
          </div>
        )}
      </div>

      {/* Preview Results Panel */}
      {cleaningPreview && (
        <div className="p-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-amber-600 dark:text-amber-300 text-[11px]">
              Vista previa de limpieza
            </span>
            <button
              type="button"
              onClick={() => setCleaningPreview(null)}
              className="text-zinc-400 hover:text-zinc-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-zinc-700 dark:text-zinc-200">{cleaningPreview.summary}</p>
          {cleaningPreview.details.length > 0 && (
            <ul className="space-y-0.5 text-[10px] font-mono text-zinc-500 dark:text-zinc-400 max-h-24 overflow-y-auto">
              {cleaningPreview.details.map((d, i) => (
                <li key={i} className="truncate">
                  • {d}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={handlePreview}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.04] hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-zinc-800 dark:text-zinc-200 font-medium transition-colors"
        >
          <Eye className="w-3.5 h-3.5 text-teal-500" />
          <span>Previsualizar</span>
        </button>

        <button
          type="button"
          disabled={activeLayer.locked}
          onClick={handleApply}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white font-medium disabled:opacity-40 transition-colors"
        >
          <Play className="w-3.5 h-3.5" />
          <span>Ejecutar</span>
        </button>
      </div>
    </div>
  );
}
