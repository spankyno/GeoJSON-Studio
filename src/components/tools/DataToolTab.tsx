import { useRef, useState } from 'react';
import {
  Copy,
  CopyMinus,
  Filter,
  FolderPlus,
  HelpCircle,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { dataOperationsService } from '../../services/dataOperationsService';
import { filterAsync } from '../../services/geoWorkerClient';
import { fileService } from '../../services/fileService';
import { collectLayerPropertyKeys, getFeatureKey } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { useT } from '../../i18n/react';

const FILTER_EXAMPLES = [
  'feature.properties.population > 150000',
  "feature.geometry.type === 'Polygon'",
  "feature.properties.name?.includes('Madrid') || feature.properties.zone === 'Almendra Central'",
  'feature.properties.population === null',
];

export function DataToolTab() {
  const { t } = useT();
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const selectedFeatureIds = useStudioStore((s) => s.selectedFeatureIds);
  const filterExpression = useStudioStore((s) => s.filterExpression);
  const filteredFeatureIds = useStudioStore((s) => s.filteredFeatureIds);

  const importLayers = useStudioStore((s) => s.importLayers);
  const invertSelection = useStudioStore((s) => s.invertSelection);
  const duplicateSelectedFeatures = useStudioStore((s) => s.duplicateSelectedFeatures);
  const deleteSelectedFeatures = useStudioStore((s) => s.deleteSelectedFeatures);
  const setSelectedFeatureIds = useStudioStore((s) => s.setSelectedFeatureIds);
  const setFilterResult = useStudioStore((s) => s.setFilterResult);
  const replaceActiveLayerFeatures = useStudioStore((s) => s.replaceActiveLayerFeatures);
  const addOperationLog = useStudioStore((s) => s.addOperationLog);
  const addToast = useStudioStore((s) => s.addToast);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const propertyKeys = collectLayerPropertyKeys(activeLayer);

  const fileRef = useRef<HTMLInputElement>(null);
  const [condField, setCondField] = useState(propertyKeys[0] ?? 'id');
  const [condOp, setCondOp] = useState<'=' | '!=' | '>' | '<' | 'contains' | 'isnull'>('>');
  const [condVal, setCondVal] = useState('140000');

  const [exprDraft, setExprDraft] = useState(filterExpression || FILTER_EXAMPLES[0]);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  if (!activeLayer) return null;

  const handleMultiImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const parsed = await fileService.parseImportFiles(files, layers.length);
      importLayers(parsed);
    } catch (err) {
      addToast({
        type: 'error',
        title: t('data.error_de_importacion'),
        message: err instanceof Error ? err.message : t('data.archivo_invalido'),
      });
    }
  };

  const handleSelectByCondition = () => {
    const matched: string[] = [];
    activeLayer.features.forEach((f, idx) => {
      const val = f.properties?.[condField];
      let ok = false;
      if (condOp === 'isnull') ok = val === null || val === undefined || val === '';
      else if (condOp === 'contains')
        ok = String(val ?? '').toLowerCase().includes(condVal.toLowerCase());
      else if (condOp === '=') ok = String(val) === condVal;
      else if (condOp === '!=') ok = String(val) !== condVal;
      else if (condOp === '>') ok = Number(val) > Number(condVal);
      else if (condOp === '<') ok = Number(val) < Number(condVal);

      if (ok) matched.push(getFeatureKey(f, idx));
    });
    setSelectedFeatureIds(matched);
    addToast({
      type: 'info',
      title: t('data.seleccion_por_condicion'),
      message: t('data.registros_coincidentes', { count: matched.length }),
    });
  };

  const handleRemoveDuplicates = () => {
    const seen = new Set<string>();
    const unique = activeLayer.features.filter((f) => {
      const sig = JSON.stringify({ g: f.geometry, p: f.properties });
      if (seen.has(sig)) return false;
      seen.add(sig);
      return true;
    });
    const removed = activeLayer.features.length - unique.length;
    if (removed === 0) {
      addToast({ type: 'info', title: t('data.no_se_encontraron_registros_duplicad') });
      return;
    }
    replaceActiveLayerFeatures(
      unique,
      t('data.eliminar_duplicados'),
      t('data.duplicados_eliminados_detalle', { count: removed })
    );
    addOperationLog({
      category: 'data',
      title: t('data.eliminar_registros_duplicados'),
      detail: t('data.registros_eliminados_en', { removed, name: activeLayer.name }),
      status: 'success',
      affectedRecords: removed,
    });
    addToast({ type: 'success', title: t('data.duplicados_eliminados', { count: removed }) });
  };

  const handleApplyJsFilter = () => {
    void (async () => {
      const { matchingIds, error } = await filterAsync(activeLayer.features, exprDraft);
      if (error) {
        setFilterError(error);
        return;
      }
      setFilterError(null);
      setFilterResult(exprDraft, matchingIds);
      addOperationLog({
        category: 'data',
        title: t('data.filtro_avanzado_js'),
        detail: t('data.de_registros_visibles', { matchingIdsCount: matchingIds.length, featuresCount: activeLayer.features.length }),
        status: 'success',
        affectedRecords: matchingIds.length,
      });
    })();
  };

  const handleClearFilter = () => {
    setFilterError(null);
    setFilterResult('', null);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Import GeoJSON/JSON */}
      <section className="space-y-2 pb-3 border-b border-zinc-200 dark:border-white/[0.07]">
        <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
          {t('data.importacion_de_datos')}
        </h3>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
          {t('data.carga_uno_o_varios_archivos')}
        </p>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".geojson,.json,.topojson,.csv,.kml,.gpx,application/geo+json,application/json,text/csv,application/vnd.google-earth.kml+xml,application/gpx+xml"
          className="hidden"
          onChange={(e) => {
            handleMultiImport(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-dashed border-sky-500/40 bg-sky-500/5 hover:bg-sky-500/10 text-sky-600 dark:text-sky-400 font-medium transition-colors"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>{t('data.importar_archivos_multiple')}</span>
        </button>
      </section>

      {/* Selection & Record Actions */}
      <section className="space-y-2 pb-3 border-b border-zinc-200 dark:border-white/[0.07]">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
            {t('data.gestion_de_registros')}
          </h3>
          <span className="text-[11px] font-mono tabular-nums text-sky-500">
            {t('data.n_sel', { count: selectedFeatureIds.length })}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={invertSelection}
            className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-zinc-700 dark:text-zinc-200 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{t('data.invertir_sel')}</span>
          </button>

          <button
            type="button"
            disabled={selectedFeatureIds.length === 0 || activeLayer.locked}
            onClick={duplicateSelectedFeatures}
            className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-zinc-700 dark:text-zinc-200 disabled:opacity-40 transition-colors"
          >
            <Copy className="w-3 h-3" />
            <span>{t('data.duplicar_sel')}</span>
          </button>

          <button
            type="button"
            disabled={selectedFeatureIds.length === 0 || activeLayer.locked}
            onClick={deleteSelectedFeatures}
            className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-rose-500/30 bg-rose-500/5 hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 disabled:opacity-40 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            <span>{t('data.eliminar_sel')}</span>
          </button>

          <button
            type="button"
            disabled={activeLayer.locked}
            onClick={handleRemoveDuplicates}
            className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-zinc-700 dark:text-zinc-200 disabled:opacity-40 transition-colors"
          >
            <CopyMinus className="w-3 h-3" />
            <span>{t('data.sin_duplicados')}</span>
          </button>
        </div>
      </section>

      {/* Select by Condition */}
      <section className="space-y-2 pb-3 border-b border-zinc-200 dark:border-white/[0.07]">
        <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
          {t('data.seleccion_por_condicion')}
        </h3>
        <div className="grid grid-cols-3 gap-1.5">
          <select
            value={condField}
            onChange={(e) => setCondField(e.target.value)}
            className="col-span-1 px-2 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-zinc-800 dark:text-zinc-200 text-[11px] outline-none"
          >
            {propertyKeys.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>

          <select
            value={condOp}
            onChange={(e) => setCondOp(e.target.value as typeof condOp)}
            className="col-span-1 px-2 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-zinc-800 dark:text-zinc-200 text-[11px] outline-none"
          >
            <option value=">">{t('data.op_mayor')}</option>
            <option value="<">{t('data.op_menor')}</option>
            <option value="=">{t('data.op_igual')}</option>
            <option value="!=">{t('data.op_distinto')}</option>
            <option value="contains">{t('data.contiene')}</option>
            <option value="isnull">{t('data.es_nulo')}</option>
          </select>

          <input
            type="text"
            disabled={condOp === 'isnull'}
            value={condVal}
            onChange={(e) => setCondVal(e.target.value)}
            placeholder={t('data.valor')}
            className="col-span-1 px-2 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-zinc-800 dark:text-zinc-200 text-[11px] font-mono outline-none disabled:opacity-40"
          />
        </div>
        <button
          type="button"
          onClick={handleSelectByCondition}
          className="w-full py-1.5 rounded-md bg-zinc-200/80 dark:bg-white/[0.08] hover:bg-zinc-300 dark:hover:bg-white/[0.12] text-zinc-900 dark:text-zinc-100 font-medium transition-colors"
        >
          {t('data.seleccionar_coincidentes')}
        </button>
      </section>

      {/* Advanced JS Expression Filter */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-teal-500" />
            <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
              {t('data.filtrado_avanzado_js')}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowHelp((v) => !v)}
            className="text-zinc-400 hover:text-sky-400 flex items-center gap-1 text-[11px]"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>{t('data.ayuda')}</span>
          </button>
        </div>

        <textarea
          rows={3}
          value={exprDraft}
          onChange={(e) => setExprDraft(e.target.value)}
          placeholder="feature.properties.population > 5000"
          className="w-full p-2 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-zinc-900 dark:text-teal-300 font-mono text-[11px] outline-none focus:border-sky-500 resize-y"
        />

        {filterError && (
          <div className="p-2 rounded border border-rose-500/30 bg-rose-500/10 text-rose-500 dark:text-rose-400 text-[11px]">
            {filterError}
          </div>
        )}

        {filteredFeatureIds !== null && (
          <div className="flex items-center justify-between px-2 py-1 rounded bg-teal-500/10 border border-teal-500/25 text-teal-600 dark:text-teal-300 text-[11px]">
            <span>
              {t('data.filtro_activo')}{' '}<strong className="font-mono tabular-nums">{filteredFeatureIds.length}</strong> / {activeLayer.features.length}
            </span>
            <button
              type="button"
              onClick={handleClearFilter}
              className="hover:underline flex items-center gap-0.5"
            >
              <X className="w-3 h-3" />{' '}{t('data.quitar')}
            </button>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleApplyJsFilter}
            className="flex-1 py-1.5 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white font-medium transition-colors"
          >
            {t('data.aplicar_filtro')}
          </button>
          {filteredFeatureIds !== null && (
            <button
              type="button"
              onClick={handleClearFilter}
              className="px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
            >
              {t('data.limpiar')}
            </button>
          )}
        </div>

        {showHelp && (
          <div className="p-2.5 rounded-md border border-zinc-200 dark:border-white/[0.08] bg-zinc-100/70 dark:bg-[#111317] space-y-1.5 text-[11px]">
            <p className="font-medium text-zinc-700 dark:text-zinc-300">
              {t('data.ejemplos_de_expresiones_validas')}
            </p>
            {FILTER_EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setExprDraft(ex)}
                className="block w-full text-left px-2 py-1 rounded font-mono text-[10px] text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 truncate"
                title={ex}
              >
                {ex}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
