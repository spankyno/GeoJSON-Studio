import { memo, useMemo } from 'react';
import { useStudioStore } from '../../store/useStudioStore';
import { computeScaleBar } from './mapMath';

export const ScaleBarBadge = memo(function ScaleBarBadge() {
  const mapCenter = useStudioStore((s) => s.mapCenter);
  const mapZoom = useStudioStore((s) => s.mapZoom);
  const bar = useMemo(() => computeScaleBar(mapCenter, mapZoom), [mapCenter, mapZoom]);
  return (
    <div className="absolute bottom-2.5 left-3 z-10 flex items-center gap-2 px-2.5 py-1 rounded bg-white/85 dark:bg-[#171a21]/85 border border-zinc-200/80 dark:border-white/[0.08] text-[10px] font-mono tabular-nums text-zinc-700 dark:text-zinc-300 pointer-events-none">
      <div className="h-1.5 border-x border-b border-zinc-700 dark:border-zinc-300" style={{ width: `${bar.widthPx}px` }} />
      <span>{bar.label}</span>
    </div>
  );
});
