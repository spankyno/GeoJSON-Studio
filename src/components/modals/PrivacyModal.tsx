import { Shield, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';

export function PrivacyModal() {
  const setActiveModal = useStudioStore((s) => s.setActiveModal);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#171a21] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-teal-500" />
            <h2 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
              Política de Privacidad
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300 max-h-[65vh] overflow-y-auto">
          <p>
            GeoJSON Studio procesa todos los archivos geoespaciales, capas, consultas SQL y
            exportaciones íntegramente en el navegador del usuario (ejecución local en cliente).
          </p>
          <p>
            Los proyectos guardados utilizan únicamente el almacenamiento local del navegador
            (<code>localStorage</code>) bajo control directo del usuario. No se envían datos
            geográficos a servidores externos.
          </p>
          <p>
            Peticiones a terceros: las tipografías se cargan desde Google Fonts y el mapa base
            predeterminado (OpenStreetMap) solicita teselas a tile.openstreetmap.org. Si eliges
            otro mapa base en línea, el navegador las pide a Geoapify (maps.geoapify.com) o a
            OpenFreeMap (openfreemap.org). Esos servicios ven tu IP y la zona del mapa que
            visualizas, nunca tus archivos ni tus atributos. Los mapas base «Vector», «Cartográfico»
            y «Retícula» se dibujan en local, sin peticiones.
          </p>
          <div className="p-3 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#12151b] text-[11px] text-zinc-500 dark:text-zinc-400">
            Espacio reservado para vincular el documento legal completo en formato Markdown.
          </div>
        </div>

        <div className="px-5 py-3 border-t border-zinc-200 dark:border-white/[0.08] flex justify-end bg-zinc-50 dark:bg-[#13161c]">
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="px-4 py-1.5 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white text-xs font-medium"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}
