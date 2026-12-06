import type { BasemapDef } from '../../core/basemaps';
import type { MapCaptureOptions } from '../../services/mapCapture';
import { vectorBasemapHandle } from './VectorBasemap';
import { Size, computeScaleBar, tileRange } from './mapMath';
import { RasterTileCache } from './rasterTiles';

export interface ExportParams {
  canvas: HTMLCanvasElement;
  bm: BasemapDef;
  useBasemap: boolean;
  theme: 'dark' | 'light';
  size: Size;
  center: [number, number];
  zoom: number;
  tiles: RasterTileCache;
  /** Repaint the data canvas synchronously */
  flush: () => void;
  opts: MapCaptureOptions;
}

const nextFrame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
const sleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

/** Renders the current view (basemap + layers + optional decorations) to an image. */
export async function renderMapImage(p: ExportParams): Promise<Blob> {
  const { canvas, bm, useBasemap, size, opts } = p;

  // Let any pending view change (e.g. "fit to layer") reach the canvas
  await nextFrame();
  await nextFrame();

  // Wait for the raster tiles of the current view (up to 8 s) so the image has no holes
  if (useBasemap && bm.kind === 'raster') {
    const range = tileRange(p.zoom, p.center, size);
    const t0 = Date.now();
    while (p.tiles.hasPending(bm.id, range) && Date.now() - t0 < 8000) await sleep(100);
  }
  p.flush();

  const W = canvas.width;
  const H = canvas.height;
  const dpr = W / size.width;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('No se pudo crear el lienzo de exportación.');

  ctx.fillStyle = (useBasemap ? bm.background : undefined) ?? (p.theme === 'dark' ? '#101216' : '#f4f4f5');
  ctx.fillRect(0, 0, W, H);

  if (useBasemap && bm.kind === 'vector') {
    const map = vectorBasemapHandle.map;
    if (!map) throw new Error('El mapa vectorial aún no se ha cargado.');
    await new Promise<void>((res) => {
      const timer = setTimeout(res, 8000);
      const done = () => {
        clearTimeout(timer);
        res();
      };
      if (map.loaded() && map.areTilesLoaded()) done();
      else map.once('idle', done);
      map.triggerRepaint();
    });
    ctx.drawImage(map.getCanvas(), 0, 0, W, H);
  }

  ctx.drawImage(canvas, 0, 0);

  if (opts.decorations) {
    const scaleBar = computeScaleBar(p.center, p.zoom);
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.font = '11px "Inter", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const barW = scaleBar.widthPx;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillRect(10, size.height - 34, barW + 24 + ctx.measureText(scaleBar.label).width, 24);
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(18, size.height - 17);
    ctx.lineTo(18, size.height - 14);
    ctx.lineTo(18 + barW, size.height - 14);
    ctx.lineTo(18 + barW, size.height - 17);
    ctx.stroke();
    ctx.fillStyle = '#18181b';
    ctx.fillText(scaleBar.label, 18 + barW + 6, size.height - 22);
    if (useBasemap && bm.attribution) {
      ctx.font = '10px "Inter", system-ui, sans-serif';
      const w = ctx.measureText(bm.attribution).width + 12;
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.fillRect(size.width - w - 6, size.height - 22, w, 16);
      ctx.fillStyle = '#3f3f46';
      ctx.fillText(bm.attribution, size.width - w, size.height - 14);
    }
    ctx.restore();
  }

  const mime = opts.format === 'png' ? 'image/png' : 'image/jpeg';
  try {
    return await new Promise<Blob>((resolve, reject) => {
      out.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('No se pudo codificar la imagen.'))),
        mime,
        opts.quality
      );
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'SecurityError') {
      throw new Error(
        'El navegador bloqueó la exportación: el proveedor de teselas no permite copiar su imagen (CORS). Prueba con otro mapa base.'
      );
    }
    throw err;
  }
}
