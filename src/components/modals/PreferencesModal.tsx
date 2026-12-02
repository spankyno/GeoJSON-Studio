import { RotateCcw, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';

export function PreferencesModal() {
  const theme = useStudioStore((s) => s.theme);
  const preferences = useStudioStore((s) => s.preferences);
  const setTheme = useStudioStore((s) => s.setTheme);
  const updatePreferences = useStudioStore((s) => s.updatePreferences);
  const loadDemoProject = useStudioStore((s) => s.loadDemoProject);
  const setActiveModal = useStudioStore((s) => s.setActiveModal);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#171a21] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between">
          <h2 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
            Preferencias del entorno
          </h2>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {/* Theme & CRS */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">
                Tema de interfaz
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-md bg-zinc-100 dark:bg-[#111317]">
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`py-1.5 rounded text-[11px] font-medium ${
                    theme === 'dark'
                      ? 'bg-[#222733] text-white shadow-xs'
                      : 'text-zinc-500'
                  }`}
                >
                  Oscuro
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`py-1.5 rounded text-[11px] font-medium ${
                    theme === 'light'
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-500'
                  }`}
                >
                  Claro
                </button>
              </div>
            </div>

            <div>
              <label className="block font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">
                CRS predeterminado
              </label>
              <select
                value={preferences.defaultCrs}
                onChange={(e) => updatePreferences({ defaultCrs: e.target.value })}
                className="w-full px-2.5 py-2 rounded-md border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] text-xs outline-none"
              >
                <option value="EPSG:4326">EPSG:4326 (WGS 84)</option>
                <option value="EPSG:3857">EPSG:3857 (Web Mercator)</option>
                <option value="EPSG:25830">EPSG:25830 (ETRS89 UTM 30N)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-zinc-600 dark:text-zinc-300 mb-1">
                Precisión de coordenadas
              </label>
              <input
                type="number"
                min={2}
                max={9}
                value={preferences.coordinatePrecision}
                onChange={(e) =>
                  updatePreferences({ coordinatePrecision: Number(e.target.value) || 6 })
                }
                className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] font-mono tabular-nums outline-none"
              />
            </div>
            <div>
              <label className="block font-medium text-zinc-600 dark:text-zinc-300 mb-1">
                Filas por página (tabla)
              </label>
              <select
                value={preferences.tablePageSize}
                onChange={(e) => updatePreferences({ tablePageSize: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] font-mono outline-none"
              >
                <option value={15}>15 filas</option>
                <option value={25}>25 filas</option>
                <option value={50}>50 filas</option>
                <option value={100}>100 filas</option>
              </select>
            </div>
          </div>

          {/* Toggles */}
          <div className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-white/[0.08]">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-zinc-700 dark:text-zinc-300">
                Confirmar operaciones destructivas (eliminar capas/registros)
              </span>
              <input
                type="checkbox"
                checked={preferences.confirmDestructive}
                onChange={(e) => updatePreferences({ confirmDestructive: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-zinc-700 dark:text-zinc-300">
                Mostrar vértices en geometrías seleccionadas
              </span>
              <input
                type="checkbox"
                checked={preferences.showVertexHandles}
                onChange={(e) => updatePreferences({ showVertexHandles: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
          </div>

          {/* Keyboard Shortcuts */}
          <div className="pt-2 border-t border-zinc-200 dark:border-white/[0.08] space-y-2">
            <div className="font-semibold text-zinc-700 dark:text-zinc-200">
              Atajos de teclado
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
              {[
                ['Guardar localmente', 'Ctrl + S'],
                ['Deshacer / Rehacer', 'Ctrl + Z / Y'],
                ['Herramienta Desplazar', 'H'],
                ['Identificar por clic', 'V'],
                ['Selección rectángulo', 'R'],
                ['Selección polígono', 'P'],
              ].map(([label, keys]) => (
                <div key={label} className="flex items-center justify-between">
                  <span className="text-zinc-500 dark:text-zinc-400">{label}</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-white/[0.06] border border-zinc-200 dark:border-white/10 font-mono text-[10px]">
                    {keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          {/* Demo Reset */}
          <div className="pt-2 border-t border-zinc-200 dark:border-white/[0.08] flex items-center justify-between">
            <span className="text-zinc-500 dark:text-zinc-400">
              Restaurar capas de demostración iniciales
            </span>
            <button
              type="button"
              onClick={() => {
                loadDemoProject();
                setActiveModal(null);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.06] font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurar demo</span>
            </button>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-zinc-200 dark:border-white/[0.08] flex justify-end bg-zinc-50 dark:bg-[#13161c]">
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="px-4 py-1.5 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white text-xs font-medium"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
