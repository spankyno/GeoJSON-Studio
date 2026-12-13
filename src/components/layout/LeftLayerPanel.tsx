import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Layers,
  Lock,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
  Unlock,
  MapPin,
  Spline,
  Pentagon,
  Shapes,
  CircleSlash,
} from 'lucide-react';
import { LAYER_PALETTE } from '../../data/demoGeoJSON';
import { geospatialService } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { GeoLayer, LayerGeometryCategory } from '../../types/gis';
import { ContextMenu, ContextMenuItem } from '../common/ContextMenu';
import { useT } from '../../i18n/react';
import { formatInteger } from '../../i18n/format';

function GeometryIcon({ type }: { type: LayerGeometryCategory }) {
  switch (type) {
    case 'Point':
      return <MapPin className="w-3.5 h-3.5 shrink-0" />;
    case 'LineString':
      return <Spline className="w-3.5 h-3.5 shrink-0" />;
    case 'Polygon':
      return <Pentagon className="w-3.5 h-3.5 shrink-0" />;
    case 'Mixed':
      return <Shapes className="w-3.5 h-3.5 shrink-0" />;
    default:
      return <CircleSlash className="w-3.5 h-3.5 shrink-0" />;
  }
}

export function LeftLayerPanel() {
  const { t } = useT();
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const setActiveLayer = useStudioStore((s) => s.setActiveLayer);
  const addEmptyLayer = useStudioStore((s) => s.addEmptyLayer);
  const duplicateLayer = useStudioStore((s) => s.duplicateLayer);
  const renameLayer = useStudioStore((s) => s.renameLayer);
  const deleteLayer = useStudioStore((s) => s.deleteLayer);
  const toggleLayerVisibility = useStudioStore((s) => s.toggleLayerVisibility);
  const toggleLayerLock = useStudioStore((s) => s.toggleLayerLock);
  const setLayerColor = useStudioStore((s) => s.setLayerColor);
  const setLayerOpacity = useStudioStore((s) => s.setLayerOpacity);
  const moveLayerOrder = useStudioStore((s) => s.moveLayerOrder);
  const triggerFitBounds = useStudioStore((s) => s.triggerFitBounds);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [contextState, setContextState] = useState<{
    x: number;
    y: number;
    layer: GeoLayer;
  } | null>(null);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const activeBBox = activeLayer ? geospatialService.computeBoundingBox(activeLayer.features) : null;
  const activeVertices = activeLayer ? geospatialService.countLayerVertices(activeLayer.features) : 0;
  const activeBytes = activeLayer ? geospatialService.estimateLayerBytes(activeLayer.features) : 0;

  const startRename = (layer: GeoLayer) => {
    setRenamingId(layer.id);
    setDraftName(layer.name);
  };

  const commitRename = () => {
    if (renamingId && draftName.trim()) {
      renameLayer(renamingId, draftName.trim());
    }
    setRenamingId(null);
  };

  const buildContextItems = (layer: GeoLayer): ContextMenuItem[] => [
    {
      id: 'zoom-layer',
      label: t('leftLayer.ajustar_vista_a_capa'),
      icon: <Layers className="w-3.5 h-3.5" />,
      onClick: () => {
        setActiveLayer(layer.id);
        triggerFitBounds();
      },
    },
    {
      id: 'rename',
      label: t('leftLayer.renombrar'),
      icon: <Pencil className="w-3.5 h-3.5" />,
      onClick: () => startRename(layer),
    },
    {
      id: 'duplicate',
      label: t('common.duplicar_capa'),
      icon: <Copy className="w-3.5 h-3.5" />,
      onClick: () => duplicateLayer(layer.id),
    },
    {
      id: 'move-up',
      label: t('leftLayer.subir_orden'),
      icon: <ArrowUp className="w-3.5 h-3.5" />,
      dividerBefore: true,
      onClick: () => moveLayerOrder(layer.id, 'up'),
    },
    {
      id: 'move-down',
      label: t('leftLayer.bajar_orden'),
      icon: <ArrowDown className="w-3.5 h-3.5" />,
      onClick: () => moveLayerOrder(layer.id, 'down'),
    },
    {
      id: 'toggle-lock',
      label: layer.locked ? t('leftLayer.desbloquear_edicion') : t('leftLayer.bloquear_edicion'),
      icon: layer.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />,
      onClick: () => toggleLayerLock(layer.id),
    },
    {
      id: 'delete',
      label: t('common.eliminar_capa'),
      icon: <Trash2 className="w-3.5 h-3.5" />,
      destructive: true,
      dividerBefore: true,
      onClick: () => deleteLayer(layer.id),
    },
  ];

  return (
    <aside className="h-full flex flex-col bg-zinc-50 dark:bg-[#171a21] border-r border-zinc-200 dark:border-white/[0.08] select-none overflow-hidden">
      {/* Header */}
      <div className="h-10 px-3 flex items-center justify-between border-b border-zinc-200 dark:border-white/[0.08] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-3.5 h-3.5 text-sky-500 shrink-0" />
          <h2 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 truncate">
            {t('leftLayer.explorador_de_capas')}
          </h2>
          <span className="text-[11px] font-mono tabular-nums text-zinc-400">
            ({layers.length})
          </span>
        </div>
        <button
          type="button"
          onClick={() => addEmptyLayer()}
          title={t('leftLayer.anadir_nueva_capa_vacia')}
          className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{t('leftLayer.anadir')}</span>
        </button>
      </div>

      {/* Layer List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {layers.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <Layers className="w-8 h-8 mx-auto text-zinc-400 dark:text-zinc-600 mb-2" />
            <p className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
              {t('leftLayer.no_hay_capas_cargadas')}
            </p>
            <p className="text-[11px] text-zinc-400 dark:text-zinc-500 mt-1 mb-3">
              {t('leftLayer.importa_archivos_geojson_o_crea')}
            </p>
            <button
              type="button"
              onClick={() => addEmptyLayer()}
              className="px-3 py-1.5 rounded-md text-xs font-medium bg-[#007AFF] text-white hover:bg-[#0066d6] transition-colors"
            >
              {t('leftLayer.crear_capa_inicial')}
            </button>
          </div>
        ) : (
          layers.map((layer) => {
            const isActive = layer.id === activeLayerId;
            return (
              <div
                key={layer.id}
                onClick={() => setActiveLayer(layer.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextState({ x: e.clientX, y: e.clientY, layer });
                }}
                className={`group rounded-lg px-2.5 py-2 cursor-pointer transition-colors border ${
                  isActive
                    ? 'bg-sky-500/10 border-sky-500/35 dark:bg-[#1d2432] dark:border-sky-500/40'
                    : 'bg-white/60 dark:bg-white/[0.02] border-transparent hover:border-zinc-200 dark:hover:border-white/[0.08] hover:bg-white dark:hover:bg-white/[0.04]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {/* Color swatch */}
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0 border border-black/20 dark:border-white/20"
                      style={{ backgroundColor: layer.color }}
                      title={t('leftLayer.color_de_capa', { color: layer.color })}
                    />
                    <span className="text-zinc-500 dark:text-zinc-400 shrink-0">
                      <GeometryIcon type={layer.geometryType} />
                    </span>

                    {renamingId === layer.id ? (
                      <input
                        autoFocus
                        value={draftName}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setDraftName(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename();
                          if (e.key === 'Escape') setRenamingId(null);
                        }}
                        className="w-full px-1.5 py-0.5 text-xs rounded border border-sky-500 bg-white dark:bg-[#111317] text-zinc-900 dark:text-zinc-100 outline-none"
                      />
                    ) : (
                      <span
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          startRename(layer);
                        }}
                        className={`text-xs font-medium truncate ${
                          isActive
                            ? 'text-zinc-950 dark:text-white'
                            : 'text-zinc-700 dark:text-zinc-300'
                        } ${!layer.visible ? 'opacity-50' : ''}`}
                      >
                        {layer.name}
                      </span>
                    )}
                  </div>

                  {/* Quick controls: Visibility, Lock, Menu */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleLayerVisibility(layer.id);
                      }}
                      title={layer.visible ? t('leftLayer.ocultar_capa') : t('leftLayer.mostrar_capa')}
                      className="p-1 rounded text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.08]"
                    >
                      {layer.visible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 opacity-50" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleLayerLock(layer.id);
                      }}
                      title={layer.locked ? t('leftLayer.desbloquear_capa') : t('leftLayer.bloquear_capa')}
                      className={`p-1 rounded hover:bg-zinc-200/60 dark:hover:bg-white/[0.08] ${
                        layer.locked
                          ? 'text-amber-500'
                          : 'text-zinc-400 opacity-0 group-hover:opacity-100 focus:opacity-100'
                      }`}
                    >
                      {layer.locked ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        setContextState({ x: rect.left, y: rect.bottom + 4, layer });
                      }}
                      title={t('leftLayer.opciones_de_capa')}
                      className="p-1 rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.08]"
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Unboxed metadata line */}
                <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 pl-4">
                  <span className="truncate">
                    {layer.geometryType} ·{' '}
                    <span className="font-mono tabular-nums">{layer.features.length}</span>{' '}{t('common.reg')}
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400 dark:text-zinc-500">
                    {layer.crs}
                  </span>
                </div>

                {/* Active layer style quick controls */}
                {isActive && (
                  <div
                    className="mt-2 pt-2 border-t border-zinc-200/70 dark:border-white/[0.06] flex items-center justify-between gap-2 pl-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-1">
                      {LAYER_PALETTE.slice(0, 5).map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setLayerColor(layer.id, col)}
                          className={`w-3.5 h-3.5 rounded-sm transition-transform ${
                            layer.color === col
                              ? 'ring-1 ring-offset-1 ring-sky-400 dark:ring-offset-[#1d2432] scale-110'
                              : 'opacity-70 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: col }}
                          title={t('leftLayer.color', { col })}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-zinc-400 tabular-nums">
                        {Math.round(layer.opacity * 100)}%
                      </span>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={layer.opacity}
                        onChange={(e) => setLayerOpacity(layer.id, Number(e.target.value))}
                        className="w-16 gis-slider bg-zinc-300 dark:bg-zinc-700"
                        title={t('leftLayer.opacidad_de_capa')}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Bottom CRS & Spatial Reference Info */}
      <div className="p-3 border-t border-zinc-200 dark:border-white/[0.08] bg-zinc-100/70 dark:bg-[#13161c] text-[11px] shrink-0 space-y-1.5">
        <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-300 font-medium">
          <span>{t('leftLayer.sistema_de_referencia')}</span>
          <span className="font-mono text-sky-600 dark:text-sky-400">
            {activeLayer?.crs ?? 'EPSG:4326'}
          </span>
        </div>
        {activeLayer ? (
          <>
            <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
              <span>{t('leftLayer.vertices_peso')}</span>
              <span className="font-mono tabular-nums">
                {formatInteger(activeVertices)} · {geospatialService.formatBytes(activeBytes)}
              </span>
            </div>
            {activeBBox && (
              <div className="text-[10px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500 truncate" title={`BBox: [${activeBBox.map((n) => n.toFixed(4)).join(', ')}]`}>
                {t('leftLayer.ext')}{' '}{activeBBox[0].toFixed(3)}, {activeBBox[1].toFixed(3)} → {activeBBox[2].toFixed(3)}, {activeBBox[3].toFixed(3)}
              </div>
            )}
          </>
        ) : (
          <div className="text-zinc-400 dark:text-zinc-500">{t('leftLayer.sin_capa_activa_seleccionada')}</div>
        )}
      </div>

      {contextState && (
        <ContextMenu
          x={contextState.x}
          y={contextState.y}
          items={buildContextItems(contextState.layer)}
          onClose={() => setContextState(null)}
        />
      )}
    </aside>
  );
}
