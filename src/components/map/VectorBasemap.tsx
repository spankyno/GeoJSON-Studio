import { useEffect, useRef } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { useT } from '../../i18n/react';

/** Live handle used by the image export to read the rendered basemap. */
export const vectorBasemapHandle: { map: MapLibreMap | null } = { map: null };

let libPromise: Promise<typeof import('maplibre-gl')> | null = null;
function loadMapLibre() {
  // Loaded on demand: ~800 KB that only users of a vector basemap need to download
  libPromise ??= Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')]).then(([lib]) => lib);
  return libPromise;
}

interface Props {
  styleUrl: string;
  center: [number, number];
  /** Zoom of the app's 256 px tile pyramid (MapLibre uses 512 px: zoom - 1) */
  zoom: number;
  onError?: (message: string) => void;
}

/**
 * Non-interactive MapLibre map rendered under the app's canvas. The canvas keeps all the
 * interaction and draws the layers; this component only follows its centre and zoom.
 *
 * Layout note: MapLibre adds `.maplibregl-map { position: relative }` to its container. That rule
 * is unlayered, so it beats Tailwind v4's layered utilities (`absolute inset-0`) and collapsed the
 * container to 0 px height: the map was created but never visible. The outer wrapper owns the
 * absolute positioning; the inner element (the MapLibre container) only fills it.
 */
export function VectorBasemap({ styleUrl, center, zoom, onError }: Props) {
  const { t } = useT();
  const divRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const viewRef = useRef({ center, zoom });
  viewRef.current = { center, zoom };
  const reportedRef = useRef(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const report = (m: string) => {
    // A failing network produces one error per tile: warn only once
    if (reportedRef.current) return;
    reportedRef.current = true;
    onErrorRef.current?.(m);
  };

  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | null = null;
    let observer: ResizeObserver | null = null;

    loadMapLibre()
      .then((lib) => {
        if (cancelled || !divRef.current) return;
        map = new lib.Map({
          container: divRef.current,
          style: styleUrl,
          center: viewRef.current.center,
          zoom: viewRef.current.zoom - 1,
          interactive: false,
          attributionControl: false,
          fadeDuration: 0,
          // Needed to copy the rendered basemap into the exported image
          canvasContextAttributes: { preserveDrawingBuffer: true },
        });
        map.on('error', (e) => report(e.error?.message ?? t('vectorBasemap.error_al_cargar_el_mapa')));
        mapRef.current = map;
        vectorBasemapHandle.map = map;
        observer = new ResizeObserver(() => map?.resize());
        observer.observe(divRef.current);
      })
      .catch(() => report(t('vectorBasemap.no_se_pudo_cargar_el')));

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (vectorBasemapHandle.map === map) vectorBasemapHandle.map = null;
      map?.remove();
      mapRef.current = null;
    };
    // `t` is a stable module function, not state: the map must not be rebuilt when the language changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleUrl]);

  useEffect(() => {
    mapRef.current?.jumpTo({ center, zoom: zoom - 1 });
  }, [center, zoom]);

  return (
    <div className="absolute inset-0 z-0 pointer-events-none" aria-hidden="true">
      <div ref={divRef} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
