import { useEffect } from 'react';
import { PanelBottomOpen, PanelLeftOpen, PanelRightOpen } from 'lucide-react';
import { ToastContainer } from './components/common/ToastContainer';
import { AppFooter } from './components/layout/AppFooter';
import { BottomDataPanel } from './components/layout/BottomDataPanel';
import { LeftLayerPanel } from './components/layout/LeftLayerPanel';
import { RightToolsPanel } from './components/layout/RightToolsPanel';
import { TopBar } from './components/layout/TopBar';
import { MapViewport } from './components/map/MapViewport';
import { AboutModal } from './components/modals/AboutModal';
import { ConfirmDialog } from './components/modals/ConfirmDialog';
import { ExportWizardModal } from './components/modals/ExportWizardModal';
import { PreferencesModal } from './components/modals/PreferencesModal';
import { PrivacyModal } from './components/modals/PrivacyModal';
import { useStudioStore } from './store/useStudioStore';

export default function App() {
  const theme = useStudioStore((s) => s.theme);
  const leftPanelOpen = useStudioStore((s) => s.leftPanelOpen);
  const rightPanelOpen = useStudioStore((s) => s.rightPanelOpen);
  const bottomPanelOpen = useStudioStore((s) => s.bottomPanelOpen);
  const leftPanelWidth = useStudioStore((s) => s.leftPanelWidth);
  const rightPanelWidth = useStudioStore((s) => s.rightPanelWidth);
  const bottomPanelHeight = useStudioStore((s) => s.bottomPanelHeight);
  const activeModal = useStudioStore((s) => s.activeModal);

  const setPanelSize = useStudioStore((s) => s.setPanelSize);
  const togglePanel = useStudioStore((s) => s.togglePanel);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const saveProjectLocal = useStudioStore((s) => s.saveProjectLocal);
  const setActiveTool = useStudioStore((s) => s.setActiveTool);
  const setActiveModal = useStudioStore((s) => s.setActiveModal);

  // Sync HTML dark class on mount/change
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Dynamic canonical and OpenGraph / Twitter absolute URL resolution
  useEffect(() => {
    const pageUrl = window.location.origin + window.location.pathname;
    const ogImageUrl = `${window.location.origin}/og-image.png`;

    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = pageUrl;

    const setMetaContent = (selector: string, attrName: 'property' | 'name', attrVal: string, content: string) => {
      let tag = document.querySelector<HTMLMetaElement>(selector);
      if (!tag) {
        tag = document.createElement('meta');
        tag.setAttribute(attrName, attrVal);
        document.head.appendChild(tag);
      }
      tag.content = content;
    };

    setMetaContent('meta[property="og:url"]', 'property', 'og:url', pageUrl);
    setMetaContent('meta[property="og:image"]', 'property', 'og:image', ogImageUrl);
    setMetaContent('meta[name="twitter:image"]', 'name', 'twitter:image', ogImageUrl);
  }, []);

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
              title="Arrastrar para redimensionar panel izquierdo"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => togglePanel('left')}
            title="Mostrar explorador de capas"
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
                title="Arrastrar para redimensionar panel inferior"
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
              <span>Mostrar tabla de atributos y consola SQL</span>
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
              title="Arrastrar para redimensionar panel derecho"
            />
            <div className="w-full h-full">
              <RightToolsPanel />
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => togglePanel('right')}
            title="Mostrar panel de herramientas"
            className="hidden sm:flex items-center justify-center w-7 border-l border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#171a21] text-zinc-400 hover:text-sky-500 shrink-0"
          >
            <PanelRightOpen className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Zone F: Footer */}
      <AppFooter />

      {/* Modals, Confirmations & Toasts */}
      {activeModal === 'export' && <ExportWizardModal />}
      {activeModal === 'preferences' && <PreferencesModal />}
      {activeModal === 'about' && <AboutModal />}
      {activeModal === 'privacy' && <PrivacyModal />}
      <ConfirmDialog />
      <ToastContainer />
    </div>
  );
}
