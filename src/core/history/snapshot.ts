import { GeoFeature, GeoLayer } from '../../types/gis';

export function cloneLayers(layers: GeoLayer[]): GeoLayer[] {
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(layers);
    }
  } catch {
    /* fall through */
  }
  return JSON.parse(JSON.stringify(layers)) as GeoLayer[];
}

export function cloneLayer(layer: GeoLayer): GeoLayer {
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(layer);
    }
  } catch {
    /* fall through */
  }
  return JSON.parse(JSON.stringify(layer)) as GeoLayer;
}

export function cloneFeatures(features: GeoFeature[]): GeoFeature[] {
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(features);
    }
  } catch {
    /* fall through */
  }
  return JSON.parse(JSON.stringify(features)) as GeoFeature[];
}

/**
 * HISTORY = SNAPSHOTS BY REFERENCE
 *
 * The store never changes layers or features in place: every action builds new objects and reuses
 * the untouched ones. So a snapshot does not need a copy of the data, only a reference to the
 * objects that existed at that moment. Taking one is O(1), and the memory it keeps alive is just
 * what has since been replaced (everything unchanged is shared with the current state).
 *
 * THE CONTRACT: nothing may mutate a layer, a feature, its properties or its geometry after it is
 * in the store. The store tests deep-freeze the state to enforce it (a mutation then throws).
 *
 * Three kinds of snapshot, so that undoing one thing does not undo unrelated things:
 *  - 'layer-features': the features (and geometry type / CRS) of ONE layer;
 *  - 'layer-props'   : name, colour, opacity, symbology and CRS label of ONE layer;
 *  - 'full'          : the whole list of layers (add / remove / duplicate / import).
 */
export type LayerProps = Pick<GeoLayer, 'name' | 'color' | 'opacity' | 'style' | 'crs'>;

interface SnapshotBase {
  label: string;
  activeLayerId: string | null;
  /** Time the entry was last touched (ms). Used to merge a burst of the same change into one step. */
  at: number;
  /** Entries with the same key made close in time are merged (e.g. dragging an opacity slider). */
  coalesceKey?: string;
}

export type HistorySnapshot =
  | (SnapshotBase & { kind: 'full'; layers: GeoLayer[] })
  | (SnapshotBase & {
      kind: 'layer-features';
      layerId: string;
      features: GeoFeature[];
      geometryType?: GeoLayer['geometryType'];
      /** Restored together with the features: a reprojection changes both. */
      crs?: string;
    })
  | (SnapshotBase & { kind: 'layer-props'; layerId: string; props: LayerProps });

/** Most steps kept, and a cap on how many feature slots the history may keep reachable. */
export const MAX_HISTORY_ENTRIES = 50;
export const MAX_HISTORY_FEATURE_SLOTS = 2_000_000;
/** Same change on the same layer within this time (ms) is one undo step. */
export const COALESCE_WINDOW_MS = 1000;

export function makeFullSnapshot(
  layers: GeoLayer[],
  activeLayerId: string | null,
  label: string,
  at = Date.now()
): HistorySnapshot {
  return { kind: 'full', label, activeLayerId, layers, at };
}

export function makeLayerFeaturesSnapshot(
  layer: GeoLayer,
  activeLayerId: string | null,
  label: string,
  at = Date.now()
): HistorySnapshot {
  return {
    kind: 'layer-features',
    label,
    activeLayerId,
    layerId: layer.id,
    features: layer.features,
    geometryType: layer.geometryType,
    crs: layer.crs,
    at,
  };
}

export function makeLayerPropsSnapshot(
  layer: GeoLayer,
  activeLayerId: string | null,
  label: string,
  coalesceKey?: string,
  at = Date.now()
): HistorySnapshot {
  return {
    kind: 'layer-props',
    label,
    activeLayerId,
    layerId: layer.id,
    props: { name: layer.name, color: layer.color, opacity: layer.opacity, style: layer.style, crs: layer.crs },
    at,
    coalesceKey,
  };
}

/** The state to restore. `snap` is never modified or copied. */
export function applySnapshot(layers: GeoLayer[], snap: HistorySnapshot): GeoLayer[] {
  switch (snap.kind) {
    case 'full':
      return snap.layers;
    case 'layer-features':
      return layers.map((l) =>
        l.id === snap.layerId
          ? {
              ...l,
              features: snap.features,
              geometryType: snap.geometryType ?? l.geometryType,
              crs: snap.crs ?? l.crs,
            }
          : l
      );
    case 'layer-props':
      return layers.map((l) => (l.id === snap.layerId ? { ...l, ...snap.props } : l));
  }
}

/**
 * A snapshot of the CURRENT state with the same scope as `snap` (what undo stores so that redo can
 * come back). Falls back to a full snapshot when the layer is gone.
 */
export function snapshotOfCurrent(
  snap: HistorySnapshot,
  layers: GeoLayer[],
  activeLayerId: string | null,
  at = Date.now()
): HistorySnapshot {
  if (snap.kind !== 'full') {
    const layer = layers.find((l) => l.id === snap.layerId);
    if (layer) {
      return snap.kind === 'layer-features'
        ? makeLayerFeaturesSnapshot(layer, activeLayerId, snap.label, at)
        : makeLayerPropsSnapshot(layer, activeLayerId, snap.label, undefined, at);
    }
  }
  return makeFullSnapshot(layers, activeLayerId, snap.label, at);
}

/** Feature slots a snapshot keeps reachable (an upper bound on the memory it pins). */
export function retainedSlots(snap: HistorySnapshot): number {
  switch (snap.kind) {
    case 'full':
      return snap.layers.reduce((n, l) => n + l.features.length, 0);
    case 'layer-features':
      return snap.features.length;
    case 'layer-props':
      return 0;
  }
}

/** Keeps the newest entries within both caps (oldest are dropped first). */
export function trimHistory(
  entries: HistorySnapshot[],
  maxEntries = MAX_HISTORY_ENTRIES,
  maxSlots = MAX_HISTORY_FEATURE_SLOTS
): HistorySnapshot[] {
  let out = entries.length > maxEntries ? entries.slice(entries.length - maxEntries) : entries;
  let slots = out.reduce((n, e) => n + retainedSlots(e), 0);
  let drop = 0;
  // Never drop the newest entry, even if it alone is above the cap
  while (slots > maxSlots && drop < out.length - 1) slots -= retainedSlots(out[drop++]);
  if (drop > 0) out = out.slice(drop);
  return out;
}
