import { BarChart3 } from 'lucide-react';
import { collectLayerPropertyKeys, geospatialService } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';

export function StatsToolTab() {
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const setActiveBottomTab = useStudioStore((s) => s.setActiveBottomTab);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  if (!activeLayer) return null;

  const totalVertices = geospatialService.countLayerVertices(activeLayer.features);
  const bytes = geospatialService.estimateLayerBytes(activeLayer.features);
  const fields = collectLayerPropertyKeys(activeLayer);

  const geomBreakdown = activeLayer.features.reduce<Record<string, number>>((acc, f) => {
    const t = f.geometry?.type ?? 'Null';
    acc[t] = (acc[t] || 0) + 1;
    return acc;
  }, {});

  const nullCounts = fields.map((field) => {
    const nulls = activeLayer.features.filter(
      (f) => f.properties?.[field] === null || f.properties?.[field] === undefined || f.properties?.[field] === ''
    ).length;
    return { field, nulls };
  });

  return (
    <div className="space-y-4 text-xs">
      <div className="flex items-center gap-1.5">
        <BarChart3 className="w-3.5 h-3.5 text-sky-500" />
        <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
          Resumen de capa activa
        </h3>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="p-2.5 rounded-md border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#12151b]">
          <div className="text-[11px] text-zinc-400">Registros</div>
          <div className="text-base font-semibold font-mono tabular-nums text-zinc-900 dark:text-white mt-0.5">
            {activeLayer.features.length}
          </div>
        </div>
        <div className="p-2.5 rounded-md border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#12151b]">
          <div className="text-[11px] text-zinc-400">Vértices</div>
          <div className="text-base font-semibold font-mono tabular-nums text-sky-500 mt-0.5">
            {totalVertices.toLocaleString('es-ES')}
          </div>
        </div>
        <div className="p-2.5 rounded-md border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#12151b]">
          <div className="text-[11px] text-zinc-400">Peso GeoJSON</div>
          <div className="text-sm font-semibold font-mono tabular-nums text-teal-500 mt-0.5">
            {geospatialService.formatBytes(bytes)}
          </div>
        </div>
        <div className="p-2.5 rounded-md border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#12151b]">
          <div className="text-[11px] text-zinc-400">Atributos</div>
          <div className="text-sm font-semibold font-mono tabular-nums text-zinc-900 dark:text-white mt-0.5">
            {fields.length} campos
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
          Distribución geométrica
        </div>
        {Object.entries(geomBreakdown).map(([type, count]) => (
          <div key={type} className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-500 dark:text-zinc-400">{type}</span>
            <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">{count}</span>
          </div>
        ))}
      </div>

      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
          Calidad de atributos (nulos)
        </div>
        <div className="space-y-1 max-h-36 overflow-y-auto">
          {nullCounts.map((item) => (
            <div key={item.field} className="flex items-center justify-between text-[11px]">
              <span className="font-mono text-zinc-500 dark:text-zinc-400 truncate">
                {item.field}
              </span>
              <span
                className={`font-mono tabular-nums ${
                  item.nulls > 0 ? 'text-amber-500' : 'text-zinc-500'
                }`}
              >
                {item.nulls} nulos
              </span>
            </div>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setActiveBottomTab('estadisticas')}
        className="w-full py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-sky-600 dark:text-sky-400 font-medium transition-colors"
      >
        Ver análisis estadístico completo
      </button>
    </div>
  );
}
