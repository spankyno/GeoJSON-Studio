import { LAYER_PALETTE } from '../data/demoGeoJSON';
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

export const fileService = {
  async parseGeoJsonFiles(files: FileList | File[], existingLayerCount = 0): Promise<GeoLayer[]> {
    const imported: GeoLayer[] = [];
    const fileArr = Array.from(files);

    for (let i = 0; i < fileArr.length; i++) {
      const file = fileArr[i];
      const text = await file.text();
      const parsed = JSON.parse(text);

      let features: GeoFeature[] = [];
      if (parsed?.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
        features = parsed.features;
      } else if (parsed?.type === 'Feature') {
        features = [parsed];
      } else if (parsed?.type && parsed?.coordinates) {
        features = [{ type: 'Feature', id: 1, properties: { id: 1 }, geometry: parsed }];
      } else if (Array.isArray(parsed)) {
        features = parsed.map((item, idx) =>
          item?.type === 'Feature'
            ? item
            : { type: 'Feature', id: idx + 1, properties: item, geometry: null }
        );
      } else {
        throw new Error(`El archivo "${file.name}" no contiene un GeoJSON/JSON geoespacial válido.`);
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

      const layerName = file.name.replace(/\.(geo)?json$/i, '');
      imported.push({
        id: `layer-${Date.now()}-${i}`,
        name: layerName,
        visible: true,
        locked: false,
        color: LAYER_PALETTE[(existingLayerCount + i) % LAYER_PALETTE.length],
        opacity: 0.7,
        crs: parsed?.crs?.properties?.name ?? 'EPSG:4326',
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
      return {
        type: 'Feature' as const,
        id: f.id,
        properties: nextProps,
        geometry: f.geometry
          ? {
              ...f.geometry,
              coordinates: roundCoords(f.geometry.coordinates, options.precision),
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
        const header = [...cols, 'geometry_type'].join(',');
        const lines = filteredPropsFeatures.map((f) => {
          const vals = cols.map((c) => {
            const v = f.properties?.[c];
            if (v === null || v === undefined) return '';
            const s = String(v).replace(/"/g, '""');
            return s.includes(',') || s.includes('"') ? `"${s}"` : s;
          });
          vals.push(f.geometry?.type ?? 'None');
          return vals.join(',');
        });
        return {
          content: [header, ...lines].join('\n'),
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
        // Phase 1 Shapefile descriptor package (ready for shp-write integration)
        const manifest = {
          format: 'ESRI Shapefile Export Manifest',
          crs: options.crs,
          encoding: 'UTF-8',
          featureCount: filteredPropsFeatures.length,
          layers: [options.fileName],
          geojsonPayload: {
            type: 'FeatureCollection',
            features: filteredPropsFeatures,
          },
        };
        return {
          content: JSON.stringify(manifest, null, 2),
          mimeType: 'application/json',
          ext: 'shp.json',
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
