import { useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  Moon,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Redo2,
  Save,
  Settings,
  Sun,
  Undo2,
  Check,
  Pencil,
} from 'lucide-react';
import { fileService } from '../../services/fileService';
import { useStudioStore } from '../../store/useStudioStore';
import { useT } from '../../i18n/react';

export function TopBar() {
  const { t } = useT();
  const projectName = useStudioStore((s) => s.projectName);
  const isDirty = useStudioStore((s) => s.isDirty);
  const theme = useStudioStore((s) => s.theme);
  const past = useStudioStore((s) => s.past);
  const future = useStudioStore((s) => s.future);
  const layers = useStudioStore((s) => s.layers);
  const leftPanelOpen = useStudioStore((s) => s.leftPanelOpen);
  const rightPanelOpen = useStudioStore((s) => s.rightPanelOpen);
  const bottomPanelOpen = useStudioStore((s) => s.bottomPanelOpen);

  const setProjectName = useStudioStore((s) => s.setProjectName);
  const importLayers = useStudioStore((s) => s.importLayers);
  const saveProjectLocal = useStudioStore((s) => s.saveProjectLocal);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const setActiveModal = useStudioStore((s) => s.setActiveModal);
  const togglePanel = useStudioStore((s) => s.togglePanel);
  const addToast = useStudioStore((s) => s.addToast);

  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleOpenFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const parsed = await fileService.parseImportFiles(files, layers.length);
      importLayers(parsed);
    } catch (err) {
      addToast({
        type: 'error',
        title: t('topBar.error_al_abrir_archivo'),
        message: err instanceof Error ? err.message : t('topBar.formato_geojson_no_valido'),
      });
    }
  };

  const commitProjectName = () => {
    const trimmed = draftName.trim();
    if (trimmed) setProjectName(trimmed);
    setEditingName(false);
  };

  return (
    <header className="h-12 shrink-0 flex items-center justify-between gap-4 px-3.5 border-b border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#171a21] select-none z-20">
      {/* Left: Brand & Project Name */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-7 h-7 rounded-md bg-gradient-to-br from-[#007AFF] to-[#14b8a6] flex items-center justify-center shadow-sm">
            <svg
              viewBox="0 0 24 24"
              className="w-4 h-4 text-white"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
              <line x1="9" y1="3" x2="9" y2="18" />
              <line x1="15" y1="6" x2="15" y2="21" />
            </svg>
          </div>
          <span className="font-display font-semibold text-sm tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
            {t('common.geojson_studio')}
          </span>
        </div>

        <span className="text-zinc-300 dark:text-zinc-700 hidden sm:inline">/</span>

        {/* Project Name & Dirty Indicator */}
        <div className="hidden sm:flex items-center gap-2 min-w-0">
          {editingName ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitProjectName();
              }}
              className="flex items-center gap-1"
            >
              <input
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitProjectName}
                className="px-2 py-0.5 text-xs font-medium rounded border border-sky-500 bg-zinc-50 dark:bg-[#111317] text-zinc-900 dark:text-zinc-100 outline-none w-48"
              />
              <button
                type="submit"
                className="p-1 text-sky-500 hover:text-sky-400"
                title={t('topBar.confirmar_nombre')}
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftName(projectName);
                setEditingName(true);
              }}
              title={t('topBar.haz_clic_para_renombrar_el')}
              className="group flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white truncate max-w-[220px]"
            >
              <span className="truncate">{projectName}</span>
              <Pencil className="w-3 h-3 opacity-0 group-hover:opacity-70 shrink-0 transition-opacity" />
            </button>
          )}

          <span className="text-[11px] text-zinc-400 dark:text-zinc-500 whitespace-nowrap shrink-0">
            · {isDirty ? t('topBar.modificado_sin_guardar') : t('topBar.guardado')}
          </span>
        </div>
      </div>

      {/* Center / Right: Primary GIS File & History Actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".geojson,.json,.csv,.topojson,.kml,.gpx,application/geo+json,application/json,text/csv,application/vnd.google-earth.kml+xml,application/gpx+xml"
          className="hidden"
          onChange={(e) => {
            handleOpenFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title={t('topBar.abrir_archivo_geojson_o_json')}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] border border-transparent hover:border-zinc-200 dark:hover:border-white/[0.08] transition-colors whitespace-nowrap shrink-0"
        >
          <FolderOpen className="w-3.5 h-3.5 text-sky-500" />
          <span className="hidden md:inline">{t('topBar.abrir')}</span>
        </button>

        <button
          type="button"
          onClick={saveProjectLocal}
          title={t('topBar.guardar_proyecto_ctrl_s')}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            isDirty
              ? 'text-sky-600 dark:text-sky-400 bg-sky-500/10 hover:bg-sky-500/15 border border-sky-500/25'
              : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] border border-transparent'
          }`}
        >
          <Save className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{t('topBar.guardar')}</span>
        </button>

        <div className="h-4 w-px bg-zinc-200 dark:bg-white/[0.08] mx-1" />

        <button
          type="button"
          onClick={undo}
          disabled={past.length === 0}
          title={
            past.length > 0
              ? t('topBar.deshacer_label', { label: past[past.length - 1].label })
              : t('topBar.nada_que_deshacer_ctrl_z')
          }
          className="p-1.5 rounded-md text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none transition-colors"
          aria-label={t('common.deshacer')}
        >
          <Undo2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={redo}
          disabled={future.length === 0}
          title={
            future.length > 0
              ? t('topBar.rehacer_label', { label: future[0].label })
              : t('topBar.nada_que_rehacer_ctrl_y')
          }
          className="p-1.5 rounded-md text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none transition-colors"
          aria-label={t('common.rehacer')}
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <div className="h-4 w-px bg-zinc-200 dark:bg-white/[0.08] mx-1" />

        {/* Panel Layout Toggles */}
        <div className="hidden sm:flex items-center gap-0.5 mr-1">
          <button
            type="button"
            onClick={() => togglePanel('left')}
            title={t('topBar.mostrar_ocultar_explorador_de_capas')}
            className={`p-1.5 rounded-md transition-colors ${
              leftPanelOpen
                ? 'text-sky-500 bg-sky-500/10'
                : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06]'
            }`}
          >
            <PanelLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => togglePanel('bottom')}
            title={t('topBar.mostrar_ocultar_panel_inferior_de')}
            className={`p-1.5 rounded-md transition-colors ${
              bottomPanelOpen
                ? 'text-sky-500 bg-sky-500/10'
                : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06]'
            }`}
          >
            <PanelBottom className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => togglePanel('right')}
            title={t('topBar.mostrar_ocultar_panel_de_herramienta')}
            className={`p-1.5 rounded-md transition-colors ${
              rightPanelOpen
                ? 'text-sky-500 bg-sky-500/10'
                : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06]'
            }`}
          >
            <PanelRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setActiveModal('export')}
          title={t('common.asistente_de_exportacion')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white bg-[#007AFF] hover:bg-[#0066d6] transition-colors whitespace-nowrap shrink-0 shadow-sm"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t('topBar.exportar')}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveModal('preferences')}
          title={t('topBar.preferencias_del_espacio_de_trabajo')}
          className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
          aria-label={t('topBar.preferencias')}
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? t('topBar.cambiar_a_tema_claro') : t('topBar.cambiar_a_tema_oscuro')}
          className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
          aria-label={t('topBar.cambiar_tema')}
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-zinc-700" />
          )}
        </button>
      </div>
    </header>
  );
}
