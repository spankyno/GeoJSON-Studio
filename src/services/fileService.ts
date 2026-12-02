import { LAYER_PALETTE } from '../data/demoGeoJSON';
import { transformCoords as crsTransformCoords } from '../core/projections/crs';
import { ExportOptions, GeoFeature, GeoLayer } from '../types/gis';
import { geospatialService } from './geospatialService';

const PROJECT_STORAGE_KEY = 'geojson_studio_project_v1';

export interface SavedProjectPayload {
  projectName: string;
  crs: string;
  savedAt: string;
  layers: GeoLayer[];
}


/** Web Mercator (EPSG:3857) <-> WGS84 (EPSG:4326) without external deps. */
function lonLatToWebMercator(lon: number, lat: number): [number, number] {
  const x = (lon * 20037508.34) / 180;
  let y = Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) / (Math.PI / 180);
  y = (y * 20037508.34) / 180;
  return [x, y];
}

function webMercatorToLonLat(x: number, y: number): [number, number] {
  const lon = (x / 20037508.34) * 180;
  let lat = (y / 20037508.34) * 180;
  lat = (180 / Math.PI) * (2 * Math.atan(Math.exp((lat * Math.PI) / 180)) - Math.PI / 2);
  return [lon, lat];
}

function transformPosition(
  pos: number[],
  fromCrs: string,
  toCrs: string
): number[] {
  if (fromCrs === toCrs || !toCrs) return pos;
  const lon = pos[0];
  const lat = pos[1];
  const rest = pos.slice(2);
  // Assume source data is EPSG:4326 unless marked otherwise
  if ((fromCrs.includes('4326') || fromCrs === 'EPSG:4326') && toCrs.includes('3857')) {
    const [x, y] = lonLatToWebMercator(lon, lat);
    return [x, y, ...rest];
  }
  if ((fromCrs.includes('3857') || fromCrs === 'EPSG:3857') && toCrs.includes('4326')) {
    const [lo, la] = webMercatorToLonLat(lon, lat);
    return [lo, la, ...rest];
  }
  // EPSG:25830 and others: leave as-is with a no-op (proj4 optional at runtime)
  return pos;
}

function transformCoords(coords: unknown, fromCrs: string, toCrs: string): unknown {
  if (typeof coords === 'number') return coords;
  if (Array.isArray(coords)) {
    if (coords.length >= 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      return transformPosition(coords as number[], fromCrs, toCrs);
    }
    return coords.map((c) => transformCoords(c, fromCrs, toCrs));
  }
  return coords;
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

/** Decode a TopoJSON arc index (positive or negative) into absolute coordinates. */
function decodeTopoArc(arcs: number[][][], index: number): number[][] {
  const absolute: number[][] = [];
  const arc = index < 0 ? arcs[~index] : arcs[index];
  if (!arc || arc.length === 0) return absolute;
  let x = 0;
  let y = 0;
  const points = index < 0 ? [...arc].reverse() : arc;
  for (const p of points) {
    x += p[0];
    y += p[1];
    absolute.push([x, y]);
  }
  if (index < 0) absolute.reverse();
  return absolute;
}

function topoGeometryToGeoJSON(
  geom: Record<string, unknown>,
  arcs: number[][][]
): GeoFeature['geometry'] | null {
  if (!geom || !geom.type) return null;
  const type = String(geom.type);

  if (type === 'Point' || type === 'MultiPoint') {
    return { type: type as 'Point' | 'MultiPoint', coordinates: geom.coordinates as never };
  }

  if (type === 'LineString' && Array.isArray(geom.arcs)) {
    const coords: number[][] = [];
    for (const arcIdx of geom.arcs as number[]) {
      const decoded = decodeTopoArc(arcs, arcIdx);
      if (coords.length && decoded.length) coords.push(...decoded.slice(1));
      else coords.push(...decoded);
    }
    return { type: 'LineString', coordinates: coords };
  }

  if (type === 'MultiLineString' && Array.isArray(geom.arcs)) {
    const lines = (geom.arcs as number[][]).map((lineArcs) => {
      const coords: number[][] = [];
      for (const arcIdx of lineArcs) {
        const decoded = decodeTopoArc(arcs, arcIdx);
        if (coords.length && decoded.length) coords.push(...decoded.slice(1));
        else coords.push(...decoded);
      }
      return coords;
    });
    return { type: 'MultiLineString', coordinates: lines };
  }

  if (type === 'Polygon' && Array.isArray(geom.arcs)) {
    const rings = (geom.arcs as number[][]).map((ringArcs) => {
      const coords: number[][] = [];
      for (const arcIdx of ringArcs) {
        const decoded = decodeTopoArc(arcs, arcIdx);
        if (coords.length && decoded.length) coords.push(...decoded.slice(1));
        else coords.push(...decoded);
      }
      return coords;
    });
    return { type: 'Polygon', coordinates: rings };
  }

  if (type === 'MultiPolygon' && Array.isArray(geom.arcs)) {
    const polys = (geom.arcs as number[][][]).map((poly) =>
      poly.map((ringArcs) => {
        const coords: number[][] = [];
        for (const arcIdx of ringArcs) {
          const decoded = decodeTopoArc(arcs, arcIdx);
          if (coords.length && decoded.length) coords.push(...decoded.slice(1));
          else coords.push(...decoded);
        }
        return coords;
      })
    );
    return { type: 'MultiPolygon', coordinates: polys };
  }

  if (type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
    return {
      type: 'GeometryCollection',
      geometries: (geom.geometries as Record<string, unknown>[])
        .map((g) => topoGeometryToGeoJSON(g, arcs))
        .filter(Boolean) as never,
    };
  }

  return null;
}

function featuresFromTopoJSON(topology: Record<string, unknown>): GeoFeature[] {
  const arcs = (topology.arcs as number[][][]) ?? [];
  const objects = (topology.objects as Record<string, Record<string, unknown>>) ?? {};
  const features: GeoFeature[] = [];
  let idx = 0;

  for (const obj of Object.values(objects)) {
    if (!obj) continue;
    if (obj.type === 'GeometryCollection' && Array.isArray(obj.geometries)) {
      for (const g of obj.geometries as Record<string, unknown>[]) {
        const geometry = topoGeometryToGeoJSON(g, arcs);
        features.push({
          type: 'Feature',
          id: (g.id as string | number) ?? idx + 1,
          properties: (g.properties as Record<string, never>) ?? {},
          geometry,
        });
        idx++;
      }
    } else {
      const geometry = topoGeometryToGeoJSON(obj, arcs);
      features.push({
        type: 'Feature',
        id: (obj.id as string | number) ?? idx + 1,
        properties: (obj.properties as Record<string, never>) ?? {},
        geometry,
      });
      idx++;
    }
  }
  return features;
}

function toWkt(geometry: GeoFeature['geometry']): string {
  if (!geometry) return '';
  const fmt = (p: number[]) => `${p[0]} ${p[1]}`;
  switch (geometry.type) {
    case 'Point': {
      const c = geometry.coordinates as number[];
      return `POINT (${fmt(c)})`;
    }
    case 'LineString': {
      const c = geometry.coordinates as number[][];
      return `LINESTRING (${c.map(fmt).join(', ')})`;
    }
    case 'Polygon': {
      const rings = geometry.coordinates as number[][][];
      return `POLYGON (${rings.map((r) => `(${r.map(fmt).join(', ')})`).join(', ')})`;
    }
    case 'MultiPoint': {
      const c = geometry.coordinates as number[][];
      return `MULTIPOINT (${c.map((p) => `(${fmt(p)})`).join(', ')})`;
    }
    case 'MultiLineString': {
      const lines = geometry.coordinates as number[][][];
      return `MULTILINESTRING (${lines.map((l) => `(${l.map(fmt).join(', ')})`).join(', ')})`;
    }
    case 'MultiPolygon': {
      const polys = geometry.coordinates as number[][][][];
      return `MULTIPOLYGON (${polys
        .map((poly) => `(${poly.map((r) => `(${r.map(fmt).join(', ')})`).join(', ')})`)
        .join(', ')})`;
    }
    default:
      return geometry.type;
  }
}



function parseSimpleWkt(wkt: string): GeoFeature['geometry'] {
  const s = wkt.trim().replace(/\s+/g, ' ');
  const point = s.match(/^POINT\s*Z?\s*\(\s*([^\s]+)\s+([^\s]+)/i);
  if (point) return { type: 'Point', coordinates: [Number(point[1]), Number(point[2])] };
  const line = s.match(/^LINESTRING\s*Z?\s*\((.+)\)$/i);
  if (line) {
    const coords = line[1].split(',').map((p) => p.trim().split(/\s+/).map(Number));
    return { type: 'LineString', coordinates: coords };
  }
  const poly = s.match(/^POLYGON\s*Z?\s*\(\((.+)\)\)$/i);
  if (poly) {
    // only outer ring (simple)
    const coords = poly[1].split(',').map((p) => p.trim().split(/\s+/).map(Number));
    return { type: 'Polygon', coordinates: [coords] };
  }
  return null;
}

function detectDelimiter(headerLine: string): string {
  const candidates = [',', ';', '\t', '|'];
  let best = ',';
  let bestCount = -1;
  for (const d of candidates) {
    // naive count outside quotes
    let count = 0;
    let inQ = false;
    for (let i = 0; i < headerLine.length; i++) {
      const ch = headerLine[i];
      if (ch === '"') inQ = !inQ;
      else if (!inQ && ch === d) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      best = d;
    }
  }
  return best;
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let c = 0; c < line.length; c++) {
    const ch = line[c];
    if (ch === '"') {
      if (inQ && line[c + 1] === '"') {
        cur += '"';
        c++;
      } else inQ = !inQ;
    } else if (ch === delimiter && !inQ) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim().replace(/^"|"$/g, ''));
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
      // Strip BOM and normalize newlines
      text = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const rawLines = text.split('\n').filter((l) => l.trim().length > 0);
      if (rawLines.length < 2) {
        throw new Error(`CSV "${file.name}" vacío o sin filas de datos.`);
      }

      const delimiter = detectDelimiter(rawLines[0]);
      const headersRaw = parseCsvLine(rawLines[0], delimiter);
      const headers = headersRaw.map((h) => h || 'col');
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
      for (let r = 1; r < rawLines.length; r++) {
        const cols = parseCsvLine(rawLines[r], delimiter);
        if (cols.every((c) => !c)) {
          skipped++;
          continue;
        }
        const props: Record<string, string | number | boolean | null> = {};
        headers.forEach((h, hi) => {
          const raw = cols[hi] ?? '';
          if (raw === '') props[h] = null;
          else if (/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(raw)) props[h] = Number(raw);
          else if (raw.toLowerCase() === 'true') props[h] = true;
          else if (raw.toLowerCase() === 'false') props[h] = false;
          else props[h] = raw;
        });

        let geometry: GeoFeature['geometry'] = null;
        if (wktIdx >= 0 && cols[wktIdx]) {
          geometry = parseSimpleWkt(cols[wktIdx]);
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
      imported.push({
        id: `layer-${Date.now()}-${i}`,
        name: layerName,
        visible: true,
        locked: false,
        color: LAYER_PALETTE[(existingLayerCount + i) % LAYER_PALETTE.length],
        opacity: 0.7,
        crs: 'EPSG:4326',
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
      const crsName =
        (data?.crs as { properties?: { name?: string } } | undefined)?.properties?.name ??
        'EPSG:4326';

      imported.push({
        id: `layer-${Date.now()}-${i}`,
        name: layerName,
        visible: true,
        locked: false,
        color: LAYER_PALETTE[(existingLayerCount + i) % LAYER_PALETTE.length],
        opacity: 0.7,
        crs: crsName,
        features: normalizedFeatures,
        geometryType: geospatialService.inferGeometryCategory(normalizedFeatures),
        sourceFileName: file.name,
        createdAt: new Date().toISOString(),
      });
    }

    return imported;
  },

  saveProjectLocally(payload: SavedProjectPayload): void {
    localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(payload));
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
    const sourceCrs = 'EPSG:4326';
    const targetCrs = options.crs || sourceCrs;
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
        // Lightweight Topology construction (arcs extracted per-geometry).
        // When topojson-server is available it produces proper shared-arc TopoJSON;
        // this fallback still yields a valid Topology object consumable by topojson-client.
        const arcs: number[][][] = [];
        const geometries = filteredPropsFeatures.map((f) => {
          const geom = f.geometry;
          if (!geom || !geom.coordinates) {
            return { type: 'GeometryCollection', geometries: [], properties: f.properties, id: f.id };
          }
          const pushArc = (line: number[][]): number => {
            const arc = line.map(([x, y]) => [x, y]);
            arcs.push(arc);
            return arcs.length - 1;
          };

          if (geom.type === 'LineString') {
            const idx = pushArc(geom.coordinates as number[][]);
            return { type: 'LineString', arcs: [idx], properties: f.properties, id: f.id };
          }
          if (geom.type === 'Polygon') {
            const rings = (geom.coordinates as number[][][]).map((r) => [pushArc(r)]);
            return { type: 'Polygon', arcs: rings, properties: f.properties, id: f.id };
          }
          if (geom.type === 'MultiLineString') {
            const lines = (geom.coordinates as number[][][]).map((l) => [pushArc(l)]);
            return { type: 'MultiLineString', arcs: lines, properties: f.properties, id: f.id };
          }
          if (geom.type === 'MultiPolygon') {
            const polys = (geom.coordinates as number[][][][]).map((poly) =>
              poly.map((r) => [pushArc(r)])
            );
            return { type: 'MultiPolygon', arcs: polys, properties: f.properties, id: f.id };
          }
          if (geom.type === 'Point') {
            return {
              type: 'Point',
              coordinates: geom.coordinates,
              properties: f.properties,
              id: f.id,
            };
          }
          return {
            type: geom.type,
            coordinates: geom.coordinates,
            properties: f.properties,
            id: f.id,
          };
        });

        const topology = {
          type: 'Topology',
          bbox: geospatialService.computeBoundingBox(features) ?? undefined,
          objects: {
            [options.fileName || 'layer']: {
              type: 'GeometryCollection',
              geometries,
            },
          },
          arcs,
        };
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
          return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s}"` : s;
        };
        const header = [...cols, 'geometry_type', 'wkt'].join(',');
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
        const bbox = geospatialService.computeBoundingBox(features) ?? [-3.8, 40.35, -3.6, 40.5];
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
    const blob = new Blob([content], { type: mimeType });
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
