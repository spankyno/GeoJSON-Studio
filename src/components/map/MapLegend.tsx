import { useMemo } from 'react';
import { useStudioStore } from '../../store/useStudioStore';

export function MapLegend() {
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const activeLayer = layers.find((l) => l.id === activeLayerId);

  const items = useMemo(() => {
    if (!activeLayer?.style) {
      if (!activeLayer) return [];
      return [{ label: activeLayer.name, color: activeLayer.color }];
    }
    const style = activeLayer.style;
    if (style.mode === 'single') {
      return [{ label: activeLayer.name, color: style.singleColor || activeLayer.color }];
    }
    if (style.mode === 'categorized' && style.categories) {
      return Object.entries(style.categories)
        .slice(0, 16)
        .map(([label, color]) => ({ label, color }));
    }
    if (style.mode === 'graduated' && style.breaks && style.colors) {
      return style.colors.map((color, i) => {
        const lo = style.breaks![i];
        const hi = style.breaks![i + 1];
        const fmt = (n: number) =>
          Number.isFinite(n) ? (Math.abs(n) >= 1000 ? n.toFixed(0) : n.toFixed(2)) : String(n);
        return {
          label: `${fmt(lo)} – ${fmt(hi ?? lo)}`,
          color,
        };
      });
    }
    return [{ label: activeLayer.name, color: activeLayer.color }];
  }, [activeLayer]);

  if (!activeLayer || items.length === 0) return null;

  return (
    <div className="absolute bottom-14 left-3 z-20 max-w-[220px] rounded-lg border border-zinc-200/80 dark:border-white/10 bg-white/90 dark:bg-[#161a22]/92 backdrop-blur-sm shadow-lg px-2.5 py-2 text-[11px]">
      <div className="font-semibold text-zinc-800 dark:text-zinc-100 truncate mb-1.5">
        {activeLayer.name}
        {activeLayer.style?.field ? (
          <span className="font-normal text-zinc-500 dark:text-zinc-400"> · {activeLayer.style.field}</span>
        ) : null}
      </div>
      <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
        {items.map((it) => (
          <div key={it.label + it.color} className="flex items-center gap-2">
            <span
              className="w-3 h-3 rounded-sm border border-black/10 shrink-0"
              style={{ background: it.color }}
            />
            <span className="truncate text-zinc-600 dark:text-zinc-300 font-mono">{it.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
