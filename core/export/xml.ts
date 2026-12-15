/** Minimal XML helpers for the KML / GPX writers (no DOM, so they also run inside the worker). */

// XML 1.0 forbids most control characters, even escaped: they must be removed.
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

export function xmlEscape(value: unknown): string {
  return String(value ?? '')
    .replace(INVALID_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** `<tag>text</tag>`, or '' when the text is empty. */
export function textTag(tag: string, value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  return s === '' ? '' : `<${tag}>${xmlEscape(s)}</${tag}>`;
}

/** Case-insensitive property lookup; returns the first non-empty value among `keys`. */
export function pickProp(props: Record<string, unknown> | undefined, keys: string[]): { key: string; value: string } | null {
  if (!props) return null;
  const lower = new Map(Object.keys(props).map((k) => [k.toLowerCase(), k]));
  for (const k of keys) {
    const real = lower.get(k);
    if (real === undefined) continue;
    const v = props[real];
    if (v !== null && v !== undefined && String(v) !== '') return { key: real, value: String(v) };
  }
  return null;
}
