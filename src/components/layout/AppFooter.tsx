import { useStudioStore } from '../../store/useStudioStore';

export function AppFooter() {
  const setActiveModal = useStudioStore((s) => s.setActiveModal);

  return (
    <footer className="h-8 shrink-0 px-3.5 border-t border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#14171d] flex items-center justify-between gap-4 text-[11px] text-zinc-500 dark:text-zinc-400 select-none z-20">
      <nav className="flex items-center gap-3.5 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setActiveModal('about')}
          className="hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline transition-colors whitespace-nowrap shrink-0"
        >
          Acerca de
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
          Blog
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
          Aitor Hub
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
          Contacto
        </a>
        <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
          ·
        </span>
        <button
          type="button"
          onClick={() => setActiveModal('privacy')}
          className="hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline transition-colors whitespace-nowrap shrink-0"
        >
          Privacidad
        </button>
      </nav>

      <div className="hidden md:block whitespace-nowrap shrink-0 text-zinc-500 dark:text-zinc-400">
        Autor: Aitor Sánchez Gutiérrez. © 2026 - Todos los derechos reservados.
      </div>
    </footer>
  );
}
