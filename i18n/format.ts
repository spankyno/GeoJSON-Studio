/**
 * Localisation (l10n): numbers, dates, lists and sorting that follow the user's language *and* region
 * (a Spanish speaker in Mexico gets es-MX separators, an English one in the US gets en-US dates).
 * Data written to files (GeoJSON, CSV, WKT, KML...) is NEVER localised: it always uses "." and ISO dates.
 */
import { getLocale, LOCALES } from './index';

/** BCP 47 tag for `Intl`: the browser's own regional variant of the active language, else the default region. */
export function intlLocale(): string {
  const base = getLocale();
  const prefs = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  const match = prefs.find((p) => typeof p === 'string' && p.toLowerCase().startsWith(base + '-'));
  return match ?? LOCALES.find((l) => l.code === base)?.intl ?? base;
}

const memo = new Map<string, unknown>();
function cached<T>(kind: string, opts: unknown, make: (tag: string) => T): T {
  const tag = intlLocale();
  const k = `${kind}|${tag}|${JSON.stringify(opts ?? null)}`;
  let v = memo.get(k) as T | undefined;
  if (!v) {
    v = make(tag);
    memo.set(k, v);
  }
  return v;
}

export function formatNumber(n: number, opts?: Intl.NumberFormatOptions): string {
  return cached('n', opts, (tag) => new Intl.NumberFormat(tag, opts)).format(n);
}

/** Whole number with thousands separators: 12 345 / 12,345. */
export const formatInteger = (n: number): string => formatNumber(n, { maximumFractionDigits: 0 });

/** Up to `digits` decimals, no trailing zeros. */
export const formatDecimal = (n: number, digits = 2): string => formatNumber(n, { maximumFractionDigits: digits });

export function formatPercent(fraction: number, digits = 0): string {
  return formatNumber(fraction, { style: 'percent', maximumFractionDigits: digits });
}

export function formatDate(d: Date | number | string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }): string {
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  return cached('d', opts, (tag) => new Intl.DateTimeFormat(tag, opts)).format(date);
}

export const formatTime = (d: Date | number | string): string => formatDate(d, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const formatDateTime = (d: Date | number | string): string => formatDate(d, { dateStyle: 'medium', timeStyle: 'short' });

/** "a, b y c" / "a, b and c". */
export function formatList(items: string[], type: 'conjunction' | 'disjunction' = 'conjunction'): string {
  return cached('l', type, (tag) => new Intl.ListFormat(tag, { style: 'long', type })).format(items);
}

/** Language-aware string comparison (ñ after n in Spanish, accents ignored at base sensitivity if asked). */
export function compareText(a: unknown, b: unknown, base = false): number {
  const c = cached('c', base, (tag) => new Intl.Collator(tag, { numeric: false, sensitivity: base ? 'base' : 'variant' }));
  return c.compare(String(a), String(b));
}
