/**
 * Which CRS each export format can use, and the notices the export dialog shows about it.
 *
 *  - GeoJSON (RFC 7946), KML and GPX are WGS84-only standards: always written in EPSG:4326.
 *  - CSV (WKT) and SVG are written in the layer's own CRS.
 *  - TopoJSON lets the user choose.
 */
import type { ExportFormat } from '../../types/gis';
import { getCrsDefinition, normalizeCrs } from '../projections/crs';
import { t } from '../../i18n';

export const WGS84_ONLY_FORMATS: readonly ExportFormat[] = ['geojson', 'kml', 'gpx'];
export const WGS84 = 'EPSG:4326';

export function isWgs84OnlyFormat(format: ExportFormat): boolean {
  return WGS84_ONLY_FORMATS.includes(format);
}

/** CRS the coordinates are written in. `chosen` is only used by formats that let the user pick. */
export function exportCrsFor(format: ExportFormat, sourceCrs: string, chosen: string): string {
  if (isWgs84OnlyFormat(format)) return WGS84;
  if (format === 'csv' || format === 'svg') return normalizeCrs(sourceCrs);
  return normalizeCrs(chosen);
}

export interface CrsSource {
  name: string;
  crs: string;
}

const FORMAT_LABEL: Partial<Record<ExportFormat, string>> = {
  geojson: 'GeoJSON (RFC 7946)',
  kml: 'KML',
  gpx: 'GPX',
};

/**
 * Warning for the export dialog: which layers are not in WGS84 and will be reprojected. Null when
 * nothing is worth saying (format not WGS84-only, or every layer already in WGS84).
 */
export function crsExportNotice(format: ExportFormat, sources: CrsSource[]): string | null {
  if (!isWgs84OnlyFormat(format)) return null;
  const other = sources.filter((s) => normalizeCrs(s.crs) !== WGS84);
  if (other.length === 0) return null;
  const label = FORMAT_LABEL[format] ?? format;
  const list = other
    .slice(0, 3)
    .map((s) => `«${s.name}» (${normalizeCrs(s.crs)})`)
    .join(', ');
  const more = other.length > 3 ? t('common.y_mas', { value: other.length - 3 }) : '';
  const unknown = other.filter((s) => !getCrsDefinition(s.crs));
  const base = t('formatRules.solo_admite_wgs84_epsg_4326', { label, list, more });
  return unknown.length
    ? t('formatRules.atencion_tiene_un_crs_que', { base, value: unknown.map((s) => `«${s.name}»`).join(', ') })
    : base;
}
