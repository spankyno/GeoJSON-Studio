import { GeoFeature, PropertyValue } from '../../types/gis';
import { compareText } from '../../i18n/format';

export type StyleMode = 'single' | 'categorized' | 'graduated';
export type GraduatedMethod = 'equal-interval' | 'quantile';

export interface LayerStyleConfig {
  mode: StyleMode;
  /** Field used for categorized / graduated */
  field?: string;
  /** Single-symbol fallback (uses layer.color if omitted) */
  singleColor?: string;
  /** categorized: value → color */
  categories?: Record<string, string>;
  /** graduated breaks (ascending) and colors (length = breaks.length - 1 or breaks.length) */
  breaks?: number[];
  colors?: string[];
  method?: GraduatedMethod;
  classCount?: number;
}

export const DEFAULT_PALETTE = [
  '#0ea5e9',
  '#14b8a6',
  '#22c55e',
  '#eab308',
  '#f97316',
  '#ef4444',
  '#a855f7',
  '#ec4899',
  '#6366f1',
  '#84cc16',
];

function toNumber(v: PropertyValue): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

export function uniqueValues(features: GeoFeature[], field: string, limit = 24): string[] {
  const set = new Set<string>();
  for (const f of features) {
    const v = f.properties?.[field];
    if (v === null || v === undefined || v === '') continue;
    set.add(String(v));
    if (set.size >= limit) break;
  }
  return Array.from(set).sort((a, b) => compareText(a, b));
}

export function buildCategorizedStyle(
  features: GeoFeature[],
  field: string,
  palette: string[] = DEFAULT_PALETTE
): LayerStyleConfig {
  const values = uniqueValues(features, field);
  const categories: Record<string, string> = {};
  values.forEach((v, i) => {
    categories[v] = palette[i % palette.length];
  });
  return { mode: 'categorized', field, categories };
}

export function computeBreaks(
  values: number[],
  classCount: number,
  method: GraduatedMethod
): number[] {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const n = Math.max(2, Math.min(classCount, 12));
  if (method === 'quantile') {
    const breaks: number[] = [sorted[0]];
    for (let i = 1; i < n; i++) {
      const idx = Math.min(sorted.length - 1, Math.floor((i / n) * sorted.length));
      breaks.push(sorted[idx]);
    }
    breaks.push(sorted[sorted.length - 1]);
    return breaks;
  }
  // equal-interval
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  if (min === max) return [min, max];
  const step = (max - min) / n;
  const breaks: number[] = [];
  for (let i = 0; i <= n; i++) breaks.push(min + step * i);
  return breaks;
}

export function buildGraduatedStyle(
  features: GeoFeature[],
  field: string,
  classCount = 5,
  method: GraduatedMethod = 'quantile',
  palette: string[] = DEFAULT_PALETTE
): LayerStyleConfig {
  const nums = features
    .map((f) => toNumber(f.properties?.[field]))
    .filter((n): n is number => n !== null);
  const breaks = computeBreaks(nums, classCount, method);
  const colors = palette.slice(0, Math.max(1, breaks.length - 1));
  while (colors.length < Math.max(1, breaks.length - 1)) {
    colors.push(palette[colors.length % palette.length]);
  }
  return { mode: 'graduated', field, breaks, colors, method, classCount };
}

/** Resolve stroke/fill color for a feature given layer style + base color. */
export function resolveFeatureColor(
  feature: GeoFeature,
  style: LayerStyleConfig | undefined,
  baseColor: string
): string {
  if (!style || style.mode === 'single') {
    return style?.singleColor || baseColor;
  }
  if (style.mode === 'categorized' && style.field && style.categories) {
    const key = String(feature.properties?.[style.field] ?? '');
    return style.categories[key] ?? baseColor;
  }
  if (style.mode === 'graduated' && style.field && style.breaks && style.colors) {
    const n = toNumber(feature.properties?.[style.field]);
    if (n === null) return baseColor;
    const breaks = style.breaks;
    const colors = style.colors;
    for (let i = 0; i < colors.length; i++) {
      const lo = breaks[i];
      const hi = breaks[i + 1] ?? breaks[breaks.length - 1];
      if (n >= lo && n <= hi) return colors[i];
    }
    return colors[colors.length - 1] ?? baseColor;
  }
  return baseColor;
}
