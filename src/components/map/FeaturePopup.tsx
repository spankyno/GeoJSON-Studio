import { memo } from 'react';
import { Layers, X } from 'lucide-react';
import { geospatialService } from '../../services/geospatialService';
import type { GeoFeature } from '../../types/gis';
import { useT } from '../../i18n/react';

interface Props {
  feature: GeoFeature;
  featureKey: string;
  onClose: () => void;
}

export const FeaturePopup = memo(function FeaturePopup({ feature, featureKey, onClose }: Props) {
  const { t } = useT();
  return (
    <div className="absolute bottom-11 left-3 w-72 max-h-64 flex flex-col rounded-lg border border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-[#171a21]/95 backdrop-blur-sm shadow-xl z-10 overflow-hidden">
      <div className="px-3 py-2 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between">
        <div className="flex items-center gap-1.5 min-w-0">
          <Layers className="w-3.5 h-3.5 text-sky-500 shrink-0" />
          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
            {String(feature.properties?.name ?? feature.properties?.corridor ?? t('featurePopup.elemento', { featureKey }))}
          </span>
        </div>
        <button type="button" onClick={onClose} className="p-0.5 text-zinc-400 hover:text-zinc-800 dark:hover:text-white">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="p-2.5 overflow-y-auto text-[11px] space-y-1">
        <div className="flex justify-between text-zinc-500 dark:text-zinc-400 pb-1 border-b border-zinc-100 dark:border-white/[0.05]">
          <span>{t('common.geometria')}</span>
          <span className="font-mono text-sky-500">
            {feature.geometry?.type ?? 'Null'} · {geospatialService.countVertices(feature.geometry)}{' '}{t('featurePopup.vert')}
          </span>
        </div>
        {Object.entries(feature.properties ?? {}).map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-2 py-0.5">
            <span className="text-zinc-500 dark:text-zinc-400 truncate">{k}</span>
            <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200 truncate max-w-[140px]">
              {v === null || v === undefined ? <em className="text-zinc-400">null</em> : String(v)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
});
