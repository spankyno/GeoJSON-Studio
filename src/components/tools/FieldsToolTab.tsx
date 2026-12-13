import { useMemo, useState } from 'react';
import { Calculator, Hash, Play } from 'lucide-react';
import { dataOperationsService } from '../../services/dataOperationsService';
import { collectLayerPropertyKeys, getFeatureKey } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { useT } from '../../i18n/react';
import { Trans } from '../../i18n/Trans';

export function FieldsToolTab() {
  const { t } = useT();
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const selectedFeatureIds = useStudioStore((s) => s.selectedFeatureIds);
  const replaceActiveLayerFeatures = useStudioStore((s) => s.replaceActiveLayerFeatures);
  const addOperationLog = useStudioStore((s) => s.addOperationLog);
  const addToast = useStudioStore((s) => s.addToast);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const allFields = collectLayerPropertyKeys(activeLayer);
  const numericFields = useMemo(() => {
    if (!activeLayer) return [];
    return allFields.filter((field) =>
      activeLayer.features.some((f) => typeof f.properties?.[field] === 'number')
    );
  }, [activeLayer, allFields]);

  // Field calculator state
  const [calcMode, setCalcMode] = useState<'create' | 'update' | 'rename' | 'delete' | 'cast'>('create');
  const [fieldName, setFieldName] = useState('pop_miles');
  const [existingField, setExistingField] = useState(allFields[0] ?? 'id');
  const [targetRename, setTargetRename] = useState('');
  const [targetType, setTargetType] = useState<'string' | 'number' | 'boolean'>('number');
  const [expression, setExpression] = useState('p.population ? Math.round(p.population / 1000) : 0');
  const [calcScope, setCalcScope] = useState<'all' | 'selected'>('all');

  // Decimal truncation state
  const [truncField, setTruncField] = useState(numericFields[0] ?? 'density');
  const [truncDecimals, setTruncDecimals] = useState(2);
  const [truncMethod, setTruncMethod] = useState<'round' | 'truncate'>('round');
  const [truncScope, setTruncScope] = useState<'all' | 'selected'>('all');

  if (!activeLayer) return null;

  const selectedSet = new Set(selectedFeatureIds);
  const activeTargetField = calcMode === 'create' ? fieldName : existingField;

  const calcPreview = dataOperationsService.applyFieldCalculation(
    activeLayer.features,
    {
      mode: calcMode,
      fieldName: activeTargetField,
      targetName: targetRename,
      targetType,
      expression,
      scope: calcScope,
    },
    selectedSet
  );

  const truncPreview = dataOperationsService.applyDecimalTruncation(
    activeLayer.features,
    {
      fieldName: truncField || numericFields[0] || '',
      decimals: truncDecimals,
      method: truncMethod,
      scope: truncScope,
    },
    selectedSet
  );

  const handleApplyFieldCalc = () => {
    if (activeLayer.locked) {
      addToast({ type: 'warning', title: t('common.capa_bloqueada') });
      return;
    }
    if (calcPreview.error) {
      addToast({ type: 'error', title: t('fields.error_en_expresion'), message: calcPreview.error });
      return;
    }
    replaceActiveLayerFeatures(
      calcPreview.updatedFeatures,
      t('fields.calculadora_de_campos', { calcMode }),
      t('fields.operacion_aplicada_sobre_el_campo', { calcMode, activeTargetField })
    );
    addOperationLog({
      category: 'fields',
      title: t('fields.calculadora_de_campos', { calcMode }),
      detail: t('fields.campo_procesado', { field: activeTargetField, scope: calcScope === 'all' ? t('fields.todos') : t('fields.seleccion') }),
      status: 'success',
      affectedRecords: activeLayer.features.length,
    });
    addToast({ type: 'success', title: t('fields.calculadora_aplicada_correctamente') });
  };

  const handleApplyTruncation = () => {
    if (activeLayer.locked) {
      addToast({ type: 'warning', title: t('common.capa_bloqueada') });
      return;
    }
    replaceActiveLayerFeatures(
      truncPreview.updatedFeatures,
      t('fields.de_decimales', { value: truncMethod === 'round' ? t('fields.redondeo') : t('fields.truncado') }),
      t('fields.campo_ajustado', { field: truncField, decimals: truncDecimals })
    );
    addOperationLog({
      category: 'fields',
      title: t('fields.ajuste_de_decimales'),
      detail: t('fields.decimales_metodo', { field: truncField, decimals: truncDecimals, method: truncMethod }),
      status: 'success',
      affectedRecords: truncPreview.previewSamples.length,
    });
    addToast({ type: 'success', title: t('fields.decimales_ajustados_en', { truncField }) });
  };

  const insertHelper = (snippet: string) => {
    setExpression((prev) => `${prev ? prev + ' ' : ''}${snippet}`);
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Section 1: Field Calculator */}
      <section className="space-y-2.5 pb-4 border-b border-zinc-200 dark:border-white/[0.08]">
        <div className="flex items-center gap-1.5">
          <Calculator className="w-3.5 h-3.5 text-sky-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
            {t('fields.calculadora_de_campos_2')}
          </h3>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-5 gap-1 p-1 rounded-md bg-zinc-200/70 dark:bg-[#111317]">
          {(
            [
              ['create', t('fields.crear')],
              ['update', t('fields.calc')],
              ['rename', t('fields.renom')],
              ['cast', t('fields.tipo')],
              ['delete', t('fields.borrar')],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              onClick={() => setCalcMode(m)}
              className={`py-1 rounded text-[10px] font-medium transition-colors ${
                calcMode === m
                  ? 'bg-white dark:bg-[#222733] text-sky-500 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {calcMode === 'create' ? (
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              {t('fields.nombre_del_nuevo_campo')}
            </label>
            <input
              type="text"
              value={fieldName}
              onChange={(e) => setFieldName(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] font-mono text-xs outline-none focus:border-sky-500"
            />
          </div>
        ) : (
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              {t('fields.campo_existente')}
            </label>
            <select
              value={existingField}
              onChange={(e) => setExistingField(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-xs outline-none"
            >
              {allFields.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
        )}

        {calcMode === 'rename' && (
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              {t('fields.nuevo_nombre')}
            </label>
            <input
              type="text"
              value={targetRename}
              onChange={(e) => setTargetRename(e.target.value)}
              placeholder="nuevo_nombre_campo"
              className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] font-mono text-xs outline-none focus:border-sky-500"
            />
          </div>
        )}

        {calcMode === 'cast' && (
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              {t('fields.convertir_tipo_de_dato_a')}
            </label>
            <select
              value={targetType}
              onChange={(e) => setTargetType(e.target.value as typeof targetType)}
              className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-xs outline-none"
            >
              <option value="string">{t('fields.texto_string')}</option>
              <option value="number">{t('fields.numerico_number')}</option>
              <option value="boolean">{t('fields.booleano_boolean')}</option>
            </select>
          </div>
        )}

        {(calcMode === 'create' || calcMode === 'update') && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
              <span><Trans k="fields.expresion_js_p" tags={{ code: (c) => <code className="text-sky-500">{c}</code> }} /></span>
            </div>
            <textarea
              rows={2}
              value={expression}
              onChange={(e) => setExpression(e.target.value)}
              className="w-full p-2 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] font-mono text-[11px] text-teal-600 dark:text-teal-300 outline-none focus:border-sky-500"
            />
            {/* Quick math/text/conditional helper chips */}
            <div className="flex flex-wrap gap-1">
              {[
                { label: t('fields.matematica'), code: 'Math.round(p.area_km2 * 100)' },
                { label: t('fields.texto'), code: "String(p.name ?? '').toUpperCase()" },
                { label: t('fields.condicional'), code: "p.population > 150000 ? 'Alta' : 'Media'" },
              ].map((h) => (
                <button
                  key={h.label}
                  type="button"
                  onClick={() => setExpression(h.code)}
                  className="px-2 py-0.5 rounded border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-sky-500/10 text-[10px] text-zinc-600 dark:text-zinc-300"
                >
                  {h.label}
                </button>
              ))}
              {allFields.slice(0, 3).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => insertHelper(`p.${f}`)}
                  className="px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-white/[0.06] font-mono text-[10px] text-sky-600 dark:text-sky-400"
                >
                  p.{f}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Scope */}
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-zinc-500 dark:text-zinc-400">{t('fields.aplicar_a')}</span>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                checked={calcScope === 'all'}
                onChange={() => setCalcScope('all')}
                className="accent-sky-500"
              />
              <span>{t('fields.todos_2', { featuresCount: activeLayer.features.length })}</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                disabled={selectedFeatureIds.length === 0}
                checked={calcScope === 'selected'}
                onChange={() => setCalcScope('selected')}
                className="accent-sky-500"
              />
              <span className={selectedFeatureIds.length === 0 ? 'opacity-40' : ''}>{t('fields.seleccion_2', { selectedFeatureIdsCount: selectedFeatureIds.length })}</span>
            </label>
          </div>
        </div>

        {/* Preview Box */}
        {calcPreview.error ? (
          <div className="p-2 rounded bg-rose-500/10 border border-rose-500/30 text-rose-500 text-[11px]">
            {calcPreview.error}
          </div>
        ) : (
          calcMode !== 'delete' && (
            <div className="p-2 rounded-md border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#12151b] space-y-1">
              <div className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                {t('fields.previsualizacion_primeros_3_registro')}
              </div>
              {calcPreview.previewValues.slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between text-[11px] font-mono tabular-nums"
                >
                  <span className="text-zinc-400">#{item.id}</span>
                  <span className="text-teal-500 truncate max-w-[180px]">
                    {item.value === null || item.value === undefined
                      ? 'null'
                      : String(item.value)}
                  </span>
                </div>
              ))}
            </div>
          )
        )}

        <button
          type="button"
          disabled={activeLayer.locked}
          onClick={handleApplyFieldCalc}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white font-medium disabled:opacity-40 transition-colors"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{t('fields.ejecutar_calculo')}</span>
        </button>
      </section>

      {/* Section 2: Decimal Truncation / Rounding */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-1.5">
          <Hash className="w-3.5 h-3.5 text-teal-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
            {t('fields.truncado_de_decimales')}
          </h3>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              {t('fields.campo_numerico')}
            </label>
            <select
              value={truncField}
              onChange={(e) => setTruncField(e.target.value)}
              className="w-full px-2 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-xs outline-none"
            >
              {numericFields.length === 0 ? (
                <option value="">{t('fields.sin_campos_numericos')}</option>
              ) : (
                numericFields.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              {t('fields.decimales_0_8')}
            </label>
            <input
              type="number"
              min={0}
              max={8}
              value={truncDecimals}
              onChange={(e) => setTruncDecimals(Math.max(0, Math.min(8, Number(e.target.value))))}
              className="w-full px-2 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] font-mono tabular-nums text-xs outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setTruncMethod('round')}
            className={`py-1.5 rounded-md border text-[11px] font-medium ${
              truncMethod === 'round'
                ? 'border-sky-500/45 bg-sky-500/10 text-sky-500'
                : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300'
            }`}
          >
            {t('fields.redondear')}
          </button>
          <button
            type="button"
            onClick={() => setTruncMethod('truncate')}
            className={`py-1.5 rounded-md border text-[11px] font-medium ${
              truncMethod === 'truncate'
                ? 'border-sky-500/45 bg-sky-500/10 text-sky-500'
                : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300'
            }`}
          >
            {t('fields.truncar')}
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px]">
          <span className="text-zinc-500 dark:text-zinc-400">{t('fields.ambito')}</span>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                checked={truncScope === 'all'}
                onChange={() => setTruncScope('all')}
                className="accent-teal-500"
              />
              <span>{t('fields.todos_3')}</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                disabled={selectedFeatureIds.length === 0}
                checked={truncScope === 'selected'}
                onChange={() => setTruncScope('selected')}
                className="accent-teal-500"
              />
              <span className={selectedFeatureIds.length === 0 ? 'opacity-40' : ''}>{t('fields.seleccion_2', { selectedFeatureIdsCount: selectedFeatureIds.length })}</span>
            </label>
          </div>
        </div>

        {truncPreview.previewSamples.length > 0 && (
          <div className="p-2 rounded-md border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#12151b] space-y-1">
            <div className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
              {t('fields.vista_previa_campo', { field: truncField })}
            </div>
            {truncPreview.previewSamples.slice(0, 3).map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between text-[11px] font-mono tabular-nums"
              >
                <span className="text-zinc-400">{String(s.before)}</span>
                <span className="text-zinc-500">→</span>
                <span className="text-teal-500 font-medium">{String(s.after)}</span>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          disabled={activeLayer.locked || numericFields.length === 0}
          onClick={handleApplyTruncation}
          className="w-full py-1.5 rounded-md border border-teal-500/40 bg-teal-500/10 hover:bg-teal-500/20 text-teal-600 dark:text-teal-300 font-medium disabled:opacity-40 transition-colors"
        >
          {t('fields.aplicar_ajuste_decimal')}
        </button>
      </section>
    </div>
  );
}
