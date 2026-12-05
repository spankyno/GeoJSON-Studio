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
 * Full snapshot (structural changes: add/remove/reorder layers).
 * Layer-features snapshot (only feature list of one layer changed) — much cheaper.
 */
export type HistorySnapshot =
  | {
      kind: 'full';
      label: string;
      activeLayerId: string | null;
      layers: GeoLayer[];
    }
  | {
      kind: 'layer-features';
      label: string;
      activeLayerId: string | null;
      layerId: string;
      features: GeoFeature[];
      geometryType?: GeoLayer['geometryType'];
    };

export function makeFullSnapshot(
  layers: GeoLayer[],
  activeLayerId: string | null,
  label: string
): HistorySnapshot {
  return {
    kind: 'full',
    label,
    activeLayerId,
    layers: cloneLayers(layers),
  };
}

export function makeLayerFeaturesSnapshot(
  layer: GeoLayer,
  activeLayerId: string | null,
  label: string
): HistorySnapshot {
  return {
    kind: 'layer-features',
    label,
    activeLayerId,
    layerId: layer.id,
    features: cloneFeatures(layer.features),
    geometryType: layer.geometryType,
  };
}

export function applySnapshot(layers: GeoLayer[], snap: HistorySnapshot): GeoLayer[] {
  if (snap.kind === 'full') {
    return cloneLayers(snap.layers);
  }
  return layers.map((l) =>
    l.id === snap.layerId
      ? {
          ...l,
          features: cloneFeatures(snap.features),
          geometryType: snap.geometryType ?? l.geometryType,
        }
      : l
  );
}
