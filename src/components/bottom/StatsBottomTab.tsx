import { collectLayerPropertyKeys } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';

export function StatsBottomTab() {
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const activeLayer = layers.find((l) => l.id === activeLayerId);

  if (!activeLayer) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-zinc-400">
        Selecciona una capa para ver estadísticas detalladas.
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
          La capa activa no contiene campos numéricos para análisis estadístico.
        </div>
      ) : (
        <table className="w-full border-collapse text-left text-xs font-mono tabular-nums">
          <thead className="bg-zinc-100 dark:bg-[#1a1e26] text-[11px] text-zinc-600 dark:text-zinc-300">
            <tr>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08]">Campo</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">Válidos</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">Nulos</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">Mínimo</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">Máximo</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">Media</th>
              <th className="px-3 py-2 border border-zinc-200 dark:border-white/[0.08] text-right">Suma</th>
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
                  {s.min.toLocaleString('es-ES', { maximumFractionDigits: 2 })}
                </td>
                <td className="px-3 py-1.5 border border-zinc-200/70 dark:border-white/[0.06] text-right">
                  {s.max.toLocaleString('es-ES', { maximumFractionDigits: 2 })}
                </td>
                <td className="px-3 py-1.5 border border-zinc-200/70 dark:border-white/[0.06] text-right text-teal-500">
                  {s.mean.toLocaleString('es-ES', { maximumFractionDigits: 2 })}
                </td>
                <td className="px-3 py-1.5 border border-zinc-200/70 dark:border-white/[0.06] text-right">
                  {s.sum.toLocaleString('es-ES', { maximumFractionDigits: 2 })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
