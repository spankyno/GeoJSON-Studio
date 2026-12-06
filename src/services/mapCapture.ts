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
}

type CaptureFn = (opts: MapCaptureOptions) => Promise<Blob>;

let current: CaptureFn | null = null;

export function registerMapCapture(fn: CaptureFn): () => void {
  current = fn;
  return () => {
    if (current === fn) current = null;
  };
}

export async function captureMap(opts: MapCaptureOptions): Promise<Blob> {
  if (!current) throw new Error('El mapa todavía no está disponible.');
  return current(opts);
}
