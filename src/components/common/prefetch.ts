/**
 * Downloads the lazy chunks in the background once the app is idle, so the first click on a panel
 * or dialog does not wait for the network. Skipped when the user asked to save data or the
 * connection is slow; one chunk at a time, each in an idle moment, so it never competes with what
 * the user is doing. Returns a function that stops it.
 */
type Loader = () => Promise<unknown>;

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

export function shouldPrefetch(): boolean {
  if (typeof navigator === 'undefined') return false;
  const c = (navigator as unknown as { connection?: NetworkInformationLike }).connection;
  if (c?.saveData) return false;
  if (c?.effectiveType && /(^|-)2g$/.test(c.effectiveType)) return false;
  return true;
}

function whenIdle(cb: () => void): () => void {
  const w = globalThis as unknown as {
    requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
    cancelIdleCallback?: (h: number) => void;
  };
  if (typeof w.requestIdleCallback === 'function') {
    const h = w.requestIdleCallback(cb, { timeout: 4000 });
    return () => w.cancelIdleCallback?.(h);
  }
  const t = setTimeout(cb, 300);
  return () => clearTimeout(t);
}

export function prefetchOnIdle(loaders: Loader[], startDelayMs = 1500): () => void {
  if (!shouldPrefetch()) return () => undefined;
  let stopped = false;
  let cancelIdle: (() => void) | null = null;
  let i = 0;

  const next = (): void => {
    if (stopped || i >= loaders.length) return;
    const loader = loaders[i++];
    cancelIdle = whenIdle(() => {
      if (stopped) return;
      loader()
        .catch(() => undefined) // a failed prefetch is not an error: the real load will retry
        .finally(next);
    });
  };
  const start = setTimeout(next, startDelayMs);

  return () => {
    stopped = true;
    clearTimeout(start);
    cancelIdle?.();
  };
}
