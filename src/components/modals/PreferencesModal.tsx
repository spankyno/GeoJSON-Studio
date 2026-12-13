import { RotateCcw, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { useT } from '../../i18n/react';
import { chooseLocale, LOCALES, type Locale } from '../../i18n';

export function PreferencesModal() {
  const { t, locale } = useT();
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
            {t('preferences.preferencias_del_entorno')}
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
          <div>
            <label htmlFor="pref-language" className="block font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">
              {t('preferences.idioma')}
            </label>
            <select
              id="pref-language"
              value={locale}
              onChange={(e) => void chooseLocale(e.target.value as Locale)}
              className="w-full px-2.5 py-2 rounded-md border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] text-xs outline-none"
            >
              {LOCALES.map((l) => (
                <option key={l.code} value={l.code} lang={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          {/* Theme & CRS */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">
                {t('preferences.tema_de_interfaz')}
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
                  {t('preferences.oscuro')}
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
                  {t('preferences.claro')}
                </button>
              </div>
            </div>

            <div>
              <label className="block font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">
                {t('preferences.crs_predeterminado')}
              </label>
              <select
                value={preferences.defaultCrs}
                onChange={(e) => updatePreferences({ defaultCrs: e.target.value })}
                className="w-full px-2.5 py-2 rounded-md border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] text-xs outline-none"
              >
                <option value="EPSG:4326">{t('preferences.epsg_4326_wgs_84')}</option>
                <option value="EPSG:3857">{t('preferences.epsg_3857_web_mercator')}</option>
                <option value="EPSG:25830">{t('preferences.epsg_25830_etrs89_utm_30n')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-zinc-600 dark:text-zinc-300 mb-1">
                {t('preferences.precision_de_coordenadas')}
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
                {t('preferences.filas_por_pagina_tabla')}
              </label>
              <select
                value={preferences.tablePageSize}
                onChange={(e) => updatePreferences({ tablePageSize: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] font-mono outline-none"
              >
                <option value={15}>{t('preferences.n_filas', { count: 15 })}</option>
                <option value={25}>{t('preferences.n_filas', { count: 25 })}</option>
                <option value={50}>{t('preferences.n_filas', { count: 50 })}</option>
                <option value={100}>{t('preferences.n_filas', { count: 100 })}</option>
              </select>
            </div>
          </div>

          {/* Toggles */}
          <div className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-white/[0.08]">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-zinc-700 dark:text-zinc-300">
                {t('preferences.confirmar_operaciones_destructivas_e')}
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
                {t('preferences.mostrar_vertices_en_geometrias_selec')}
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
              {t('preferences.atajos_de_teclado')}
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
              {[
                [t('preferences.guardar_localmente'), 'Ctrl + S'],
                [t('preferences.deshacer_rehacer'), 'Ctrl + Z / Y'],
                [t('preferences.herramienta_desplazar'), 'H'],
                [t('preferences.identificar_por_clic'), 'V'],
                [t('preferences.seleccion_rectangulo'), 'R'],
                [t('preferences.seleccion_poligono'), 'P'],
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
              {t('preferences.restaurar_capas_de_demostracion_inic')}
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
              <span>{t('preferences.restaurar_demo')}</span>
            </button>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-zinc-200 dark:border-white/[0.08] flex justify-end bg-zinc-50 dark:bg-[#13161c]">
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="px-4 py-1.5 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white text-xs font-medium"
          >
            {t('preferences.listo')}
          </button>
        </div>
      </div>
    </div>
  );
}
