import { collectLayerPropertyKeys } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { useT } from '../../i18n/react';
import { formatDecimal } from '../../i18n/format';

export function StatsBottomTab() {
  const { t } = useT();
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const activeLayer = layers.find((l) => l.id === activeLayerId);

  if (!activeLayer) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-zinc-400">
        {t('statsBottom.selecciona_una_capa_para_ver')}
      </div>
    );
  }

  const fields = collectLayerPropertyKeys(activeLayer);
  const numericStats = fields
    .map((field) => {
      const vals = activeLayer.features
        .map((f) => f.properties?.[field])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (vals.length === 0) return null;
      const sum = vals.reduce((a, b) => a + b, 0);
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const mean = sum / vals.length;
      const nulls = activeLayer.features.length - vals.length;
      return { field, count: vals.length, nulls, min, max, mean, sum };
    })
    .filter(Boolean) as Array<{
    field: string;
    count: number;
    nulls: number;
    min: number;
    max: number;
    mean: number;
    sum: number;
  }>;

  return (
    <div className="h-full overflow-auto bg-white dark:bg-[#12151b] p-3">
      {numericStats.length === 0 ? (
        <div className="py-8 text-center text-xs text-zinc-400">
          {t('statsBottom.la_capa_activa_no_contiene')}
        </div>
      ) : (
        <table className="w-full border-collapse text-left text-xs font-mono tabular-nums">
          <thead className="bg-zinc-100 dark:bg-[#1a1e26] text-[11px] text-zinc-600 dark:text-zinc-300">
            <tr>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08]">{t('common.campo')}</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">{t('statsBottom.validos')}</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">{t('statsBottom.nulos')}</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">{t('statsBottom.minimo')}</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">{t('statsBottom.maximo')}</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">{t('statsBottom.media')}</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">{t('statsBottom.suma')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05] text-[11px]">
            {numericStats.map((s) => (
              <tr key={s.field} className="hover:bg-zinc-50 dark:hover:bg-white/[0.03]">
                <td className="px-3 py-1.5 border border-zinc-200/70 dark:border-white/[0.06] font-semibold text-sky-600 dark:text-sky-400">
                  {s.field}
                </td>
                <td className="px-3 py-1.5 border border-zinc-200/70 dark:border-white/[0.06] text-right">
                  {s.count}
                </td>
                <td
                  className={`px-3 py-1.5 border border-zinc-200/70 dark:border-white/[0.06] text-right ${
                    s.nulls > 0 ? 'text-amber-500' : 'text-zinc-400'
                  }`}
                >
                  {s.nulls}
                </td>
                <td className="px-3 py-1.5 border border-zinc-200/70 dark:border-white/[0.06] text-right">
                  {formatDecimal(s.min, 2)}
                </td>
                <td className="px-3 py-1.5 border border-zinc-200/70 dark:border-white/[0.06] text-right">
                  {formatDecimal(s.max, 2)}
                </td>
                <td className="px-3 py-1.5 border border-zinc-200/70 dark:border-white/[0.06] text-right text-teal-500">
                  {formatDecimal(s.mean, 2)}
                </td>
                <td className="px-3 py-1.5 border border-zinc-200/70 dark:border-white/[0.06] text-right">
                  {formatDecimal(s.sum, 2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
