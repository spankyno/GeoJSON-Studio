import {
  BarChart3,
  Database,
  Minimize2,
  Shapes,
  Sparkles,
  TableProperties,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { RightToolTab } from '../../types/gis';
import { DataToolTab } from '../tools/DataToolTab';
import { LazyArea } from '../common/lazy';
import { CleaningToolTab, FieldsToolTab, GeometryToolTab, SimplificationToolTab, StatsToolTab } from './panels';
import { msg, type MessageKey } from '../../i18n';
import { useT } from '../../i18n/react';

const TABS: Array<{ id: RightToolTab; label: MessageKey; icon: React.ReactNode }> = [
  { id: 'datos', label: msg('rightTools.datos'), icon: <Database className="w-3.5 h-3.5" /> },
  { id: 'geometria', label: msg('common.geometria'), icon: <Shapes className="w-3.5 h-3.5" /> },
  { id: 'simplificacion', label: msg('rightTools.simplificar'), icon: <Minimize2 className="w-3.5 h-3.5" /> },
  { id: 'limpieza', label: msg('rightTools.limpieza'), icon: <Sparkles className="w-3.5 h-3.5" /> },
  { id: 'campos', label: msg('rightTools.campos'), icon: <TableProperties className="w-3.5 h-3.5" /> },
  { id: 'estadisticas', label: msg('rightTools.stats'), icon: <BarChart3 className="w-3.5 h-3.5" /> },
];

export function RightToolsPanel() {
  const { t } = useT();
  const activeRightTab = useStudioStore((s) => s.activeRightTab);
  const setActiveRightTab = useStudioStore((s) => s.setActiveRightTab);
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const activeLayer = layers.find((l) => l.id === activeLayerId);

  return (
    <aside className="h-full flex flex-col bg-zinc-50 dark:bg-[#171a21] border-l border-zinc-200 dark:border-white/[0.08] overflow-hidden">
      {/* Tool Tabs Bar */}
      <div className="grid grid-cols-3 gap-1 p-1.5 border-b border-zinc-200 dark:border-white/[0.08] bg-zinc-100/70 dark:bg-[#13161c] shrink-0">
        {TABS.map((tab) => {
          const active = activeRightTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveRightTab(tab.id)}
              className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-[#222733] text-sky-600 dark:text-sky-400 shadow-xs border border-zinc-200/80 dark:border-white/10'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 hover:bg-white/50 dark:hover:bg-white/[0.04]'
              }`}
            >
              {tab.icon}
              <span>{t(tab.label)}</span>
            </button>
          );
        })}
      </div>

      {/* Active Layer Context Header */}
      <div className="px-3 py-2 border-b border-zinc-200 dark:border-white/[0.06] flex items-center justify-between text-[11px] shrink-0 bg-white/40 dark:bg-white/[0.01]">
        <span className="text-zinc-500 dark:text-zinc-400 truncate">
          {t('rightTools.capa_activa')}{' '}
          <strong className="font-medium text-zinc-800 dark:text-zinc-200">
            {activeLayer ? activeLayer.name : t('common.ninguna')}
          </strong>
        </span>
        {activeLayer && (
          <span className="font-mono tabular-nums text-zinc-400 shrink-0">
            {t('common.n_reg', { count: activeLayer.features.length })}
          </span>
        )}
      </div>

      {/* Tool Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {!activeLayer ? (
          <div className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
            {t('rightTools.selecciona_o_importa_una_capa')}
          </div>
        ) : (
          <>
            {activeRightTab === 'datos' && <DataToolTab />}
            <LazyArea>
              {activeRightTab === 'geometria' && <GeometryToolTab />}
              {activeRightTab === 'simplificacion' && <SimplificationToolTab />}
              {activeRightTab === 'limpieza' && <CleaningToolTab />}
              {activeRightTab === 'campos' && <FieldsToolTab />}
              {activeRightTab === 'estadisticas' && <StatsToolTab />}
            </LazyArea>
          </>
        )}
      </div>
    </aside>
  );
}
