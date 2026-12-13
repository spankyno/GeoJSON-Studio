/**
 * GeoJSON -> KML 2.2. Hand-written on purpose: the `tokml` package pulls in `strxml`, which declares
 * `tap@0.4` as a PRODUCTION dependency (100+ packages, 10 advisories, 3 critical) and breaks the
 * `npm audit --omit=dev` gate. This writer is ~100 lines, has no dependency and no DOM.
 *
 * Coordinates must already be WGS84 lon/lat (KML has no other CRS).
 */
import type { GeoFeature, GeoGeometry } from '../../types/gis';
import { pickProp, textTag, xmlEscape } from './xml';

const NAME_KEYS = ['name', 'nombre', 'title'];
const DESC_KEYS = ['description', 'desc', 'descripcion'];

const pos = (p: number[]): string => p.slice(0, 3).join(',');
const ring = (r: number[][]): string => `<LinearRing><coordinates>${r.map(pos).join(' ')}</coordinates></LinearRing>`;

function polygon(rings: number[][][]): string {
  if (!rings.length) return '';
  const [outer, ...holes] = rings;
  return (
    '<Polygon>' +
    `<outerBoundaryIs>${ring(outer)}</outerBoundaryIs>` +
    holes.map((h) => `<innerBoundaryIs>${ring(h)}</innerBoundaryIs>`).join('') +
    '</Polygon>'
  );
}

/** One KML geometry element, or '' when there is nothing to write. */
export function kmlGeometry(g: GeoGeometry | null): string {
  if (!g) return '';
  const c = g.coordinates as never;
  const empty = !Array.isArray(c) || (c as unknown[]).length === 0;
  switch (g.type) {
    case 'Point':
      return empty ? '' : `<Point><coordinates>${pos(c as number[])}</coordinates></Point>`;
    case 'LineString':
      return empty ? '' : `<LineString><coordinates>${(c as number[][]).map(pos).join(' ')}</coordinates></LineString>`;
    case 'Polygon':
      return empty ? '' : polygon(c as number[][][]);
    case 'MultiPoint':
      return empty ? '' : wrapMulti((c as number[][]).map((p) => kmlGeometry({ type: 'Point', coordinates: p })));
    case 'MultiLineString':
      return empty ? '' : wrapMulti((c as number[][][]).map((l) => kmlGeometry({ type: 'LineString', coordinates: l })));
    case 'MultiPolygon':
      return empty ? '' : wrapMulti((c as number[][][][]).map((p) => polygon(p)));
    case 'GeometryCollection':
      return wrapMulti((g.geometries ?? []).map(kmlGeometry));
    default:
      return '';
  }
}

function wrapMulti(parts: string[]): string {
  const ok = parts.filter(Boolean);
  return ok.length ? `<MultiGeometry>${ok.join('')}</MultiGeometry>` : '';
}

export function kmlPlacemark(f: GeoFeature): string {
  const props = f.properties ?? {};
  const name = pickProp(props, NAME_KEYS);
  const desc = pickProp(props, DESC_KEYS);
  const used = new Set([name?.key, desc?.key]);
  const data = Object.entries(props)
    .filter(([k, v]) => !used.has(k) && v !== null && v !== undefined)
    .map(([k, v]) => `<Data name="${xmlEscape(k)}"><value>${xmlEscape(v)}</value></Data>`)
    .join('');
  return (
    '<Placemark>' +
    textTag('name', name?.value) +
    textTag('description', desc?.value) +
    (data ? `<ExtendedData>${data}</ExtendedData>` : '') +
    kmlGeometry(f.geometry) +
    '</Placemark>'
  );
}

export interface KmlResult {
  content: string;
  /** Features without geometry (written as Placemarks with no shape). */
  withoutGeometry: number;
}

export function featuresToKml(features: GeoFeature[], documentName: string, onProgress?: (fraction: number) => void): KmlResult {
  const parts: string[] = [];
  let withoutGeometry = 0;
  features.forEach((f, i) => {
    if (!kmlGeometry(f.geometry)) withoutGeometry++;
    parts.push(kmlPlacemark(f));
    if (onProgress && i % 2000 === 0) onProgress(i / features.length);
  });
  return {
    withoutGeometry,
    content:
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>' +
      textTag('name', documentName) +
      parts.join('\n') +
      '</Document></kml>\n',
  };
}
