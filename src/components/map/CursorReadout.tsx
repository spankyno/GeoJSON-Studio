import { memo } from 'react';
import { useStudioStore } from '../../store/useStudioStore';
import { useT } from '../../i18n/react';

/** Cursor coordinates + zoom. Isolated so pointer moves re-render only this badge. */
export const CursorReadout = memo(function CursorReadout() {
  const { t } = useT();
  const cursorCoords = useStudioStore((s) => s.cursorCoords);
  const mapZoom = useStudioStore((s) => s.mapZoom);
  const precision = useStudioStore((s) => s.preferences.coordinatePrecision);
  const crs = useStudioStore((s) => s.layers.find((l) => l.id === s.activeLayerId)?.crs ?? 'EPSG:4326');

  return (
    <div className="absolute bottom-2.5 right-3 z-10 flex items-center gap-2.5 px-2.5 py-1 rounded bg-white/85 dark:bg-[#171a21]/85 border border-zinc-200/80 dark:border-white/[0.08] text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-300 pointer-events-none">
      <span>
        {t('cursorReadout.lon')} {cursorCoords[0].toFixed(precision)}°
      </span>
      <span className="text-zinc-400">·</span>
      <span>
        {t('cursorReadout.lat')} {cursorCoords[1].toFixed(precision)}°
      </span>
      <span className="text-zinc-400 hidden sm:inline">·</span>
      <span className="hidden sm:inline text-sky-600 dark:text-sky-400">Z {mapZoom.toFixed(1)}</span>
      <span className="text-zinc-400 hidden md:inline">·</span>
      <span className="hidden md:inline text-zinc-500 dark:text-zinc-400">{crs}</span>
    </div>
  );
});
