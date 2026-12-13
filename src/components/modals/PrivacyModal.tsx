import { useEffect, useState } from 'react';
import { Shield, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { MarkdownView } from './MarkdownView';
import { useT } from '../../i18n/react';
import { Trans } from '../../i18n/Trans';
import type { Locale } from '../../i18n';

// The legal text exists once per language and is only fetched when the modal opens.
const POLICIES: Record<Locale, () => Promise<{ default: string }>> = {
  es: () => import('../../content/privacidad.md?raw'),
  en: () => import('../../content/privacy.en.md?raw'),
};

export function PrivacyModal() {
  const { t, locale } = useT();
  const [policy, setPolicy] = useState('');
  useEffect(() => {
    let live = true;
    POLICIES[locale]().then((m) => live && setPolicy(m.default));
    return () => {
      live = false;
    };
  }, [locale]);
  const setActiveModal = useStudioStore((s) => s.setActiveModal);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#171a21] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-teal-500" />
            <h2 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
              {t('privacy.politica_de_privacidad')}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300 max-h-[65vh] overflow-y-auto">
          <p>
            {t('privacy.geojson_studio_procesa_todos_los')}
          </p>
          <p>
            <Trans k="privacy.almacenamiento" tags={{ code: (c) => <code>{c}</code> }} />
          </p>
          <p>
            {t('privacy.peticiones_a_terceros_las_tipografia')}
          </p>
          <div className="p-4 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#12151b]">
            <MarkdownView source={policy} />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-zinc-200 dark:border-white/[0.08] flex justify-end bg-zinc-50 dark:bg-[#13161c]">
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="px-4 py-1.5 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white text-xs font-medium"
          >
            {t('privacy.entendido')}
          </button>
        </div>
      </div>
    </div>
  );
}
