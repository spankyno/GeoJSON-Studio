import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prefetchOnIdle, shouldPrefetch } from '../../components/common/prefetch';

describe('polygon clipper is loaded on demand', () => {
  it('a union before loadClipper() fails with a clear message instead of an obscure error', async () => {
    vi.resetModules();
    const ops = await import('../geometry/polygonOps');
    const sq: number[][][][] = [
      [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ],
      ],
    ];
    expect(() => ops.unionPair(sq, sq)).toThrow(/loadClipper/);
    const { loadClipper, clipperLoaded } = await import('../geometry/clipper');
    expect(clipperLoaded()).toBe(false);
    await loadClipper();
    expect(clipperLoaded()).toBe(true);
    expect(() => ops.unionPair(sq, sq)).not.toThrow();
  });

  it('loading twice returns the same module (one download)', async () => {
    const { loadClipper } = await import('../geometry/clipper');
    expect(await loadClipper()).toBe(await loadClipper());
  });
});

describe('prefetchOnIdle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('runs every loader, one at a time, after the start delay', async () => {
    const order: string[] = [];
    let running = 0;
    let maxParallel = 0;
    const mk = (name: string) => async () => {
      running++;
      maxParallel = Math.max(maxParallel, running);
      order.push(name);
      await new Promise((r) => setTimeout(r, 50));
      running--;
    };
    prefetchOnIdle([mk('a'), mk('b'), mk('c')], 1000);
    await vi.advanceTimersByTimeAsync(900);
    expect(order).toEqual([]); // nothing before the delay
    await vi.advanceTimersByTimeAsync(5000);
    expect(order).toEqual(['a', 'b', 'c']);
    expect(maxParallel).toBe(1);
  });

  it('a failing loader does not stop the others', async () => {
    const ran: string[] = [];
    prefetchOnIdle([() => Promise.reject(new Error('offline')), async () => void ran.push('ok')], 0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(ran).toEqual(['ok']);
  });

  it('the returned function stops it', async () => {
    const ran: string[] = [];
    const stop = prefetchOnIdle([async () => void ran.push('a'), async () => void ran.push('b')], 1000);
    stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ran).toEqual([]);
  });

  it('respects "save data" and slow connections', () => {
    vi.stubGlobal('navigator', { connection: { saveData: true } });
    expect(shouldPrefetch()).toBe(false);
    vi.stubGlobal('navigator', { connection: { effectiveType: '2g' } });
    expect(shouldPrefetch()).toBe(false);
    vi.stubGlobal('navigator', { connection: { effectiveType: 'slow-2g' } });
    expect(shouldPrefetch()).toBe(false);
    vi.stubGlobal('navigator', { connection: { effectiveType: '4g' } });
    expect(shouldPrefetch()).toBe(true);
    vi.stubGlobal('navigator', {});
    expect(shouldPrefetch()).toBe(true);
    const loader = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { connection: { saveData: true } });
    prefetchOnIdle([loader], 0);
    vi.advanceTimersByTime(10_000);
    expect(loader).not.toHaveBeenCalled();
  });
});
