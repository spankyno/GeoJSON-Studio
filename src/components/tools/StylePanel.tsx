import { Palette } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  buildCategorizedStyle,
  buildGraduatedStyle,
  DEFAULT_PALETTE,
} from '../../core/style/classifier';
import { collectLayerPropertyKeys } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { GraduatedMethod, StyleMode } from '../../types/gis';
import { useT } from '../../i18n/react';

export function StylePanel() {
  const { t } = useT();
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const setLayerStyle = useStudioStore((s) => s.setLayerStyle);
  const setLayerColor = useStudioStore((s) => s.setLayerColor);
  const addToast = useStudioStore((s) => s.addToast);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const fields = useMemo(() => collectLayerPropertyKeys(activeLayer), [activeLayer]);

  const [mode, setMode] = useState<StyleMode>(activeLayer?.style?.mode ?? 'single');
  const [field, setField] = useState(activeLayer?.style?.field ?? fields[0] ?? '');
  const [method, setMethod] = useState<GraduatedMethod>(
    activeLayer?.style?.method ?? 'quantile'
  );
  const [classCount, setClassCount] = useState(activeLayer?.style?.classCount ?? 5);

  if (!activeLayer) return null;

  const apply = () => {
    if (mode === 'single') {
      setLayerStyle(activeLayer.id, { mode: 'single', singleColor: activeLayer.color });
      addToast({ type: 'success', title: t('style.estilo_unico_aplicado') });
      return;
    }
    if (!field) {
      addToast({ type: 'warning', title: t('style.elige_un_campo') });
      return;
    }
    if (mode === 'categorized') {
      const style = buildCategorizedStyle(activeLayer.features, field);
      setLayerStyle(activeLayer.id, style);
      addToast({
        type: 'success',
        title: t('style.estilo_categorizado'),
        message: t('style.clases_en', { itemCount: Object.keys(style.categories ?? {}).length, field }),
      });
      return;
    }
    const style = buildGraduatedStyle(activeLayer.features, field, classCount, method);
    setLayerStyle(activeLayer.id, style);
    addToast({
      type: 'success',
      title: t('style.estilo_graduado'),
      message: t('style.intervalos_en', { value: style.colors?.length ?? 0, method, field }),
    });
  };

  const legend =
    activeLayer.style?.mode === 'categorized'
      ? Object.entries(activeLayer.style.categories ?? {}).slice(0, 12)
      : activeLayer.style?.mode === 'graduated' && activeLayer.style.breaks && activeLayer.style.colors
        ? activeLayer.style.colors.map((c, i) => {
            const lo = activeLayer.style!.breaks![i];
            const hi = activeLayer.style!.breaks![i + 1];
            return [`${lo?.toFixed?.(2) ?? lo} – ${hi?.toFixed?.(2) ?? hi}`, c] as [string, string];
          })
        : [];

  return (
    <section className="space-y-2.5 pt-1 border-t border-zinc-200 dark:border-white/[0.06]">
      <div className="flex items-center gap-1.5">
        <Palette className="w-3.5 h-3.5 text-teal-500" />
        <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">{t('style.simbologia')}</h3>
      </div>

      <div className="space-y-1.5">
        <label className="text-[11px] text-zinc-500">{t('style.modo')}</label>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              ['single', t('style.unico')],
              ['categorized', t('style.categorias')],
              ['graduated', t('style.graduado')],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`py-1.5 rounded-md border text-[11px] font-medium transition-colors ${
                mode === id
                  ? 'border-sky-500/50 bg-sky-500/10 text-zinc-900 dark:text-white'
                  : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'single' && (
        <div className="flex items-center gap-2">
          <label className="text-[11px] text-zinc-500">{t('style.color')}</label>
          <input
            type="color"
            value={activeLayer.color}
            onChange={(e) => setLayerColor(activeLayer.id, e.target.value)}
            className="h-7 w-10 rounded border border-zinc-200 dark:border-white/10 bg-transparent cursor-pointer"
          />
        </div>
      )}

      {mode !== 'single' && (
        <>
          <div className="space-y-1">
            <label className="text-[11px] text-zinc-500">{t('common.campo')}</label>
            <select
              value={field}
              onChange={(e) => setField(e.target.value)}
              className="w-full px-2 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-xs"
            >
              {fields.length === 0 && <option value="">{t('style.sin_campos')}</option>}
              {fields.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
          {mode === 'graduated' && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-500">{t('style.metodo')}</label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as GraduatedMethod)}
                  className="w-full px-2 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-xs"
                >
                  <option value="quantile">{t('style.cuantiles')}</option>
                  <option value="equal-interval">{t('style.intervalos_iguales')}</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-500">{t('style.clases')}</label>
                <input
                  type="number"
                  min={2}
                  max={12}
                  value={classCount}
                  onChange={(e) => setClassCount(Math.max(2, Math.min(12, Number(e.target.value) || 5)))}
                  className="w-full px-2 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-xs"
                />
              </div>
            </div>
          )}
        </>
      )}

      <button
        type="button"
        onClick={apply}
        className="w-full py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors"
      >
        {t('style.aplicar_estilo')}
      </button>

      {legend.length > 0 && (
        <div className="space-y-1 pt-1">
          <div className="text-[10px] uppercase tracking-wide text-zinc-500">{t('style.leyenda')}</div>
          <div className="space-y-0.5 max-h-36 overflow-y-auto">
            {legend.map(([label, color]) => (
              <div key={label} className="flex items-center gap-2 text-[11px]">
                <span
                  className="w-3 h-3 rounded-sm border border-black/10 shrink-0"
                  style={{ background: color }}
                />
                <span className="truncate text-zinc-600 dark:text-zinc-300 font-mono">{label}</span>
              </div>
            ))}
          </div>
          <div className="flex gap-1 pt-1">
            {DEFAULT_PALETTE.slice(0, 8).map((c) => (
              <span key={c} className="w-3 h-3 rounded-sm" style={{ background: c }} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
