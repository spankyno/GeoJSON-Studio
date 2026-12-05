import { memo } from 'react';
import { Hand, Maximize2, Minus, MousePointerClick, Pentagon, Plus, SquareDashedMousePointer, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import type { MapTool } from '../../types/gis';
import { MAX_ZOOM, MIN_ZOOM } from './mapMath';

const TOOLS: Array<{ id: MapTool; label: string; icon: React.ReactNode }> = [
  { id: 'pan', label: 'Desplazar (H)', icon: <Hand className="w-4 h-4" /> },
  { id: 'identify', label: 'Identificar / Clic (V)', icon: <MousePointerClick className="w-4 h-4" /> },
  { id: 'rectangle', label: 'Selección por rectángulo (R)', icon: <SquareDashedMousePointer className="w-4 h-4" /> },
  { id: 'polygon', label: 'Selección por polígono (P)', icon: <Pentagon className="w-4 h-4" /> },
];

const GROUP =
  'flex flex-col p-1 rounded-lg border border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-[#171a21]/95 backdrop-blur-sm shadow-md';
const ACTION =
  'p-2 rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.08] transition-colors';

interface Props {
  onToolChange: () => void;
  onFitAll: () => void;
}

export const MapToolbar = memo(function MapToolbar({ onToolChange, onFitAll }: Props) {
  const activeTool = useStudioStore((s) => s.activeTool);
  const setActiveTool = useStudioStore((s) => s.setActiveTool);
  const hasSelection = useStudioStore((s) => s.selectedFeatureIds.length > 0);
  const clearSelection = useStudioStore((s) => s.clearSelection);

  const zoomBy = (delta: number) => {
    const { mapCenter, mapZoom, setMapView } = useStudioStore.getState();
    setMapView(mapCenter, Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, mapZoom + delta)));
  };

  return (
    <div className="absolute top-3 left-3 flex flex-col gap-1.5 z-10">
      <div className={GROUP}>
        {TOOLS.map((btn) => (
          <button
            key={btn.id}
            type="button"
            onClick={() => {
              setActiveTool(btn.id);
              onToolChange();
            }}
            title={btn.label}
            className={`p-2 rounded-md transition-colors ${
              activeTool === btn.id
                ? 'bg-[#007AFF] text-white shadow-sm'
                : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.08]'
            }`}
          >
            {btn.icon}
          </button>
        ))}
      </div>

      <div className={GROUP}>
        <button type="button" onClick={() => zoomBy(0.8)} title="Acercar zoom" className={ACTION}>
          <Plus className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => zoomBy(-0.8)} title="Alejar zoom" className={ACTION}>
          <Minus className="w-4 h-4" />
        </button>
        <button type="button" onClick={onFitAll} title="Ajustar vista a todos los elementos" className={ACTION}>
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      {hasSelection && (
        <button
          type="button"
          onClick={clearSelection}
          title="Limpiar selección actual"
          className="flex items-center justify-center p-2 rounded-lg border border-sky-500/40 bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 shadow-md transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
});
