import { useState } from 'react';
import { Eye, Play, Sparkles, X } from 'lucide-react';
import { cleanAsyncDetailed } from '../../services/geoWorkerClient';
import { geospatialService } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { CleaningOperationId } from '../../types/gis';
import { msg, type MessageKey } from '../../i18n';
import { useT } from '../../i18n/react';

interface CleaningToolMeta {
  id: CleaningOperationId;
  label: MessageKey;
  desc: MessageKey;
  paramType?: 'sliver' | 'snap' | 'duplicate' | 'gap';
}

const CLEANING_TOOLS: CleaningToolMeta[] = [
  {
    id: 'remove-slivers',
    label: msg('cleaning.eliminar_fragmentos_pequenos_slivers'),
    desc: msg('cleaning.une_cada_poligono_residual_por'),
    paramType: 'sliver',
  },
  {
    id: 'fix-self-intersections',
    label: msg('cleaning.corregir_auto_intersecciones'),
    desc: msg('cleaning.resuelve_cruces_en_anillos_de'),
    paramType: 'snap',
  },
  {
    id: 'detect-invalid',
    label: msg('cleaning.detectar_geometrias_invalidas'),
    desc: msg('cleaning.inspecciona_anillos_abiertos_coorden'),
  },
  {
    id: 'repair-polygons',
    label: msg('cleaning.reparar_poligonos'),
    desc: msg('cleaning.cierra_anillos_abiertos_y_corrige'),
  },
  {
    id: 'remove-empty',
    label: msg('cleaning.eliminar_geometrias_vacias'),
    desc: msg('cleaning.purga_registros_con_geometria_nula'),
  },
  {
    id: 'remove-duplicates',
    label: msg('data.eliminar_duplicados'),
    desc: msg('cleaning.suprime_geometrias_identicas_manteni'),
    paramType: 'duplicate',
  },
  {
    id: 'detect-overlapping-lines',
    label: msg('cleaning.detectar_lineas_superpuestas'),
    desc: msg('cleaning.localiza_lineas_que_van_por'),
    paramType: 'snap',
  },
  {
    id: 'merge-segments',
    label: msg('cleaning.unir_segmentos'),
    desc: msg('cleaning.fusiona_lineas_conectadas_dentro_de'),
    paramType: 'gap',
  },
  {
    id: 'remove-redundant-vertices',
    label: msg('cleaning.eliminar_vertices_redundantes'),
    desc: msg('cleaning.suprime_vertices_consecutivos_duplic'),
    paramType: 'snap',
  },
  {
    id: 'normalize-geometries',
    label: msg('cleaning.normalizar_geometrias'),
    desc: msg('cleaning.estandariza_orden_de_anillos_regla'),
  },
];

export function CleaningToolTab() {
  const { t } = useT();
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
      title: t('cleaning.diagnostico_completado'),
      message: res.summary,
    });
  };

  const handleApply = () => {
    if (activeLayer.locked) {
      addToast({ type: 'warning', title: t('common.capa_bloqueada') });
      return;
    }
    startTaskWithProgress(t('cleaning.ejecutando', { label: t(activeMeta.label) }), () => {
      void (async () => {
        const preview = geospatialService.previewCleaning(
          activeLayer.features,
          selectedOp,
          cleaningParams,
          activeLayer.crs
        );
        const report = await cleanAsyncDetailed(
          activeLayer.features,
          selectedOp,
          cleaningParams,
          undefined,
          activeLayer.crs
        );
        const extra = [...report.notes, ...report.warnings].join(' ');
        const summary = extra ? `${preview.summary} ${extra}` : preview.summary;
        replaceActiveLayerFeatures(report.features, t(activeMeta.label), summary);
        setCleaningPreview(null);
        const hasWarnings = report.warnings.length > 0;
        addOperationLog({
          category: 'cleaning',
          title: t(activeMeta.label),
          detail: summary,
          status: hasWarnings ? 'warning' : 'success',
          affectedRecords: preview.affectedCount,
        });
        addToast({
          type: hasWarnings ? 'warning' : 'success',
          title: hasWarnings ? t('cleaning.limpieza_aplicada_con_avisos') : t('cleaning.limpieza_aplicada'),
          message: hasWarnings ? report.warnings.join(' ') : summary,
        });
      })();
    });
  };

  return (
    <div className="space-y-3.5 text-xs">
      <div className="flex items-center gap-1.5">
        <Sparkles className="w-3.5 h-3.5 text-teal-500" />
        <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
          {t('cleaning.limpieza_geometrica_y_topologia')}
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
              <div className="font-medium leading-snug">{t(tool.label)}</div>
              {isSelected && (
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 leading-snug">
                  {t(tool.desc)}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Contextual Parameters */}
      <div className="p-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#12151b] space-y-2.5">
        <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
          {t('cleaning.parametros_de_operacion')}
        </div>

        {activeMeta.paramType === 'sliver' && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
              <span>{t('cleaning.umbral_de_area_minima_ha')}</span>
              <span className="font-mono tabular-nums text-sky-500">
                {cleaningParams.sliverAreaThreshold}{' '}{t('cleaning.ha')}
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
              <span>{t('cleaning.tolerancia_de_ajuste_m')}</span>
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
              <span>{t('cleaning.distancia_max_de_union_m')}</span>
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
              <span className="text-zinc-600 dark:text-zinc-300">{t('cleaning.comparar_geometria')}</span>
              <input
                type="checkbox"
                checked={cleaningParams.duplicateCheckGeometry}
                onChange={(e) => setCleaningParams({ duplicateCheckGeometry: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-zinc-600 dark:text-zinc-300">{t('cleaning.comparar_atributos_exactos')}</span>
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
            {t('cleaning.validacion_topologica_automatica_seg')}
          </div>
        )}
      </div>

      {/* Preview Results Panel */}
      {cleaningPreview && (
        <div className="p-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-amber-600 dark:text-amber-300 text-[11px]">
              {t('cleaning.vista_previa_de_limpieza')}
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
          <span>{t('cleaning.previsualizar')}</span>
        </button>

        <button
          type="button"
          disabled={activeLayer.locked}
          onClick={handleApply}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white font-medium disabled:opacity-40 transition-colors"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{t('cleaning.ejecutar')}</span>
        </button>
      </div>
    </div>
  );
}
