import { memo, useState } from 'react';
import { Eye, EyeOff, Map as MapIcon } from 'lucide-react';
import { BASEMAPS } from '../../core/basemaps';
import { useStudioStore } from '../../store/useStudioStore';

const BTN =
  'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-[#171a21]/95 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-[#1d212a] shadow-md transition-colors whitespace-nowrap';

export const BasemapSwitcher = memo(function BasemapSwitcher() {
  const basemap = useStudioStore((s) => s.basemap);
  const showBasemap = useStudioStore((s) => s.showBasemap);
  const setBasemap = useStudioStore((s) => s.setBasemap);
  const setShowBasemap = useStudioStore((s) => s.setShowBasemap);
  const [open, setOpen] = useState(false);

  return (
    <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
      <button
        type="button"
        onClick={() => setShowBasemap(!showBasemap)}
        title={showBasemap ? 'Ocultar mapa base' : 'Mostrar mapa base'}
        className={BTN}
      >
        {showBasemap ? <Eye className="w-3.5 h-3.5 text-teal-400" /> : <EyeOff className="w-3.5 h-3.5 text-zinc-400" />}
        <span className="hidden sm:inline">{showBasemap ? 'Mapa base' : 'Base oculta'}</span>
      </button>

      <div className="relative">
        <button type="button" onClick={() => setOpen((v) => !v)} title="Seleccionar estilo de mapa base" className={BTN}>
          <MapIcon className="w-3.5 h-3.5 text-sky-500" />
          <span className="hidden sm:inline">{BASEMAPS.find((b) => b.id === basemap)?.label ?? 'Mapa base'}</span>
        </button>

        {open && (
          <div className="absolute right-0 mt-1.5 w-64 py-1 rounded-lg border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#1c2029] shadow-xl text-xs z-30">
            {BASEMAPS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={!!opt.unavailableReason}
                title={opt.unavailableReason}
                onClick={() => {
                  setBasemap(opt.id);
                  if (opt.id !== 'none' && !showBasemap) setShowBasemap(true);
                  setOpen(false);
                }}
                className={`w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-40 disabled:cursor-not-allowed ${
                  basemap === opt.id ? 'text-sky-600 dark:text-sky-400 font-medium' : 'text-zinc-700 dark:text-zinc-200'
                }`}
              >
                <span>{opt.label}</span>
                {basemap === opt.id && <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});
