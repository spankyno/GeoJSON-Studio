import { FeatureSpatialIndex } from '../../core/spatial/featureIndex';
import type { GeoFeature } from '../../types/gis';

const cache = new WeakMap<GeoFeature[], FeatureSpatialIndex>();

/**
 * One spatial index per features array, built lazily and shared by the renderer (viewport culling)
 * and the identify / select tools. Layers are replaced immutably by the store, so a new array
 * simply gets a new index and the old one is garbage-collected with it.
 */
export function getLayerIndex(features: GeoFeature[]): FeatureSpatialIndex {
  let idx = cache.get(features);
  if (!idx) {
    idx = new FeatureSpatialIndex(features);
    cache.set(features, idx);
  }
  return idx;
}
