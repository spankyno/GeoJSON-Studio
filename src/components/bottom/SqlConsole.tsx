import { useMemo, useRef, useState } from 'react';
import { HelpCircle, Play, Sparkles } from 'lucide-react';
import { dataOperationsService } from '../../services/dataOperationsService';
import { collectLayerPropertyKeys } from '../../services/geospatialService';
import { useStudioStore } from '../../store/useStudioStore';
import { msg } from '../../i18n';
import { useT } from '../../i18n/react';

const MODEL_QUERIES = [
  {
    label: msg('sqlConsole.seleccionar_poblacion_145000'),
    sql: 'SELECT * FROM features WHERE properties.population > 145000;',
  },
  {
    label: msg('sqlConsole.actualizar_nombre_por_id_15'),
    sql: "UPDATE features SET properties.name = 'Nuevo nombre' WHERE properties.id = 15;",
  },
  {
    label: msg('sqlConsole.eliminar_registros_con_poblacion_nul'),
    sql: 'DELETE FROM features WHERE properties.population IS NULL;',
  },
];

const SQL_KEYWORDS = [
  'SELECT',
  'UPDATE',
  'DELETE',
  'FROM',
  'features',
  'WHERE',
  'SET',
  'IS NULL',
  'IS NOT NULL',
  'LIKE',
];

function highlightSqlLine(line: string): React.ReactNode[] {
  const tokenRegex =
    /('[^']*'|"[^"]*"|\b(?:SELECT|UPDATE|DELETE|FROM|WHERE|SET|IS|NOT|NULL|LIKE|AND|OR)\b|\bfeatures\b|properties\.[a-zA-Z0-9_]+|\b\d+(?:\.\d+)?\b)/gi;

  const parts: React.ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      parts.push(line.slice(lastIdx, match.index));
    }
    const token = match[0];
    let cls = 'text-zinc-200';
    if (/^(SELECT|UPDATE|DELETE|FROM|WHERE|SET|IS|NOT|NULL|LIKE|AND|OR)$/i.test(token)) {
      cls = 'text-sky-400 font-semibold';
    } else if (/^features$/i.test(token)) {
      cls = 'text-teal-400 font-medium';
    } else if (token.startsWith('properties.')) {
      cls = 'text-amber-300';
    } else if (token.startsWith("'") || token.startsWith('"')) {
      cls = 'text-emerald-400';
    } else if (/^\d/.test(token)) {
      cls = 'text-violet-400';
    }
    parts.push(
      <span key={`${match.index}-${token}`} className={cls}>
        {token}
      </span>
    );
    lastIdx = match.index + token.length;
  }
  if (lastIdx < line.length) {
    parts.push(line.slice(lastIdx));
  }
  return parts;
}

export function SqlConsole() {
  const { t } = useT();
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const lastSqlResult = useStudioStore((s) => s.lastSqlResult);
  const setLastSqlResult = useStudioStore((s) => s.setLastSqlResult);
  const replaceActiveLayerFeatures = useStudioStore((s) => s.replaceActiveLayerFeatures);
  const addOperationLog = useStudioStore((s) => s.addOperationLog);
  const addToast = useStudioStore((s) => s.addToast);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const propKeys = useMemo(() => collectLayerPropertyKeys(activeLayer), [activeLayer]);

  const [sql, setSql] = useState(MODEL_QUERIES[0].sql);
  const [showHelp, setShowHelp] = useState(false);
  const [autocompleteOpen, setAutocompleteOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const lines = sql.split('\n');

  const suggestions = useMemo(() => {
    const tokens = sql.split(/[\s,;()]+/);
    const last = (tokens[tokens.length - 1] || '').toLowerCase();
    const propSuggestions = propKeys.map((k) => `properties.${k}`);
    const pool = [...SQL_KEYWORDS, ...propSuggestions];
    if (!last) return pool.slice(0, 8);
    return pool.filter((item) => item.toLowerCase().includes(last)).slice(0, 8);
  }, [sql, propKeys]);

  const insertSuggestion = (suggestion: string) => {
    const trimmed = sql.replace(/[a-zA-Z0-9_.]+$/, '');
    setSql(`${trimmed}${suggestion} `);
    setAutocompleteOpen(false);
    textareaRef.current?.focus();
  };

  const handleExecute = () => {
    if (!activeLayer) return;
    const { result, updatedFeatures } = dataOperationsService.executeSql(sql, activeLayer.features);
    setLastSqlResult(result);

    if (result.type === 'ERROR') {
      addOperationLog({
        category: 'sql',
        title: t('sqlConsole.error_en_consulta_sql'),
        detail: result.error ?? result.message,
        status: 'error',
      });
      return;
    }

    if (updatedFeatures) {
      if (activeLayer.locked) {
        addToast({
          type: 'warning',
          title: t('common.capa_bloqueada'),
          message: t('sqlConsole.desbloquea_la_capa_activa_para'),
        });
        return;
      }
      replaceActiveLayerFeatures(
        updatedFeatures,
        `SQL ${result.type}`,
        t('sqlConsole.registros_afectados', { count: result.affectedCount })
      );
    }

    addOperationLog({
      category: 'sql',
      title: t('sqlConsole.consulta_sql_tipo', { type: result.type }),
      detail: `${result.message} (${result.executionMs} ms)`,
      status: 'success',
      affectedRecords: result.affectedCount,
    });
  };

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200 dark:divide-white/[0.08] text-xs">
      {/* Left: Editor */}
      <div className="lg:col-span-6 flex flex-col min-h-0 bg-[#14171f] text-zinc-100">
        <div className="px-3 py-1.5 border-b border-white/[0.08] flex items-center justify-between gap-2 bg-[#11131a] shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-zinc-300">{t('sqlConsole.editor_sql')}</span>
            <button
              type="button"
              onClick={() => setAutocompleteOpen((v) => !v)}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.1] text-[10px] text-sky-400"
            >
              <Sparkles className="w-3 h-3" />
              <span>{t('sqlConsole.autocompletar')}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowHelp((v) => !v)}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.1] text-[10px] text-zinc-300"
            >
              <HelpCircle className="w-3 h-3" />
              <span>{t('sqlConsole.sintaxis_modelo')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleExecute}
            className="flex items-center gap-1.5 px-3 py-1 rounded bg-[#007AFF] hover:bg-[#0066d6] text-white text-[11px] font-medium transition-colors"
          >
            <Play className="w-3 h-3" />
            <span>{t('sqlConsole.ejecutar_ctrl_enter')}</span>
          </button>
        </div>

        {/* Syntax Help Drawer */}
        {showHelp && (
          <div className="p-2.5 border-b border-white/[0.08] bg-[#181c26] space-y-1.5 shrink-0">
            <div className="text-[11px] text-zinc-300 font-medium">
              {t('sqlConsole.consultas_modelo_disponibles_sobre')}{' '}<code className="text-teal-400">features</code>:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MODEL_QUERIES.map((q) => (
                <button
                  key={t(q.label)}
                  type="button"
                  onClick={() => setSql(q.sql)}
                  className="px-2 py-1 rounded bg-white/[0.05] hover:bg-sky-500/20 border border-white/[0.08] text-[10px] text-sky-300 text-left"
                >
                  {t(q.label)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Code Area with Line Numbers & Highlight Overlay */}
        <div className="relative flex-1 flex min-h-[110px] overflow-auto font-mono text-xs leading-5">
          {/* Line Numbers */}
          <div className="py-2.5 px-2.5 text-right select-none text-zinc-600 bg-[#101218] border-r border-white/[0.06] tabular-nums shrink-0">
            {lines.map((_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </div>

          {/* Highlighted layer + transparent textarea */}
          <div className="relative flex-1 min-w-0">
            <pre
              aria-hidden="true"
              className="p-2.5 m-0 whitespace-pre-wrap break-words pointer-events-none font-mono text-xs leading-5"
            >
              {lines.map((line, i) => (
                <div key={i}>{line ? highlightSqlLine(line) : ' '}</div>
              ))}
            </pre>
            <textarea
              ref={textareaRef}
              value={sql}
              onChange={(e) => {
                setSql(e.target.value);
                if (e.target.value.endsWith('.')) setAutocompleteOpen(true);
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleExecute();
                }
              }}
              spellCheck={false}
              className="absolute inset-0 w-full h-full p-2.5 bg-transparent text-transparent caret-sky-400 resize-none outline-none font-mono text-xs leading-5 selection:bg-sky-500/30"
            />

            {autocompleteOpen && suggestions.length > 0 && (
              <div className="absolute left-3 bottom-2 z-20 flex flex-wrap gap-1 p-1.5 rounded-md border border-white/10 bg-[#1c212c] shadow-xl max-w-md">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => insertSuggestion(s)}
                    className="px-2 py-0.5 rounded bg-white/[0.06] hover:bg-sky-500/25 text-[11px] font-mono text-sky-300"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Right: Execution Output & Results */}
      <div className="lg:col-span-6 flex flex-col min-h-0 bg-white dark:bg-[#12151b]">
        <div className="px-3 py-1.5 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between text-[11px] shrink-0">
          <span className="font-semibold text-zinc-700 dark:text-zinc-200">
            {t('sqlConsole.resultados_de_consulta')}
          </span>
          {lastSqlResult && (
            <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              {t('sqlConsole.afectados_ms', { affected: lastSqlResult.affectedCount, ms: lastSqlResult.executionMs })}
            </span>
          )}
        </div>

        <div className="flex-1 overflow-auto p-2.5">
          {!lastSqlResult ? (
            <div className="h-full flex items-center justify-center text-zinc-400 text-xs">
              {t('sqlConsole.ejecuta_una_consulta_sql_para')}
            </div>
          ) : lastSqlResult.error ? (
            <div className="p-3 rounded-md border border-rose-500/35 bg-rose-500/10 text-rose-500 dark:text-rose-400 space-y-1">
              <div className="font-semibold">{lastSqlResult.message}</div>
              <div className="font-mono text-[11px]">{lastSqlResult.error}</div>
            </div>
          ) : lastSqlResult.type === 'SELECT' ? (
            lastSqlResult.rows.length === 0 ? (
              <div className="py-6 text-center text-zinc-400">
                {t('sqlConsole.la_consulta_select_devolvio_0')}
              </div>
            ) : (
              <table className="w-full border-collapse text-left font-mono text-[11px]">
                <thead className="bg-zinc-100 dark:bg-[#1a1e26] text-zinc-600 dark:text-zinc-300">
                  <tr>
                    {lastSqlResult.columns.map((c) => (
                      <th key={c} className="px-2 py-1.5 border border-zinc-200 dark:border-white/[0.08]">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lastSqlResult.rows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-zinc-50 dark:hover:bg-white/[0.03]">
                      {lastSqlResult.columns.map((c) => (
                        <td
                          key={c}
                          className="px-2 py-1 border border-zinc-200/70 dark:border-white/[0.06] tabular-nums"
                        >
                          {row[c] === null || row[c] === undefined ? (
                            <span className="italic text-zinc-400">null</span>
                          ) : (
                            String(row[c])
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : (
            <div className="p-3 rounded-md border border-teal-500/35 bg-teal-500/10 text-teal-600 dark:text-teal-300">
              {lastSqlResult.message}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
