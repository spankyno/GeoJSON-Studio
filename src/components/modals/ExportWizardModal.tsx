import { useMemo, useState } from 'react';
import { AlertTriangle, Download, FileCode2, FileSpreadsheet, Globe, Image as ImageIcon, Layers, Route, X } from 'lucide-react';
import { CRS_REGISTRY, crsLabel, isGeographicCrs, normalizeCrs, reprojectGeometry, SUPPORTED_EXPORT_CRS } from '../../core/projections/crs';
import { fileService } from '../../services/fileService';
import { cancelAllWorkerJobs, EXPORT_WORKER_MIN_FEATURES, exportFileAsync, isCancelled } from '../../services/geoWorkerClient';
import { crsExportNotice, exportCrsFor, isWgs84OnlyFormat } from '../../core/export/formatRules';
import type { ExportGroup } from '../../core/export/exportJob';
import { collectLayerPropertyKeys, geospatialService, getFeatureKey } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { ExportFormat, ExportScope, GeoFeature, IMAGE_FORMATS } from '../../types/gis';
import { captureMap, getMapSize } from '../../services/mapCapture';
import { estimateExportBytes, evenlySpaced } from '../../core/export/sizeEstimate';
import { EXPORT_SCALES, defaultExportScale, exportPixelSize, scaleAllowed, type ExportScale } from '../map/exportScale';
import { msg, type MessageKey } from '../../i18n';
import { useT } from '../../i18n/react';
import { formatInteger } from '../../i18n/format';

const FORMAT_OPTIONS: Array<{
  id: ExportFormat;
  label: string;
  /** Translated label (when the name is not a proper format name). */
  labelKey?: MessageKey;
  ext: string;
  desc: MessageKey;
  icon: React.ReactNode;
}> = [
  {
    id: 'geojson',
    label: 'GeoJSON',
    ext: '.geojson',
    desc: msg('exportWizard.geojson_estricto_rfc_7946_siempre'),
    icon: <FileCode2 className="w-4 h-4 text-sky-500" />,
  },
  {
    id: 'topojson',
    label: 'TopoJSON',
    ext: '.topojson',
    desc: msg('exportWizard.formato_topologico_compacto_con_arco'),
    icon: <Layers className="w-4 h-4 text-teal-500" />,
  },
  {
    id: 'csv',
    label: 'CSV',
    ext: '.csv',
    desc: msg('exportWizard.tabla_de_atributos_separada_por'),
    icon: <FileSpreadsheet className="w-4 h-4 text-emerald-500" />,
  },
  {
    id: 'svg',
    label: 'SVG',
    labelKey: msg('exportWizard.svg_vectorial'),
    ext: '.svg',
    desc: msg('exportWizard.grafico_vectorial_escalable_listo_pa'),
    icon: <ImageIcon className="w-4 h-4 text-violet-500" />,
  },
  {
    id: 'kml',
    label: 'KML',
    ext: '.kml',
    desc: msg('exportWizard.para_google_earth_y_similares'),
    icon: <Globe className="w-4 h-4 text-rose-500" />,
  },
  {
    id: 'gpx',
    label: 'GPX',
    ext: '.gpx',
    desc: msg('exportWizard.puntos_como_waypoints_y_lineas'),
    icon: <Route className="w-4 h-4 text-lime-500" />,
  },
  {
    id: 'png',
    label: 'PNG',
    labelKey: msg('exportWizard.png_mapa'),
    ext: '.png',
    desc: msg('exportWizard.imagen_de_la_vista_actual'),
    icon: <ImageIcon className="w-4 h-4 text-amber-500" />,
  },
  {
    id: 'jpg',
    label: 'JPG',
    labelKey: msg('exportWizard.jpg_mapa'),
    ext: '.jpg',
    desc: msg('exportWizard.igual_que_png_pero_comprimida'),
    icon: <ImageIcon className="w-4 h-4 text-orange-500" />,
  },
];

export function ExportWizardModal() {
  const { t } = useT();
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const selectedFeatureIds = useStudioStore((s) => s.selectedFeatureIds);
  const filteredFeatureIds = useStudioStore((s) => s.filteredFeatureIds);
  const projectName = useStudioStore((s) => s.projectName);
  const setActiveModal = useStudioStore((s) => s.setActiveModal);
  const addOperationLog = useStudioStore((s) => s.addOperationLog);
  const addToast = useStudioStore((s) => s.addToast);
  const startJob = useStudioStore((s) => s.startJob);
  const setJobProgress = useStudioStore((s) => s.setJobProgress);
  const finishJob = useStudioStore((s) => s.finishJob);
  const triggerFitBounds = useStudioStore((s) => s.triggerFitBounds);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const allProps = useMemo(() => collectLayerPropertyKeys(activeLayer), [activeLayer]);

  const [format, setFormat] = useState<ExportFormat>('geojson');
  const isImage = IMAGE_FORMATS.includes(format);
  const [imgQuality, setImgQuality] = useState(0.92);
  // Map size on screen: read once when the wizard opens (it cannot change while the dialog is open)
  const mapSize = useMemo(() => getMapSize() ?? { width: 1200, height: 800 }, []);
  const [imgScale, setImgScale] = useState<ExportScale>(() =>
    defaultExportScale(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, mapSize),
  );
  const [decorations, setDecorations] = useState(true);
  const [fitLayer, setFitLayer] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [scope, setScope] = useState<ExportScope>('active');
  // Source CRS of the exported coordinates. When exporting every layer, each one is first
  // converted to WGS84 so layers with different CRS can be merged consistently.
  const sourceCrs = scope === 'all' ? 'EPSG:4326' : normalizeCrs(activeLayer?.crs ?? 'EPSG:4326');
  const [crs, setCrs] = useState(() => {
    const initial = normalizeCrs(activeLayer?.crs ?? 'EPSG:4326');
    return (SUPPORTED_EXPORT_CRS as readonly string[]).includes(initial) ? initial : 'EPSG:4326';
  });
  // GeoJSON (RFC 7946), KML and GPX are always WGS84; CSV (WKT) and SVG keep the source CRS: the
  // selector is disabled for all of them and only TopoJSON lets the user choose
  const effectiveCrs = exportCrsFor(format, sourceCrs, crs);
  const crsLocked = format === 'csv' || format === 'svg' || isWgs84OnlyFormat(format);
  // null = automatic: 6 decimals for degrees (~0.1 m), 2 for metres (1 cm)
  const [precision, setPrecision] = useState<number | null>(null);
  const effectivePrecision = precision ?? (isGeographicCrs(effectiveCrs) ? 6 : 2);
  const [selectedProps, setSelectedProps] = useState<string[]>(allProps);
  const [fileName, setFileName] = useState((activeLayer?.name || projectName || 'exportacion').replace(/\s+/g, '_'));
  const [minify, setMinify] = useState(false);

  /**
   * The features to export, WITHOUT building them yet: `count` is cheap, `sample(k)` reprojects only
   * k features, and `all()` (called when the user presses Download) does the full work. Before,
   * every change of an option reprojected and serialised the whole layer just to show a size.
   */
  const source = useMemo(() => {
    if (scope === 'all') {
      const lists = layers.map((l) => ({ crs: l.crs, features: l.features }));
      const count = lists.reduce((n, l) => n + l.features.length, 0);
      const toWgs = (f: GeoFeature, crs: string): GeoFeature =>
        normalizeCrs(crs) === 'EPSG:4326'
          ? f
          : { ...f, geometry: reprojectGeometry(f.geometry, crs, 'EPSG:4326') as GeoFeature['geometry'] };
      const at = (i: number): GeoFeature => {
        let rest = i;
        for (const l of lists) {
          if (rest < l.features.length) return toWgs(l.features[rest], l.crs);
          rest -= l.features.length;
        }
        throw new Error('index out of range');
      };
      return {
        count,
        sample: (k: number) =>
          evenlySpaced(
            Array.from({ length: count }, (_, i) => i),
            k,
          ).map(at),
        // layers are handed over as they are; each one is reprojected to WGS84 inside the export job
        groups: (): ExportGroup[] => lists.map((l) => ({ crs: l.crs, features: l.features })),
        sources: layers.map((l) => ({ name: l.name, crs: l.crs })),
      };
    }
    let list: GeoFeature[] = [];
    if (activeLayer) {
      if (scope === 'selected') {
        const sel = new Set(selectedFeatureIds);
        list = activeLayer.features.filter((f, i) => sel.has(getFeatureKey(f, i)));
      } else if (scope === 'filtered' && filteredFeatureIds) {
        const flt = new Set(filteredFeatureIds);
        list = activeLayer.features.filter((f, i) => flt.has(getFeatureKey(f, i)));
      } else {
        list = activeLayer.features;
      }
    }
    return {
      count: list.length,
      sample: (k: number) => evenlySpaced(list, k),
      groups: (): ExportGroup[] => [{ crs: activeLayer?.crs ?? 'EPSG:4326', features: list }],
      sources: activeLayer ? [{ name: activeLayer.name, crs: activeLayer.crs }] : [],
    };
  }, [scope, layers, activeLayer, selectedFeatureIds, filteredFeatureIds]);

  const exportCount = source.count;
  const crsNotice = isImage ? null : crsExportNotice(format, source.sources);

  const generate = (features: GeoFeature[], name: string) =>
    fileService.generateExportContent(features, {
      format,
      scope,
      crs: effectiveCrs,
      sourceCrs,
      precision: effectivePrecision,
      selectedProperties: selectedProps,
      fileName: name,
      minify,
    });

  // Size shown in the dialog: exact for small layers, extrapolated from a sample for big ones.
  // The file name is not a dependency (it weighs a few bytes): typing it recomputes nothing.
  const estimate = useMemo(() => {
    if (isImage) return null;
    return estimateExportBytes(source.count, source.sample, (fs) => generate(fs, 'x').content);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isImage, source, format, effectiveCrs, sourceCrs, effectivePrecision, selectedProps, minify, scope]);

  const handleExportImage = async () => {
    const cleanName = (fileName.trim() || 'geojson_studio_mapa').replace(/\.[^.]+$/, '');
    setExporting(true);
    try {
      if (fitLayer && activeLayer) triggerFitBounds('active');
      const blob = await captureMap({
        format: format as 'png' | 'jpg',
        quality: imgQuality,
        decorations,
        scale: imgScale,
      });
      fileService.triggerDownloadBlob(blob, `${cleanName}.${format}`);
      addOperationLog({
        category: 'export',
        title: t('exportWizard.exportacion_mapa', { format: format.toUpperCase() }),
        detail: t('exportWizard.vista_del_mapa_exportada_como', {
          cleanName,
          format,
          imgScale,
          width: exportPixelSize(mapSize, imgScale).width,
          height: exportPixelSize(mapSize, imgScale).height,
          formatBytes: geospatialService.formatBytes(blob.size),
        }),
        status: 'success',
      });
      addToast({
        type: 'success',
        title: t('exportWizard.imagen_exportada'),
        message: `${cleanName}.${format} (${geospatialService.formatBytes(blob.size)})`,
      });
      setActiveModal(null);
    } catch (err) {
      addToast({
        type: 'error',
        title: t('exportWizard.no_se_pudo_exportar_la'),
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setExporting(false);
    }
  };

  const handleExport = async () => {
    const cleanName = (fileName.trim() || 'geojson_studio_export').replace(/\.[^.]+$/, '');
    // Big exports run in the worker as a job (progress + cancel); small ones are instant and need no job
    const heavy = exportCount >= EXPORT_WORKER_MIN_FEATURES;
    if (
      heavy &&
      !startJob('export', t('exportWizard.exportar_n_registros', { format: format.toUpperCase(), count: formatInteger(exportCount) }))
    ) {
      addToast({ type: 'warning', title: t('exportWizard.hay_otro_trabajo_en_curso'), message: t('exportWizard.espera_a_que_termine_o') });
      return;
    }
    setExporting(true);
    setProgress(heavy ? 0 : null);
    try {
      const result = await exportFileAsync(
        source.groups(),
        {
          format,
          scope,
          crs: effectiveCrs,
          sourceCrs,
          precision: effectivePrecision,
          selectedProperties: selectedProps,
          fileName,
          minify,
        },
        heavy
          ? (p) => {
              setProgress(p);
              setJobProgress(p);
            }
          : undefined,
      );
      fileService.triggerDownloadBlob(result.blob, `${cleanName}.${result.ext}`);
      const size = geospatialService.formatBytes(result.blob.size);
      const warn = result.warnings.length > 0;
      addOperationLog({
        category: 'export',
        title: t('exportWizard.exportacion', { format: format.toUpperCase() }),
        detail: t('exportWizard.registro_s_exportados_como', {
          featureCount: result.featureCount,
          cleanName,
          ext: result.ext,
          size,
          value: warn ? ` · ${result.warnings.join(' ')}` : '',
        }),
        status: warn ? 'warning' : 'success',
        affectedRecords: result.featureCount,
      });
      addToast({
        type: warn ? 'warning' : 'success',
        title: t('exportWizard.archivo_exportado'),
        message: `${cleanName}.${result.ext} (${size})${warn ? ` · ${result.warnings[0]}` : ''}`,
      });
      setActiveModal(null);
    } catch (err) {
      if (isCancelled(err)) {
        addToast({ type: 'info', title: t('exportWizard.exportacion_cancelada'), message: t('exportWizard.no_se_ha_descargado_ningun') });
      } else {
        addToast({
          type: 'error',
          title: t('exportWizard.no_se_pudo_exportar'),
          message: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      if (heavy) finishJob();
      setExporting(false);
      setProgress(null);
    }
  };

  // While a file is being built the modal covers the footer's "Cancelar trabajo": cancel from here
  const cancellable = exporting && progress !== null; // a worker job is running
  const handleClose = () => (cancellable ? cancelAllWorkerJobs() : exporting ? undefined : setActiveModal(null));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#171a21] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">{t('common.asistente_de_exportacion')}</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('exportWizard.configura_formato_alcance_espacial_p')}</p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t('common.cerrar')}
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {/* Format Selection */}
          <div className="space-y-2">
            <label className="block font-semibold text-zinc-700 dark:text-zinc-200">{t('exportWizard.1_formato_de_salida')}</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {FORMAT_OPTIONS.map((opt) => {
                const active = format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id)}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      active
                        ? 'border-sky-500 bg-sky-500/10 text-zinc-900 dark:text-white'
                        : 'border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <div className="mb-1.5">{opt.icon}</div>
                    <div className="font-semibold">{opt.labelKey ? t(opt.labelKey) : opt.label}</div>
                    <div className="text-[10px] font-mono text-zinc-400">{opt.ext}</div>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{t(FORMAT_OPTIONS.find((f) => f.id === format)!.desc)}</p>
          </div>

          {isImage && (
            <div className="space-y-3">
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-200 mb-1">{t('exportWizard.2_imagen_del_mapa')}</label>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{t('exportWizard.se_exporta_exactamente_lo_que')}</p>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                  {t('exportWizard.nombre_del_archivo')}
                </label>
                <input
                  type="text"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] font-mono text-xs outline-none focus:border-sky-500"
                />
              </div>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={decorations}
                  onChange={(e) => setDecorations(e.target.checked)}
                  className="accent-sky-500 mt-0.5"
                />
                <span className="text-zinc-600 dark:text-zinc-300">
                  {t('exportWizard.incluir_escala_grafica_y_atribucion')}
                  <span className="block text-[10px] text-zinc-400">{t('exportWizard.la_atribucion_es_obligatoria_por')}</span>
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fitLayer}
                  disabled={!activeLayer}
                  onChange={(e) => setFitLayer(e.target.checked)}
                  className="accent-sky-500"
                />
                <span className="text-zinc-600 dark:text-zinc-300">{t('exportWizard.encuadrar_a_la_capa_activa')}</span>
              </label>
              <div>
                <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                  <span>{t('exportWizard.resolucion')}</span>
                  <span className="font-mono tabular-nums">
                    {exportPixelSize(mapSize, imgScale).width} × {exportPixelSize(mapSize, imgScale).height} px
                  </span>
                </div>
                <div className="flex gap-1.5" role="radiogroup" aria-label={t('exportWizard.resolucion_de_la_imagen')}>
                  {EXPORT_SCALES.map((sc) => {
                    const ok = scaleAllowed(mapSize, sc);
                    return (
                      <button
                        key={sc}
                        type="button"
                        role="radio"
                        aria-checked={imgScale === sc}
                        disabled={!ok}
                        title={ok ? undefined : t('exportWizard.superaria_el_limite_de_memoria')}
                        onClick={() => setImgScale(sc)}
                        className={`flex-1 py-1.5 rounded-md border text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          imgScale === sc
                            ? 'border-sky-500/60 bg-sky-500/10 text-sky-600 dark:text-sky-300'
                            : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.05]'
                        }`}
                      >
                        {sc}×
                      </button>
                    );
                  })}
                </div>
                <span className="block mt-1 text-[10px] text-zinc-400">{t('exportWizard.se_vuelve_a_dibujar_a')}</span>
              </div>
              {format === 'jpg' && (
                <div>
                  <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                    <span>{t('exportWizard.calidad_jpg')}</span>
                    <span className="font-mono tabular-nums">{Math.round(imgQuality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.01}
                    value={imgQuality}
                    onChange={(e) => setImgQuality(Number(e.target.value))}
                    className="w-full gis-slider bg-zinc-300 dark:bg-zinc-700"
                  />
                </div>
              )}
            </div>
          )}

          {!isImage && (
            <>
              {/* Scope & File Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-200">{t('exportWizard.2_alcance_de_registros')}</label>
                  <div className="space-y-1.5">
                    {(
                      [
                        {
                          id: 'all',
                          label: t('exportWizard.todas_las_capas_reg', { reduce: layers.reduce((s, l) => s + l.features.length, 0) }),
                          disabled: false,
                        },
                        {
                          id: 'active',
                          label: t('exportWizard.capa_activa_n_reg', {
                            name: activeLayer?.name ?? '-',
                            count: formatInteger(activeLayer?.features.length ?? 0),
                          }),
                          disabled: !activeLayer,
                        },
                        {
                          id: 'selected',
                          label: t('exportWizard.registros_seleccionados_n_reg', { count: formatInteger(selectedFeatureIds.length) }),
                          disabled: selectedFeatureIds.length === 0,
                        },
                        {
                          id: 'filtered',
                          label: t('exportWizard.resultado_de_filtros_reg', { value: filteredFeatureIds?.length ?? 0 }),
                          disabled: !filteredFeatureIds,
                        },
                      ] as Array<{ id: ExportScope; label: string; disabled: boolean }>
                    ).map((s) => (
                      <label
                        key={s.id}
                        className={`flex items-center gap-2 p-2 rounded-md border cursor-pointer ${
                          scope === s.id ? 'border-sky-500/45 bg-sky-500/10' : 'border-zinc-200 dark:border-white/[0.08]'
                        } ${s.disabled ? 'opacity-40 pointer-events-none' : ''}`}
                      >
                        <input
                          type="radio"
                          checked={scope === s.id}
                          disabled={s.disabled}
                          onChange={() => setScope(s.id)}
                          className="accent-sky-500"
                        />
                        <span className="truncate">{s.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-200 mb-1">
                      {t('exportWizard.3_nombre_del_archivo')}
                    </label>
                    <input
                      type="text"
                      value={fileName}
                      onChange={(e) => setFileName(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] font-mono text-xs outline-none focus:border-sky-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                        {t('exportWizard.proyeccion_crs')}
                      </label>
                      <select
                        value={effectiveCrs}
                        onChange={(e) => setCrs(e.target.value)}
                        disabled={crsLocked}
                        className="w-full px-2 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] text-xs outline-none disabled:opacity-40"
                      >
                        {CRS_REGISTRY.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} ({crsLabel(c.code)})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                        {t('exportWizard.precision_decimal')}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={effectivePrecision}
                        onChange={(e) => setPrecision(Math.max(1, Math.min(10, Number(e.target.value))))}
                        className="w-full px-2 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] font-mono tabular-nums text-xs outline-none"
                      />
                    </div>
                  </div>

                  {(format === 'geojson' || format === 'topojson') && (
                    <label className="flex items-center gap-2 cursor-pointer pt-1">
                      <input type="checkbox" checked={minify} onChange={(e) => setMinify(e.target.checked)} className="accent-sky-500" />
                      <span className="text-zinc-600 dark:text-zinc-300">{t('exportWizard.minificar_json_reducir_tamano_de')}</span>
                    </label>
                  )}
                </div>
              </div>

              {/* Properties Selector */}
              {allProps.length > 0 && format !== 'svg' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-zinc-700 dark:text-zinc-200">
                      {t('exportWizard.propiedades_incluidas', { selected: selectedProps.length, total: allProps.length })}
                    </label>
                    <div className="flex gap-2 text-[11px]">
                      <button type="button" onClick={() => setSelectedProps(allProps)} className="text-sky-500 hover:underline">
                        {t('exportWizard.todas')}
                      </button>
                      <button type="button" onClick={() => setSelectedProps([])} className="text-zinc-400 hover:underline">
                        {t('common.ninguna')}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 p-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#111317] max-h-28 overflow-y-auto">
                    {allProps.map((prop) => {
                      const checked = selectedProps.includes(prop);
                      return (
                        <label
                          key={prop}
                          className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                            checked
                              ? 'border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-300'
                              : 'border-zinc-200 dark:border-white/10 text-zinc-500'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => setSelectedProps((prev) => (checked ? prev.filter((p) => p !== prop) : [...prev, prop]))}
                            className="accent-sky-500"
                          />
                          <span>{prop}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {crsNotice && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-700 dark:text-amber-300"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{crsNotice}</span>
                </div>
              )}

              {/* Output Summary */}
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#12151b] border border-zinc-200 dark:border-white/[0.08] text-[11px] font-mono tabular-nums">
                <span>
                  {t('exportWizard.registros_dos_puntos')} <strong className="text-sky-500">{exportCount}</strong>
                </span>
                <span>
                  {estimate?.exact ? t('exportWizard.tamano') : t('exportWizard.tamano_estimado')}{' '}
                  <strong className="text-teal-500" title={estimate?.exact ? undefined : t('exportWizard.calculado_a_partir_de_una')}>
                    {estimate?.exact ? '' : '≈ '}
                    {geospatialService.formatBytes(estimate?.bytes ?? 0)}
                  </strong>
                </span>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-200 dark:border-white/[0.08] flex items-center justify-end gap-2 bg-zinc-50 dark:bg-[#13161c]">
          <button
            type="button"
            onClick={handleClose}
            className="px-3.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
          >
            {cancellable ? t('exportWizard.cancelar_exportacion') : t('common.cancelar')}
          </button>
          <button
            type="button"
            disabled={exporting || (!isImage && exportCount === 0)}
            onClick={isImage ? () => void handleExportImage() : () => void handleExport()}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white text-xs font-medium disabled:opacity-40 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {exporting
                ? progress !== null
                  ? t('exportWizard.generando_pct', { pct: progress })
                  : t('exportWizard.generando')
                : t('exportWizard.descargar', { format: format.toUpperCase() })}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
