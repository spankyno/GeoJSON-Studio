import { Component, Suspense, lazy, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { t } from '../../i18n';
import { useT } from '../../i18n/react';

export type LazyComponent<P> = ComponentType<P> & { preload: () => Promise<unknown> };

/**
 * `React.lazy` for a NAMED export, with a `preload()` to fetch the chunk ahead of time:
 *
 *   const Foo = lazyNamed(() => import('./Foo'), 'Foo');
 */
export function lazyNamed<M extends Record<string, unknown>, K extends keyof M & string>(
  loader: () => Promise<M>,
  name: K
): LazyComponent<M[K] extends ComponentType<infer P> ? P : never> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const factory = () => loader().then((m) => ({ default: m[name] as unknown as ComponentType<any> }));
  const Comp = lazy(factory);
  return Object.assign(Comp, { preload: factory }) as unknown as LazyComponent<
    M[K] extends ComponentType<infer P> ? P : never
  >;
}

/** Shown in a panel while its code is being fetched. */
export function PanelFallback() {
  const { t } = useT();
  return (
    <div
      className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-500 dark:text-zinc-400"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="w-3.5 h-3.5 animate-spin" />
      {t('lazy.cargando')}
    </div>
  );
}

interface BoundaryProps {
  children: ReactNode;
  /** Compact message for small areas; modals use `null` so nothing flashes. */
  compact?: boolean;
}
interface BoundaryState {
  failed: boolean;
}

/**
 * A chunk can fail to download: offline, or the site was redeployed while this tab was open (the old
 * file names no longer exist). Without this the whole app would turn blank; with it the user
 * gets a message and a retry that reloads the page.
 */
export class LazyBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Lazy chunk failed to load', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="m-3 p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 space-y-2" role="alert">
        <div className="flex items-center gap-1.5 font-semibold">
          <AlertTriangle className="w-3.5 h-3.5" />
          {t('lazy.no_se_pudo_cargar_esta')}
        </div>
        {!this.props.compact && (
          <p>{t('lazy.puede_que_no_haya_conexion')}</p>
        )}
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-2.5 py-1 rounded border border-amber-600/40 hover:bg-amber-500/20"
        >
          {t('lazy.recargar_la_pagina')}
        </button>
      </div>
    );
  }
}

/** Error boundary + Suspense in one wrapper. */
export function LazyArea({ children, fallback = <PanelFallback /> }: { children: ReactNode; fallback?: ReactNode }) {
  return (
    <LazyBoundary>
      <Suspense fallback={fallback}>{children}</Suspense>
    </LazyBoundary>
  );
}
