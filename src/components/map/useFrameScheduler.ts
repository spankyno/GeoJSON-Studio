import { useEffect, useMemo, useRef } from 'react';

/**
 * Coalesces any number of `schedule()` calls within a frame into one `fn()` run on the next
 * animation frame. `fn` is always the latest closure. `flush()` runs it immediately.
 */
export function useFrameScheduler(fn: () => void) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const rafRef = useRef(0);

  const api = useMemo(
    () => ({
      schedule() {
        if (rafRef.current) return;
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = 0;
          fnRef.current();
        });
      },
      flush() {
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = 0;
        }
        fnRef.current();
      },
    }),
    [],
  );

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    },
    [],
  );

  return api;
}
