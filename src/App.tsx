import { useEffect } from 'react';
import { PanelBottomOpen, PanelLeftOpen, PanelRightOpen } from 'lucide-react';
import { ToastContainer } from './components/common/ToastContainer';
import { AppFooter } from './components/layout/AppFooter';
import { BottomDataPanel } from './components/layout/BottomDataPanel';
import { LeftLayerPanel } from './components/layout/LeftLayerPanel';
import { RightToolsPanel } from './components/layout/RightToolsPanel';
import { TopBar } from './components/layout/TopBar';
import { MapViewport } from './components/map/MapViewport';
import { ConfirmDialog } from './components/modals/ConfirmDialog';
import { LazyArea, lazyNamed } from './components/common/lazy';
import { PREFETCH_PANELS } from './components/layout/panels';
import { prefetchOnIdle } from './components/common/prefetch';
import { useStudioStore } from './store/useStudioStore';
import { useT } from './i18n/react';

// Dialogs are not needed to start: they are fetched the first time they open (or in idle time before)
const ExportWizardModal = lazyNamed(() => import('./components/modals/ExportWizardModal'), 'ExportWizardModal');
const PreferencesModal = lazyNamed(() => import('./components/modals/PreferencesModal'), 'PreferencesModal');
const AboutModal = lazyNamed(() => import('./components/modals/AboutModal'), 'AboutModal');
const PrivacyModal = lazyNamed(() => import('./components/modals/PrivacyModal'), 'PrivacyModal');
const CrsSelectModal = lazyNamed(() => import('./components/modals/CrsSelectModal'), 'CrsSelectModal');

const PREFETCH = [
  ...PREFETCH_PANELS,
  ExportWizardModal.preload,
  PreferencesModal.preload,
  AboutModal.preload,
  PrivacyModal.preload,
  CrsSelectModal.preload,
];

export default function App() {
  const { t } = useT();
  const theme = useStudioStore((s) => s.theme);
  const leftPanelOpen = useStudioStore((s) => s.leftPanelOpen);
  const rightPanelOpen = useStudioStore((s) => s.rightPanelOpen);
  const bottomPanelOpen = useStudioStore((s) => s.bottomPanelOpen);
  const leftPanelWidth = useStudioStore((s) => s.leftPanelWidth);
  const rightPanelWidth = useStudioStore((s) => s.rightPanelWidth);
  const bottomPanelHeight = useStudioStore((s) => s.bottomPanelHeight);
  const activeModal = useStudioStore((s) => s.activeModal);
  const hydrated = useStudioStore((s) => s.hydrated);
  const hydrateProject = useStudioStore((s) => s.hydrateProject);

  const setPanelSize = useStudioStore((s) => s.setPanelSize);
  const togglePanel = useStudioStore((s) => s.togglePanel);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const saveProjectLocal = useStudioStore((s) => s.saveProjectLocal);
  const setActiveTool = useStudioStore((s) => s.setActiveTool);
  const setActiveModal = useStudioStore((s) => s.setActiveModal);

  // Read the saved project from the browser storage once, before showing the workspace
  useEffect(() => {
    void hydrateProject();
  }, [hydrateProject]);

  // Once the workspace is up, fetch the rest of the interface in idle time (see components/common/prefetch.ts)
  useEffect(() => {
    if (!hydrated) return;
    return prefetchOnIdle(PREFETCH);
  }, [hydrated]);

  // Sync HTML dark class on mount/change
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveProjectLocal();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (!isInput) {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (!isInput) {
          e.preventDefault();
          redo();
        }
        return;
      }

      if (e.key === 'Escape' && activeModal) {
        setActiveModal(null);
        return;
      }

      if (!isInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'h') setActiveTool('pan');
        else if (k === 'v') setActiveTool('identify');
        else if (k === 'r') setActiveTool('rectangle');
        else if (k === 'p') setActiveTool('polygon');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, saveProjectLocal, setActiveTool, activeModal, setActiveModal]);

  const startResizeLeft = (startX: number) => {
    const startW = leftPanelWidth;
    const onMove = (ev: MouseEvent) => setPanelSize('left', startW + (ev.clientX - startX));
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResizeRight = (startX: number) => {
    const startW = rightPanelWidth;
    const onMove = (ev: MouseEvent) => setPanelSize('right', startW - (ev.clientX - startX));
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResizeBottom = (startY: number) => {
    const startH = bottomPanelHeight;
    const onMove = (ev: MouseEvent) => setPanelSize('bottom', startH - (ev.clientY - startY));
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (!hydrated) {
    // A split second while the saved project is read: avoids flashing the demo project first
    return (
      <div
        className="h-screen w-screen flex items-center justify-center bg-[#0f1115] text-zinc-400 text-xs"
        role="status"
        aria-live="polite"
      >
        {t('app.cargando_proyecto')}
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-zinc-50 dark:bg-[#111317] text-zinc-900 dark:text-zinc-100 overflow-hidden">
      {/* Zone A: Top Bar */}
      <TopBar />

      {/* Middle Workspace (Left Explorer + Center Map & Bottom Table + Right Tools) */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Zone B: Left Layer Explorer */}
        {leftPanelOpen ? (
          <div
            style={{ width: leftPanelWidth }}
            className="hidden md:flex shrink-0 h-full relative"
          >
            <div className="w-full h-full">
              <LeftLayerPanel />
            </div>
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                startResizeLeft(e.clientX);
              }}
              className="w-1 cursor-col-resize hover:bg-sky-500/60 active:bg-sky-500 transition-colors z-10"
              title={t('app.arrastrar_para_redimensionar_panel_i')}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => togglePanel('left')}
            title={t('app.mostrar_explorador_de_capas')}
            className="hidden md:flex items-center justify-center w-7 border-r border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#171a21] text-zinc-400 hover:text-sky-500 shrink-0"
          >
            <PanelLeftOpen className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Center Column: Map Viewport + Resizable Bottom Data Panel */}
        <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
          {/* Zone C: Interactive Map Viewport */}
          <div className="flex-1 min-h-[200px] flex relative overflow-hidden">
            <MapViewport />
          </div>

          {/* Zone E: Resizable Bottom Panel */}
          {bottomPanelOpen ? (
            <div
              style={{ height: bottomPanelHeight }}
              className="shrink-0 flex flex-col relative"
            >
              <div
                onMouseDown={(e) => {
                  e.preventDefault();
                  startResizeBottom(e.clientY);
                }}
                className="h-1.5 cursor-row-resize bg-transparent hover:bg-sky-500/60 active:bg-sky-500 transition-colors z-20 -mt-0.5"
                title={t('app.arrastrar_para_redimensionar_panel_i_2')}
              />
              <div className="flex-1 min-h-0">
                <BottomDataPanel />
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => togglePanel('bottom')}
              className="h-7 shrink-0 px-3 border-t border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#171a21] flex items-center justify-center gap-1.5 text-[11px] text-zinc-500 hover:text-sky-500 transition-colors"
            >
              <PanelBottomOpen className="w-3.5 h-3.5" />
              <span>{t('app.mostrar_tabla_de_atributos_y')}</span>
            </button>
          )}
        </div>

        {/* Zone D: Right Tools Panel */}
        {rightPanelOpen ? (
          <div
            style={{ width: rightPanelWidth }}
            className="hidden sm:flex shrink-0 h-full relative"
          >
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                startResizeRight(e.clientX);
              }}
              className="w-1 cursor-col-resize hover:bg-sky-500/60 active:bg-sky-500 transition-colors z-10"
              title={t('app.arrastrar_para_redimensionar_panel_d')}
            />
            <div className="w-full h-full">
              <RightToolsPanel />
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => togglePanel('right')}
            title={t('app.mostrar_panel_de_herramientas')}
            className="hidden sm:flex items-center justify-center w-7 border-l border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#171a21] text-zinc-400 hover:text-sky-500 shrink-0"
          >
            <PanelRightOpen className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Zone F: Footer */}
      <AppFooter />

      {/* Modals, Confirmations & Toasts */}
      <LazyArea fallback={null}>
        {activeModal === 'export' && <ExportWizardModal />}
        {activeModal === 'preferences' && <PreferencesModal />}
        {activeModal === 'about' && <AboutModal />}
        {activeModal === 'privacy' && <PrivacyModal />}
        {activeModal === 'crs-select' && <CrsSelectModal />}
      </LazyArea>
      <ConfirmDialog />
      <ToastContainer />
    </div>
  );
}
