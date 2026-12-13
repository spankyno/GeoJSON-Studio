import { t } from '../i18n';

/**
 * Bridge between the export wizard and the map component: the map registers a function able to
 * render its current view (basemap + layers) to an image, the wizard calls it.
 */
export interface MapCaptureOptions {
  format: 'png' | 'jpg';
  /** 0..1, JPG only */
  quality: number;
  /** Draw the scale bar and the basemap attribution (required by most tile licences) */
  decorations: boolean;
  /** Output size as a multiple of the map's size on screen in CSS pixels (1, 2 or 3). */
  scale: number;
}

type CaptureFn = (opts: MapCaptureOptions) => Promise<Blob>;

let current: CaptureFn | null = null;
let currentSize: (() => { width: number; height: number }) | null = null;

/** `getSize` returns the map's size on screen (CSS pixels), so the wizard can offer only feasible resolutions. */
export function registerMapCapture(fn: CaptureFn, getSize?: () => { width: number; height: number }): () => void {
  current = fn;
  currentSize = getSize ?? null;
  return () => {
    if (current === fn) {
      current = null;
      currentSize = null;
    }
  };
}

/** The map's size on screen in CSS pixels, or null when the map is not mounted. */
export function getMapSize(): { width: number; height: number } | null {
  return currentSize ? currentSize() : null;
}

export async function captureMap(opts: MapCaptureOptions): Promise<Blob> {
  if (!current) throw new Error(t('mapCapture.el_mapa_todavia_no_esta'));
  return current(opts);
}
