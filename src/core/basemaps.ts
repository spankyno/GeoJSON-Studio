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
  unavailableReason?: string;
}

const GEOAPIFY_KEY = (import.meta.env.VITE_GEOAPIFY_API_KEY ?? '').trim();
const geoapifyMissing = GEOAPIFY_KEY ? undefined : 'Falta VITE_GEOAPIFY_API_KEY en la configuración de compilación.';

const geoapify = (style: string) => (z: number, x: number, y: number) =>
  `https://maps.geoapify.com/v1/tile/${style}/${z}/${x}/${y}.png?apiKey=${encodeURIComponent(GEOAPIFY_KEY)}`;

const GEOAPIFY_ATTR = 'Powered by Geoapify · © OpenMapTiles · © OpenStreetMap contributors';
const GEOAPIFY_URL = 'https://www.geoapify.com/';
const OFM_ATTR = 'OpenFreeMap · © OpenMapTiles · Data from OpenStreetMap';
const OFM_URL = 'https://openfreemap.org/';

export const BASEMAPS: readonly BasemapDef[] = [
  { id: 'dark-vector', label: 'Vector Grafito Oscuro', kind: 'canvas', light: false, background: '#11141b' },
  { id: 'light-vector', label: 'Cartográfico Claro', kind: 'canvas', light: true, background: '#eef2f6' },
  { id: 'topo-grid', label: 'Retícula Topográfica', kind: 'canvas', light: false, background: '#0d1520' },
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
    kind: 'vector',
    light: true,
    background: '#eef2f6',
    styleUrl: 'https://tiles.openfreemap.org/styles/positron',
    attribution: OFM_ATTR,
    attributionUrl: OFM_URL,
  },
  { id: 'none', label: 'Sin mapa base', kind: 'canvas', light: false },
];

export function getBasemap(id: BasemapStyle): BasemapDef {
  return BASEMAPS.find((b) => b.id === id) ?? BASEMAPS[0];
}
