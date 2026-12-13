import { create } from 'zustand';
import {
  applySnapshot,
  cloneLayers,
  COALESCE_WINDOW_MS,
  makeFullSnapshot,
  makeLayerFeaturesSnapshot,
  makeLayerPropsSnapshot,
  snapshotOfCurrent,
  trimHistory,
  type HistorySnapshot,
} from '../core/history/snapshot';
import { newLayerId } from '../core/ids';
import { DEMO_LAYERS, LAYER_PALETTE } from '../data/demoGeoJSON';
import { fileService } from '../services/fileService';
import { projectStorage, type StorageKind } from '../services/projectStorage';
import { geospatialService, getFeatureKey } from '../services/geospatialService';
import {
  BasemapStyle,
  BottomPanelTab,
  ChangelogEntry,
  CleaningOperationId,
  CleaningParams,
  CleaningPreviewResult,
  ConfirmDialogState,
  GeoFeature,
  GeoLayer,
  MapTool,
  OperationLogEntry,
  ProgressTask,
  PropertyValue,
  RightToolTab,
  SimplificationConfig,
  SqlExecutionResult,
  StudioPreferences,
  ToastNotification,
} from '../types/gis';
import { t } from '../i18n';
import { formatTime } from '../i18n/format';

/** A long job running in the worker. Kept in the store (not in a component) so that it survives switching tabs. */
export interface ActiveJob {
  kind: 'buffer' | 'dissolve' | 'export';
  label: string;
  /** 0..100 */
  progress: number;
}

/** Extra options of pushHistory. */
export interface HistoryOptions {
  /** Record only the properties of this layer (name, colour, opacity, symbology, CRS), not its features. */
  propsOfLayer?: string;
  /** Same key on the same layer within COALESCE_WINDOW_MS = one undo step (a slider being dragged). */
  coalesceKey?: string;
}

export type ModalType = 'export' | 'preferences' | 'about' | 'privacy' | 'crs-select' | null;

interface StudioState {
  // Project
  projectName: string;
  isDirty: boolean;
  lastSavedAt: string | null;
  /** The long job in progress (only one at a time: there is a single worker), or null. */
  activeJob: ActiveJob | null;
  /** Returns false (and does nothing) if another job is already running. */
  startJob: (kind: ActiveJob['kind'], label: string) => boolean;
  setJobProgress: (progress: number) => void;
  finishJob: () => void;
  /** false until the saved project (if any) has been read from the browser storage at start-up. */
  hydrated: boolean;
  /** Where the project is stored (null until known). */
  storageKind: StorageKind | null;
  theme: 'dark' | 'light';

  // Layers & Features
  layers: GeoLayer[];
  activeLayerId: string | null;
  selectedFeatureIds: string[];
  inspectedFeatureKey: string | null;
  filteredFeatureIds: string[] | null;
  filterExpression: string;

  // Undo/Redo
  past: HistorySnapshot[];
  future: HistorySnapshot[];

  // Map Viewport
  activeTool: MapTool;
  basemap: BasemapStyle;
  showBasemap: boolean;
  cursorCoords: [number, number];
  mapCenter: [number, number];
  mapZoom: number;
  fitBoundsTick: number;
  fitBoundsMode: 'active' | 'all';
  zoomStepDelta: { delta: number; tick: number };

  // Tool configs & previews
  simplificationConfig: SimplificationConfig;
  cleaningParams: CleaningParams;
  cleaningPreview: CleaningPreviewResult | null;

  // Consoles & Logs
  lastSqlResult: SqlExecutionResult | null;
  operationsLog: OperationLogEntry[];
  changelog: ChangelogEntry[];
  progressTask: ProgressTask | null;

  // Layout & Panels
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  bottomPanelOpen: boolean;
  leftPanelWidth: number;
  rightPanelWidth: number;
  bottomPanelHeight: number;
  activeRightTab: RightToolTab;
  activeBottomTab: BottomPanelTab;

  // Modals, Dialogs, Toasts, Preferences
  activeModal: ModalType;
  /** Layers whose UTM zone was guessed on import and still needs the user's confirmation. */
  crsPromptQueue: string[];
  confirmDialog: ConfirmDialogState | null;
  toasts: ToastNotification[];
  preferences: StudioPreferences;

  // Actions
  setTheme: (theme: 'dark' | 'light') => void;
  toggleTheme: () => void;
  setProjectName: (name: string) => void;
  saveProjectLocal: () => Promise<void>;
  /** Reads the saved project (migrating an old localStorage one) once, at start-up. */
  hydrateProject: () => Promise<void>;
  loadDemoProject: () => void;

  // History
  pushHistory: (
    actionLabel: string,
    layerName?: string,
    summary?: string,
    forceFull?: boolean,
    opts?: HistoryOptions
  ) => void;
  undo: () => void;
  redo: () => void;

  // Layer actions
  setActiveLayer: (id: string | null) => void;
  addEmptyLayer: (name?: string) => void;
  importLayers: (newLayers: GeoLayer[]) => void;
  duplicateLayer: (id: string) => void;
  renameLayer: (id: string, name: string) => void;
  deleteLayer: (id: string) => void;
  toggleLayerVisibility: (id: string) => void;
  toggleLayerLock: (id: string) => void;
  setLayerColor: (id: string, color: string) => void;
  setLayerOpacity: (id: string, opacity: number) => void;
  setLayerStyle: (id: string, style: import('../types/gis').LayerStyleConfig | undefined) => void;
  /** `recordHistory: false` when the caller already recorded a snapshot that includes the CRS (reprojection). */
  updateLayerCrs: (id: string, crs: string, opts?: { recordHistory?: boolean }) => void;
  moveLayerOrder: (id: string, direction: 'up' | 'down') => void;

  // Feature & Selection actions
  setSelectedFeatureIds: (ids: string[]) => void;
  toggleFeatureSelection: (id: string, multi?: boolean) => void;
  clearSelection: () => void;
  invertSelection: () => void;
  setInspectedFeatureKey: (key: string | null) => void;
  setFilterResult: (expression: string, matchingIds: string[] | null) => void;
  updateFeatureProperty: (featureKey: string, field: string, value: PropertyValue) => void;
  duplicateSelectedFeatures: () => void;
  deleteSelectedFeatures: () => void;
  deleteFeatureByKey: (key: string) => void;
  replaceActiveLayerFeatures: (features: GeoFeature[], actionLabel: string, summary: string) => void;

  // Map actions
  setActiveTool: (tool: MapTool) => void;
  setBasemap: (basemap: BasemapStyle) => void;
  setShowBasemap: (show: boolean) => void;
  setCursorCoords: (coords: [number, number]) => void;
  setMapView: (center: [number, number], zoom: number) => void;
  triggerFitBounds: (mode?: 'active' | 'all') => void;
  triggerZoomDelta: (delta: number) => void;

  // Tool actions
  setSimplificationConfig: (patch: Partial<SimplificationConfig>) => void;
  setCleaningParams: (patch: Partial<CleaningParams>) => void;
  setCleaningPreview: (preview: CleaningPreviewResult | null) => void;
  setLastSqlResult: (res: SqlExecutionResult | null) => void;

  // Logs & Progress
  addOperationLog: (entry: Omit<OperationLogEntry, 'id' | 'timestamp'>) => void;
  startTaskWithProgress: (title: string, onComplete: () => void) => void;
  cancelProgressTask: () => void;

  // UI Layout & Modals
  setPanelSize: (panel: 'left' | 'right' | 'bottom', size: number) => void;
  togglePanel: (panel: 'left' | 'right' | 'bottom') => void;
  setActiveRightTab: (tab: RightToolTab) => void;
  setActiveBottomTab: (tab: BottomPanelTab) => void;
  setActiveModal: (modal: ModalType) => void;
  /** Apply (or keep, with null) the CRS chosen for the first layer in the confirmation queue. */
  resolveCrsPrompt: (layerId: string, crs: string | null) => void;
  requestConfirm: (dialog: Omit<ConfirmDialogState, 'isOpen'>) => void;
  closeConfirm: () => void;
  addToast: (toast: Omit<ToastNotification, 'id'>) => void;
  removeToast: (id: string) => void;
  updatePreferences: (patch: Partial<StudioPreferences>) => void;
}

const MAX_CHANGELOG = 200;

function nowTimeLabel(): string {
  return formatTime(new Date());
}

const initialLayers = cloneLayers(DEMO_LAYERS);

export const useStudioStore = create<StudioState>((set, get) => ({
  projectName: 'Madrid_Red_Urbana_2026',
  isDirty: false,
  lastSavedAt: null,
  hydrated: false,
  storageKind: null,
  activeJob: null,

  startJob: (kind, label) => {
    if (get().activeJob) return false;
    set({ activeJob: { kind, label, progress: 0 } });
    return true;
  },
  setJobProgress: (progress) =>
    set((state) => (state.activeJob ? { activeJob: { ...state.activeJob, progress } } : state)),
  finishJob: () => set({ activeJob: null }),

  theme: 'dark',

  layers: initialLayers,
  activeLayerId: initialLayers[0]?.id ?? null,
  selectedFeatureIds: [],
  inspectedFeatureKey: null,
  filteredFeatureIds: null,
  filterExpression: '',

  past: [],
  future: [],

  activeTool: 'identify',
  basemap: 'osm-tiles',
  showBasemap: true,
  cursorCoords: [-3.7038, 40.4168],
  mapCenter: [-3.7038, 40.425],
  mapZoom: 12.2,
  fitBoundsTick: 0,
  fitBoundsMode: 'all' as const,
  zoomStepDelta: { delta: 0, tick: 0 },

  simplificationConfig: {
    algorithm: 'douglas-peucker',
    tolerance: 250, // metres
    preserveTopology: true,
    preserveBorders: true,
    previewActive: false,
    snapTolerance: 0, // metres; 0 = no snapping
  },

  cleaningParams: {
    sliverAreaThreshold: 0.5,
    snapTolerance: 0.2,
    duplicateCheckGeometry: true,
    duplicateCheckAttributes: false,
    mergeMaxGap: 5,
  },
  cleaningPreview: null,

  lastSqlResult: null,
  operationsLog: [
    {
      id: 'log-init-1',
      timestamp: nowTimeLabel(),
      category: 'import',
      title: t('useStudioStore.proyecto_cargado'),
      detail: t('useStudioStore.capas_geoespaciales_listas_en_el', { initialLayersCount: initialLayers.length }),
      status: 'success',
      affectedRecords: initialLayers.reduce((acc, l) => acc + l.features.length, 0),
    },
  ],
  changelog: [
    {
      id: 'chg-init',
      timestamp: nowTimeLabel(),
      action: t('useStudioStore.inicio_de_sesion'),
      layerName: t('useStudioStore.proyecto_completo'),
      summary: t('useStudioStore.estado_inicial_cargado_en_el'),
      undoable: false,
    },
  ],
  progressTask: null,

  leftPanelOpen: true,
  rightPanelOpen: true,
  bottomPanelOpen: true,
  leftPanelWidth: 272,
  rightPanelWidth: 328,
  bottomPanelHeight: 260,
  activeRightTab: 'datos',
  activeBottomTab: 'atributos',

  activeModal: null,
  crsPromptQueue: [],
  confirmDialog: null,
  toasts: [],
  preferences: {
    defaultCrs: 'EPSG:4326',
    coordinatePrecision: 6,
    confirmDestructive: true,
    showVertexHandles: true,
    tablePageSize: 25,
  },

  setTheme: (theme) => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    }
    set((state) => ({
      theme,
      basemap:
        theme === 'light' && state.basemap === 'dark-vector'
          ? 'light-vector'
          : theme === 'dark' && state.basemap === 'light-vector'
            ? 'dark-vector'
            : state.basemap,
    }));
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },

  setProjectName: (projectName) => set({ projectName, isDirty: true }),

  hydrateProject: async () => {
    if (get().hydrated) return;
    // A browser that never answers must not leave the app on a blank screen
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000));
    let result: Awaited<ReturnType<typeof projectStorage.load>> | null = null;
    try {
      result = await Promise.race([projectStorage.load(), timeout]);
    } catch {
      result = null;
    }
    const project = result?.project;
    if (project && project.layers.length > 0) {
      set({
        projectName: project.projectName || t('useStudioStore.proyecto'),
        layers: project.layers,
        activeLayerId: project.layers[0]?.id ?? null,
        lastSavedAt: project.savedAt || null,
        isDirty: false,
        storageKind: result?.kind ?? null,
        hydrated: true,
      });
      if (result?.migrated) {
        get().addOperationLog({
          category: 'layer',
          title: t('store.proyecto_migrado'),
          detail: t('useStudioStore.el_proyecto_guardado_en_localstorage'),
          status: 'success',
        });
      }
      return;
    }
    set({ storageKind: result?.kind ?? null, hydrated: true });
    if (result === null) {
      get().addToast({
        type: 'warning',
        title: t('useStudioStore.no_se_pudo_leer_el'),
        message: t('useStudioStore.el_navegador_tardo_demasiado_o'),
      });
    }
  },

  saveProjectLocal: async () => {
    const { projectName, layers } = get();
    const savedAt = new Date().toISOString();
    const result = await projectStorage.save({ projectName, crs: 'EPSG:4326', savedAt, layers });
    if (!result.ok) {
      const quota = result.error === 'quota';
      get().addToast({
        type: 'error',
        title: t('useStudioStore.no_se_pudo_guardar_el'),
        message: quota
          ? t('useStudioStore.no_queda_espacio_en_el')
          : t('useStudioStore.el_navegador_rechazo_la_escritura'),
      });
      get().addOperationLog({
        category: 'layer',
        title: t('useStudioStore.guardado_local_fallido'),
        detail: t('useStudioStore.no_se_pudo_almacenar_en', { projectName, value: quota ? t('useStudioStore.sin_espacio') : '' }),
        status: 'error',
      });
      return;
    }
    const where = result.kind === 'indexeddb' ? 'IndexedDB' : t('useStudioStore.localstorage_limite_de_5_mb');
    set({ isDirty: false, lastSavedAt: savedAt, storageKind: result.kind });
    get().addToast({
      type: 'success',
      title: t('useStudioStore.proyecto_guardado_localmente'),
      message: t('useStudioStore.almacenado_en_el_navegador', { projectName, where }),
    });
    get().addOperationLog({
      category: 'layer',
      title: t('useStudioStore.guardado_local'),
      detail: t('useStudioStore.proyecto_guardado_en', { projectName, where }),
      status: 'success',
    });
  },

  loadDemoProject: () => {
    const fresh = cloneLayers(DEMO_LAYERS);
    set({
      projectName: 'Madrid_Red_Urbana_2026',
      layers: fresh,
      activeLayerId: fresh[0].id,
      selectedFeatureIds: [],
      filteredFeatureIds: null,
      filterExpression: '',
      past: [],
      future: [],
      isDirty: false,
    });
    get().triggerFitBounds('active');
    get().addToast({
      type: 'info',
      title: t('useStudioStore.proyecto_de_demostracion_restaurado'),
    });
  },

  pushHistory: (actionLabel, layerName = t('useStudioStore.capa_activa'), summary = '', forceFull = false, opts = {}) => {
    const { layers, activeLayerId, past } = get();
    const now = Date.now();

    // A burst of the same change (a slider drag, a colour picker) is ONE undo step: keep the
    // oldest "before" state and just refresh its time.
    const last = past[past.length - 1];
    if (opts.coalesceKey && last?.coalesceKey === opts.coalesceKey && now - last.at < COALESCE_WINDOW_MS) {
      set({ past: [...past.slice(0, -1), { ...last, at: now }], future: [], isDirty: true });
      return;
    }

    const active = layers.find((l) => l.id === activeLayerId);
    const propsLayer = opts.propsOfLayer ? layers.find((l) => l.id === opts.propsOfLayer) : undefined;
    const snapshot: HistorySnapshot = propsLayer
      ? makeLayerPropsSnapshot(propsLayer, activeLayerId, actionLabel, opts.coalesceKey, now)
      : forceFull || !active
        ? makeFullSnapshot(layers, activeLayerId, actionLabel, now)
        : makeLayerFeaturesSnapshot(active, activeLayerId, actionLabel, now);
    set((state) => ({
      past: trimHistory([...past, snapshot]),
      future: [],
      isDirty: true,
      changelog: [
        {
          id: `chg-${now}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowTimeLabel(),
          action: actionLabel,
          layerName,
          summary: summary || actionLabel,
          undoable: true,
        },
        ...state.changelog,
      ].slice(0, MAX_CHANGELOG),
    }));
  },

  undo: () => {
    const { past, future, layers, activeLayerId } = get();
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    // what redo will need to come back: the present state, with the same scope as `prev`
    const currentSnap = snapshotOfCurrent(prev, layers, activeLayerId);
    set((state) => ({
      layers: applySnapshot(layers, prev),
      activeLayerId: prev.activeLayerId,
      past: past.slice(0, -1),
      future: trimHistory([currentSnap, ...future]).slice(0, 50),
      selectedFeatureIds: [],
      filteredFeatureIds: null,
      isDirty: true,
      changelog: [
        {
          id: `chg-undo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowTimeLabel(),
          action: t('store.deshacer_label', { label: prev.label }),
          layerName: t('useStudioStore.historial'),
          summary: t('useStudioStore.se_revirtio_el_estado_anterior'),
          undoable: false,
        },
        ...state.changelog,
      ].slice(0, MAX_CHANGELOG),
    }));
    get().addToast({ type: 'info', title: t('store.deshecho_label', { label: prev.label }) });
  },

  redo: () => {
    const { past, future, layers, activeLayerId } = get();
    if (future.length === 0) return;
    const next = future[0];
    const currentSnap = snapshotOfCurrent(next, layers, activeLayerId);
    set((state) => ({
      layers: applySnapshot(layers, next),
      activeLayerId: next.activeLayerId,
      past: trimHistory([...past, currentSnap]),
      future: future.slice(1),
      selectedFeatureIds: [],
      filteredFeatureIds: null,
      isDirty: true,
      changelog: [
        {
          id: `chg-redo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowTimeLabel(),
          action: t('store.rehacer_label', { label: next.label }),
          layerName: t('useStudioStore.historial'),
          summary: t('useStudioStore.se_reaplico_el_cambio'),
          undoable: true,
        },
        ...state.changelog,
      ].slice(0, MAX_CHANGELOG),
    }));
    get().addToast({ type: 'info', title: t('store.rehecho_label', { label: next.label }) });
  },

  setActiveLayer: (id) => {
    set((s) => ({
      activeLayerId: id,
      selectedFeatureIds: [],
      inspectedFeatureKey: null,
      filteredFeatureIds: null,
      filterExpression: '',
      cleaningPreview: null,
      fitBoundsTick: id ? s.fitBoundsTick + 1 : s.fitBoundsTick,
      fitBoundsMode: 'active' as const,
    }));
  },

  addEmptyLayer: (name) => {
    const count = get().layers.length;
    const layerName = name?.trim() || t('store.nueva_capa_n', { n: count + 1 });
    get().pushHistory(t('useStudioStore.crear_capa'), layerName, t('useStudioStore.capa_vacia_anadida', { layerName }), true);
    const newLayer: GeoLayer = {
      id: newLayerId(),
      name: layerName,
      visible: true,
      locked: false,
      color: LAYER_PALETTE[count % LAYER_PALETTE.length],
      opacity: 0.75,
      crs: get().preferences.defaultCrs,
      features: [],
      geometryType: 'Empty',
      createdAt: new Date().toISOString(),
    };
    set((state) => ({
      layers: [newLayer, ...state.layers],
      activeLayerId: newLayer.id,
      selectedFeatureIds: [],
    }));
    get().addToast({ type: 'success', title: t('store.capa_creada', { name: layerName }) });
  },

  importLayers: (newLayers) => {
    if (newLayers.length === 0) return;
    get().pushHistory(
      t('useStudioStore.importar_capas'),
      newLayers.map((l) => l.name).join(', '),
      t('store.archivos_importados', { count: newLayers.length }),
      true
    );
    // Surface import warnings (assumed/unsupported CRS...) once, then drop them from the layer
    for (const l of newLayers) {
      for (const w of l.importWarnings ?? []) {
        get().addToast({ type: 'warning', title: t('useStudioStore.crs_de', { name: l.name }), message: w });
        get().addOperationLog({
          category: 'import',
          title: t('useStudioStore.aviso_de_importacion', { name: l.name }),
          detail: w,
          status: 'warning',
        });
      }
    }
    const needsCrs = newLayers.filter((l) => l.crsNeedsConfirmation).map((l) => l.id);
    const cleanLayers = newLayers.map(
      ({ importWarnings: _w, crsNeedsConfirmation: _c, ...rest }) => rest as GeoLayer
    );
    set((state) => ({
      ...(needsCrs.length > 0 ? { crsPromptQueue: needsCrs, activeModal: 'crs-select' as ModalType } : {}),
      layers: [...cleanLayers, ...state.layers],
      activeLayerId: newLayers[0].id,
      selectedFeatureIds: [],
      filteredFeatureIds: null,
    }));
    get().triggerFitBounds('active');
    const totalRecords = newLayers.reduce((s, l) => s + l.features.length, 0);
    get().addOperationLog({
      category: 'import',
      title: t('useStudioStore.importacion_de_capa_s', { newLayersCount: newLayers.length }),
      detail: t('store.registros_cargados', { count: totalRecords }),
      status: 'success',
      affectedRecords: totalRecords,
    });
    get().addToast({
      type: 'success',
      title: t('store.capas_importadas', { count: newLayers.length }),
      message: t('useStudioStore.geometrias_anadidas_al_proyecto', { totalRecords }),
    });
  },

  duplicateLayer: (id) => {
    const target = get().layers.find((l) => l.id === id);
    if (!target) return;
    const copyName = `${target.name}_copia`;
    get().pushHistory(t('common.duplicar_capa'), copyName, t('useStudioStore.copia_de', { name: target.name }), true);
    const cloned: GeoLayer = {
      ...JSON.parse(JSON.stringify(target)),
      id: newLayerId(),
      name: copyName,
      color: LAYER_PALETTE[(get().layers.length + 1) % LAYER_PALETTE.length],
      createdAt: new Date().toISOString(),
    };
    set((state) => ({
      layers: [cloned, ...state.layers],
      activeLayerId: cloned.id,
    }));
    get().addToast({ type: 'success', title: t('useStudioStore.capa_duplicada_como', { copyName }) });
  },

  renameLayer: (id, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const prev = get().layers.find((l) => l.id === id);
    if (!prev || prev.name === trimmed) return;
    get().pushHistory(t('useStudioStore.renombrar_capa'), trimmed, `"${prev.name}" → "${trimmed}"`, false, { propsOfLayer: id });
    set((state) => ({
      layers: state.layers.map((l) => (l.id === id ? { ...l, name: trimmed } : l)),
    }));
  },

  deleteLayer: (id) => {
    const target = get().layers.find((l) => l.id === id);
    if (!target) return;
    const performDelete = () => {
      get().pushHistory(t('common.eliminar_capa'), target.name, t('store.capa_eliminada_punto', { name: target.name }), true);
      set((state) => {
        const remaining = state.layers.filter((l) => l.id !== id);
        return {
          layers: remaining,
          activeLayerId: state.activeLayerId === id ? (remaining[0]?.id ?? null) : state.activeLayerId,
          selectedFeatureIds: [],
          filteredFeatureIds: null,
        };
      });
      get().addToast({ type: 'warning', title: t('store.capa_eliminada', { name: target.name }) });
    };

    if (get().preferences.confirmDestructive) {
      get().requestConfirm({
        title: t('common.eliminar_capa'),
        message: t('useStudioStore.seguro_que_deseas_eliminar_la', { name: target.name, featuresCount: target.features.length }),
        confirmLabel: t('common.eliminar_capa'),
        destructive: true,
        onConfirm: performDelete,
      });
    } else {
      performDelete();
    }
  },

  toggleLayerVisibility: (id) =>
    set((state) => ({
      layers: state.layers.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)),
    })),

  toggleLayerLock: (id) =>
    set((state) => ({
      layers: state.layers.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l)),
    })),

  setLayerColor: (id, color) => {
    const layer = get().layers.find((l) => l.id === id);
    if (!layer || layer.color === color) return;
    get().pushHistory(t('useStudioStore.cambiar_color'), layer.name, t('useStudioStore.color_de', { name: layer.name, color: layer.color, color2: color }), false, {
      propsOfLayer: id,
      coalesceKey: `color:${id}`,
    });
    set((state) => ({ layers: state.layers.map((l) => (l.id === id ? { ...l, color } : l)) }));
  },

  setLayerOpacity: (id, opacity) => {
    const layer = get().layers.find((l) => l.id === id);
    if (!layer || layer.opacity === opacity) return;
    get().pushHistory(t('useStudioStore.cambiar_opacidad'), layer.name, t('useStudioStore.opacidad_de', { name: layer.name, value: Math.round(opacity * 100) }), false, {
      propsOfLayer: id,
      coalesceKey: `opacity:${id}`,
    });
    set((state) => ({ layers: state.layers.map((l) => (l.id === id ? { ...l, opacity } : l)) }));
  },

  setLayerStyle: (id, style) => {
    const layer = get().layers.find((l) => l.id === id);
    if (!layer || layer.style === style) return;
    get().pushHistory(t('useStudioStore.cambiar_simbologia'), layer.name, t('useStudioStore.simbologia_de_modificada', { name: layer.name }), false, {
      propsOfLayer: id,
      coalesceKey: `style:${id}`,
    });
    set((state) => ({ layers: state.layers.map((l) => (l.id === id ? { ...l, style } : l)) }));
  },

  updateLayerCrs: (id, crs, opts = {}) => {
    const layer = get().layers.find((l) => l.id === id);
    if (!layer || layer.crs === crs) return;
    if (opts.recordHistory !== false) {
      get().pushHistory(t('store.definir_crs'), layer.name, t('useStudioStore.solo_la_etiqueta', { crs: layer.crs, crs2: crs }), false, { propsOfLayer: id });
    }
    set((state) => ({
      layers: state.layers.map((l) => (l.id === id ? { ...l, crs } : l)),
      isDirty: true,
    }));
  },

  moveLayerOrder: (id, direction) =>
    set((state) => {
      const idx = state.layers.findIndex((l) => l.id === id);
      if (idx === -1) return state;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= state.layers.length) return state;
      const copy = [...state.layers];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item);
      return { layers: copy, isDirty: true };
    }),

  setSelectedFeatureIds: (ids) => set({ selectedFeatureIds: ids }),

  toggleFeatureSelection: (id, multi = false) =>
    set((state) => {
      if (!multi) {
        return {
          selectedFeatureIds: state.selectedFeatureIds.includes(id) && state.selectedFeatureIds.length === 1 ? [] : [id],
        };
      }
      const exists = state.selectedFeatureIds.includes(id);
      return {
        selectedFeatureIds: exists
          ? state.selectedFeatureIds.filter((x) => x !== id)
          : [...state.selectedFeatureIds, id],
      };
    }),

  clearSelection: () => set({ selectedFeatureIds: [], inspectedFeatureKey: null }),

  invertSelection: () => {
    const layer = get().layers.find((l) => l.id === get().activeLayerId);
    if (!layer) return;
    const current = new Set(get().selectedFeatureIds);
    const inverted = layer.features
      .map((f, idx) => getFeatureKey(f, idx))
      .filter((k) => !current.has(k));
    set({ selectedFeatureIds: inverted });
    get().addToast({
      type: 'info',
      title: t('useStudioStore.seleccion_invertida'),
      message: t('store.registros_seleccionados', { count: inverted.length }),
    });
  },

  setInspectedFeatureKey: (key) => set({ inspectedFeatureKey: key }),

  setFilterResult: (expression, matchingIds) =>
    set({ filterExpression: expression, filteredFeatureIds: matchingIds }),

  updateFeatureProperty: (featureKey, field, value) => {
    const activeLayer = get().layers.find((l) => l.id === get().activeLayerId);
    if (!activeLayer || activeLayer.locked) {
      get().addToast({ type: 'warning', title: t('useStudioStore.la_capa_activa_esta_bloqueada') });
      return;
    }
    get().pushHistory(t('useStudioStore.editar_atributo'), activeLayer.name, t('useStudioStore.campo_actualizado_en', { field, featureKey }));
    set((state) => ({
      layers: state.layers.map((l) => {
        if (l.id !== activeLayer.id) return l;
        return {
          ...l,
          features: l.features.map((f, idx) => {
            if (getFeatureKey(f, idx) !== featureKey) return f;
            return {
              ...f,
              properties: { ...f.properties, [field]: value },
            };
          }),
        };
      }),
    }));
  },

  duplicateSelectedFeatures: () => {
    const activeLayer = get().layers.find((l) => l.id === get().activeLayerId);
    const selected = new Set(get().selectedFeatureIds);
    if (!activeLayer || selected.size === 0 || activeLayer.locked) return;

    get().pushHistory(
      t('useStudioStore.duplicar_registros'),
      activeLayer.name,
      t('store.registros_duplicados_punto', { count: selected.size })
    );

    const clones: GeoFeature[] = [];
    // Ids already used in the layer: a duplicate must never collide with them
    const usedKeys = new Set(activeLayer.features.map((f, idx) => getFeatureKey(f, idx)));
    activeLayer.features.forEach((f, idx) => {
      if (selected.has(getFeatureKey(f, idx))) {
        const baseKey = getFeatureKey(f, idx);
        let n = 1;
        let newId = `${baseKey}_copy_${n}`;
        while (usedKeys.has(newId)) newId = `${baseKey}_copy_${++n}`;
        usedKeys.add(newId);
        const cloned = JSON.parse(JSON.stringify(f)) as GeoFeature;
        cloned.id = newId;
        if (cloned.properties && 'id' in cloned.properties) {
          cloned.properties.id = newId;
        }
        clones.push(cloned);
      }
    });

    set((state) => ({
      layers: state.layers.map((l) =>
        l.id === activeLayer.id ? { ...l, features: [...l.features, ...clones] } : l
      ),
    }));
    get().addToast({ type: 'success', title: t('store.registros_duplicados', { count: clones.length }) });
  },

  deleteSelectedFeatures: () => {
    const activeLayer = get().layers.find((l) => l.id === get().activeLayerId);
    const selected = new Set(get().selectedFeatureIds);
    if (!activeLayer || selected.size === 0) return;
    if (activeLayer.locked) {
      get().addToast({ type: 'warning', title: t('common.capa_bloqueada'), message: t('useStudioStore.desbloquea_la_capa_para_eliminar') });
      return;
    }

    const doDelete = () => {
      get().pushHistory(
        t('useStudioStore.eliminar_seleccionados'),
        activeLayer.name,
        t('store.registros_eliminados_punto', { count: selected.size })
      );
      set((state) => ({
        layers: state.layers.map((l) => {
          if (l.id !== activeLayer.id) return l;
          const nextFeatures = l.features.filter((f, idx) => !selected.has(getFeatureKey(f, idx)));
          return {
            ...l,
            features: nextFeatures,
            geometryType: geospatialService.inferGeometryCategory(nextFeatures),
          };
        }),
        selectedFeatureIds: [],
        inspectedFeatureKey: null,
      }));
      get().addOperationLog({
        category: 'data',
        title: t('useStudioStore.eliminacion_de_registros'),
        detail: t('useStudioStore.registros_eliminados_de', { size: selected.size, name: activeLayer.name }),
        status: 'success',
        affectedRecords: selected.size,
      });
      get().addToast({ type: 'success', title: t('store.registros_eliminados', { count: selected.size }) });
    };

    if (get().preferences.confirmDestructive) {
      get().requestConfirm({
        title: t('useStudioStore.eliminar_registros_seleccionados'),
        message: t('useStudioStore.se_eliminaran_registro_s_de', { size: selected.size, name: activeLayer.name }),
        confirmLabel: t('useStudioStore.eliminar_registros'),
        destructive: true,
        onConfirm: doDelete,
      });
    } else {
      doDelete();
    }
  },

  deleteFeatureByKey: (key) => {
    const activeLayer = get().layers.find((l) => l.id === get().activeLayerId);
    if (!activeLayer || activeLayer.locked) return;
    get().pushHistory(t('common.eliminar_registro'), activeLayer.name, t('store.registro_eliminado', { key }));
    set((state) => ({
      layers: state.layers.map((l) => {
        if (l.id !== activeLayer.id) return l;
        const nextFeatures = l.features.filter((f, idx) => getFeatureKey(f, idx) !== key);
        return {
          ...l,
          features: nextFeatures,
          geometryType: geospatialService.inferGeometryCategory(nextFeatures),
        };
      }),
      selectedFeatureIds: state.selectedFeatureIds.filter((id) => id !== key),
    }));
  },

  replaceActiveLayerFeatures: (features, actionLabel, summary) => {
    const activeLayer = get().layers.find((l) => l.id === get().activeLayerId);
    if (!activeLayer) return;
    if (activeLayer.locked) {
      get().addToast({ type: 'warning', title: t('common.capa_bloqueada'), message: t('useStudioStore.desbloquea_la_capa_antes_de') });
      return;
    }
    get().pushHistory(actionLabel, activeLayer.name, summary);
    set((state) => ({
      layers: state.layers.map((l) =>
        l.id === activeLayer.id
          ? {
              ...l,
              features,
              geometryType: geospatialService.inferGeometryCategory(features),
            }
          : l
      ),
      selectedFeatureIds: [],
    }));
  },

  setActiveTool: (activeTool) => set({ activeTool }),
  setBasemap: (basemap) => set({ basemap }),
  setShowBasemap: (showBasemap) => set({ showBasemap }),
  setCursorCoords: (cursorCoords) => set({ cursorCoords }),
  setMapView: (mapCenter, mapZoom) => set({ mapCenter, mapZoom }),
  triggerFitBounds: (mode: 'active' | 'all' = 'all') =>
    set((s) => ({ fitBoundsTick: s.fitBoundsTick + 1, fitBoundsMode: mode })),
  triggerZoomDelta: (delta) =>
    set((s) => ({ zoomStepDelta: { delta, tick: s.zoomStepDelta.tick + 1 } })),

  setSimplificationConfig: (patch) =>
    set((state) => ({
      simplificationConfig: { ...state.simplificationConfig, ...patch },
    })),

  setCleaningParams: (patch) =>
    set((state) => ({
      cleaningParams: { ...state.cleaningParams, ...patch },
    })),

  setCleaningPreview: (cleaningPreview) => set({ cleaningPreview }),

  setLastSqlResult: (lastSqlResult) => set({ lastSqlResult }),

  addOperationLog: (entry) =>
    set((state) => ({
      operationsLog: [
        {
          ...entry,
          id: `op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowTimeLabel(),
        },
        ...state.operationsLog,
      ].slice(0, 100),
    })),

  startTaskWithProgress: (title, onComplete) => {
    const taskId = `task-${Date.now()}`;
    set({
      progressTask: {
        id: taskId,
        title,
        progress: 12,
        cancellable: true,
        cancelled: false,
      },
    });

    const step1 = setTimeout(() => {
      const curr = get().progressTask;
      if (!curr || curr.id !== taskId || curr.cancelled) return;
      set({ progressTask: { ...curr, progress: 58 } });
    }, 180);

    const step2 = setTimeout(() => {
      const curr = get().progressTask;
      if (!curr || curr.id !== taskId || curr.cancelled) return;
      set({ progressTask: { ...curr, progress: 100 } });
      onComplete();
      setTimeout(() => {
        if (get().progressTask?.id === taskId) {
          set({ progressTask: null });
        }
      }, 220);
    }, 380);

    void step1;
    void step2;
  },

  cancelProgressTask: () => {
    const curr = get().progressTask;
    if (!curr) return;
    set({ progressTask: null });
    get().addOperationLog({
      category: 'data',
      title: curr.title,
      detail: t('useStudioStore.operacion_cancelada_por_el_usuario'),
      status: 'cancelled',
    });
    get().addToast({ type: 'warning', title: t('useStudioStore.operacion_cancelada') });
  },

  setPanelSize: (panel, size) => {
    if (panel === 'left') set({ leftPanelWidth: Math.max(220, Math.min(420, size)) });
    if (panel === 'right') set({ rightPanelWidth: Math.max(280, Math.min(480, size)) });
    if (panel === 'bottom') set({ bottomPanelHeight: Math.max(160, Math.min(520, size)) });
  },

  togglePanel: (panel) => {
    if (panel === 'left') set((s) => ({ leftPanelOpen: !s.leftPanelOpen }));
    if (panel === 'right') set((s) => ({ rightPanelOpen: !s.rightPanelOpen }));
    if (panel === 'bottom') set((s) => ({ bottomPanelOpen: !s.bottomPanelOpen }));
  },

  setActiveRightTab: (activeRightTab) => set({ activeRightTab, rightPanelOpen: true }),
  setActiveBottomTab: (activeBottomTab) => set({ activeBottomTab, bottomPanelOpen: true }),
  setActiveModal: (activeModal) => set({ activeModal }),

  resolveCrsPrompt: (layerId, crs) => {
    const layer = get().layers.find((l) => l.id === layerId);
    if (layer && crs && crs !== layer.crs) {
      const from = layer.crs;
      get().updateLayerCrs(layerId, crs);
      set({ activeLayerId: layerId }); // so the fit below zooms to this layer
      get().triggerFitBounds('active');
      get().addOperationLog({
        category: 'layer',
        title: t('store.crs_confirmado', { name: layer.name }),
        detail: t('useStudioStore.el_usuario_eligio_el_huso', { from, crs }),
        status: 'success',
      });
    }
    const rest = get().crsPromptQueue.filter((id) => id !== layerId);
    set({ crsPromptQueue: rest, activeModal: rest.length > 0 ? 'crs-select' : null });
  },

  requestConfirm: (dialog) => set({ confirmDialog: { ...dialog, isOpen: true } }),
  closeConfirm: () => set({ confirmDialog: null }),

  addToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((state) => ({ toasts: [...state.toasts, { ...toast, id }] }));
    setTimeout(() => {
      get().removeToast(id);
    }, 3800);
  },

  removeToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),

  updatePreferences: (patch) =>
    set((state) => ({
      preferences: { ...state.preferences, ...patch },
    })),
}));
