import type { BasemapDef } from '../../core/basemaps';
import type { MapCaptureOptions } from '../../services/mapCapture';
import { vectorBasemapHandle } from './VectorBasemap';
import { exportPixelSize, scaleAllowed, tileZoomOffset } from './exportScale';
import { Size, computeScaleBar, tileRange } from './mapMath';
import { paintBackground, paintRasterTiles } from './paintMap';
import { RasterTileCache } from './rasterTiles';
import { t } from '../../i18n';

export interface ExportParams {
  bm: BasemapDef;
  useBasemap: boolean;
  theme: 'dark' | 'light';
  /** Map size on screen, in CSS pixels. */
  size: Size;
  center: [number, number];
  zoom: number;
  tiles: RasterTileCache;
  /**
   * Paints everything that goes on top of the basemap tiles (graticule, layers, selection) in
   * CSS-pixel coordinates. The caller (this file) sets the transform, so it can be called at any scale.
   */
  paintData: (ctx: CanvasRenderingContext2D) => void;
  opts: MapCaptureOptions;
}

const nextFrame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
const sleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));
const noop = () => undefined;

/**
 * Renders the current view (basemap + layers + optional decorations) to an image of
 * `scale` x the on-screen size. It is REPAINTED at that resolution (vectors and text stay sharp,
 * raster tiles are fetched at a higher zoom within a tile budget, the vector basemap is re-rendered
 * with a higher pixel ratio); it is not an enlarged screenshot.
 */
export async function renderMapImage(p: ExportParams): Promise<Blob> {
  const { bm, useBasemap, size, opts } = p;
  const scale = opts.scale >= 1 ? opts.scale : 1;
  if (!scaleAllowed(size, scale)) {
    throw new Error(
      t('exportMapImage.la_imagen_a_superaria_el', { scale })
    );
  }

  // Let any pending view change (e.g. "fit to layer") reach the state
  await nextFrame();
  await nextFrame();

  const { width: W, height: H } = exportPixelSize(size, scale);
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error(t('exportMapImage.no_se_pudo_crear_el'));

  const fillBackground = () => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = (useBasemap ? bm.background : undefined) ?? (p.theme === 'dark' ? '#101216' : '#f4f4f5');
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  };
  fillBackground();

  // ---- basemap ----
  if (useBasemap && bm.kind === 'raster') {
    // Tiles at a higher zoom than the screen (sharper), drawn enlarged by k to fill the output
    const e = tileZoomOffset(p.zoom, p.center, size, scale);
    const f = 2 ** e;
    const k = scale / f;
    const sizeE: Size = { width: size.width * f, height: size.height * f };
    const range = tileRange(p.zoom + e, p.center, sizeE);
    p.tiles.ensureCapacity((range.endCol - range.startCol + 1) * (range.endRow - range.startRow + 1) + 200);
    const paintTiles = () => {
      ctx.save();
      ctx.setTransform(k, 0, 0, k, 0, 0);
      paintRasterTiles(ctx, bm, p.center, p.zoom + e, sizeE, p.tiles, noop);
      ctx.restore();
    };
    paintTiles(); // asks for the tiles that are missing
    const t0 = Date.now();
    while (p.tiles.hasPending(bm.id, range) && Date.now() - t0 < 15000) await sleep(100);
    fillBackground();
    paintTiles();
  } else if (useBasemap && bm.kind === 'vector') {
    const map = vectorBasemapHandle.map;
    if (!map) throw new Error(t('exportMapImage.el_mapa_vectorial_aun_no'));
    const previousRatio = typeof map.getPixelRatio === 'function' ? map.getPixelRatio() : null;
    const canRescale = previousRatio !== null && typeof map.setPixelRatio === 'function';
    try {
      if (canRescale && previousRatio !== scale) map.setPixelRatio(scale);
      await new Promise<void>((res) => {
        const timer = setTimeout(res, 10000);
        const done = () => {
          clearTimeout(timer);
          res();
        };
        map.once('idle', done);
        map.triggerRepaint();
      });
      ctx.drawImage(map.getCanvas(), 0, 0, W, H);
    } finally {
      if (canRescale && previousRatio !== null && previousRatio !== scale) map.setPixelRatio(previousRatio);
    }
  }

  // ---- data: graticule, layers, selection (in CSS pixels, scaled) ----
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  p.paintData(ctx);
  ctx.restore();

  // ---- decorations ----
  if (opts.decorations) {
    const scaleBar = computeScaleBar(p.center, p.zoom);
    ctx.save();
    ctx.scale(scale, scale);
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
        (b) => (b ? resolve(b) : reject(new Error(t('exportMapImage.no_se_pudo_codificar_la')))),
        mime,
        opts.quality
      );
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'SecurityError') {
      throw new Error(
        t('exportMapImage.el_navegador_bloqueo_la_exportacion')
      );
    }
    throw err;
  }
}
