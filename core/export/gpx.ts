/**
 * GeoJSON -> GPX 1.1. Points become waypoints, lines become tracks (or routes when they came from a
 * GPX route, `_gpxType: 'rte'`). GPX has no polygons: they are skipped and counted so the caller
 * can warn. Only the standard GPX fields are written (name, desc, cmt, type, sym, time); other
 * attributes cannot be represented and are not exported.
 * Coordinates must already be WGS84 lon/lat.
 */
import type { GeoFeature, GeoGeometry } from '../../types/gis';
import { pickProp, textTag } from './xml';

const pt = (tag: string, p: number[]): string =>
  `<${tag} lat="${p[1]}" lon="${p[0]}">${typeof p[2] === 'number' && Number.isFinite(p[2]) ? `<ele>${p[2]}</ele>` : ''}</${tag}>`;

/** Time goes right after <ele> in GPX 1.1; only valid dates are written. */
function isoTime(v: string | undefined): string {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `<time>${d.toISOString()}</time>`;
}

function meta(props: Record<string, unknown>): { name: string; cmt: string; desc: string; sym: string; type: string; time: string } {
  const get = (k: string[]) => pickProp(props, k)?.value;
  return {
    name: textTag('name', get(['name', 'nombre', 'title'])),
    cmt: textTag('cmt', get(['cmt', 'comment'])),
    desc: textTag('desc', get(['desc', 'description', 'descripcion'])),
    sym: textTag('sym', get(['sym'])),
    type: textTag('type', get(['type', 'tipo'])),
    time: isoTime(get(['time'])),
  };
}

export interface GpxResult {
  content: string;
  waypoints: number;
  tracks: number;
  routes: number;
  /** Polygon / MultiPolygon geometries that GPX cannot hold. */
  skippedPolygons: number;
}

export function featuresToGpx(features: GeoFeature[], documentName: string, onProgress?: (fraction: number) => void): GpxResult {
  const wpts: string[] = [];
  const rtes: string[] = [];
  const trks: string[] = [];
  let skippedPolygons = 0;

  const visit = (g: GeoGeometry | null, props: Record<string, unknown>): void => {
    if (!g) return;
    const m = meta(props);
    const c = g.coordinates as never;
    switch (g.type) {
      case 'Point':
        if (Array.isArray(c) && (c as number[]).length >= 2) {
          // GPX 1.1 order inside <wpt>: ele, time, name, cmt, desc, sym, type
          wpts.push(pt('wpt', c as number[]).replace('</wpt>', `${m.time}${m.name}${m.cmt}${m.desc}${m.sym}${m.type}</wpt>`));
        }
        break;
      case 'MultiPoint':
        for (const p of (c as number[][]) ?? []) visit({ type: 'Point', coordinates: p }, props);
        break;
      case 'LineString':
        if ((c as number[][])?.length) {
          const isRoute = props._gpxType === 'rte';
          const head = `${m.name}${m.cmt}${m.desc}${m.type}`;
          if (isRoute) rtes.push(`<rte>${head}${(c as number[][]).map((p) => pt('rtept', p)).join('')}</rte>`);
          else trks.push(`<trk>${head}<trkseg>${(c as number[][]).map((p) => pt('trkpt', p)).join('')}</trkseg></trk>`);
        }
        break;
      case 'MultiLineString':
        if ((c as number[][][])?.length) {
          const segs = (c as number[][][]).map((l) => `<trkseg>${l.map((p) => pt('trkpt', p)).join('')}</trkseg>`).join('');
          trks.push(`<trk>${m.name}${m.cmt}${m.desc}${m.type}${segs}</trk>`);
        }
        break;
      case 'Polygon':
      case 'MultiPolygon':
        skippedPolygons++;
        break;
      case 'GeometryCollection':
        for (const sub of g.geometries ?? []) visit(sub, props);
        break;
    }
  };

  features.forEach((f, i) => {
    visit(f.geometry, (f.properties ?? {}) as Record<string, unknown>);
    if (onProgress && i % 2000 === 0) onProgress(i / features.length);
  });

  return {
    waypoints: wpts.length,
    routes: rtes.length,
    tracks: trks.length,
    skippedPolygons,
    // GPX 1.1 order: metadata, wpt*, rte*, trk*
    content:
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<gpx version="1.1" creator="GeoJSON Studio" xmlns="http://www.topografix.com/GPX/1/1">' +
      `<metadata>${textTag('name', documentName)}</metadata>\n` +
      [...wpts, ...rtes, ...trks].join('\n') +
      '</gpx>\n',
  };
}
