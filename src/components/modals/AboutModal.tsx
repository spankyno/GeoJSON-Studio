import { useState } from 'react';
import {
  Calculator,
  Code2,
  Compass,
  Database,
  ExternalLink,
  Layers,
  Map as MapIcon,
  Minimize2,
  Palette,
  Shapes,
  Sparkles,
  TerminalSquare,
  X,
  Zap,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';

const FEATURES = [
  {
    icon: <MapIcon className="w-4 h-4 text-sky-500" />,
    title: 'Visor cartográfico interactivo',
    category: 'Visualización GIS',
    description:
      'Navegación fluida con zoom, desplazamiento, ajuste automático de vista, selección por clic, rectángulo o polígono, escala gráfica y selector de mapas base.',
  },
  {
    icon: <Layers className="w-4 h-4 text-teal-500" />,
    title: 'Explorador multicapa',
    category: 'Gestión espacial',
    description:
      'Control completo de capas cargadas: visibilidad, bloqueo de edición, paleta de colores, opacidad, orden de renderizado y coordenadas CRS.',
  },
  {
    icon: <Minimize2 className="w-4 h-4 text-sky-500" />,
    title: 'Simplificación geométrica',
    category: 'Optimización',
    description:
      'Algoritmos Douglas-Peucker y Visvalingam-Whyatt con preservación de topología, vista previa inmediata en mapa y métricas de reducción de vértices y peso.',
  },
  {
    icon: <Sparkles className="w-4 h-4 text-teal-500" />,
    title: 'Limpieza y reparación',
    category: 'Topología',
    description:
      'Detección de geometrías inválidas, eliminación de fragmentos pequeños (slivers), reparación de polígonos, supresión de duplicados y vértices redundantes.',
  },
  {
    icon: <TerminalSquare className="w-4 h-4 text-sky-500" />,
    title: 'Tabla y consola SQL',
    category: 'Datos y consultas',
    description:
      'Tabla sincronizada con ordenación, búsqueda y edición en línea, junto a un editor SQL con resaltado de sintaxis y autocompletado sobre atributos.',
  },
  {
    icon: <Calculator className="w-4 h-4 text-teal-500" />,
    title: 'Campos y exportación',
    category: 'Transformación',
    description:
      'Calculadora de campos con expresiones JavaScript, truncado o redondeo decimal y asistente de exportación a GeoJSON, TopoJSON, Shapefile, CSV y SVG.',
  },
];

const TECH_STACK = [
  {
    icon: <Code2 className="w-4 h-4 text-sky-500" />,
    name: 'React 19 y TypeScript',
    role: 'Interfaz modular tipada',
    description:
      'Arquitectura desacoplada entre componentes visuales, estado de aplicación y contratos de servicios geoespaciales.',
  },
  {
    icon: <Zap className="w-4 h-4 text-teal-500" />,
    name: 'Vite',
    role: 'Empaquetado y desarrollo',
    description:
      'Compilación ultrarrápida mediante módulos nativos ES y generación optimizada para producción.',
  },
  {
    icon: <Palette className="w-4 h-4 text-sky-500" />,
    name: 'Tailwind CSS v4',
    role: 'Sistema de diseño',
    description:
      'Soporte nativo para tema oscuro grafito y tema claro con superficies diferenciadas, precisión tabular y alto contraste.',
  },
  {
    icon: <Database className="w-4 h-4 text-teal-500" />,
    name: 'Zustand',
    role: 'Estado global e historial',
    description:
      'Gestión reactiva ligera con pila de deshacer/rehacer, registro de cambios y persistencia local del proyecto.',
  },
  {
    icon: <Compass className="w-4 h-4 text-sky-500" />,
    name: 'Canvas 2D y Web Mercator',
    role: 'Motor de renderizado',
    description:
      'Proyección geográfica en tiempo real, dibujado vectorial de alta densidad, teselas online y superposición de vistas previas.',
  },
  {
    icon: <Shapes className="w-4 h-4 text-teal-500" />,
    name: 'Lucide React',
    role: 'Iconografía técnica',
    description:
      'Conjunto uniforme de iconos vectoriales nítidos adaptados a controles GIS de alta densidad de información.',
  },
];

export function AboutModal() {
  const setActiveModal = useStudioStore((s) => s.setActiveModal);
  const [imgError, setImgError] = useState(false);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
    >
      <div className="w-full max-w-4xl rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#171a21] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#007AFF] to-[#14b8a6] flex items-center justify-center shrink-0">
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4 text-white"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
                <line x1="9" y1="3" x2="9" y2="18" />
                <line x1="15" y1="6" x2="15" y2="21" />
              </svg>
            </div>
            <div>
              <h2
                id="about-modal-title"
                className="font-display font-semibold text-base text-zinc-900 dark:text-white"
              >
                Acerca de GeoJSON Studio
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Estación de trabajo web para análisis, edición y optimización geoespacial
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveModal(null)}
            aria-label="Cerrar ventana Acerca de"
            className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-7 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
          {/* Visual Showcase (1200x630 OG Image adapted) + Intro */}
          <section className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
            <div className="md:col-span-7 overflow-hidden rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-[#111317] flex items-center justify-center">
              {!imgError ? (
                <img
                  src="/og-image.jpg"
                  alt="GeoJSON Studio — Vista de entorno cartográfico vectorial"
                  width={1200}
                  height={630}
                  referrerPolicy="no-referrer"
                  onError={() => setImgError(true)}
                  className="w-full h-full aspect-[1200/630] object-cover"
                />
              ) : (
                <div className="w-full aspect-[1200/630] flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#121620] via-[#151c28] to-[#0f1722]">
                  <MapIcon className="w-8 h-8 text-sky-400 mb-2" />
                  <span className="font-display font-semibold text-sm text-white">
                    GeoJSON Studio
                  </span>
                  <span className="text-[11px] text-zinc-400 mt-1">
                    Visualización y procesamiento geoespacial vectorial
                  </span>
                </div>
              )}
            </div>

            <div className="md:col-span-5 flex flex-col justify-between space-y-4">
              <div className="space-y-2.5">
                <h3 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
                  Diseño GIS profesional directamente en el navegador
                </h3>
                <p>
                  GeoJSON Studio ofrece un espacio de trabajo inspirado en aplicaciones GIS de
                  escritorio para inspeccionar geometrías, depurar topologías, filtrar registros con
                  JavaScript o SQL y preparar archivos vectoriales listos para producción.
                </p>
                <p className="text-zinc-500 dark:text-zinc-400">
                  Todo el flujo de trabajo se ejecuta en cliente, preservando la privacidad de tus
                  capas y permitiendo guardar avances localmente con historial completo de cambios.
                </p>
              </div>

              <div className="pt-3 border-t border-zinc-200 dark:border-white/[0.08] flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span>Estándar RFC 7946</span>
                <span aria-hidden="true">·</span>
                <span>Ejecución local</span>
                <span aria-hidden="true">·</span>
                <span>Tema oscuro y claro</span>
              </div>
            </div>
          </section>

          {/* Features Cards Grid */}
          <section className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
                Características principales
              </h3>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Flujo completo de edición, limpieza y exportación
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {FEATURES.map((feat) => (
                <article
                  key={feat.title}
                  className="p-4 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#12151b] hover:border-sky-500/35 transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-8 h-8 rounded-md bg-white dark:bg-[#1b2029] border border-zinc-200/80 dark:border-white/[0.08] flex items-center justify-center shrink-0">
                      {feat.icon}
                    </div>
                    <span className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate">
                      {feat.category}
                    </span>
                  </div>
                  <h4 className="font-display font-semibold text-[13px] text-zinc-900 dark:text-zinc-100">
                    {feat.title}
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {feat.description}
                  </p>
                </article>
              ))}
            </div>
          </section>

          {/* Tech Stack Cards Grid */}
          <section className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
                Stack tecnológico y arquitectura
              </h3>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Arquitectura modular preparada para librerías JS geoespaciales
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {TECH_STACK.map((tech) => (
                <article
                  key={tech.name}
                  className="p-4 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#12151b] hover:border-teal-500/35 transition-colors space-y-2"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-md bg-white dark:bg-[#1b2029] border border-zinc-200/80 dark:border-white/[0.08] flex items-center justify-center shrink-0">
                      {tech.icon}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-display font-semibold text-[13px] text-zinc-900 dark:text-zinc-100 truncate">
                        {tech.name}
                      </h4>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {tech.role}
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {tech.description}
                  </p>
                </article>
              ))}
            </div>
          </section>

          {/* Author & Links */}
          <section className="p-4 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#12151b] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Autoría y mantenimiento
              </div>
              <div className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
                Aitor Sánchez Gutiérrez
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                © 2026 GeoJSON Studio · Todos los derechos reservados
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
              <a
                href="https://aitorsanchez.pages.dev/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#1b2029] text-zinc-700 dark:text-zinc-200 hover:border-sky-500/40 hover:text-sky-500 transition-colors"
              >
                <span>Blog</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="https://aitorhub.vercel.app/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#1b2029] text-zinc-700 dark:text-zinc-200 hover:border-sky-500/40 hover:text-sky-500 transition-colors"
              >
                <span>Aitor Hub</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="https://aitorsanchez.pages.dev/contacto/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#1b2029] text-zinc-700 dark:text-zinc-200 hover:border-sky-500/40 hover:text-sky-500 transition-colors"
              >
                <span>Contacto</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-zinc-200 dark:border-white/[0.08] flex items-center justify-between bg-zinc-50 dark:bg-[#13161c] shrink-0">
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Procesamiento geoespacial 100% en navegador
          </span>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="px-4 py-1.5 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white text-xs font-medium transition-colors"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
