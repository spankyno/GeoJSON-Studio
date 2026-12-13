import { AlertTriangle } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { useT } from '../../i18n/react';

export function ConfirmDialog() {
  const { t } = useT();
  const confirmDialog = useStudioStore((s) => s.confirmDialog);
  const closeConfirm = useStudioStore((s) => s.closeConfirm);

  if (!confirmDialog || !confirmDialog.isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-sm rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#171a21] shadow-2xl overflow-hidden">
        <div className="p-5 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-rose-500/10 text-rose-500 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h3 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
              {confirmDialog.title}
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
              {confirmDialog.message}
            </p>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-zinc-200 dark:border-white/[0.08] flex items-center justify-end gap-2 bg-zinc-50 dark:bg-[#13161c]">
          <button
            type="button"
            onClick={closeConfirm}
            className="px-3.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
          >
            {t('common.cancelar')}
          </button>
          <button
            type="button"
            onClick={() => {
              confirmDialog.onConfirm();
              closeConfirm();
            }}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium text-white transition-colors ${
              confirmDialog.destructive
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-[#007AFF] hover:bg-[#0066d6]'
            }`}
          >
            {confirmDialog.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
