/**
 * Lazy access to the polygon clipper (`polyclip-ts` + `bignumber.js`, ~45 KB minified).
 *
 * Only unions need it (dissolve, merging slivers, merging buffers), so it is not part of the main
 * bundle: it is fetched the first time it is needed. The union functions themselves stay
 * synchronous, which keeps the geometry code simple; the price is a rule for callers:
 *
 *     await loadClipper();   // once, before the first union (cheap afterwards)
 *
 * Every entry point that can end up in a union does it: the worker (for every message), the async
 * client wrappers (before their main-thread fallback) and the test setup. Calling a union without
 * it throws a clear error instead of failing obscurely.
 */
type Clipper = typeof import('polyclip-ts');

let impl: Clipper | null = null;
let loading: Promise<Clipper> | null = null;

export function loadClipper(): Promise<Clipper> {
  loading ??= import('polyclip-ts').then((m) => (impl = m));
  return loading;
}

export function clipperLoaded(): boolean {
  return impl !== null;
}

/** The clipper, which must have been loaded with loadClipper() first. */
export function clipper(): Clipper {
  if (!impl) throw new Error('El motor de uniones de polígonos no está cargado (falta await loadClipper()).');
  return impl;
}
