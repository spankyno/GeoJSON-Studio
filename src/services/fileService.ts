import Papa from 'papaparse';
import { feature as topoFeature } from 'topojson-client';
import { topology as buildTopology } from 'topojson-server';
import { newLayerId } from '../core/ids';
import { LAYER_PALETTE } from '../data/demoGeoJSON';
import { detectCrs, normalizeCrs, transformCoords as crsTransformCoords } from '../core/projections/crs';
import { ExportOptions, GeoFeature, GeoLayer } from '../types/gis';
import { geospatialService } from './geospatialService';

const PROJECT_STORAGE_KEY = 'geojson_studio_project_v1';

export interface SavedProjectPayload {
  projectName: string;
  crs: string;
  savedAt: string;
  layers: GeoLayer[];
}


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

/**
 * TopoJSON -> GeoJSON features using topojson-client, which correctly handles
 * `transform` (quantization), delta-encoded arcs and reversed (negative) arc indices.
 */
export function featuresFromTopoJSON(topology: Record<string, unknown>): GeoFeature[] {
  const objects = (topology.objects as Record<string, unknown>) ?? {};
  const names = Object.keys(objects);
  const features: GeoFeature[] = [];

  for (const name of names) {
    const obj = objects[name];
    if (!obj) continue;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const converted = topoFeature(topology as any, obj as any) as any;
    const list: GeoFeature[] =
      converted.type === 'FeatureCollection' ? converted.features : [converted];
    list.forEach((f, i) => {
      // With several objects the ids may repeat between them: namespace them.
      const rawId = f.id ?? f.properties?.id;
      const baseId = typeof rawId === 'string' || typeof rawId === 'number' ? rawId : i + 1;
      features.push({
        type: 'Feature',
        id: names.length > 1 ? `${name}:${baseId}` : baseId,
        properties: f.properties ?? {},
        geometry: f.geometry ?? null,
      });
    });
  }
  return features;
}

// ---------------------------------------------------------------------------
// WKT
// ---------------------------------------------------------------------------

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
      return isEmpty
        ? 'MULTIPOINT EMPTY'
        : `MULTIPOINT (${(c as number[][]).map((p) => `(${pos(p)})`).join(', ')})`;
    case 'MultiLineString':
      return isEmpty
        ? 'MULTILINESTRING EMPTY'
        : `MULTILINESTRING (${(c as number[][][]).map(line).join(', ')})`;
    case 'MultiPolygon':
      return isEmpty
        ? 'MULTIPOLYGON EMPTY'
        : `MULTIPOLYGON (${(c as number[][][][]).map(poly).join(', ')})`;
    case 'GeometryCollection': {
      const parts = (geometry.geometries ?? []).map((g) => toWkt(g)).filter(Boolean);
      return parts.length ? `GEOMETRYCOLLECTION (${parts.join(', ')})` : 'GEOMETRYCOLLECTION EMPTY';
    }
    default:
      return '';
  }
}

type WktTree = number[] | WktTree[];

function readWktGroup(s: string, start: number, keepDims: number): [WktTree[], number] {
  // s[start] === '('
  const items: WktTree[] = [];
  let cur = '';
  const flush = () => {
    if (!cur.trim()) return;
    const nums = cur.trim().split(/\s+/).map(Number);
    if (nums.length < 2 || nums.some((n) => !Number.isFinite(n))) {
      throw new Error('WKT coordinate');
    }
    items.push(nums.slice(0, keepDims));
    cur = '';
  };
  let i = start + 1;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '(') {
      const [group, next] = readWktGroup(s, i, keepDims);
      items.push(group);
      cur = '';
      i = next;
    } else if (ch === ',') {
      flush();
      cur = '';
      i++;
    } else if (ch === ')') {
      flush();
      return [items, i + 1];
    } else {
      cur += ch;
      i++;
    }
  }
  throw new Error('WKT unbalanced');
}

/** Split the top-level members of a GEOMETRYCOLLECTION body. */
function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of body) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

/**
 * Parse WKT/EWKT: POINT, LINESTRING, POLYGON (with holes), MULTIPOINT, MULTILINESTRING,
 * MULTIPOLYGON and GEOMETRYCOLLECTION, optional Z/M dimensions, EMPTY and `SRID=n;` prefix.
 * Returns null when the text is not valid WKT.
 */
export function parseWkt(wkt: string): GeoFeature['geometry'] {
  try {
    const s = wkt.trim().replace(/^SRID=\d+;/i, '').replace(/\s+/g, ' ');
    const m = s.match(/^([A-Za-z]+)\s*(ZM|Z|M)?\s*(EMPTY|\(.*\))$/);
    if (!m) return null;
    const type = m[1].toUpperCase();
    const dim = (m[2] ?? '').toUpperCase();
    const body = m[3];
    // Keep Z when present, drop M (GeoJSON has no measure value)
    const keepDims = dim === 'M' ? 2 : 3;
    const empty = body === 'EMPTY';

    if (type === 'GEOMETRYCOLLECTION') {
      if (empty) return { type: 'GeometryCollection', geometries: [] };
      const members = splitTopLevel(body.slice(1, -1))
        .map((part) => parseWkt(part))
        .filter(Boolean) as NonNullable<GeoFeature['geometry']>[];
      return { type: 'GeometryCollection', geometries: members };
    }

    const [tree] = empty ? [[] as WktTree[]] : readWktGroup(body, 0, keepDims);
    const t = tree as unknown as never;
    switch (type) {
      case 'POINT':
        return { type: 'Point', coordinates: empty ? [] : (t as number[][])[0] };
      case 'LINESTRING':
        return { type: 'LineString', coordinates: t };
      case 'POLYGON':
        return { type: 'Polygon', coordinates: t };
      case 'MULTIPOINT':
        // Both `MULTIPOINT (1 2, 3 4)` and `MULTIPOINT ((1 2), (3 4))` are valid WKT
        return {
          type: 'MultiPoint',
          coordinates: (tree as WktTree[]).map((p) =>
            Array.isArray(p[0]) ? (p as number[][])[0] : p
          ) as never,
        };
      case 'MULTILINESTRING':
        return { type: 'MultiLineString', coordinates: t };
      case 'MULTIPOLYGON':
        return { type: 'MultiPolygon', coordinates: t };
      default:
        return null;
    }
  } catch {
    return null;
  }
}

function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^\w]/g, '');
}

const LON_ALIASES = new Set([
  'lon', 'lng', 'long', 'longitude', 'longitud', 'x', 'lon_x', 'coord_x', 'coords_x', 'easting', 'este',
]);
const LAT_ALIASES = new Set([
  'lat', 'latitude', 'latitud', 'y', 'lat_y', 'coord_y', 'coords_y', 'northing', 'norte',
]);
const WKT_ALIASES = new Set(['wkt', 'geom', 'geometry', 'the_geom', 'shape', 'wkb', 'geo']);

export const fileService = {
  /** Parse CSV with auto delimiter, quoted fields, lon/lat or WKT. */
  async parseCsvFiles(files: FileList | File[], existingLayerCount = 0): Promise<GeoLayer[]> {
    const imported: GeoLayer[] = [];
    const fileArr = Array.from(files);

    for (let i = 0; i < fileArr.length; i++) {
      const file = fileArr[i];
      let text = await file.text();
      // Strip BOM; papaparse handles quoted fields (including embedded newlines and delimiters)
      text = text.replace(/^\uFEFF/, '');
      const parsedCsv = Papa.parse<string[]>(text, {
        delimitersToGuess: [',', ';', '\t', '|'],
        skipEmptyLines: 'greedy',
      });
      const rows = parsedCsv.data.map((r) => r.map((c) => String(c ?? '').trim()));
      if (rows.length < 2) {
        throw new Error(`CSV "${file.name}" vacío o sin filas de datos.`);
      }

      const delimiter = parsedCsv.meta.delimiter || ',';
      const headers = rows[0].map((h) => h || 'col');
      const normalized = headers.map(normalizeHeader);

      let lonIdx = normalized.findIndex((h) => LON_ALIASES.has(h));
      let latIdx = normalized.findIndex((h) => LAT_ALIASES.has(h));
      const wktIdx = normalized.findIndex((h) => WKT_ALIASES.has(h));

      // Pair x/y if present
      if (lonIdx < 0 && latIdx < 0) {
        const xIdx = normalized.findIndex((h) => h === 'x' || h.endsWith('_x'));
        const yIdx = normalized.findIndex((h) => h === 'y' || h.endsWith('_y'));
        if (xIdx >= 0 && yIdx >= 0) {
          lonIdx = xIdx;
          latIdx = yIdx;
        }
      }

      if (lonIdx < 0 && latIdx < 0 && wktIdx < 0) {
        throw new Error(
          `CSV "${file.name}": no se detectaron columnas de coordenadas (lon/lat, x/y o WKT). Cabeceras: ${headers.join(', ')}. Separador: ${delimiter === '\t' ? 'TAB' : delimiter}`
        );
      }

      const features: GeoFeature[] = [];
      let skipped = 0;
      for (let r = 1; r < rows.length; r++) {
        const cols = rows[r];
        if (cols.every((c) => !c)) {
          skipped++;
          continue;
        }
        const props: Record<string, string | number | boolean | null> = {};
        headers.forEach((h, hi) => {
          const raw = cols[hi] ?? '';
          if (raw === '') props[h] = null;
          else if (/^[+-]?0\d+$/.test(raw)) props[h] = raw; // leading zeros: keep as text
          else if (/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(raw)) props[h] = Number(raw);
          else if (raw.toLowerCase() === 'true') props[h] = true;
          else if (raw.toLowerCase() === 'false') props[h] = false;
          else props[h] = raw;
        });

        let geometry: GeoFeature['geometry'] = null;
        if (wktIdx >= 0 && cols[wktIdx]) {
          geometry = parseWkt(cols[wktIdx]);
        } else if (lonIdx >= 0 && latIdx >= 0) {
          const lon = Number(String(cols[lonIdx]).replace(',', '.'));
          const lat = Number(String(cols[latIdx]).replace(',', '.'));
          if (Number.isFinite(lon) && Number.isFinite(lat)) {
            geometry = { type: 'Point', coordinates: [lon, lat] };
          } else {
            skipped++;
            continue;
          }
        }
        features.push({
          type: 'Feature',
          id: r,
          properties: props,
          geometry,
        });
      }

      if (features.length === 0) {
        throw new Error(`CSV "${file.name}": ninguna fila válida (${skipped} omitidas).`);
      }

      const layerName = file.name.replace(/\.csv$/i, '');
      const csvCrs = detectCrs(features);
      imported.push({
        id: newLayerId(),
        name: layerName,
        visible: true,
        locked: false,
        color: LAYER_PALETTE[(existingLayerCount + i) % LAYER_PALETTE.length],
        opacity: 0.7,
        crs: csvCrs.crs,
        importWarnings: csvCrs.warning ? [csvCrs.warning] : undefined,
        features,
        geometryType: geospatialService.inferGeometryCategory(features),
        sourceFileName: file.name,
        createdAt: new Date().toISOString(),
      });
    }
    return imported;
  },

  async parseImportFiles(files: FileList | File[], existingLayerCount = 0): Promise<GeoLayer[]> {
    const list = Array.from(files);
    const csv = list.filter((f) => /\.csv$/i.test(f.name) || f.type.includes('csv'));
    const json = list.filter((f) => !csv.includes(f));
    const layers: GeoLayer[] = [];
    if (json.length) layers.push(...(await this.parseGeoJsonFiles(json, existingLayerCount)));
    if (csv.length) layers.push(...(await this.parseCsvFiles(csv, existingLayerCount + layers.length)));
    return layers;
  },

  async parseGeoJsonFiles(files: FileList | File[], existingLayerCount = 0): Promise<GeoLayer[]> {
    const imported: GeoLayer[] = [];
    const fileArr = Array.from(files);

    for (let i = 0; i < fileArr.length; i++) {
      const file = fileArr[i];
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error(`El archivo "${file.name}" no es JSON válido.`);
      }

      const data = parsed as Record<string, unknown>;
      let features: GeoFeature[] = [];

      if (data?.type === 'Topology' && data.arcs) {
        features = featuresFromTopoJSON(data);
      } else if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) {
        features = data.features as GeoFeature[];
      } else if (data?.type === 'Feature') {
        features = [data as unknown as GeoFeature];
      } else if (data?.type && data?.coordinates) {
        features = [
          {
            type: 'Feature',
            id: 1,
            properties: { id: 1 },
            geometry: data as unknown as GeoFeature['geometry'],
          },
        ];
      } else if (Array.isArray(parsed)) {
        features = (parsed as unknown[]).map((item, idx) => {
          const it = item as Record<string, unknown>;
          return it?.type === 'Feature'
            ? (it as unknown as GeoFeature)
            : {
                type: 'Feature' as const,
                id: idx + 1,
                properties: (it as Record<string, never>) ?? {},
                geometry: null,
              };
        });
      } else {
        throw new Error(
          `El archivo "${file.name}" no contiene GeoJSON, TopoJSON ni geometría reconocible.`
        );
      }

      const normalizedFeatures: GeoFeature[] = features.map((f, idx) => {
        const rawId = f.id ?? f.properties?.id;
        const safeId =
          typeof rawId === 'string' || typeof rawId === 'number' ? rawId : idx + 1;
        return {
          ...f,
          id: safeId,
          properties: f.properties ?? {},
        };
      });

      const layerName = file.name.replace(/\.(geo)?json$/i, '').replace(/\.topojson$/i, '');
      const declaredCrs = (data?.crs as { properties?: { name?: string } } | undefined)?.properties?.name;
      const crsGuess = detectCrs(normalizedFeatures, declaredCrs);

      imported.push({
        id: newLayerId(),
        name: layerName,
        visible: true,
        locked: false,
        color: LAYER_PALETTE[(existingLayerCount + i) % LAYER_PALETTE.length],
        opacity: 0.7,
        crs: crsGuess.crs,
        importWarnings: crsGuess.warning ? [crsGuess.warning] : undefined,
        features: normalizedFeatures,
        geometryType: geospatialService.inferGeometryCategory(normalizedFeatures),
        sourceFileName: file.name,
        createdAt: new Date().toISOString(),
      });
    }

    return imported;
  },

  /** Returns false when the browser refuses the write (quota exceeded, private mode...). */
  saveProjectLocally(payload: SavedProjectPayload): boolean {
    try {
      localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  },

  loadProjectLocally(): SavedProjectPayload | null {
    try {
      const raw = localStorage.getItem(PROJECT_STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as SavedProjectPayload;
    } catch {
      return null;
    }
  },

  generateExportContent(features: GeoFeature[], options: ExportOptions): { content: string; mimeType: string; ext: string } {
    // The coordinates are expressed in the layer's own CRS, not necessarily WGS84.
    const sourceCrs = normalizeCrs(options.sourceCrs || 'EPSG:4326');
    const targetCrs = normalizeCrs(options.crs || sourceCrs);
    const filteredPropsFeatures = features.map((f) => {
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
      return {
        type: 'Feature' as const,
        id: f.id,
        properties: nextProps,
        geometry: f.geometry
          ? {
              ...f.geometry,
              coordinates: coords,
            }
          : null,
      };
    });

    switch (options.format) {
      case 'geojson': {
        const fc = {
          type: 'FeatureCollection',
          name: options.fileName,
          crs: { type: 'name', properties: { name: options.crs } },
          features: filteredPropsFeatures,
        };
        return {
          content: options.minify ? JSON.stringify(fc) : JSON.stringify(fc, null, 2),
          mimeType: 'application/geo+json',
          ext: 'geojson',
        };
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
        };
      }
      case 'csv': {
        const cols = Array.from(
          new Set(filteredPropsFeatures.flatMap((f) => Object.keys(f.properties ?? {})))
        );
        const escape = (v: unknown): string => {
          if (v === null || v === undefined) return '';
          const s = String(v).replace(/"/g, '""');
          return /[",\n\r]/.test(s) ? `"${s}"` : s;
        };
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
        };
      }
      case 'svg': {
        const bbox =
          geospatialService.computeBoundingBox(filteredPropsFeatures as unknown as GeoFeature[]) ?? [-3.8, 40.35, -3.6, 40.5];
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
              const [px, py] = project(
                (f.geometry.coordinates as number[])[0],
                (f.geometry.coordinates as number[])[1]
              );
              return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4" fill="#0ea5e9" />`;
            }
            if (f.geometry.type === 'LineString') {
              const pts = (f.geometry.coordinates as number[][])
                .map(([x, y]) => project(x, y).map((v) => v.toFixed(1)).join(','))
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
                      .map(([x, y]) => project(x, y).map((v) => v.toFixed(1)).join(' '))
                      .join(' L ') +
                    ' Z'
                )
                .join(' ');
              return `<path d="${d}" fill="#0ea5e9" fill-opacity="0.35" stroke="#0ea5e9" stroke-width="1.5" />`;
            }
            if (f.geometry.type === 'MultiLineString') {
              return (f.geometry.coordinates as number[][][])
                .map((line) => {
                  const pts = line
                    .map(([x, y]) => project(x, y).map((v) => v.toFixed(1)).join(','))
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
                          .map(([x, y]) => project(x, y).map((v) => v.toFixed(1)).join(' '))
                          .join(' L ') +
                        ' Z'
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
        };
      }
      case 'png':
      case 'jpg':
        // Rendered from the map canvas (see services/mapCapture.ts), never from data
        throw new Error('Los formatos de imagen se generan desde la vista del mapa.');
      case 'shapefile': {
        // Binary Shapefile (.shp/.shx/.dbf) is intentionally not implemented.
        // Use GeoJSON / TopoJSON / CSV instead. See DOCUMENTATION.md.
        const fc = {
          type: 'FeatureCollection',
          name: options.fileName,
          crs: { type: 'name', properties: { name: options.crs } },
          features: filteredPropsFeatures,
          _notice:
            'Shapefile binario no soportado. Este archivo es GeoJSON. Use formato geojson en el exportador.',
        };
        return {
          content: options.minify ? JSON.stringify(fc) : JSON.stringify(fc, null, 2),
          mimeType: 'application/geo+json',
          ext: 'geojson',
        };
      }


    }
  },

  triggerDownload(content: string, filename: string, mimeType: string) {
    this.triggerDownloadBlob(new Blob([content], { type: mimeType }), filename);
  },

  triggerDownloadBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },
};
