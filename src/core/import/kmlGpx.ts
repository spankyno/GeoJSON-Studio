/**
 * KML / GPX -> GeoJSON features, using @tmcw/togeojson (loaded on demand: it is only needed when
 * such a file is opened). Both formats are WGS84 by definition, so there is no CRS to guess.
 *
 * togeojson needs an XML DOM. In the browser that is `DOMParser`; tests inject their own parser.
 * It is main-thread only (workers have no DOMParser), which is fine: parsing a file is not the slow part.
 */
import type { GeoFeature, PropertyValue } from '../../types/gis';
import { t } from '../../i18n';

export type XmlParser = (text: string) => Document;

export interface XmlImportResult {
  features: GeoFeature[];
  warnings: string[];
}

export const defaultXmlParser: XmlParser = (text) => {
  if (typeof DOMParser === 'undefined') throw new Error(t('kmlGpx.este_entorno_no_puede_leer'));
  return new DOMParser().parseFromString(text, 'text/xml');
};

/** Attribute tables hold scalars: flatten or drop what togeojson returns as objects. */
export function sanitizeProperties(
  raw: Record<string, unknown> | null | undefined,
  dropped: { coordinateProperties: number },
): Record<string, PropertyValue> {
  const out: Record<string, PropertyValue> = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (v === null || v === undefined || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v as PropertyValue;
    } else if (k === 'coordinateProperties') {
      dropped.coordinateProperties++; // per-vertex times / heart rate: no place for them in a table
    } else if (k === 'timespan' || k === 'timestamp') {
      if (typeof v === 'object' && !Array.isArray(v)) {
        for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) out[`${k}_${sk}`] = String(sv);
      } else out[k] = String(v);
    } else {
      out[k] = JSON.stringify(v);
    }
  }
  return out;
}

export async function featuresFromXml(
  text: string,
  kind: 'kml' | 'gpx',
  fileName: string,
  parse: XmlParser = defaultXmlParser,
): Promise<XmlImportResult> {
  const { kml, gpx } = await import('@tmcw/togeojson');
  let doc: Document;
  try {
    doc = parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(t('kmlGpx.el_archivo_no_es_xml', { fileName }));
  }
  // DOMParser does not throw on bad XML: it returns a document that contains <parsererror>
  if (!doc || !doc.documentElement || doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error(t('kmlGpx.el_archivo_no_es_xml', { fileName }));
  }
  const root = doc.documentElement.localName || doc.documentElement.nodeName;
  if (root.toLowerCase() !== kind) {
    throw new Error(t('kmlGpx.el_archivo_no_es_un', { fileName, kind: kind.toUpperCase(), root }));
  }
  const fc = kind === 'kml' ? kml(doc) : gpx(doc);
  const dropped = { coordinateProperties: 0 };
  const features: GeoFeature[] = fc.features.map((f, i) => ({
    type: 'Feature',
    id: i + 1,
    properties: sanitizeProperties(f.properties as Record<string, unknown>, dropped),
    geometry: (f.geometry as GeoFeature['geometry']) ?? null,
  }));
  const warnings: string[] = [];
  if (dropped.coordinateProperties) {
    warnings.push(t('kmlGpx.registro_s_tenian_tiempos_u', { coordinateProperties: dropped.coordinateProperties }));
  }
  const noGeom = features.filter((f) => !f.geometry).length;
  if (noGeom) warnings.push(t('kmlGpx.registro_s_sin_geometria_carpetas', { noGeom }));
  return { features, warnings };
}
