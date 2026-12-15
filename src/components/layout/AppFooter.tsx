import { Loader2 } from 'lucide-react';
import { cancelAllWorkerJobs } from '../../services/geoWorkerClient';
import { useStudioStore } from '../../store/useStudioStore';
import { useT } from '../../i18n/react';

export function AppFooter() {
  const { t } = useT();
  const setActiveModal = useStudioStore((s) => s.setActiveModal);
  const job = useStudioStore((s) => s.activeJob);

  return (
    <>
      {job && (
        <div
          className="fixed bottom-10 left-3 z-30 flex items-center gap-2 px-3 py-1.5 rounded-lg border border-sky-500/30 bg-white dark:bg-[#171a21] shadow-lg text-[11px] text-zinc-700 dark:text-zinc-200"
          role="status"
          aria-live="polite"
          data-testid="job-indicator"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
          <span className="max-w-[260px] truncate">{job.label}</span>
          <span className="font-mono tabular-nums">{job.progress} %</span>
          <button
            type="button"
            onClick={cancelAllWorkerJobs}
            className="ml-1 px-2 py-0.5 rounded border border-zinc-300 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
          >
            {t('appFooter.cancelar_trabajo')}
          </button>
        </div>
      )}
      <footer className="h-8 shrink-0 px-3.5 border-t border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#14171d] flex items-center justify-between gap-4 text-[11px] text-zinc-500 dark:text-zinc-400 select-none z-20">
        <nav className="flex items-center gap-3.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveModal('about')}
            className="hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline transition-colors whitespace-nowrap shrink-0"
          >
            {t('appFooter.acerca_de')}
          </button>
          <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
            ·
          </span>
          <a
            href="https://aitorsanchez.pages.dev/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline transition-colors whitespace-nowrap shrink-0"
          >
            {t('common.blog')}
          </a>
          <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
            ·
          </span>
          <a
            href="https://aitorhub.vercel.app/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline transition-colors whitespace-nowrap shrink-0"
          >
            {t('common.aitor_hub')}
          </a>
          <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
            ·
          </span>
          <a
            href="https://aitorsanchez.pages.dev/contacto/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline transition-colors whitespace-nowrap shrink-0"
          >
            {t('common.contacto')}
          </a>
          <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={() => setActiveModal('privacy')}
            className="hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline transition-colors whitespace-nowrap shrink-0"
          >
            {t('appFooter.privacidad')}
          </button>
        </nav>

        <div className="hidden md:block whitespace-nowrap shrink-0 text-zinc-500 dark:text-zinc-400">
          {t('appFooter.autor_aitor_sanchez_gutierrez_2026')}
        </div>
      </footer>
    </>
  );
}
