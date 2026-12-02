import {
  Activity,
  BarChart2,
  History,
  Table,
  TerminalSquare,
  ChevronDown,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { BottomPanelTab } from '../../types/gis';
import { AttributeTable } from '../bottom/AttributeTable';
import { ChangelogTab } from '../bottom/ChangelogTab';
import { OperationsConsole } from '../bottom/OperationsConsole';
import { SqlConsole } from '../bottom/SqlConsole';
import { StatsBottomTab } from '../bottom/StatsBottomTab';

const BOTTOM_TABS: Array<{ id: BottomPanelTab; label: string; icon: React.ReactNode }> = [
  { id: 'atributos', label: 'Tabla de atributos', icon: <Table className="w-3.5 h-3.5" /> },
  { id: 'sql', label: 'Consola SQL', icon: <TerminalSquare className="w-3.5 h-3.5" /> },
  { id: 'operaciones', label: 'Consola de operaciones', icon: <Activity className="w-3.5 h-3.5" /> },
  { id: 'estadisticas', label: 'Estadísticas', icon: <BarChart2 className="w-3.5 h-3.5" /> },
  { id: 'cambios', label: 'Registro de cambios', icon: <History className="w-3.5 h-3.5" /> },
];

export function BottomDataPanel() {
  const activeBottomTab = useStudioStore((s) => s.activeBottomTab);
  const setActiveBottomTab = useStudioStore((s) => s.setActiveBottomTab);
  const togglePanel = useStudioStore((s) => s.togglePanel);
  const selectedFeatureIds = useStudioStore((s) => s.selectedFeatureIds);
  const progressTask = useStudioStore((s) => s.progressTask);
  const cancelProgressTask = useStudioStore((s) => s.cancelProgressTask);

  return (
    <section className="h-full flex flex-col bg-white dark:bg-[#171a21] border-t border-zinc-200 dark:border-white/[0.08] overflow-hidden">
      {/* Bottom Tab Header */}
      <div className="h-9 px-2 flex items-center justify-between gap-2 border-b border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#13161c] shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {BOTTOM_TABS.map((tab) => {
            const active = activeBottomTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveBottomTab(tab.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-[#222733] text-sky-600 dark:text-sky-400 shadow-xs border border-zinc-200 dark:border-white/10'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 hover:bg-zinc-200/50 dark:hover:bg-white/[0.04]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {progressTask && (
            <div className="flex items-center gap-2 text-[11px] text-sky-500">
              <span className="truncate max-w-[160px]">{progressTask.title}</span>
              <div className="w-20 h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${progressTask.progress}%` }}
                />
              </div>
              {progressTask.cancellable && (
                <button
                  type="button"
                  onClick={cancelProgressTask}
                  className="text-[10px] text-rose-400 hover:underline"
                >
                  Cancelar
                </button>
              )}
            </div>
          )}

          {selectedFeatureIds.length > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-sky-600 dark:text-sky-400 whitespace-nowrap">
              {selectedFeatureIds.length} seleccionado(s)
            </span>
          )}

          <button
            type="button"
            onClick={() => togglePanel('bottom')}
            title="Minimizar panel inferior"
            className="p-1 rounded text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06]"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {activeBottomTab === 'atributos' && <AttributeTable />}
        {activeBottomTab === 'sql' && <SqlConsole />}
        {activeBottomTab === 'operaciones' && <OperationsConsole />}
        {activeBottomTab === 'estadisticas' && <StatsBottomTab />}
        {activeBottomTab === 'cambios' && <ChangelogTab />}
      </div>
    </section>
  );
}
