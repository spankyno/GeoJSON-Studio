import { useMemo, useState } from 'react';
import { Download, FileCode2, FileSpreadsheet, Image as ImageIcon, Layers, X } from 'lucide-react';
import { CRS_REGISTRY, isGeographicCrs, normalizeCrs, reprojectGeometry, SUPPORTED_EXPORT_CRS } from '../../core/projections/crs';
import { fileService } from '../../services/fileService';
import {
  collectLayerPropertyKeys,
  geospatialService,
  getFeatureKey,
} from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { ExportFormat, ExportScope, GeoFeature, IMAGE_FORMATS } from '../../types/gis';
import { captureMap } from '../../services/mapCapture';

const FORMAT_OPTIONS: Array<{
  id: ExportFormat;
  label: string;
  ext: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'geojson',
    label: 'GeoJSON',
    ext: '.geojson',
    desc: 'Estándar RFC 7946 nativo con geometrías y propiedades.',
    icon: <FileCode2 className="w-4 h-4 text-sky-500" />,
  },
  {
    id: 'topojson',
    label: 'TopoJSON',
    ext: '.topojson',
    desc: 'Formato topológico compacto con arcos compartidos.',
    icon: <Layers className="w-4 h-4 text-teal-500" />,
  },
  {
    id: 'csv',
    label: 'CSV',
    ext: '.csv',
    desc: 'Tabla de atributos separada por comas.',
    icon: <FileSpreadsheet className="w-4 h-4 text-emerald-500" />,
  },
  {
    id: 'svg',
    label: 'SVG Vectorial',
    ext: '.svg',
    desc: 'Gráfico vectorial escalable listo para edición.',
    icon: <ImageIcon className="w-4 h-4 text-violet-500" />,
  },
  {
    id: 'png',
    label: 'PNG + mapa',
    ext: '.png',
    desc: 'Imagen de la vista actual del mapa, con el mapa base y las capas visibles.',
    icon: <ImageIcon className="w-4 h-4 text-amber-500" />,
  },
  {
    id: 'jpg',
    label: 'JPG + mapa',
    ext: '.jpg',
    desc: 'Igual que PNG pero comprimida (más ligera, sin transparencia).',
    icon: <ImageIcon className="w-4 h-4 text-orange-500" />,
  },
];

export function ExportWizardModal() {
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const selectedFeatureIds = useStudioStore((s) => s.selectedFeatureIds);
  const filteredFeatureIds = useStudioStore((s) => s.filteredFeatureIds);
  const projectName = useStudioStore((s) => s.projectName);
  const setActiveModal = useStudioStore((s) => s.setActiveModal);
  const addOperationLog = useStudioStore((s) => s.addOperationLog);
  const addToast = useStudioStore((s) => s.addToast);
  const triggerFitBounds = useStudioStore((s) => s.triggerFitBounds);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const allProps = useMemo(() => collectLayerPropertyKeys(activeLayer), [activeLayer]);

  const [format, setFormat] = useState<ExportFormat>('geojson');
  const isImage = IMAGE_FORMATS.includes(format);
  const [imgQuality, setImgQuality] = useState(0.92);
  const [decorations, setDecorations] = useState(true);
  const [fitLayer, setFitLayer] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [scope, setScope] = useState<ExportScope>('active');
  // Source CRS of the exported coordinates. When exporting every layer, each one is first
  // converted to WGS84 so layers with different CRS can be merged consistently.
  const sourceCrs = scope === 'all' ? 'EPSG:4326' : normalizeCrs(activeLayer?.crs ?? 'EPSG:4326');
  const [crs, setCrs] = useState(() => {
    const initial = normalizeCrs(activeLayer?.crs ?? 'EPSG:4326');
    return (SUPPORTED_EXPORT_CRS as readonly string[]).includes(initial) ? initial : 'EPSG:4326';
  });
  // CSV (WKT) and SVG are always written in the source CRS: the selector is disabled for them
  const effectiveCrs = format === 'csv' || format === 'svg' ? sourceCrs : crs;
  // null = automatic: 6 decimals for degrees (~0.1 m), 2 for metres (1 cm)
  const [precision, setPrecision] = useState<number | null>(null);
  const effectivePrecision = precision ?? (isGeographicCrs(effectiveCrs) ? 6 : 2);
  const [selectedProps, setSelectedProps] = useState<string[]>(allProps);
  const [fileName, setFileName] = useState(
    (activeLayer?.name || projectName || 'exportacion').replace(/\s+/g, '_')
  );
  const [minify, setMinify] = useState(false);

  const exportFeatures: GeoFeature[] = useMemo(() => {
    if (scope === 'all') {
      return layers.flatMap((l) =>
        normalizeCrs(l.crs) === 'EPSG:4326'
          ? l.features
          : l.features.map((f) => ({
              ...f,
              geometry: reprojectGeometry(f.geometry, l.crs, 'EPSG:4326') as GeoFeature['geometry'],
            }))
      );
    }
    if (!activeLayer) return [];
    if (scope === 'selected') {
      const sel = new Set(selectedFeatureIds);
      return activeLayer.features.filter((f, i) => sel.has(getFeatureKey(f, i)));
    }
    if (scope === 'filtered' && filteredFeatureIds) {
      const flt = new Set(filteredFeatureIds);
      return activeLayer.features.filter((f, i) => flt.has(getFeatureKey(f, i)));
    }
    return activeLayer.features;
  }, [scope, layers, activeLayer, selectedFeatureIds, filteredFeatureIds]);

  const previewResult = useMemo(() => {
    // Images are rendered from the map canvas when the user clicks Download
    if (isImage) return { content: '', mimeType: '', ext: format };
    return fileService.generateExportContent(exportFeatures, {
      format,
      scope,
      crs: effectiveCrs,
      sourceCrs,
      precision: effectivePrecision,
      selectedProperties: selectedProps,
      fileName,
      minify,
    });
  }, [isImage, exportFeatures, format, scope, effectiveCrs, sourceCrs, effectivePrecision, selectedProps, fileName, minify]);

  const estimatedBytes = new Blob([previewResult.content]).size;

  const handleExportImage = async () => {
    const cleanName = (fileName.trim() || 'geojson_studio_mapa').replace(/\.[^.]+$/, '');
    setExporting(true);
    try {
      if (fitLayer && activeLayer) triggerFitBounds('active');
      const blob = await captureMap({
        format: format as 'png' | 'jpg',
        quality: imgQuality,
        decorations,
      });
      fileService.triggerDownloadBlob(blob, `${cleanName}.${format}`);
      addOperationLog({
        category: 'export',
        title: `Exportación ${format.toUpperCase()} (mapa)`,
        detail: `Vista del mapa exportada como ${cleanName}.${format} (${geospatialService.formatBytes(blob.size)})`,
        status: 'success',
      });
      addToast({
        type: 'success',
        title: 'Imagen exportada',
        message: `${cleanName}.${format} (${geospatialService.formatBytes(blob.size)})`,
      });
      setActiveModal(null);
    } catch (err) {
      addToast({
        type: 'error',
        title: 'No se pudo exportar la imagen',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setExporting(false);
    }
  };

  const handleExport = () => {
    const cleanName = (fileName.trim() || 'geojson_studio_export').replace(/\.[^.]+$/, '');
    fileService.triggerDownload(
      previewResult.content,
      `${cleanName}.${previewResult.ext}`,
      previewResult.mimeType
    );
    addOperationLog({
      category: 'export',
      title: `Exportación ${format.toUpperCase()}`,
      detail: `${exportFeatures.length} registro(s) exportados como ${cleanName}.${previewResult.ext}`,
      status: 'success',
      affectedRecords: exportFeatures.length,
    });
    addToast({
      type: 'success',
      title: 'Archivo exportado',
      message: `${cleanName}.${previewResult.ext} (${geospatialService.formatBytes(estimatedBytes)})`,
    });
    setActiveModal(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#171a21] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
              Asistente de exportación
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Configura formato, alcance espacial, proyección y atributos de salida.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {/* Format Selection */}
          <div className="space-y-2">
            <label className="block font-semibold text-zinc-700 dark:text-zinc-200">
              1. Formato de salida
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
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
                    <div className="font-semibold">{opt.label}</div>
                    <div className="text-[10px] font-mono text-zinc-400">{opt.ext}</div>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {FORMAT_OPTIONS.find((f) => f.id === format)?.desc}
            </p>
          </div>

          {isImage && (
            <div className="space-y-3">
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-200 mb-1">
                  2. Imagen del mapa
                </label>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Se exporta exactamente lo que ves ahora en el mapa: encuadre, zoom, mapa base y capas
                  visibles. Ajusta la vista antes de exportar, o marca la opción de encuadrar.
                </p>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                  Nombre del archivo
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
                  Incluir escala gráfica y atribución del mapa base
                  <span className="block text-[10px] text-zinc-400">
                    La atribución es obligatoria por licencia (OpenStreetMap, Geoapify, OpenMapTiles).
                  </span>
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
                <span className="text-zinc-600 dark:text-zinc-300">Encuadrar a la capa activa antes de exportar</span>
              </label>
              {format === 'jpg' && (
                <div>
                  <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                    <span>Calidad JPG</span>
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

          {!isImage && (<>
          {/* Scope & File Name */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="block font-semibold text-zinc-700 dark:text-zinc-200">
                2. Alcance de registros
              </label>
              <div className="space-y-1.5">
                {(
                  [
                    { id: 'all', label: `Todas las capas (${layers.reduce((s, l) => s + l.features.length, 0)} reg.)`, disabled: false },
                    { id: 'active', label: `Capa activa: ${activeLayer?.name ?? '-'} (${activeLayer?.features.length ?? 0} reg.)`, disabled: !activeLayer },
                    { id: 'selected', label: `Registros seleccionados (${selectedFeatureIds.length} reg.)`, disabled: selectedFeatureIds.length === 0 },
                    { id: 'filtered', label: `Resultado de filtros (${filteredFeatureIds?.length ?? 0} reg.)`, disabled: !filteredFeatureIds },
                  ] as Array<{ id: ExportScope; label: string; disabled: boolean }>
                ).map((s) => (
                  <label
                    key={s.id}
                    className={`flex items-center gap-2 p-2 rounded-md border cursor-pointer ${
                      scope === s.id
                        ? 'border-sky-500/45 bg-sky-500/10'
                        : 'border-zinc-200 dark:border-white/[0.08]'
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
                  3. Nombre del archivo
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
                    Proyección CRS
                  </label>
                  <select
                    value={effectiveCrs}
                    onChange={(e) => setCrs(e.target.value)}
                    disabled={format === 'csv' || format === 'svg'}
                    className="w-full px-2 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#111317] text-xs outline-none disabled:opacity-40"
                  >
                    {CRS_REGISTRY.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.label})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                    Precisión decimal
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
                  <input
                    type="checkbox"
                    checked={minify}
                    onChange={(e) => setMinify(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span className="text-zinc-600 dark:text-zinc-300">
                    Minificar JSON (reducir tamaño de archivo)
                  </span>
                </label>
              )}
            </div>
          </div>

          {/* Properties Selector */}
          {allProps.length > 0 && format !== 'svg' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-zinc-700 dark:text-zinc-200">
                  4. Propiedades incluidas ({selectedProps.length}/{allProps.length})
                </label>
                <div className="flex gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSelectedProps(allProps)}
                    className="text-sky-500 hover:underline"
                  >
                    Todas
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedProps([])}
                    className="text-zinc-400 hover:underline"
                  >
                    Ninguna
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
                        onChange={() =>
                          setSelectedProps((prev) =>
                            checked ? prev.filter((p) => p !== prop) : [...prev, prop]
                          )
                        }
                        className="accent-sky-500"
                      />
                      <span>{prop}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Output Summary */}
          <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#12151b] border border-zinc-200 dark:border-white/[0.08] text-[11px] font-mono tabular-nums">
            <span>
              Registros: <strong className="text-sky-500">{exportFeatures.length}</strong>
            </span>
            <span>
              Tamaño estimado:{' '}
              <strong className="text-teal-500">
                {geospatialService.formatBytes(estimatedBytes)}
              </strong>
            </span>
          </div>
          </>)}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-200 dark:border-white/[0.08] flex items-center justify-end gap-2 bg-zinc-50 dark:bg-[#13161c]">
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="px-3.5 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isImage ? exporting : exportFeatures.length === 0}
            onClick={isImage ? () => void handleExportImage() : handleExport}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white text-xs font-medium disabled:opacity-40 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'Generando…' : `Descargar ${format.toUpperCase()}`}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
