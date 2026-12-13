import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { useT } from '../../i18n/react';

export function OperationsConsole() {
  const { t } = useT();
  const operationsLog = useStudioStore((s) => s.operationsLog);

  return (
    <div className="h-full overflow-y-auto bg-white dark:bg-[#12151b] p-2.5 space-y-1.5 text-xs">
      {operationsLog.length === 0 ? (
        <div className="py-8 text-center text-zinc-400">
          {t('operationsConsole.sin_operaciones_registradas_todavia')}
        </div>
      ) : (
        operationsLog.map((op) => {
          const icon =
            op.status === 'success' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-500 shrink-0" />
            ) : op.status === 'error' ? (
              <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            ) : op.status === 'warning' ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            ) : (
              <Info className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            );

          return (
            <div
              key={op.id}
              className="flex items-center justify-between gap-3 px-2.5 py-1.5 rounded border border-zinc-200/70 dark:border-white/[0.06] bg-zinc-50/70 dark:bg-white/[0.02]"
            >
              <div className="flex items-center gap-2 min-w-0">
                {icon}
                <span className="font-mono text-[10px] text-zinc-400 tabular-nums shrink-0">
                  {op.timestamp}
                </span>
                <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                  {op.title}
                </span>
                <span className="text-zinc-500 dark:text-zinc-400 truncate hidden sm:inline">
                  · {op.detail}
                </span>
              </div>

              {op.affectedRecords !== undefined && (
                <span className="font-mono tabular-nums text-[11px] text-sky-500 shrink-0">
                  {t('common.n_reg', { count: op.affectedRecords })}
                </span>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
