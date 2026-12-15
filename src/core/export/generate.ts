/**
 * Builds the text of every export format. Kept out of `fileService` so the export worker (2.8) only
 * bundles what exporting needs, not the importers (papaparse, topojson-client, demo data).
 */
import { csvCell } from './csv';
import { topology as buildTopology } from 'topojson-server';
import { getCrsDefinition, normalizeCrs, transformCoords as crsTransformCoords } from '../projections/crs';
import { geospatialService } from '../../services/geospatialService';
import type { ExportOptions, GeoFeature } from '../../types/gis';
import { isWgs84OnlyFormat, WGS84 } from './formatRules';
import { featuresToGpx } from './gpx';
import { featuresToKml } from './kml';
import { rewindGeometry, wgs84Issues, wgs84Warnings } from './rfc7946';
import { t } from '../../i18n';

function roundCoords(coords: unknown, precision: number): unknown {
  if (typeof coords === 'number') {
    const factor = Math.pow(10, precision);
    return Math.round(coords * factor) / factor;
  }
  if (Array.isArray(coords)) {
    return coords.map((item) => roundCoords(item, precision));
  }
  return coords;
}

export function toWkt(geometry: GeoFeature['geometry']): string {
  if (!geometry) return '';
  const pos = (p: number[]) => p.join(' ');
  const line = (l: number[][]) => `(${l.map(pos).join(', ')})`;
  const poly = (rings: number[][][]) => `(${rings.map(line).join(', ')})`;
  const c = geometry.coordinates as never;
  const isEmpty = !geometry.coordinates || (Array.isArray(c) && (c as unknown[]).length === 0);

  switch (geometry.type) {
    case 'Point':
      return isEmpty ? 'POINT EMPTY' : `POINT (${pos(c as number[])})`;
    case 'LineString':
      return isEmpty ? 'LINESTRING EMPTY' : `LINESTRING ${line(c as number[][])}`;
    case 'Polygon':
      return isEmpty ? 'POLYGON EMPTY' : `POLYGON ${poly(c as number[][][])}`;
    case 'MultiPoint':
      return isEmpty ? 'MULTIPOINT EMPTY' : `MULTIPOINT (${(c as number[][]).map((p) => `(${pos(p)})`).join(', ')})`;
    case 'MultiLineString':
      return isEmpty ? 'MULTILINESTRING EMPTY' : `MULTILINESTRING (${(c as number[][][]).map(line).join(', ')})`;
    case 'MultiPolygon':
      return isEmpty ? 'MULTIPOLYGON EMPTY' : `MULTIPOLYGON (${(c as number[][][][]).map(poly).join(', ')})`;
    case 'GeometryCollection': {
      const parts = (geometry.geometries ?? []).map((g) => toWkt(g)).filter(Boolean);
      return parts.length ? `GEOMETRYCOLLECTION (${parts.join(', ')})` : 'GEOMETRYCOLLECTION EMPTY';
    }
    default:
      return '';
  }
}

/**
 * Builds the text of an export. `onProgress` (0..1) is called while the features are prepared and
 * serialised, so a caller running this in a worker can show progress.
 *
 * GeoJSON, KML and GPX are always written in WGS84 (`options.crs` is ignored for them), and GeoJSON
 * follows RFC 7946: no `crs` member and polygon rings wound by the right-hand rule.
 */
export function generateExportContent(
  features: GeoFeature[],
  options: ExportOptions,
  onProgress?: (fraction: number) => void,
): { content: string; mimeType: string; ext: string; warnings: string[] } {
  const warnings: string[] = [];
  // The coordinates are expressed in the layer's own CRS, not necessarily WGS84.
  const sourceCrs = normalizeCrs(options.sourceCrs || 'EPSG:4326');
  const wgs84Only = isWgs84OnlyFormat(options.format);
  const targetCrs = wgs84Only ? WGS84 : normalizeCrs(options.crs || sourceCrs);
  if (wgs84Only && sourceCrs !== WGS84 && !getCrsDefinition(sourceCrs)) {
    warnings.push(t('generate.el_crs_no_es_conocido', { sourceCrs }));
  }
  // Serialising is the second half of the work for formats that can report it per feature
  const prepShare = options.format === 'topojson' ? 0.8 : 0.5;
  const total = Math.max(1, features.length);
  const filteredPropsFeatures: GeoFeature[] = [];
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    const nextProps: Record<string, unknown> = {};
    if (options.selectedProperties.length === 0) {
      Object.assign(nextProps, f.properties);
    } else {
      for (const key of options.selectedProperties) {
        if (f.properties && key in f.properties) {
          nextProps[key] = f.properties[key];
        }
      }
    }
    let coords = f.geometry?.coordinates;
    if (coords != null) {
      coords = crsTransformCoords(coords, sourceCrs, targetCrs);
      coords = roundCoords(coords, options.precision);
    }
    let geometry = f.geometry ? ({ ...f.geometry, coordinates: coords } as GeoFeature['geometry']) : null;
    if (options.format === 'geojson') geometry = rewindGeometry(geometry);
    filteredPropsFeatures.push({
      type: 'Feature' as const,
      id: f.id,
      properties: nextProps as GeoFeature['properties'],
      geometry,
    });
    if (onProgress && i % 1000 === 0) onProgress((i / total) * prepShare);
  }
  if (wgs84Only) warnings.push(...wgs84Warnings(wgs84Issues(filteredPropsFeatures)));
  const serialise = (fraction: number) => onProgress?.(prepShare + fraction * (1 - prepShare));

  switch (options.format) {
    case 'geojson': {
      // One feature at a time (identical text to JSON.stringify of the whole collection) so progress can
      // be reported and no single huge stringify call is needed.
      const pretty = !options.minify;
      const head = pretty
        ? `{\n  "type": "FeatureCollection",\n  "name": ${JSON.stringify(options.fileName)},\n  "features": [`
        : `{"type":"FeatureCollection","name":${JSON.stringify(options.fileName)},"features":[`;
      const parts: string[] = [];
      for (let i = 0; i < filteredPropsFeatures.length; i++) {
        parts.push(
          pretty
            ? '    ' + JSON.stringify(filteredPropsFeatures[i], null, 2).replace(/\n/g, '\n    ')
            : JSON.stringify(filteredPropsFeatures[i]),
        );
        if (i % 1000 === 0) serialise(i / total);
      }
      const body = parts.length === 0 ? '' : pretty ? `\n${parts.join(',\n')}\n  ` : parts.join(',');
      return {
        content: `${head}${body}]${pretty ? '\n}' : '}'}`,
        mimeType: 'application/geo+json',
        ext: 'geojson',
        warnings,
      };
    }
    case 'kml': {
      const r = featuresToKml(filteredPropsFeatures, options.fileName, serialise);
      if (r.withoutGeometry) warnings.push(t('generate.registro_s_sin_geometria_se', { withoutGeometry: r.withoutGeometry }));
      return { content: r.content, mimeType: 'application/vnd.google-earth.kml+xml', ext: 'kml', warnings };
    }
    case 'gpx': {
      const r = featuresToGpx(filteredPropsFeatures, options.fileName, serialise);
      if (r.skippedPolygons) {
        warnings.push(t('generate.gpx_no_tiene_poligonos_registro', { skippedPolygons: r.skippedPolygons }));
      }
      if (r.waypoints + r.routes + r.tracks === 0) warnings.push(t('generate.el_archivo_gpx_no_contiene'));
      warnings.push(t('generate.gpx_solo_conserva_nombre_descripcion'));
      return { content: r.content, mimeType: 'application/gpx+xml', ext: 'gpx', warnings };
    }
    case 'topojson': {
      // topojson-server builds a proper Topology: shared arcs between neighbours,
      // a bbox computed from the exported (reprojected) coordinates and valid null geometries.
      const objectName = options.fileName || 'layer';
      const topology = buildTopology({
        [objectName]: {
          type: 'FeatureCollection',
          features: filteredPropsFeatures,
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any);
      return {
        content: options.minify ? JSON.stringify(topology) : JSON.stringify(topology, null, 2),
        mimeType: 'application/json',
        ext: 'topojson',
        warnings,
      };
    }
    case 'csv': {
      const cols = Array.from(new Set(filteredPropsFeatures.flatMap((f) => Object.keys(f.properties ?? {}))));
      const escape = csvCell;
      const header = [...cols, 'geometry_type', 'wkt'].map(escape).join(',');
      const lines = filteredPropsFeatures.map((f) => {
        const vals = cols.map((c) => escape(f.properties?.[c]));
        vals.push(escape(f.geometry?.type ?? 'None'));
        vals.push(escape(toWkt(f.geometry as GeoFeature['geometry'])));
        return vals.join(',');
      });
      return {
        content: '\uFEFF' + [header, ...lines].join('\n'), // BOM for Excel UTF-8
        mimeType: 'text/csv;charset=utf-8',
        ext: 'csv',
        warnings,
      };
    }
    case 'svg': {
      const bbox = geospatialService.computeBoundingBox(filteredPropsFeatures as unknown as GeoFeature[]) ?? [-3.8, 40.35, -3.6, 40.5];
      const [minX, minY, maxX, maxY] = bbox;
      const w = 800;
      const h = 600;
      const dx = maxX - minX || 1;
      const dy = maxY - minY || 1;
      const project = (x: number, y: number): [number, number] => [
        ((x - minX) / dx) * (w - 40) + 20,
        h - (((y - minY) / dy) * (h - 40) + 20),
      ];

      const svgElements = filteredPropsFeatures
        .map((f) => {
          if (!f.geometry) return '';
          if (f.geometry.type === 'Point') {
            const [px, py] = project((f.geometry.coordinates as number[])[0], (f.geometry.coordinates as number[])[1]);
            return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4" fill="#0ea5e9" />`;
          }
          if (f.geometry.type === 'LineString') {
            const pts = (f.geometry.coordinates as number[][])
              .map(([x, y]) =>
                project(x, y)
                  .map((v) => v.toFixed(1))
                  .join(','),
              )
              .join(' ');
            return `<polyline points="${pts}" fill="none" stroke="#14b8a6" stroke-width="2" />`;
          }
          if (f.geometry.type === 'Polygon') {
            const rings = f.geometry.coordinates as number[][][];
            const d = rings
              .map(
                (ring) =>
                  'M ' +
                  ring
                    .map(([x, y]) =>
                      project(x, y)
                        .map((v) => v.toFixed(1))
                        .join(' '),
                    )
                    .join(' L ') +
                  ' Z',
              )
              .join(' ');
            return `<path d="${d}" fill="#0ea5e9" fill-opacity="0.35" stroke="#0ea5e9" stroke-width="1.5" />`;
          }
          if (f.geometry.type === 'MultiLineString') {
            return (f.geometry.coordinates as number[][][])
              .map((line) => {
                const pts = line
                  .map(([x, y]) =>
                    project(x, y)
                      .map((v) => v.toFixed(1))
                      .join(','),
                  )
                  .join(' ');
                return `<polyline points="${pts}" fill="none" stroke="#14b8a6" stroke-width="2" />`;
              })
              .join('\n  ');
          }
          if (f.geometry.type === 'MultiPolygon') {
            return (f.geometry.coordinates as number[][][][])
              .map((poly) => {
                const d = poly
                  .map(
                    (ring) =>
                      'M ' +
                      ring
                        .map(([x, y]) =>
                          project(x, y)
                            .map((v) => v.toFixed(1))
                            .join(' '),
                        )
                        .join(' L ') +
                      ' Z',
                  )
                  .join(' ');
                return `<path d="${d}" fill="#0ea5e9" fill-opacity="0.35" stroke="#0ea5e9" stroke-width="1.5" />`;
              })
              .join('\n  ');
          }
          if (f.geometry.type === 'MultiPoint') {
            return (f.geometry.coordinates as number[][])
              .map(([x, y]) => {
                const [px, py] = project(x, y);
                return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4" fill="#0ea5e9" />`;
              })
              .join('\n  ');
          }
          return '';
        })
        .join('\n  ');

      return {
        content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">\n  <rect width="100%" height="100%" fill="#111317" />\n  ${svgElements}\n</svg>`,
        mimeType: 'image/svg+xml',
        ext: 'svg',
        warnings,
      };
    }
    case 'png':
    case 'jpg':
      // Rendered from the map canvas (see services/mapCapture.ts), never from data
      throw new Error(t('generate.los_formatos_de_imagen_se'));
  }
}
