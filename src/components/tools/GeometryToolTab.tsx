import { useMemo, useState } from 'react';
import { Combine, Compass, Crosshair, Layers, Loader2, ShieldCheck } from 'lucide-react';
import { StylePanel } from './StylePanel';
import { CRS_REGISTRY, crsLabel, normalizeCrs, reprojectGeometry } from '../../core/projections/crs';
import { geospatialService, getFeatureKey } from '../../services/geospatialService';
import { bufferAsync, cancelAllWorkerJobs, dissolveAsync, isCancelled } from '../../services/geoWorkerClient';
import { useStudioStore } from '../../store/useStudioStore';
import { GeoFeature } from '../../types/gis';
import { useT } from '../../i18n/react';
import { Trans } from '../../i18n/Trans';

/** A progress bar with a cancel button, shown while a job runs in the worker. */
function ProgressRow({ label, percent, onCancel }: { label: string; percent: number; onCancel: () => void }) {
  const { t } = useT();
  return (
    <div className="space-y-1" role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-300">
        <span className="flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          {label}… <span className="font-mono tabular-nums">{percent} %</span>
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="px-2 py-0.5 rounded border border-zinc-300 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.06] text-zinc-700 dark:text-zinc-200"
        >
          {t('common.cancelar')}
        </button>
      </div>
      <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-white/10 overflow-hidden">
        <div className="h-full bg-sky-500 transition-[width] duration-150" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function GeometryToolTab() {
  const { t } = useT();
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const importLayers = useStudioStore((s) => s.importLayers);
  const replaceActiveLayerFeatures = useStudioStore((s) => s.replaceActiveLayerFeatures);
  const updateLayerCrs = useStudioStore((s) => s.updateLayerCrs);
  const triggerFitBounds = useStudioStore((s) => s.triggerFitBounds);
  const startTaskWithProgress = useStudioStore((s) => s.startTaskWithProgress);
  const addOperationLog = useStudioStore((s) => s.addOperationLog);
  const addToast = useStudioStore((s) => s.addToast);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const [bufferRadius, setBufferRadius] = useState(250);
  const [bufferMerge, setBufferMerge] = useState(false);
  // The running job lives in the store, so it is still here (with its Cancel button) after switching tabs
  const job = useStudioStore((s) => s.activeJob);
  const startJob = useStudioStore((s) => s.startJob);
  const setJobProgress = useStudioStore((s) => s.setJobProgress);
  const finishJob = useStudioStore((s) => s.finishJob);
  const bufferBusy = job?.kind === 'buffer';
  const dissolveBusy = job?.kind === 'dissolve';
  const otherJobRunning = job !== null;
  const [dissolveField, setDissolveField] = useState('');
  const fieldNames = useMemo(() => {
    const names = new Set<string>();
    for (const f of (activeLayer?.features ?? []).slice(0, 500)) {
      for (const k of Object.keys(f.properties ?? {})) names.add(k);
    }
    return [...names];
  }, [activeLayer?.features]);
  const [targetCrs, setTargetCrs] = useState('EPSG:3857');

  if (!activeLayer) return null;

  const handleExtractCentroids = () => {
    startTaskWithProgress(t('geometry.calculando_centroides_de_capa'), () => {
      const centroidFeatures: GeoFeature[] = activeLayer.features
        .map((f, idx) => {
          const c = geospatialService.computeCentroid(f.geometry);
          if (!c) return null;
          return {
            type: 'Feature' as const,
            id: `centroid_${f.id ?? idx}`,
            properties: { ...f.properties, source_geom: f.geometry?.type ?? 'Unknown' },
            geometry: { type: 'Point' as const, coordinates: c },
          };
        })
        .filter(Boolean) as GeoFeature[];

      importLayers([
        {
          id: `layer-centroids-${Date.now()}`,
          name: t('geometry.sufijo_centroides', { name: activeLayer.name }),
          visible: true,
          locked: false,
          color: '#ec4899',
          opacity: 0.95,
          crs: activeLayer.crs,
          features: centroidFeatures,
          geometryType: 'Point',
          createdAt: new Date().toISOString(),
        },
      ]);
    });
  };

  const handleCreateBBoxLayer = () => {
    const bbox = geospatialService.computeBoundingBox(activeLayer.features);
    if (!bbox) return;
    const [minX, minY, maxX, maxY] = bbox;
    const poly: GeoFeature = {
      type: 'Feature',
      id: 'bbox_envelope',
      properties: {
        layer: activeLayer.name,
        crs: activeLayer.crs,
        min_x: Number(minX.toFixed(6)),
        min_y: Number(minY.toFixed(6)),
        max_x: Number(maxX.toFixed(6)),
        max_y: Number(maxY.toFixed(6)),
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [minX, minY],
            [maxX, minY],
            [maxX, maxY],
            [minX, maxY],
            [minX, minY],
          ],
        ],
      },
    };
    importLayers([
      {
        id: `layer-bbox-${Date.now()}`,
        name: t('geometry.sufijo_envelope', { name: activeLayer.name }),
        visible: true,
        locked: false,
        color: '#8b5cf6',
        opacity: 0.45,
        crs: activeLayer.crs,
        features: [poly],
        geometryType: 'Polygon',
        createdAt: new Date().toISOString(),
      },
    ]);
  };

  /** Multi* -> single-part features (pure restructuring: no coordinates change, CRS-independent). */
  const handleExplodeMultipart = () => {
    if (activeLayer.locked) {
      addToast({ type: 'warning', title: t('common.capa_bloqueada') });
      return;
    }
    let exploded = 0;
    const out: GeoFeature[] = [];
    activeLayer.features.forEach((f, idx) => {
      const g = f.geometry;
      let parts: NonNullable<GeoFeature['geometry']>[] | null = null;
      if (g?.type === 'MultiPolygon') {
        parts = (g.coordinates as number[][][][]).map((c) => ({ type: 'Polygon', coordinates: c }));
      } else if (g?.type === 'MultiLineString') {
        parts = (g.coordinates as number[][][]).map((c) => ({ type: 'LineString', coordinates: c }));
      } else if (g?.type === 'MultiPoint') {
        parts = (g.coordinates as number[][]).map((c) => ({ type: 'Point', coordinates: c }));
      }
      if (!parts || parts.length <= 1) {
        out.push(f);
        return;
      }
      exploded++;
      const base = getFeatureKey(f, idx);
      parts.forEach((geometry, i) => out.push({ ...f, id: `${base}_${i + 1}`, properties: { ...f.properties }, geometry }));
    });
    if (exploded === 0) {
      addToast({ type: 'info', title: t('geometry.sin_geometrias_multipart'), message: t('geometry.todas_las_geometrias_ya_son') });
      return;
    }
    replaceActiveLayerFeatures(
      out,
      t('geometry.separar_multipart'),
      t('geometry.multipart_partes', { exploded, parts: out.length - activeLayer.features.length + exploded }),
    );
    addOperationLog({
      category: 'data',
      title: t('geometry.separar_multipart'),
      detail: t('geometry.registros_separados_la_capa_pasa', {
        exploded,
        featuresCount: activeLayer.features.length,
        outCount: out.length,
      }),
      status: 'success',
      affectedRecords: exploded,
    });
    addToast({
      type: 'success',
      title: t('geometry.multipart_separado'),
      message: t('geometry.registros_en_la_capa', { outCount: out.length }),
    });
  };

  const handleBuffer = async () => {
    const radius = Math.round(bufferRadius * 100) / 100;
    if (!startJob('buffer', t('geometry.buffer_de_m_sobre', { radius, name: activeLayer.name }))) return;
    try {
      const res = await bufferAsync(activeLayer.features, activeLayer.crs, { distanceM: radius, dissolve: bufferMerge }, setJobProgress);
      if (res.features.length === 0) {
        addToast({
          type: 'warning',
          title: t('geometry.sin_resultado'),
          message: t('geometry.no_se_pudo_generar_ningun'),
        });
        return;
      }
      importLayers([
        {
          id: `layer-buffer-${Date.now()}`,
          name: t('geometry.sufijo_buffer', { name: activeLayer.name, radius }),
          visible: true,
          locked: false,
          color: '#14b8a6',
          opacity: 0.45,
          crs: activeLayer.crs,
          features: res.features,
          geometryType: 'Polygon',
          createdAt: new Date().toISOString(),
        },
      ]);
      const issues = [
        res.skipped ? t('geometry.sin_geometria', { skipped: res.skipped }) : '',
        res.failed ? t('geometry.con_error', { failed: res.failed }) : '',
      ].filter(Boolean);
      addOperationLog({
        category: 'data',
        title: t('geometry.buffer'),
        detail: t('geometry.m_sobre_poligono_s', {
          radius,
          name: activeLayer.name,
          featuresCount: res.features.length,
          value: bufferMerge ? t('geometry.solapes_unidos') : '',
          value2: issues.length ? ` · ${issues.join(', ')}` : '',
        }),
        status: issues.length ? 'warning' : 'success',
        affectedRecords: res.features.length,
      });
    } catch (e) {
      if (isCancelled(e)) {
        addToast({ type: 'info', title: t('geometry.buffer_cancelado'), message: t('geometry.no_se_ha_creado_ninguna') });
      } else {
        addToast({ type: 'error', title: t('geometry.no_se_pudo_generar_el'), message: e instanceof Error ? e.message : String(e) });
      }
    } finally {
      finishJob();
    }
  };

  const hasPolygons = activeLayer.features.some((f) => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon');

  const handleDissolve = async () => {
    const field = dissolveField || null;
    if (!startJob('dissolve', t('geometry.disolver_job', { name: activeLayer.name, field: field ? t('geometry.por', { field }) : '' })))
      return;
    try {
      const res = await dissolveAsync(activeLayer.features, field, setJobProgress);
      if (res.features.length === 0) {
        addToast({ type: 'warning', title: t('geometry.sin_resultado'), message: t('geometry.la_capa_no_tiene_poligonos') });
        return;
      }
      importLayers([
        {
          id: `layer-dissolve-${Date.now()}`,
          name: t('geometry.sufijo_disuelta', { name: activeLayer.name, field: field ? `_${field}` : '' }),
          visible: true,
          locked: false,
          color: '#a855f7',
          opacity: 0.6,
          crs: activeLayer.crs,
          features: res.features,
          geometryType: geospatialService.inferGeometryCategory(res.features),
          createdAt: new Date().toISOString(),
        },
      ]);
      const issues = [
        res.skippedNonPolygon ? t('geometry.no_poligonales_omitidos', { skippedNonPolygon: res.skippedNonPolygon }) : '',
        res.failedGroups ? t('geometry.grupo_s_con_error', { failedGroups: res.failedGroups }) : '',
      ].filter(Boolean);
      addOperationLog({
        category: 'data',
        title: t('geometry.disolver'),
        detail: t('geometry.poligonos', {
          merged: res.merged,
          featuresCount: res.features.length,
          value: field ? t('geometry.por_2', { field }) : '',
          value2: issues.length ? ` · ${issues.join(', ')}` : '',
        }),
        status: issues.length ? 'warning' : 'success',
        affectedRecords: res.merged,
      });
    } catch (e) {
      if (isCancelled(e)) {
        addToast({ type: 'info', title: t('geometry.disolver_cancelado'), message: t('geometry.no_se_ha_creado_ninguna') });
      } else {
        addToast({ type: 'error', title: t('geometry.no_se_pudo_disolver'), message: e instanceof Error ? e.message : String(e) });
      }
    } finally {
      finishJob();
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Centroids & Envelopes */}
      <section className="space-y-2 pb-3 border-b border-zinc-200 dark:border-white/[0.07]">
        <div className="flex items-center gap-1.5">
          <Crosshair className="w-3.5 h-3.5 text-sky-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">{t('geometry.derivacion_geometrica')}</h3>
        </div>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{t('geometry.genera_nuevas_capas_derivadas_a')}</p>

        <div className="grid grid-cols-1 gap-1.5">
          <button
            type="button"
            onClick={handleExtractCentroids}
            className="w-full flex items-center justify-between px-3 py-2 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-zinc-800 dark:text-zinc-200 transition-colors"
          >
            <span>{t('geometry.extraer_centroides')}</span>
            <span className="text-[10px] font-mono text-sky-500">{t('geometry.nueva_capa')}</span>
          </button>

          <button
            type="button"
            onClick={handleCreateBBoxLayer}
            className="w-full flex items-center justify-between px-3 py-2 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-zinc-800 dark:text-zinc-200 transition-colors"
          >
            <span>{t('geometry.envolvente_bounding_box')}</span>
            <span className="text-[10px] font-mono text-sky-500">{t('geometry.poligono')}</span>
          </button>
        </div>
      </section>

      {/* Buffer & Proximity */}
      <section className="space-y-2.5 pb-3 border-b border-zinc-200 dark:border-white/[0.07]">
        <div className="flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-teal-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">{t('geometry.area_de_influencia_buffer')}</h3>
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
            <span>{t('geometry.radio_de_influencia_metros_reales')}</span>
            <span className="flex items-center gap-1">
              <input
                type="number"
                min={1}
                max={100000}
                step={1}
                value={bufferRadius}
                onChange={(e) => setBufferRadius(Math.max(1, Math.min(100000, Number(e.target.value) || 1)))}
                aria-label={t('geometry.radio_del_buffer_en_metros')}
                className="w-20 px-1.5 py-0.5 rounded border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-right font-mono tabular-nums text-zinc-800 dark:text-zinc-200 outline-none"
              />
              <span className="font-mono text-zinc-800 dark:text-zinc-200">m</span>
            </span>
          </div>
          <input
            type="range"
            min={25}
            max={5000}
            step={25}
            value={Math.min(5000, Math.max(25, bufferRadius))}
            onChange={(e) => setBufferRadius(Number(e.target.value))}
            aria-label={t('geometry.radio_del_buffer_deslizador')}
            className="w-full gis-slider bg-zinc-300 dark:bg-zinc-700"
          />
        </div>
        <label className="flex items-center justify-between cursor-pointer text-[11px]">
          <span className="text-zinc-700 dark:text-zinc-300">{t('geometry.unir_buffers_solapados_en_un')}</span>
          <input type="checkbox" checked={bufferMerge} onChange={(e) => setBufferMerge(e.target.checked)} />
        </label>
        {bufferBusy ? (
          <ProgressRow label={t('geometry.calculando_buffer')} percent={job?.progress ?? 0} onCancel={cancelAllWorkerJobs} />
        ) : (
          <button
            type="button"
            onClick={handleBuffer}
            disabled={activeLayer.features.length === 0 || otherJobRunning}
            title={t('geometry.crea_una_capa_nueva_con')}
            className="w-full py-1.5 rounded-md border border-teal-500/40 bg-teal-500/10 hover:bg-teal-500/20 text-teal-700 dark:text-teal-300 font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t('geometry.generar_zona_buffer_nueva_capa')}
          </button>
        )}
      </section>

      {/* CRS Reprojection */}
      <section className="space-y-2 pb-3 border-b border-zinc-200 dark:border-white/[0.07]">
        <div className="flex items-center gap-1.5">
          <Compass className="w-3.5 h-3.5 text-sky-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">{t('geometry.transformacion_de_proyeccion')}</h3>
        </div>
        <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
          <span>{t('geometry.crs_origen')}</span>
          <span className="font-mono text-zinc-800 dark:text-zinc-200">{activeLayer.crs}</span>
        </div>
        <select
          value={targetCrs}
          onChange={(e) => setTargetCrs(e.target.value)}
          className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-zinc-800 dark:text-zinc-200 text-xs outline-none"
        >
          {CRS_REGISTRY.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} — {crsLabel(c.code)}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            if (activeLayer.locked) {
              addToast({ type: 'warning', title: t('common.capa_bloqueada') });
              return;
            }
            const from = normalizeCrs(activeLayer.crs || 'EPSG:4326');
            const to = normalizeCrs(targetCrs);
            if (from === to) {
              addToast({ type: 'info', title: t('geometry.misma_crs'), message: t('geometry.no_hay_transformacion_que_aplicar') });
              return;
            }
            startTaskWithProgress(t('geometry.reproyectando', { to }), () => {
              const next = activeLayer.features.map((f) => ({
                ...f,
                geometry: reprojectGeometry(f.geometry as never, from, to) as typeof f.geometry,
              }));
              replaceActiveLayerFeatures(
                next,
                t('geometry.reproyeccion', { from, to }),
                t('geometry.geometrias_transformadas', { nextCount: next.length }),
              );
              updateLayerCrs(activeLayer.id, to, { recordHistory: false }); // the features snapshot already holds the old CRS
              triggerFitBounds('active');
              addOperationLog({
                category: 'layer',
                title: t('geometry.reproyeccion_crs'),
                detail: t('geometry.from_to_features', { from, to, count: next.length }),
                status: 'success',
                affectedRecords: next.length,
              });
              addToast({
                type: 'success',
                title: t('geometry.capa_reproyectada'),
                message: crsLabel(to),
              });
            });
          }}
          className="w-full py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-zinc-800 dark:text-zinc-200 font-medium transition-colors"
        >
          {t('geometry.reproyectar_capa')}
        </button>
        <button
          type="button"
          title={t('geometry.solo_cambia_la_etiqueta_del')}
          onClick={() => {
            const to = normalizeCrs(targetCrs);
            if (normalizeCrs(activeLayer.crs) === to) {
              addToast({ type: 'info', title: t('geometry.misma_crs') });
              return;
            }
            updateLayerCrs(activeLayer.id, to, { recordHistory: false }); // the features snapshot already holds the old CRS
            triggerFitBounds('active');
            addOperationLog({
              category: 'layer',
              title: t('geometry.crs_redefinido'),
              detail: t('geometry.sin_transformar_coordenadas', { crs: activeLayer.crs, to }),
              status: 'success',
            });
            addToast({
              type: 'success',
              title: t('geometry.crs_definido'),
              message: t('geometry.las_coordenadas_no_se_han', { value: crsLabel(to) }),
            });
          }}
          className="w-full py-1.5 rounded-md border border-dashed border-zinc-300 dark:border-white/15 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
        >
          {t('geometry.definir_crs_sin_transformar')}
        </button>
      </section>

      {/* Dissolve */}
      <section className="space-y-2 pb-3 border-b border-zinc-200 dark:border-white/[0.07]">
        <div className="flex items-center gap-1.5">
          <Combine className="w-3.5 h-3.5 text-purple-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">{t('geometry.disolver_poligonos')}</h3>
        </div>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
          <Trans k="geometry.disolver_ayuda" tags={{ m: (c) => <span className="font-mono">{c}</span> }} />
        </p>
        <select
          value={dissolveField}
          onChange={(e) => setDissolveField(e.target.value)}
          aria-label={t('geometry.campo_por_el_que_disolver')}
          className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111317] text-zinc-800 dark:text-zinc-200 text-xs outline-none"
        >
          <option value="">{t('geometry.sin_campo_todos_en_uno')}</option>
          {fieldNames.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        {dissolveBusy ? (
          <ProgressRow label={t('geometry.disolviendo')} percent={job?.progress ?? 0} onCancel={cancelAllWorkerJobs} />
        ) : (
          <button
            type="button"
            onClick={handleDissolve}
            disabled={!hasPolygons || otherJobRunning}
            title={hasPolygons ? t('geometry.crea_una_capa_nueva_con_2') : t('geometry.la_capa_activa_no_tiene')}
            className="w-full py-1.5 rounded-md border border-purple-500/40 bg-purple-500/10 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t('geometry.disolver_nueva_capa')}
          </button>
        )}
      </section>

      {/* Multipart structure */}
      <section className="space-y-2">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-teal-500" />
          <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">{t('geometry.estructura_multipart')}</h3>
        </div>
        <button
          type="button"
          onClick={handleExplodeMultipart}
          className="w-full py-1.5 px-2 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.07] text-[11px] font-medium"
        >
          {t('geometry.separar_multipart_2')}
        </button>
      </section>

      <StylePanel />
    </div>
  );
}
