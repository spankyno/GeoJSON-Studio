import { msg, t, type MessageKey } from '../i18n';
import type { BasemapStyle } from '../types/gis';

/**
 * How each basemap is drawn:
 *  - canvas: drawn by the app itself (flat colour + graticule)
 *  - raster: 256 px XYZ tiles painted on the map canvas
 *  - vector: MapLibre GL style rendered under the map canvas (lazy-loaded)
 */
export type BasemapKind = 'canvas' | 'raster' | 'vector';

export interface BasemapDef {
  id: BasemapStyle;
  label: string;
  /** Translated name for the basemaps whose name is a Spanish phrase (the rest are product names). */
  labelKey?: MessageKey;
  kind: BasemapKind;
  /** Light basemaps get dark graticule/labels */
  light: boolean;
  /** Canvas background colour (canvas/raster kinds) */
  background?: string;
  tileUrl?: (z: number, x: number, y: number) => string;
  styleUrl?: string;
  tileAlpha?: number;
  attribution?: string;
  attributionUrl?: string;
  /** Needs a build-time key that is not configured */
  unavailableReason?: MessageKey;
}

const GEOAPIFY_KEY = (import.meta.env.VITE_GEOAPIFY_API_KEY ?? '').trim();
const geoapifyMissing = GEOAPIFY_KEY ? undefined : msg('basemaps.falta_clave_geoapify');

const geoapify = (style: string) => (z: number, x: number, y: number) =>
  `https://maps.geoapify.com/v1/tile/${style}/${z}/${x}/${y}.png?apiKey=${encodeURIComponent(GEOAPIFY_KEY)}`;

const GEOAPIFY_ATTR = 'Powered by Geoapify · © OpenMapTiles · © OpenStreetMap contributors';
const GEOAPIFY_URL = 'https://www.geoapify.com/';
const OFM_ATTR = 'OpenFreeMap · © OpenMapTiles · Data from OpenStreetMap';
const OFM_URL = 'https://openfreemap.org/';

export const BASEMAPS: readonly BasemapDef[] = [
  {
    id: 'dark-vector',
    label: 'Vector Grafito Oscuro',
    labelKey: msg('basemaps.vector_grafito_oscuro'),
    kind: 'canvas',
    light: false,
    background: '#11141b',
  },
  {
    id: 'light-vector',
    label: 'Cartográfico Claro',
    labelKey: msg('basemaps.cartografico_claro'),
    kind: 'canvas',
    light: true,
    background: '#eef2f6',
  },
  {
    id: 'topo-grid',
    label: 'Retícula Topográfica',
    labelKey: msg('basemaps.reticula_topografica'),
    kind: 'canvas',
    light: false,
    background: '#0d1520',
  },
  {
    id: 'osm-tiles',
    label: 'OpenStreetMap',
    kind: 'raster',
    light: true,
    background: '#eef2f6',
    tileAlpha: 0.88,
    tileUrl: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
    attribution: '© OpenStreetMap contributors',
    attributionUrl: 'https://www.openstreetmap.org/copyright',
  },
  {
    id: 'geoapify-bright',
    label: 'Geoapify · Bright',
    kind: 'raster',
    light: true,
    background: '#eef2f6',
    tileUrl: geoapify('osm-bright'),
    attribution: GEOAPIFY_ATTR,
    attributionUrl: GEOAPIFY_URL,
    unavailableReason: geoapifyMissing,
  },
  {
    id: 'geoapify-positron',
    label: 'Geoapify · Positron (gris)',
    labelKey: msg('basemaps.geoapify_positron'),
    kind: 'raster',
    light: true,
    background: '#eef2f6',
    tileUrl: geoapify('positron'),
    attribution: GEOAPIFY_ATTR,
    attributionUrl: GEOAPIFY_URL,
    unavailableReason: geoapifyMissing,
  },
  {
    id: 'geoapify-dark',
    label: 'Geoapify · Dark Matter',
    kind: 'raster',
    light: false,
    background: '#11141b',
    tileUrl: geoapify('dark-matter'),
    attribution: GEOAPIFY_ATTR,
    attributionUrl: GEOAPIFY_URL,
    unavailableReason: geoapifyMissing,
  },
  {
    id: 'openfreemap-liberty',
    label: 'OpenFreeMap · Liberty (vectorial)',
    labelKey: msg('basemaps.ofm_liberty'),
    kind: 'vector',
    light: true,
    background: '#eef2f6',
    styleUrl: 'https://tiles.openfreemap.org/styles/liberty',
    attribution: OFM_ATTR,
    attributionUrl: OFM_URL,
  },
  {
    id: 'openfreemap-positron',
    label: 'OpenFreeMap · Positron (vectorial)',
    labelKey: msg('basemaps.ofm_positron'),
    kind: 'vector',
    light: true,
    background: '#eef2f6',
    styleUrl: 'https://tiles.openfreemap.org/styles/positron',
    attribution: OFM_ATTR,
    attributionUrl: OFM_URL,
  },
  { id: 'none', label: 'Sin mapa base', labelKey: msg('basemaps.sin_mapa_base'), kind: 'canvas', light: false },
];

/** Display name in the active language. */
export function basemapLabel(b: BasemapDef): string {
  return b.labelKey ? t(b.labelKey) : b.label;
}

export function getBasemap(id: BasemapStyle): BasemapDef {
  return BASEMAPS.find((b) => b.id === id) ?? BASEMAPS[0];
}
