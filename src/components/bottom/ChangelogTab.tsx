import { Redo2, Undo2 } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { useT } from '../../i18n/react';

export function ChangelogTab() {
  const { t } = useT();
  const changelog = useStudioStore((s) => s.changelog);
  const past = useStudioStore((s) => s.past);
  const future = useStudioStore((s) => s.future);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#12151b] text-xs">
      <div className="px-3 py-1.5 border-b border-zinc-200 dark:border-white/[0.06] flex items-center justify-between shrink-0">
        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{t('changelog.historial_de_cambios_deshacer_rehace', { pastCount: past.length, futureCount: future.length })}</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={past.length === 0}
            onClick={undo}
            className="flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-35 text-[11px]"
          >
            <Undo2 className="w-3 h-3" />
            <span>{t('common.deshacer')}</span>
          </button>
          <button
            type="button"
            disabled={future.length === 0}
            onClick={redo}
            className="flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-35 text-[11px]"
          >
            <Redo2 className="w-3 h-3" />
            <span>{t('common.rehacer')}</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {changelog.map((entry) => (
          <div
            key={entry.id}
            className="flex items-center justify-between gap-3 px-2.5 py-1.5 rounded border border-zinc-200/70 dark:border-white/[0.06] bg-zinc-50/60 dark:bg-white/[0.02]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[10px] text-zinc-400 tabular-nums shrink-0">
                {entry.timestamp}
              </span>
              <span className="font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                {entry.action}
              </span>
              <span className="text-zinc-500 dark:text-zinc-400 truncate">
                {entry.layerName} · {entry.summary}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
