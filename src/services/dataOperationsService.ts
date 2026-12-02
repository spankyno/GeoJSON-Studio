import { GeoFeature, PropertyValue, SqlExecutionResult } from '../types/gis';
import { getFeatureKey } from './geospatialService';
import {
  safeEvaluateFilter,
  safeEvaluateFieldExpression,
} from '../core/expressions/safeEvaluator';

export interface FieldCalculationRequest {
  mode: 'create' | 'update' | 'rename' | 'delete' | 'cast';
  fieldName: string;
  targetName?: string;
  targetType?: 'string' | 'number' | 'boolean';
  expression?: string;
  scope: 'all' | 'selected';
}

export interface DecimalTruncationRequest {
  fieldName: string;
  decimals: number;
  method: 'round' | 'truncate';
  scope: 'all' | 'selected';
}

export const dataOperationsService = {
  /**
   * Evaluates a JS filter expression against a GeoFeature safely (no eval / no global access).
   * Example: feature.properties.population > 5000 && feature.geometry.type === 'Polygon'
   */
  evaluateFilterExpression(
    features: GeoFeature[],
    expression: string
  ): { matchingIds: string[]; error?: string } {
    return safeEvaluateFilter(features, expression);
  },

  /**
   * Parses and executes a model SQL query on the active layer's features.
   * Supports SELECT, UPDATE, DELETE on `features` with `properties.<field>` predicates.
   */
  executeSql(
    query: string,
    features: GeoFeature[]
  ): { result: SqlExecutionResult; updatedFeatures?: GeoFeature[] } {
    const start = performance.now();
    const cleanSql = query.trim().replace(/;+\s*$/, '');

    if (!cleanSql) {
      return {
        result: {
          query,
          type: 'ERROR',
          columns: [],
          rows: [],
          affectedCount: 0,
          executionMs: 0,
          message: 'Consulta vacía.',
          error: 'Introduce una sentencia SELECT, UPDATE o DELETE válida.',
        },
      };
    }

    const matchSinglePredicate = (feature: GeoFeature, clause: string): boolean => {
      const c = clause.trim();
      if (!c) return true;

      // IS NULL / IS NOT NULL
      const nullMatch = c.match(/^properties\.([a-zA-Z0-9_]+)\s+IS\s+(NOT\s+)?NULL$/i);
      if (nullMatch) {
        const prop = nullMatch[1];
        const isNot = Boolean(nullMatch[2]);
        const val = feature.properties?.[prop];
        const isNullish = val === null || val === undefined || val === '';
        return isNot ? !isNullish : isNullish;
      }

      // LIKE
      const likeMatch = c.match(/^properties\.([a-zA-Z0-9_]+)\s+LIKE\s+['"](.+)['"]$/i);
      if (likeMatch) {
        const prop = likeMatch[1];
        const pattern = likeMatch[2].replace(/%/g, '.*').replace(/_/g, '.');
        const regex = new RegExp(`^${pattern}$`, 'i');
        return regex.test(String(feature.properties?.[prop] ?? ''));
      }

      // IN (...)
      const inMatch = c.match(/^properties\.([a-zA-Z0-9_]+)\s+IN\s*\((.+)\)$/i);
      if (inMatch) {
        const prop = inMatch[1];
        const rawList = inMatch[2];
        const values = rawList.split(',').map((v) => {
          const s = v.trim();
          if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
            return s.slice(1, -1);
          }
          if (s.toLowerCase() === 'true') return true;
          if (s.toLowerCase() === 'false') return false;
          if (s.toLowerCase() === 'null') return null;
          if (!Number.isNaN(Number(s))) return Number(s);
          return s;
        });
        const lhs = feature.properties?.[prop];
        return values.some((v) => v == lhs);
      }

      // comparison
      const cmpMatch = c.match(
        /^properties\.([a-zA-Z0-9_]+)\s*(=|!=|<>|>=|<=|>|<)\s*(.+)$/i
      );
      if (cmpMatch) {
        const prop = cmpMatch[1];
        const op = cmpMatch[2];
        const rawRhs = cmpMatch[3].trim();
        const lhs = feature.properties?.[prop];

        let rhs: PropertyValue = rawRhs;
        if (
          (rawRhs.startsWith("'") && rawRhs.endsWith("'")) ||
          (rawRhs.startsWith('"') && rawRhs.endsWith('"'))
        ) {
          rhs = rawRhs.slice(1, -1);
        } else if (rawRhs.toLowerCase() === 'true') {
          rhs = true;
        } else if (rawRhs.toLowerCase() === 'false') {
          rhs = false;
        } else if (rawRhs.toLowerCase() === 'null') {
          rhs = null;
        } else if (!Number.isNaN(Number(rawRhs))) {
          rhs = Number(rawRhs);
        }

        if (lhs === null || lhs === undefined) return false;

        switch (op) {
          case '=':
            return lhs == rhs;
          case '!=':
          case '<>':
            return lhs != rhs;
          case '>':
            return Number(lhs) > Number(rhs);
          case '>=':
            return Number(lhs) >= Number(rhs);
          case '<':
            return Number(lhs) < Number(rhs);
          case '<=':
            return Number(lhs) <= Number(rhs);
        }
      }

      throw new Error(
        `Cláusula WHERE no reconocida: "${c}". Usa properties.campo operador valor (AND/OR permitidos).`
      );
    };

    const matchWhere = (feature: GeoFeature, whereClause?: string): boolean => {
      if (!whereClause) return true;
      const clause = whereClause.trim();
      // Split by OR first (lower precedence), then AND
      const orParts = clause.split(/\s+OR\s+/i);
      return orParts.some((orPart) => {
        const andParts = orPart.split(/\s+AND\s+/i);
        return andParts.every((part) => matchSinglePredicate(feature, part));
      });
    };

    try {
      // 1. SELECT  [... WHERE ...] [ORDER BY properties.x [ASC|DESC]] [LIMIT n]
      const selectMatch = cleanSql.match(
        /^SELECT\s+(.+?)\s+FROM\s+features(?:\s+WHERE\s+(.+?))?(?:\s+ORDER\s+BY\s+properties\.([a-zA-Z0-9_]+)(?:\s+(ASC|DESC))?)?(?:\s+LIMIT\s+(\d+))?$/i
      );
      if (selectMatch) {
        const selectColsRaw = selectMatch[1].trim();
        const whereClause = selectMatch[2];
        const orderField = selectMatch[3];
        const orderDir = (selectMatch[4] || 'ASC').toUpperCase();
        const limitN = selectMatch[5] ? Number(selectMatch[5]) : undefined;

        let matched = features.filter((f) => matchWhere(f, whereClause));

        // COUNT(*)
        if (/^count\s*\(\s*\*\s*\)$/i.test(selectColsRaw)) {
          return {
            result: {
              query,
              type: 'SELECT',
              columns: ['count'],
              rows: [{ count: matched.length }],
              affectedCount: 1,
              executionMs: Math.round((performance.now() - start) * 100) / 100,
              message: `COUNT(*) = ${matched.length}`,
            },
          };
        }

        // SUM(properties.x) / AVG(properties.x)
        const aggMatch = selectColsRaw.match(/^(SUM|AVG)\s*\(\s*properties\.([a-zA-Z0-9_]+)\s*\)$/i);
        if (aggMatch) {
          const fn = aggMatch[1].toUpperCase();
          const field = aggMatch[2];
          const nums = matched
            .map((f) => Number(f.properties?.[field]))
            .filter((n) => Number.isFinite(n));
          const sum = nums.reduce((a, b) => a + b, 0);
          const value = fn === 'AVG' ? (nums.length ? sum / nums.length : null) : sum;
          const col = fn.toLowerCase();
          return {
            result: {
              query,
              type: 'SELECT',
              columns: [col],
              rows: [{ [col]: value }],
              affectedCount: 1,
              executionMs: Math.round((performance.now() - start) * 100) / 100,
              message: `${fn}(properties.${field}) = ${value} (${nums.length} valores numéricos)`,
            },
          };
        }

        if (orderField) {
          matched = [...matched].sort((a, b) => {
            const va = a.properties?.[orderField];
            const vb = b.properties?.[orderField];
            if (va == null && vb == null) return 0;
            if (va == null) return 1;
            if (vb == null) return -1;
            if (typeof va === 'number' && typeof vb === 'number') {
              return orderDir === 'DESC' ? vb - va : va - vb;
            }
            const cmp = String(va).localeCompare(String(vb), 'es', { sensitivity: 'base' });
            return orderDir === 'DESC' ? -cmp : cmp;
          });
        }

        if (limitN !== undefined && Number.isFinite(limitN)) {
          matched = matched.slice(0, Math.max(0, limitN));
        }

        const allKeys = Array.from(
          new Set(matched.flatMap((f) => Object.keys(f.properties ?? {})))
        );
        const columns =
          selectColsRaw === '*'
            ? allKeys
            : selectColsRaw.split(',').map((c) => c.trim().replace(/^properties\./i, ''));

        const rows = matched.map((f) => {
          const row: Record<string, PropertyValue> = {};
          for (const col of columns) {
            row[col] = f.properties?.[col] ?? null;
          }
          return row;
        });

        return {
          result: {
            query,
            type: 'SELECT',
            columns,
            rows,
            affectedCount: rows.length,
            executionMs: Math.round((performance.now() - start) * 100) / 100,
            message: `${rows.length} registro(s) devuelto(s).`,
          },
        };
      }

      // 2. DELETE
      const deleteMatch = cleanSql.match(/^DELETE\s+FROM\s+features(?:\s+WHERE\s+(.+))?$/i);
      if (deleteMatch) {
        const whereClause = deleteMatch[1];
        const remaining = whereClause
          ? features.filter((f) => !matchWhere(f, whereClause))
          : [];
        const deletedCount = features.length - remaining.length;

        return {
          updatedFeatures: remaining,
          result: {
            query,
            type: 'DELETE',
            columns: [],
            rows: [],
            affectedCount: deletedCount,
            executionMs: Math.round((performance.now() - start) * 100) / 100,
            message: `${deletedCount} registro(s) eliminado(s) de la capa activa.`,
          },
        };
      }

      // 3. UPDATE
      const updateMatch = cleanSql.match(
        /^UPDATE\s+features\s+SET\s+properties\.([a-zA-Z0-9_]+)\s*=\s*(.+?)(?:\s+WHERE\s+(.+))?$/i
      );
      if (updateMatch) {
        const targetProp = updateMatch[1];
        const rawVal = updateMatch[2].trim();
        const whereClause = updateMatch[3];

        let parsedVal: PropertyValue = rawVal;
        if (
          (rawVal.startsWith("'") && rawVal.endsWith("'")) ||
          (rawVal.startsWith('"') && rawVal.endsWith('"'))
        ) {
          parsedVal = rawVal.slice(1, -1);
        } else if (rawVal.toLowerCase() === 'null') {
          parsedVal = null;
        } else if (rawVal.toLowerCase() === 'true') {
          parsedVal = true;
        } else if (rawVal.toLowerCase() === 'false') {
          parsedVal = false;
        } else if (!Number.isNaN(Number(rawVal))) {
          parsedVal = Number(rawVal);
        }

        let affectedCount = 0;
        const updatedFeatures = features.map((f) => {
          if (matchWhere(f, whereClause)) {
            affectedCount++;
            return {
              ...f,
              properties: {
                ...f.properties,
                [targetProp]: parsedVal,
              },
            };
          }
          return f;
        });

        return {
          updatedFeatures,
          result: {
            query,
            type: 'UPDATE',
            columns: [],
            rows: [],
            affectedCount,
            executionMs: Math.round((performance.now() - start) * 100) / 100,
            message: `${affectedCount} registro(s) actualizado(s).`,
          },
        };
      }

      // 4. INSERT INTO features (properties.a, properties.b) VALUES (1, 'x')
      const insertMatch = cleanSql.match(
        /^INSERT\s+INTO\s+features\s*\(([^)]+)\)\s*VALUES\s*\((.+)\)$/i
      );
      if (insertMatch) {
        const cols = insertMatch[1].split(',').map((c) => c.trim().replace(/^properties\./i, ''));
        const rawVals = insertMatch[2].split(',').map((v) => v.trim());
        if (cols.length !== rawVals.length) {
          throw new Error('INSERT: el número de columnas y valores no coincide.');
        }
        const props: Record<string, PropertyValue> = {};
        cols.forEach((col, i) => {
          const raw = rawVals[i];
          if (
            (raw.startsWith("'") && raw.endsWith("'")) ||
            (raw.startsWith('"') && raw.endsWith('"'))
          ) {
            props[col] = raw.slice(1, -1);
          } else if (raw.toLowerCase() === 'null') {
            props[col] = null;
          } else if (raw.toLowerCase() === 'true') {
            props[col] = true;
          } else if (raw.toLowerCase() === 'false') {
            props[col] = false;
          } else if (!Number.isNaN(Number(raw))) {
            props[col] = Number(raw);
          } else {
            props[col] = raw;
          }
        });
        const newId =
          features.reduce((max, f) => {
            const n = typeof f.id === 'number' ? f.id : Number(f.id);
            return Number.isFinite(n) && n > max ? n : max;
          }, 0) + 1;
        const newFeature: GeoFeature = {
          type: 'Feature',
          id: newId,
          properties: { ...props, id: props.id ?? newId },
          geometry: null,
        };
        return {
          updatedFeatures: [...features, newFeature],
          result: {
            query,
            type: 'UPDATE',
            columns: cols,
            rows: [props],
            affectedCount: 1,
            executionMs: Math.round((performance.now() - start) * 100) / 100,
            message: `1 registro insertado (id=${newId}). Geometría nula; asígnela después si es necesario.`,
          },
        };
      }

      return {
        result: {
          query,
          type: 'ERROR',
          columns: [],
          rows: [],
          affectedCount: 0,
          executionMs: Math.round((performance.now() - start) * 100) / 100,
          message: 'Sentencia SQL no soportada.',
          error:
            'Usa: SELECT * FROM features WHERE ... [ORDER BY ...] [LIMIT n] | UPDATE features SET properties.campo = valor WHERE ... | DELETE FROM features WHERE ... | INSERT INTO features (properties.a, ...) VALUES (...)',
        },
      };
    } catch (err) {
      return {
        result: {
          query,
          type: 'ERROR',
          columns: [],
          rows: [],
          affectedCount: 0,
          executionMs: Math.round((performance.now() - start) * 100) / 100,
          message: 'Error al ejecutar la consulta SQL.',
          error: err instanceof Error ? err.message : 'Error de sintaxis SQL.',
        },
      };
    }
  },

  /**
   * Executes Field Calculator operations with preview support.
   */
  applyFieldCalculation(
    features: GeoFeature[],
    req: FieldCalculationRequest,
    selectedIds: Set<string>
  ): { updatedFeatures: GeoFeature[]; previewValues: Array<{ id: string; value: PropertyValue }>; error?: string } {
    try {
      const previewValues: Array<{ id: string; value: PropertyValue }> = [];
      let calcFn: ((feature: GeoFeature, index: number) => PropertyValue) | null = null;

      if ((req.mode === 'create' || req.mode === 'update') && req.expression) {
        // Support both `feature.properties.x` and shorthand `p.x` / bare property expressions
        let expr = req.expression.trim();
        if (!expr.includes('feature.') && !expr.includes('Math.')) {
          // Treat as expression over properties: rewrite common patterns
          expr = expr
            .replace(/\bp\./g, 'feature.properties.')
            .replace(/\bproperties\./g, 'feature.properties.');
          // If it looks like a simple property name, wrap it
          if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(expr)) {
            expr = `feature.properties.${expr}`;
          }
        }
        calcFn = safeEvaluateFieldExpression(expr);
      }

      const updatedFeatures = features.map((f, idx) => {
        const key = getFeatureKey(f, idx);
        const inScope = req.scope === 'all' || selectedIds.has(key);
        const props = { ...(f.properties ?? {}) };

        if (!inScope && req.mode !== 'rename' && req.mode !== 'delete') {
          previewValues.push({ id: key, value: props[req.fieldName] });
          return f;
        }

        switch (req.mode) {
          case 'create':
          case 'update': {
            const val = calcFn ? calcFn(f, idx) : props[req.fieldName] ?? null;
            props[req.fieldName] = val;
            previewValues.push({ id: key, value: val });
            return { ...f, properties: props };
          }
          case 'rename': {
            if (req.targetName && req.targetName !== req.fieldName && req.fieldName in props) {
              props[req.targetName] = props[req.fieldName];
              delete props[req.fieldName];
            }
            previewValues.push({ id: key, value: props[req.targetName ?? req.fieldName] });
            return { ...f, properties: props };
          }
          case 'delete': {
            delete props[req.fieldName];
            return { ...f, properties: props };
          }
          case 'cast': {
            const current = props[req.fieldName];
            let casted: PropertyValue = current;
            if (req.targetType === 'string') {
              casted = current === null || current === undefined ? '' : String(current);
            } else if (req.targetType === 'number') {
              const n = Number(current);
              casted = Number.isFinite(n) ? n : null;
            } else if (req.targetType === 'boolean') {
              casted = Boolean(current);
            }
            props[req.fieldName] = casted;
            previewValues.push({ id: key, value: casted });
            return { ...f, properties: props };
          }
        }
      });

      return { updatedFeatures, previewValues };
    } catch (err) {
      return {
        updatedFeatures: features,
        previewValues: [],
        error: err instanceof Error ? err.message : 'Error evaluando la expresión del campo.',
      };
    }
  },

  /**
   * Truncates or rounds numeric fields.
   */
  applyDecimalTruncation(
    features: GeoFeature[],
    req: DecimalTruncationRequest,
    selectedIds: Set<string>
  ): { updatedFeatures: GeoFeature[]; previewSamples: Array<{ id: string; before: PropertyValue; after: PropertyValue }> } {
    const factor = Math.pow(10, Math.max(0, Math.min(10, req.decimals)));
    const previewSamples: Array<{ id: string; before: PropertyValue; after: PropertyValue }> = [];

    const updatedFeatures = features.map((f, idx) => {
      const key = getFeatureKey(f, idx);
      const inScope = req.scope === 'all' || selectedIds.has(key);
      const raw = f.properties?.[req.fieldName];
      if (!inScope || typeof raw !== 'number' || !Number.isFinite(raw)) {
        return f;
      }
      const nextVal =
        req.method === 'round'
          ? Math.round(raw * factor) / factor
          : Math.trunc(raw * factor) / factor;

      if (previewSamples.length < 6) {
        previewSamples.push({ id: key, before: raw, after: nextVal });
      }
      return {
        ...f,
        properties: {
          ...f.properties,
          [req.fieldName]: nextVal,
        },
      };
    });

    return { updatedFeatures, previewSamples };
  },
};
