import { useMemo, useRef, useState, useCallback } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Search,
  Trash2,
} from 'lucide-react';
import { collectLayerPropertyKeys, getFeatureKey } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { PropertyValue } from '../../types/gis';
import { useT } from '../../i18n/react';
import { compareText } from '../../i18n/format';

export function AttributeTable() {
  const { t } = useT();
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const selectedFeatureIds = useStudioStore((s) => s.selectedFeatureIds);
  const filteredFeatureIds = useStudioStore((s) => s.filteredFeatureIds);
  const preferences = useStudioStore((s) => s.preferences);

  const toggleFeatureSelection = useStudioStore((s) => s.toggleFeatureSelection);
  const setSelectedFeatureIds = useStudioStore((s) => s.setSelectedFeatureIds);
  const setInspectedFeatureKey = useStudioStore((s) => s.setInspectedFeatureKey);
  const updateFeatureProperty = useStudioStore((s) => s.updateFeatureProperty);
  const deleteFeatureByKey = useStudioStore((s) => s.deleteFeatureByKey);
  const deleteSelectedFeatures = useStudioStore((s) => s.deleteSelectedFeatures);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const allColumns = useMemo(() => collectLayerPropertyKeys(activeLayer), [activeLayer]);

  const [searchQuery, setSearchQuery] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const [sortConfig, setSortConfig] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set());
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const [page, setPage] = useState(1);
  const [scrollTop, setScrollTop] = useState(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const ROW_H = 32;
  const [editingCell, setEditingCell] = useState<{ key: string; col: string; value: string } | null>(
    null
  );

  const visibleColumns = useMemo(
    () => allColumns.filter((c) => !hiddenCols.has(c)),
    [allColumns, hiddenCols]
  );

  const selectedSet = useMemo(() => new Set(selectedFeatureIds), [selectedFeatureIds]);
  const filteredSet = useMemo(
    () => (filteredFeatureIds ? new Set(filteredFeatureIds) : null),
    [filteredFeatureIds]
  );

  const processedRows = useMemo(() => {
    if (!activeLayer) return [];
    let list = activeLayer.features.map((feature, idx) => ({
      feature,
      key: getFeatureKey(feature, idx),
    }));

    if (filteredSet) {
      list = list.filter((item) => filteredSet.has(item.key));
    }

    if (onlySelected) {
      list = list.filter((item) => selectedSet.has(item.key));
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter((item) =>
        Object.values(item.feature.properties ?? {}).some((v) =>
          String(v ?? '')
            .toLowerCase()
            .includes(q)
        )
      );
    }

    if (sortConfig) {
      const { key, dir } = sortConfig;
      list = [...list].sort((a, b) => {
        const av = a.feature.properties?.[key];
        const bv = b.feature.properties?.[key];
        if (av === bv) return 0;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        if (typeof av === 'number' && typeof bv === 'number') {
          return dir === 'asc' ? av - bv : bv - av;
        }
        return dir === 'asc'
          ? compareText(av, bv)
          : compareText(bv, av);
      });
    }

    return list;
  }, [activeLayer, filteredSet, onlySelected, selectedSet, searchQuery, sortConfig]);

  const useVirtual = processedRows.length > 200;
  const onBodyScroll = useCallback(() => {
    if (bodyRef.current) setScrollTop(bodyRef.current.scrollTop);
  }, []);


  if (!activeLayer) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-zinc-400">
        {t('attributeTable.selecciona_una_capa_para_visualizar')}
      </div>
    );
  }

  const pageSize = preferences.tablePageSize || 25;
  const totalPages = Math.max(1, Math.ceil(processedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = useVirtual
    ? processedRows
    : processedRows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const viewportH = 360;
  const startIdx = useVirtual ? Math.max(0, Math.floor(scrollTop / ROW_H) - 5) : 0;
  const visibleCount = useVirtual ? Math.ceil(viewportH / ROW_H) + 10 : pageRows.length;
  const endIdx = useVirtual ? Math.min(pageRows.length, startIdx + visibleCount) : pageRows.length;
  const windowRows = useVirtual ? pageRows.slice(startIdx, endIdx) : pageRows;
  const topPad = useVirtual ? startIdx * ROW_H : 0;
  const bottomPad = useVirtual ? Math.max(0, (pageRows.length - endIdx) * ROW_H) : 0;


  const toggleSort = (col: string) => {
    setSortConfig((prev) => {
      if (!prev || prev.key !== col) return { key: col, dir: 'asc' };
      if (prev.dir === 'asc') return { key: col, dir: 'desc' };
      return null;
    });
  };

  const startResizeColumn = (col: string, startX: number) => {
    const startW = colWidths[col] ?? 135;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(70, Math.min(380, startW + (ev.clientX - startX)));
      setColWidths((prev) => ({ ...prev, [col]: next }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const commitCellEdit = () => {
    if (!editingCell) return;
    const raw = editingCell.value.trim();
    let parsed: PropertyValue = raw;
    if (raw === '' || raw.toLowerCase() === 'null') parsed = null;
    else if (raw.toLowerCase() === 'true') parsed = true;
    else if (raw.toLowerCase() === 'false') parsed = false;
    else if (!Number.isNaN(Number(raw))) parsed = Number(raw);

    updateFeatureProperty(editingCell.key, editingCell.col, parsed);
    setEditingCell(null);
  };

  const allOnPageSelected =
    pageRows.length > 0 && pageRows.every((r) => selectedSet.has(r.key));

  return (
    <div className="h-full flex flex-col text-xs">
      {/* Toolbar */}
      <div className="px-3 py-1.5 border-b border-zinc-200 dark:border-white/[0.06] flex items-center justify-between gap-2 bg-white dark:bg-[#171a21] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder={t('attributeTable.buscar_en_atributos')}
              className="pl-7 pr-2.5 py-1 rounded border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] text-xs outline-none focus:border-sky-500 w-48 sm:w-60"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setOnlySelected((v) => !v);
              setPage(1);
            }}
            className={`px-2 py-1 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
              onlySelected
                ? 'border-sky-500/45 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.05]'
            }`}
          >
            {t('attributeTable.solo_seleccionados')}
          </button>

          {selectedFeatureIds.length > 0 && !activeLayer.locked && (
            <button
              type="button"
              onClick={deleteSelectedFeatures}
              className="flex items-center gap-1 px-2 py-1 rounded border border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 text-[11px] font-medium whitespace-nowrap"
            >
              <Trash2 className="w-3 h-3" />
              <span>{t('attributeTable.eliminar_n', { count: selectedFeatureIds.length })}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums hidden sm:inline">
            {t('attributeTable.n_registros', { count: processedRows.length })}{useVirtual ? t('attributeTable.virtual_suffix') : ''}
          </span>

          {/* Columns Visibility Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setColMenuOpen((v) => !v)}
              className="flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.05] text-[11px]"
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>{t('attributeTable.columnas')}</span>
            </button>

            {colMenuOpen && (
              <div className="absolute right-0 mt-1 w-48 max-h-52 overflow-y-auto p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#1c2029] shadow-xl z-30 space-y-0.5">
                {allColumns.map((col) => (
                  <label
                    key={col}
                    className="flex items-center gap-2 px-2 py-1 rounded hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer text-[11px]"
                  >
                    <input
                      type="checkbox"
                      checked={!hiddenCols.has(col)}
                      onChange={() => {
                        setHiddenCols((prev) => {
                          const next = new Set(prev);
                          if (next.has(col)) next.delete(col);
                          else next.add(col);
                          return next;
                        });
                      }}
                      className="accent-sky-500"
                    />
                    <span className="font-mono truncate">{col}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Pagination (hidden in virtual mode) */}
          <div className={`flex items-center gap-1 text-[11px] font-mono tabular-nums ${useVirtual ? 'opacity-40 pointer-events-none' : ''}`}>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1 rounded border border-zinc-200 dark:border-white/10 disabled:opacity-30"
            >
              <ChevronLeft className="w-3 h-3" />
            </button>
            <span className="px-1.5 text-zinc-600 dark:text-zinc-300">
              {safePage}/{totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1 rounded border border-zinc-200 dark:border-white/10 disabled:opacity-30"
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Table Scroll Container */}
      <div
        className="flex-1 overflow-auto bg-white dark:bg-[#12151b]"
        ref={bodyRef}
        onScroll={useVirtual ? onBodyScroll : undefined}
      >
        {pageRows.length === 0 ? (
          <div className="py-10 text-center text-xs text-zinc-400">
            {t('attributeTable.no_hay_registros_que_coincidan')}
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-zinc-100 dark:bg-[#1a1e26] border-b border-zinc-200 dark:border-white/[0.08] text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
              <tr>
                <th className="w-9 px-2.5 py-2 text-center border-r border-zinc-200/70 dark:border-white/[0.06]">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={(e) => {
                      if (e.target.checked) {
                        const merged = Array.from(
                          new Set([...selectedFeatureIds, ...pageRows.map((r) => r.key)])
                        );
                        setSelectedFeatureIds(merged);
                      } else {
                        const pageSet = new Set(pageRows.map((r) => r.key));
                        setSelectedFeatureIds(selectedFeatureIds.filter((id) => !pageSet.has(id)));
                      }
                    }}
                    className="accent-sky-500"
                    title={t('attributeTable.seleccionar_todos_en_esta_pagina')}
                  />
                </th>
                <th className="w-24 px-2.5 py-2 border-r border-zinc-200/70 dark:border-white/[0.06] whitespace-nowrap">
                  {t('common.geometria')}
                </th>
                {visibleColumns.map((col) => {
                  const width = colWidths[col] ?? 135;
                  const isSorted = sortConfig?.key === col;
                  return (
                    <th
                      key={col}
                      style={{ width, minWidth: width }}
                      className="relative px-2.5 py-2 border-r border-zinc-200/70 dark:border-white/[0.06] select-none"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(col)}
                        className="w-full flex items-center justify-between gap-1 text-left hover:text-sky-500 transition-colors"
                      >
                        <span className="font-mono truncate">{col}</span>
                        {isSorted ? (
                          sortConfig.dir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-sky-500 shrink-0" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-sky-500 shrink-0" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-30 shrink-0" />
                        )}
                      </button>
                      {/* Resize handle */}
                      <div
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          startResizeColumn(col, e.clientX);
                        }}
                        className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-sky-500/60"
                        title={t('attributeTable.arrastrar_para_ajustar_ancho')}
                      />
                    </th>
                  );
                })}
                <th className="w-10 px-2 py-2 text-center">{t('attributeTable.accion')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05] text-[11px]">
              {useVirtual && topPad > 0 && (
                <tr aria-hidden>
                  <td colSpan={visibleColumns.length + 2} style={{ height: topPad, padding: 0, border: 0 }} />
                </tr>
              )}
              {windowRows.map(({ feature, key }) => {
                const isSelected = selectedSet.has(key);
                return (
                  <tr
                    key={key}
                    onClick={(e) => {
                      toggleFeatureSelection(key, e.ctrlKey || e.metaKey || e.shiftKey);
                      setInspectedFeatureKey(key);
                    }}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-sky-500/12 dark:bg-sky-500/15'
                        : 'hover:bg-zinc-50 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <td
                      className="px-2.5 py-1.5 text-center border-r border-zinc-100 dark:border-white/[0.04]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleFeatureSelection(key, true)}
                        className="accent-sky-500"
                      />
                    </td>
                    <td className="px-2.5 py-1.5 border-r border-zinc-100 dark:border-white/[0.04] font-mono text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                      {feature.geometry?.type ?? 'Null'}
                    </td>
                    {visibleColumns.map((col) => {
                      const val = feature.properties?.[col];
                      const isEditing =
                        editingCell?.key === key && editingCell?.col === col;
                      const isNumeric = typeof val === 'number';
                      return (
                        <td
                          key={col}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            if (activeLayer.locked) return;
                            setEditingCell({
                              key,
                              col,
                              value: val === null || val === undefined ? '' : String(val),
                            });
                          }}
                          title={t('attributeTable.doble_clic_para_editar_valor')}
                          className={`px-2.5 py-1.5 border-r border-zinc-100 dark:border-white/[0.04] font-mono tabular-nums truncate max-w-[260px] ${
                            isNumeric ? 'text-right' : 'text-left'
                          }`}
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              value={editingCell.value}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setEditingCell({ ...editingCell, value: e.target.value })
                              }
                              onBlur={commitCellEdit}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitCellEdit();
                                if (e.key === 'Escape') setEditingCell(null);
                              }}
                              className="w-full px-1 py-0.5 rounded border border-sky-500 bg-white dark:bg-[#111317] text-zinc-900 dark:text-white outline-none"
                            />
                          ) : val === null || val === undefined ? (
                            <span className="italic text-zinc-400 dark:text-zinc-600">null</span>
                          ) : typeof val === 'boolean' ? (
                            <span className={val ? 'text-teal-500' : 'text-zinc-400'}>
                              {String(val)}
                            </span>
                          ) : (
                            <span className="text-zinc-800 dark:text-zinc-200">{String(val)}</span>
                          )}
                        </td>
                      );
                    })}
                    <td
                      className="px-2 py-1.5 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={activeLayer.locked}
                        onClick={() => deleteFeatureByKey(key)}
                        title={t('common.eliminar_registro')}
                        className="p-1 rounded text-zinc-400 hover:text-rose-500 disabled:opacity-30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {useVirtual && bottomPad > 0 && (
                <tr aria-hidden>
                  <td colSpan={visibleColumns.length + 2} style={{ height: bottomPad, padding: 0, border: 0 }} />
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
