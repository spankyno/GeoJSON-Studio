export type GeometryType =
  | 'Point'
  | 'MultiPoint'
  | 'LineString'
  | 'MultiLineString'
  | 'Polygon'
  | 'MultiPolygon'
  | 'GeometryCollection';

export type Position = number[]; // [lon, lat, elev?]

export interface GeoGeometry {
  type: GeometryType;
  coordinates?: unknown;
  geometries?: GeoGeometry[];
}

export type PropertyValue = string | number | boolean | null | undefined;

export interface GeoFeature {
  type: 'Feature';
  id?: string | number;
  geometry: GeoGeometry | null;
  properties: Record<string, PropertyValue>;
}

export interface GeoFeatureCollection {
  type: 'FeatureCollection';
  name?: string;
  crs?: {
    type: string;
    properties: { name: string };
  };
  features: GeoFeature[];
}

export type LayerGeometryCategory = 'Point' | 'LineString' | 'Polygon' | 'Mixed' | 'Empty';

export type StyleMode = 'single' | 'categorized' | 'graduated';
export type GraduatedMethod = 'equal-interval' | 'quantile';

export interface LayerStyleConfig {
  mode: StyleMode;
  field?: string;
  singleColor?: string;
  categories?: Record<string, string>;
  breaks?: number[];
  colors?: string[];
  method?: GraduatedMethod;
  classCount?: number;
}

export interface GeoLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  color: string;
  opacity: number; // 0 to 1
  style?: LayerStyleConfig;
  crs: string;
  features: GeoFeature[];
  geometryType: LayerGeometryCategory;
  sourceFileName?: string;
  createdAt: string;
  /** Transient: messages produced while importing (e.g. assumed CRS). Shown once and then dropped. */
  importWarnings?: string[];
  /** Transient: the CRS was guessed as a UTM zone and must be confirmed by the user. */
  crsNeedsConfirmation?: boolean;
}

export type MapTool = 'pan' | 'identify' | 'rectangle' | 'polygon';

export type BasemapStyle =
  | 'dark-vector'
  | 'light-vector'
  | 'osm-tiles'
  | 'geoapify-bright'
  | 'geoapify-positron'
  | 'geoapify-dark'
  | 'openfreemap-liberty'
  | 'openfreemap-positron'
  | 'topo-grid'
  | 'none';

export type RightToolTab =
  | 'datos'
  | 'geometria'
  | 'simplificacion'
  | 'limpieza'
  | 'campos'
  | 'estadisticas';

export type BottomPanelTab =
  | 'atributos'
  | 'sql'
  | 'operaciones'
  | 'estadisticas'
  | 'cambios';

export type SimplificationAlgorithm = 'douglas-peucker' | 'visvalingam-whyatt';

export interface SimplificationConfig {
  algorithm: SimplificationAlgorithm;
  tolerance: number; // 0 to 0.05 degrees or meters equivalent
  preserveTopology: boolean;
  preserveBorders: boolean;
  previewActive: boolean;
  /**
   * Metres. Before simplifying topologically, snap vertices closer than this to each other so
   * neighbours that differ by rounding noise share exactly the same border. 0 / undefined = off.
   */
  snapTolerance?: number;
}

export interface SimplificationMetrics {
  originalVertices: number;
  simplifiedVertices: number;
  removedVerticesPercent: number;
  originalBytes: number;
  estimatedBytes: number;
  reductionPercent: number;
  /** Vertices moved by the snap step (only present when snapping was on). */
  snappedVertices?: number;
}

export type CleaningOperationId =
  | 'remove-slivers'
  | 'fix-self-intersections'
  | 'detect-invalid'
  | 'repair-polygons'
  | 'remove-empty'
  | 'remove-duplicates'
  | 'detect-overlapping-lines'
  | 'merge-segments'
  | 'remove-redundant-vertices'
  | 'normalize-geometries';

export interface CleaningParams {
  sliverAreaThreshold: number;
  snapTolerance: number;
  duplicateCheckGeometry: boolean;
  duplicateCheckAttributes: boolean;
  mergeMaxGap: number;
}

export interface CleaningPreviewResult {
  operationId: CleaningOperationId;
  affectedCount: number;
  affectedFeatureIds: string[];
  summary: string;
  details: string[];
}

export type ExportFormat = 'geojson' | 'topojson' | 'csv' | 'svg' | 'kml' | 'gpx' | 'png' | 'jpg';
/** Image exports render the current map view (basemap included) instead of serialising data. */
export const IMAGE_FORMATS: readonly ExportFormat[] = ['png', 'jpg'];
export type ExportScope = 'all' | 'active' | 'selected' | 'filtered';

export interface ExportOptions {
  format: ExportFormat;
  scope: ExportScope;
  crs: string;
  /** CRS in which the input coordinates are expressed (defaults to EPSG:4326). */
  sourceCrs?: string;
  precision: number;
  selectedProperties: string[];
  fileName: string;
  minify: boolean;
}

export interface SqlExecutionResult {
  query: string;
  type: 'SELECT' | 'UPDATE' | 'DELETE' | 'ERROR';
  columns: string[];
  rows: Record<string, PropertyValue>[];
  affectedCount: number;
  executionMs: number;
  message: string;
  error?: string;
}

export interface OperationLogEntry {
  id: string;
  timestamp: string;
  category: 'import' | 'export' | 'sql' | 'simplification' | 'cleaning' | 'fields' | 'data' | 'layer';
  title: string;
  detail: string;
  status: 'success' | 'warning' | 'error' | 'cancelled';
  affectedRecords?: number;
}

export interface ChangelogEntry {
  id: string;
  timestamp: string;
  action: string;
  layerName: string;
  summary: string;
  undoable: boolean;
}

export interface ProgressTask {
  id: string;
  title: string;
  progress: number; // 0 to 100
  cancellable: boolean;
  cancelled: boolean;
}

export interface ToastNotification {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
}

export interface StudioPreferences {
  defaultCrs: string;
  coordinatePrecision: number;
  confirmDestructive: boolean;
  showVertexHandles: boolean;
  tablePageSize: number;
}

export interface ConfirmDialogState {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
}
