/**
 * Size of an export, without generating the whole file.
 *
 * Building the full text of a big layer (50 000+ features) takes seconds, so doing it on every
 * option change just to show "Tamaño estimado" froze the dialog. Instead:
 *  - up to EXACT_ESTIMATE_MAX features: the real text is generated (it is cheap) and measured;
 *  - above that: a sample of SAMPLE_SIZE evenly spaced features is generated, the fixed part of
 *    the file (header, CRS, closing brackets) is separated from the per-feature part, and the
 *    per-feature part is scaled to the real count.
 * The exact size is only known when the file is generated, at download time.
 */
import type { GeoFeature } from '../../types/gis';

export const EXACT_ESTIMATE_MAX = 2000;
export const SAMPLE_SIZE = 300;

const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

/** Bytes of a string once written as UTF-8 (what the downloaded file will weigh). */
export function utf8Bytes(text: string): number {
  if (encoder) return encoder.encode(text).length;
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4; // a surrogate pair is one 4-byte character
      i++;
    } else n += 3;
  }
  return n;
}

/** `k` items spread evenly over the whole array (first and last included), in order. */
export function evenlySpaced<T>(items: readonly T[], k: number): T[] {
  if (k >= items.length) return items.slice();
  if (k <= 0) return [];
  if (k === 1) return [items[0]];
  const out: T[] = [];
  for (let i = 0; i < k; i++) out.push(items[Math.round((i * (items.length - 1)) / (k - 1))]);
  return out;
}

export interface SizeEstimate {
  bytes: number;
  /** true: the real text was measured. false: extrapolated from a sample. */
  exact: boolean;
}

/**
 * @param count     number of features that will be exported
 * @param sample    returns `k` representative features (already in the output CRS)
 * @param generate  builds the file text for a list of features
 */
export function estimateExportBytes(
  count: number,
  sample: (k: number) => GeoFeature[],
  generate: (features: GeoFeature[]) => string,
): SizeEstimate {
  if (count <= EXACT_ESTIMATE_MAX) {
    return { bytes: utf8Bytes(generate(sample(count))), exact: true };
  }
  const part = sample(SAMPLE_SIZE);
  let base: number;
  try {
    base = utf8Bytes(generate([])); // header and footer of the file
  } catch {
    base = 0; // some formats need at least one row
  }
  const withSample = utf8Bytes(generate(part));
  const perFeature = Math.max(0, withSample - base) / Math.max(1, part.length);
  return { bytes: Math.round(base + perFeature * count), exact: false };
}
