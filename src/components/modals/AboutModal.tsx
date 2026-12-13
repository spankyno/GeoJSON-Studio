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
import { msg } from '../../i18n';
import { useT } from '../../i18n/react';

const FEATURES = [
  {
    icon: <MapIcon className="w-4 h-4 text-sky-500" />,
    title: msg('about.visor_cartografico_interactivo'),
    category: msg('about.visualizacion_gis'),
    description:
      msg('about.navegacion_fluida_con_zoom_desplazam'),
  },
  {
    icon: <Layers className="w-4 h-4 text-teal-500" />,
    title: msg('about.explorador_multicapa'),
    category: msg('about.gestion_espacial'),
    description:
      msg('about.control_completo_de_capas_cargadas'),
  },
  {
    icon: <Minimize2 className="w-4 h-4 text-sky-500" />,
    title: msg('simplification.simplificacion_geometrica'),
    category: msg('about.optimizacion'),
    description:
      msg('about.algoritmos_douglas_peucker_y_visvali'),
  },
  {
    icon: <Sparkles className="w-4 h-4 text-teal-500" />,
    title: msg('about.limpieza_y_reparacion'),
    category: msg('about.topologia'),
    description:
      msg('about.deteccion_de_geometrias_invalidas_el'),
  },
  {
    icon: <TerminalSquare className="w-4 h-4 text-sky-500" />,
    title: msg('about.tabla_y_consola_sql'),
    category: msg('about.datos_y_consultas'),
    description:
      msg('about.tabla_sincronizada_con_ordenacion_bu'),
  },
  {
    icon: <Calculator className="w-4 h-4 text-teal-500" />,
    title: msg('about.campos_y_exportacion'),
    category: msg('about.transformacion'),
    description:
      msg('about.calculadora_de_campos_con_expresione'),
  },
];

const TECH_STACK = [
  {
    icon: <Code2 className="w-4 h-4 text-sky-500" />,
    name: msg('about.react_19_y_typescript'),
    role: msg('about.interfaz_modular_tipada'),
    description:
      msg('about.arquitectura_desacoplada_entre_compo'),
  },
  {
    icon: <Zap className="w-4 h-4 text-teal-500" />,
    name: msg('about.vite'),
    role: msg('about.empaquetado_y_desarrollo'),
    description:
      msg('about.compilacion_ultrarrapida_mediante_mo'),
  },
  {
    icon: <Palette className="w-4 h-4 text-sky-500" />,
    name: msg('about.tailwind_css_v4'),
    role: msg('about.sistema_de_diseno'),
    description:
      msg('about.soporte_nativo_para_tema_oscuro'),
  },
  {
    icon: <Database className="w-4 h-4 text-teal-500" />,
    name: msg('about.zustand'),
    role: msg('about.estado_global_e_historial'),
    description:
      msg('about.gestion_reactiva_ligera_con_pila'),
  },
  {
    icon: <Compass className="w-4 h-4 text-sky-500" />,
    name: msg('about.canvas_2d_y_web_mercator'),
    role: msg('about.motor_de_renderizado'),
    description:
      msg('about.proyeccion_geografica_en_tiempo_real'),
  },
  {
    icon: <Shapes className="w-4 h-4 text-teal-500" />,
    name: msg('about.lucide_react'),
    role: msg('about.iconografia_tecnica'),
    description:
      msg('about.conjunto_uniforme_de_iconos_vectoria'),
  },
];

export function AboutModal() {
  const { t } = useT();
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
                {t('about.acerca_de_geojson_studio')}
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {t('about.estacion_de_trabajo_web_para')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveModal(null)}
            aria-label={t('about.cerrar_ventana_acerca_de')}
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
                  alt={t('about.geojson_studio_vista_de_entorno')}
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
                    {t('common.geojson_studio')}
                  </span>
                  <span className="text-[11px] text-zinc-400 mt-1">
                    {t('about.visualizacion_y_procesamiento_geoesp')}
                  </span>
                </div>
              )}
            </div>

            <div className="md:col-span-5 flex flex-col justify-between space-y-4">
              <div className="space-y-2.5">
                <h3 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
                  {t('about.diseno_gis_profesional_directamente_')}
                </h3>
                <p>
                  {t('about.geojson_studio_ofrece_un_espacio')}
                </p>
                <p className="text-zinc-500 dark:text-zinc-400">
                  {t('about.todo_el_flujo_de_trabajo')}
                </p>
              </div>

              <div className="pt-3 border-t border-zinc-200 dark:border-white/[0.08] flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span>{t('about.estandar_rfc_7946')}</span>
                <span aria-hidden="true">·</span>
                <span>{t('about.ejecucion_local')}</span>
                <span aria-hidden="true">·</span>
                <span>{t('about.tema_oscuro_y_claro')}</span>
              </div>
            </div>
          </section>

          {/* Features Cards Grid */}
          <section className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
                {t('about.caracteristicas_principales')}
              </h3>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {t('about.flujo_completo_de_edicion_limpieza')}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {FEATURES.map((feat) => (
                <article
                  key={t(feat.title)}
                  className="p-4 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#12151b] hover:border-sky-500/35 transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-8 h-8 rounded-md bg-white dark:bg-[#1b2029] border border-zinc-200/80 dark:border-white/[0.08] flex items-center justify-center shrink-0">
                      {feat.icon}
                    </div>
                    <span className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate">
                      {t(feat.category)}
                    </span>
                  </div>
                  <h4 className="font-display font-semibold text-[13px] text-zinc-900 dark:text-zinc-100">
                    {t(feat.title)}
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {t(feat.description)}
                  </p>
                </article>
              ))}
            </div>
          </section>

          {/* Tech Stack Cards Grid */}
          <section className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
                {t('about.stack_tecnologico_y_arquitectura')}
              </h3>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {t('about.arquitectura_modular_preparada_para_')}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {TECH_STACK.map((tech) => (
                <article
                  key={t(tech.name)}
                  className="p-4 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#12151b] hover:border-teal-500/35 transition-colors space-y-2"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-md bg-white dark:bg-[#1b2029] border border-zinc-200/80 dark:border-white/[0.08] flex items-center justify-center shrink-0">
                      {tech.icon}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-display font-semibold text-[13px] text-zinc-900 dark:text-zinc-100 truncate">
                        {t(tech.name)}
                      </h4>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {t(tech.role)}
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {t(tech.description)}
                  </p>
                </article>
              ))}
            </div>
          </section>

          {/* Author & Links */}
          <section className="p-4 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#12151b] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {t('about.autoria_y_mantenimiento')}
              </div>
              <div className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
                {t('about.aitor_sanchez_gutierrez')}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {t('about.2026_geojson_studio_todos_los')}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
              <a
                href="https://aitorsanchez.pages.dev/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#1b2029] text-zinc-700 dark:text-zinc-200 hover:border-sky-500/40 hover:text-sky-500 transition-colors"
              >
                <span>{t('common.blog')}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="https://aitorhub.vercel.app/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#1b2029] text-zinc-700 dark:text-zinc-200 hover:border-sky-500/40 hover:text-sky-500 transition-colors"
              >
                <span>{t('common.aitor_hub')}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="https://aitorsanchez.pages.dev/contacto/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#1b2029] text-zinc-700 dark:text-zinc-200 hover:border-sky-500/40 hover:text-sky-500 transition-colors"
              >
                <span>{t('common.contacto')}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-zinc-200 dark:border-white/[0.08] flex items-center justify-between bg-zinc-50 dark:bg-[#13161c] shrink-0">
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            {t('about.procesamiento_geoespacial_100_en_nav')}
          </span>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="px-4 py-1.5 rounded-md bg-[#007AFF] hover:bg-[#0066d6] text-white text-xs font-medium transition-colors"
          >
            {t('common.cerrar')}
          </button>
        </div>
      </div>
    </div>
  );
}
