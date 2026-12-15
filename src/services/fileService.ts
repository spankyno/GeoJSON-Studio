import Papa from 'papaparse';
import { feature as topoFeature } from 'topojson-client';
import { newLayerId } from '../core/ids';
import { LAYER_PALETTE } from '../data/demoGeoJSON';
import { detectCrs } from '../core/projections/crs';
import { WGS84 } from '../core/export/formatRules';
import { generateExportContent, toWkt } from '../core/export/generate';
import { featuresFromXml, type XmlParser } from '../core/import/kmlGpx';
import { GeoFeature, GeoLayer } from '../types/gis';
import { geospatialService } from './geospatialService';
import { t } from '../i18n';

/**
 * Largest single file the importers will read. `File.text()` plus the parser need several times the file's size in memory:
 * past this point the tab dies (or the browser kills it) instead of showing an error, and nothing the user did is lost
 * only if they had saved. Better to refuse with a message.
 */
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024;

export function assertImportSize(file: Pick<File, 'name' | 'size'>): void {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error(
      t('file.archivo_demasiado_grande', {
        name: file.name,
        size: Math.round(file.size / (1024 * 1024)),
        max: Math.round(MAX_IMPORT_BYTES / (1024 * 1024)),
      }),
    );
  }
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
    const list: GeoFeature[] = converted.type === 'FeatureCollection' ? converted.features : [converted];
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
    const s = wkt
      .trim()
      .replace(/^SRID=\d+;/i, '')
      .replace(/\s+/g, ' ');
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
          coordinates: (tree as WktTree[]).map((p) => (Array.isArray(p[0]) ? (p as number[][])[0] : p)) as never,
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

const LON_ALIASES = new Set(['lon', 'lng', 'long', 'longitude', 'longitud', 'x', 'lon_x', 'coord_x', 'coords_x', 'easting', 'este']);
const LAT_ALIASES = new Set(['lat', 'latitude', 'latitud', 'y', 'lat_y', 'coord_y', 'coords_y', 'northing', 'norte']);
const WKT_ALIASES = new Set(['wkt', 'geom', 'geometry', 'the_geom', 'shape', 'wkb', 'geo']);

export { toWkt };

export const fileService = {
  /** See `core/export/generate`. */
  generateExportContent,

  /** Parse CSV with auto delimiter, quoted fields, lon/lat or WKT. */
  async parseCsvFiles(files: FileList | File[], existingLayerCount = 0): Promise<GeoLayer[]> {
    const imported: GeoLayer[] = [];
    const fileArr = Array.from(files);

    for (let i = 0; i < fileArr.length; i++) {
      const file = fileArr[i];
      assertImportSize(file);
      let text = await file.text();
      // Strip BOM; papaparse handles quoted fields (including embedded newlines and delimiters)
      text = text.replace(/^\uFEFF/, '');
      const parsedCsv = Papa.parse<string[]>(text, {
        delimitersToGuess: [',', ';', '\t', '|'],
        skipEmptyLines: 'greedy',
      });
      const rows = parsedCsv.data.map((r) => r.map((c) => String(c ?? '').trim()));
      if (rows.length < 2) {
        throw new Error(t('file.csv_vacio_o_sin_filas', { name: file.name }));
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
          t('file.csv_no_se_detectaron_columnas', {
            name: file.name,
            headers: headers.join(', '),
            value: delimiter === '\t' ? 'TAB' : delimiter,
          }),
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
          else if (/^[+-]?0\d+$/.test(raw))
            props[h] = raw; // leading zeros: keep as text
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
        throw new Error(t('file.csv_ninguna_fila_valida_omitidas', { name: file.name, skipped }));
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
        crsNeedsConfirmation: csvCrs.needsConfirmation || undefined,
        features,
        geometryType: geospatialService.inferGeometryCategory(features),
        sourceFileName: file.name,
        createdAt: new Date().toISOString(),
      });
    }
    return imported;
  },

  async parseImportFiles(files: FileList | File[], existingLayerCount = 0, xmlParser?: XmlParser): Promise<GeoLayer[]> {
    const list = Array.from(files);
    const kmz = list.find((f) => /\.kmz$/i.test(f.name));
    if (kmz) {
      throw new Error(t('file.es_un_kmz_kml_comprimido', { name: kmz.name }));
    }
    const isCsv = (f: File) => /\.csv$/i.test(f.name) || f.type.includes('csv');
    const isKml = (f: File) => /\.kml$/i.test(f.name) || f.type === 'application/vnd.google-earth.kml+xml';
    const isGpx = (f: File) => /\.gpx$/i.test(f.name) || f.type === 'application/gpx+xml';
    const csv = list.filter(isCsv);
    const xml = list.filter((f) => !isCsv(f) && (isKml(f) || isGpx(f)));
    const json = list.filter((f) => !csv.includes(f) && !xml.includes(f));
    const layers: GeoLayer[] = [];
    if (json.length) layers.push(...(await this.parseGeoJsonFiles(json, existingLayerCount)));
    if (xml.length) layers.push(...(await this.parseXmlGeoFiles(xml, existingLayerCount + layers.length, xmlParser)));
    if (csv.length) layers.push(...(await this.parseCsvFiles(csv, existingLayerCount + layers.length)));
    return layers;
  },

  /** KML and GPX files (always WGS84). */
  async parseXmlGeoFiles(files: FileList | File[], existingLayerCount = 0, xmlParser?: XmlParser): Promise<GeoLayer[]> {
    const imported: GeoLayer[] = [];
    const fileArr = Array.from(files);
    for (let i = 0; i < fileArr.length; i++) {
      const file = fileArr[i];
      assertImportSize(file);
      const kind = /\.gpx$/i.test(file.name) || file.type === 'application/gpx+xml' ? 'gpx' : 'kml';
      const { features, warnings } = await featuresFromXml(await file.text(), kind, file.name, xmlParser);
      if (features.length === 0) throw new Error(t('file.el_archivo_no_contiene_ningun', { name: file.name }));
      imported.push({
        id: newLayerId(),
        name: file.name.replace(/\.(kml|gpx)$/i, ''),
        visible: true,
        locked: false,
        color: LAYER_PALETTE[(existingLayerCount + i) % LAYER_PALETTE.length],
        opacity: 0.7,
        crs: WGS84,
        importWarnings: warnings.length ? warnings : undefined,
        features,
        geometryType: geospatialService.inferGeometryCategory(features),
        sourceFileName: file.name,
        createdAt: new Date().toISOString(),
      });
    }
    return imported;
  },

  async parseGeoJsonFiles(files: FileList | File[], existingLayerCount = 0): Promise<GeoLayer[]> {
    const imported: GeoLayer[] = [];
    const fileArr = Array.from(files);

    for (let i = 0; i < fileArr.length; i++) {
      const file = fileArr[i];
      assertImportSize(file);
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error(t('file.el_archivo_no_es_json', { name: file.name }));
      }

      const data = parsed as Record<string, unknown>;
      let features: GeoFeature[];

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
        throw new Error(t('file.el_archivo_no_contiene_geojson', { name: file.name }));
      }

      const normalizedFeatures: GeoFeature[] = features.map((f, idx) => {
        const rawId = f.id ?? f.properties?.id;
        const safeId = typeof rawId === 'string' || typeof rawId === 'number' ? rawId : idx + 1;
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
        crsNeedsConfirmation: crsGuess.needsConfirmation || undefined,
        features: normalizedFeatures,
        geometryType: geospatialService.inferGeometryCategory(normalizedFeatures),
        sourceFileName: file.name,
        createdAt: new Date().toISOString(),
      });
    }

    return imported;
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
