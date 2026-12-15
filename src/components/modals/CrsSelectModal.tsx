import { useEffect, useMemo, useState } from 'react';
import { Compass, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { geospatialService } from '../../services/geospatialService';
import { crsLabel, toWgs84, utmCandidates } from '../../core/projections/crs';
import { useT } from '../../i18n/react';
import { Trans } from '../../i18n/Trans';

/**
 * Asks which UTM zone a layer is in. Shown after importing a file that declares no CRS but whose
 * coordinates look like UTM: the zone cannot be deduced from the numbers, so for each candidate we
 * show where the centre of the layer would land (lon, lat), which makes the right one obvious.
 */
export function CrsSelectModal() {
  const { t, locale } = useT();
  const queue = useStudioStore((s) => s.crsPromptQueue);
  const layers = useStudioStore((s) => s.layers);
  const resolveCrsPrompt = useStudioStore((s) => s.resolveCrsPrompt);

  const layer = layers.find((l) => l.id === queue[0]);
  const [choice, setChoice] = useState(layer?.crs ?? '');
  useEffect(() => setChoice(layer?.crs ?? ''), [layer?.id, layer?.crs]);

  const options = useMemo(() => {
    if (!layer) return [];
    const bbox = geospatialService.computeBoundingBox(layer.features);
    const centre: [number, number] | null = bbox ? [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2] : null;
    return utmCandidates().map((c) => {
      let where = '—';
      if (centre) {
        try {
          const [lon, lat] = toWgs84(centre, c.code);
          if (Number.isFinite(lon) && Number.isFinite(lat)) {
            where = `${lat.toFixed(4)}° ${lat >= 0 ? t('crsSelect.punto_cardinal_n') : t('crsSelect.punto_cardinal_s')}, ${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? t('crsSelect.punto_cardinal_e') : t('crsSelect.punto_cardinal_o')}`;
          }
        } catch {
          /* leave the dash */
        }
      }
      return { code: c.code, label: crsLabel(c.code), where };
    });
    // `locale` is deliberate: it re-runs the memo so the cardinal-point labels follow the language (`t` itself is stable)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer, locale]);

  if (!layer) return null;
  const keep = () => resolveCrsPrompt(layer.id, null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crs-select-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#171a21] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-sky-500" />
            <h2 id="crs-select-title" className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
              {t('crsSelect.en_que_huso_utm_esta', { name: layer.name })}
            </h2>
          </div>
          <button
            type="button"
            onClick={keep}
            aria-label={t('crsSelect.cerrar_y_mantener_la_suposicion')}
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300 max-h-[65vh] overflow-y-auto">
          <p>
            <Trans k="crsSelect.explicacion" tags={{ b: (c) => <strong>{c}</strong> }} />
          </p>
          <div role="radiogroup" aria-label={t('crsSelect.huso_utm')} className="space-y-1.5">
            {options.map((o) => (
              <label
                key={o.code}
                className={`flex items-center justify-between gap-3 px-3 py-2 rounded-md border cursor-pointer transition-colors ${
                  choice === o.code
                    ? 'border-sky-500/60 bg-sky-500/10'
                    : 'border-zinc-200 dark:border-white/10 hover:bg-zinc-50 dark:hover:bg-white/[0.04]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <input type="radio" name="utm-zone" value={o.code} checked={choice === o.code} onChange={() => setChoice(o.code)} />
                  <span>
                    <span className="font-mono text-zinc-800 dark:text-zinc-100">{o.code}</span>
                    <span className="ml-2 text-zinc-500 dark:text-zinc-400">{o.label}</span>
                  </span>
                </span>
                <span className="font-mono text-[11px] tabular-nums text-zinc-700 dark:text-zinc-300">{o.where}</span>
              </label>
            ))}
          </div>
          {queue.length > 1 && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {t('crsSelect.quedan_capa_s_mas_por', { value: queue.length - 1 })}
            </p>
          )}
        </div>

        <div className="px-5 py-3 border-t border-zinc-200 dark:border-white/[0.08] flex justify-end gap-2 bg-zinc-50 dark:bg-[#13161c]">
          <button
            type="button"
            onClick={keep}
            className="px-4 py-1.5 rounded-md border border-zinc-300 dark:border-white/10 text-zinc-700 dark:text-zinc-200 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
          >
            {t('crsSelect.mantener', { crs: layer.crs })}
          </button>
          <button
            type="button"
            onClick={() => resolveCrsPrompt(layer.id, choice || null)}
            className="px-4 py-1.5 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white text-xs font-medium"
          >
            {t('crsSelect.aplicar_huso')}
          </button>
        </div>
      </div>
    </div>
  );
}
