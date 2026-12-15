import { useStudioStore } from '../store/useStudioStore';
import type { GeoFeature, GeoLayer } from '../types/gis';

/** Store as it is right after import, captured once so each test can start from it. */
const PRISTINE = useStudioStore.getState();

export function point(id: number, properties: GeoFeature['properties']): GeoFeature {
  return { type: 'Feature', id, properties, geometry: { type: 'Point', coordinates: [-3.7 + id / 100, 40.4] } };
}

export function makeLayer(patch: Partial<GeoLayer> = {}): GeoLayer {
  return {
    id: 'layer-1',
    name: 'Barrios',
    visible: true,
    locked: false,
    color: '#0ea5e9',
    opacity: 1,
    crs: 'EPSG:4326',
    geometryType: 'Point',
    createdAt: '2026-01-01T00:00:00.000Z',
    features: [
      point(1, { name: 'Centro', population: 140000, district: 'Norte' }),
      point(2, { name: 'Retiro', population: 120000, district: 'Sur' }),
      point(3, { name: 'Latina', population: 260000, district: 'Sur' }),
      point(4, { name: 'Moncloa', population: null, district: 'Norte' }),
    ],
    ...patch,
  };
}

/** Resets the whole store and installs `layers` (the first one becomes the active layer). */
export function resetStore(layers: GeoLayer[] = [makeLayer()]) {
  useStudioStore.setState(
    {
      ...PRISTINE,
      layers,
      activeLayerId: layers[0]?.id ?? null,
      selectedFeatureIds: [],
      filteredFeatureIds: null,
      lastSqlResult: null,
      confirmDialog: null,
      crsPromptQueue: [],
      activeModal: null,
      toasts: [],
      operationsLog: [],
      changelog: [],
    },
    true,
  );
}
