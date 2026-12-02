# GeoJSON Studio – Documentación técnica

## Objetivo

Transformar el frontend de demostración de Google AI Studio en un **editor geoespacial profesional** que procesa datos localmente en el navegador, sin APIs de IA ni claves externas, compatible con Cloudflare Pages.

## Arquitectura

```
src/
  core/
    expressions/     # Evaluador seguro de expresiones (AST + lista blanca)
  services/
    geospatialService.ts   # Motor de geometría (simplificación, limpieza, métricas)
    dataOperationsService.ts # SQL, filtros, calculadora de campos, truncado
    fileService.ts         # Import / export
  store/                   # Zustand (estado de capas, selección, historial)
  components/              # UI original conservada
```

### Principios

- Procesamiento 100 % en el cliente.
- TypeScript estricto.
- Diseño y componentes visuales originales intactos.
- Historial undo/redo por snapshots de capas.
- Operaciones destructivas con confirmación.

## Funcionalidades implementadas

### 1. Motor de expresiones seguro (`core/expressions/safeEvaluator.ts`)

- Parser recursivo descendente + AST.
- **Sin `eval` / `new Function` / acceso al global**.
- Operadores: `=== !== == != < > <= >= && || ! + - * / %`.
- Acceso: `feature.properties.*`, `feature.geometry.type`, `index`, `Math.abs/ceil/...`.
- Métodos de cadena en lista blanca: `includes`, `startsWith`, `endsWith`, `toLowerCase`, `trim`, etc.
- Límite de longitud y tiempo de evaluación.
- Usado por el filtro JavaScript y la calculadora de campos.

### 2. Simplificación geométrica

- **Douglas-Peucker** (implementación propia, preserva extremos).
- **Visvalingam-Whyatt** (área efectiva, eliminado progresivo de vértices).
- Anillos de polígonos cerrados correctamente.
- Métricas reales: vértices originales/resultantes, bytes serializados, % reducción.
- El deslizador de la UI se conecta a `previewSimplification` / aplicación vía store.

> Preservación topológica completa de arcos compartidos entre polígonos adyacentes es un trabajo futuro (requiere TopoJSON intermedio o JSTS). Actualmente cada geometría se simplifica de forma independiente.

### 3. Limpieza y detección

- Eliminación de geometrías vacías.
- Detección de slivers por área aproximada.
- Duplicados geométricos (serialización).
- Anillos no cerrados / inválidos.
- Vértices redundantes por distancia.
- `applyCleaning` modifica los datos reales tras confirmación.

### 4. Filtros y SQL

- Filtro por expresión segura (ver punto 1).
- Motor SQL propio sobre las propiedades de los features:
  - `SELECT ... FROM features [WHERE ...]`
  - `UPDATE features SET ... WHERE ...`
  - `DELETE FROM features WHERE ...`
  - Operadores de comparación, `IS NULL`, `LIKE`.
- Las consultas destructivas actualizan el estado del proyecto solo después de confirmación del usuario.

### 5. Calculadora de campos

- Crear / actualizar / renombrar / eliminar / castear campos.
- Expresiones evaluadas con el motor seguro.
- Ámbito: todos los registros o selección.
- Vista previa de valores.

### 6. Truncado / redondeo de decimales

- Campos numéricos.
- `round` vs `truncate`.
- Ámbito all / selected.

### 7. Importación / Exportación

- **GeoJSON / JSON**: FeatureCollection, Feature, geometría suelta, múltiples archivos.
- **TopoJSON**: exportación con extracción de arcos (versión ligera; con `topojson-server` se puede mejorar a arcos compartidos).
- **CSV**: propiedades + tipo de geometría.
- **SVG**: proyección simple a viewBox.
- **Shapefile**: manifiesto JSON preparado (exportación binaria completa requiere librería adicional `shp-write` / WASM).
- Guardado local del proyecto en `localStorage`.

### 8. Historial

- Undo / Redo (hasta 30 snapshots).
- Changelog de operaciones.
- Log de operaciones con estado.

## Decisiones técnicas

| Tema | Decisión |
|------|----------|
| Turf.js / JSTS / Mapshaper | Turf y topojson en `package.json`. Algoritmos críticos (DP, VW, área) implementados en pure TS para no bloquear el build si npm falla. |
| SQL | Motor propio (sin sql.js) para evitar WASM y mantener tamaño pequeño. Suficiente para propiedades. |
| Evaluación de expresiones | AST propio, lista blanca, sin acceso a `window` / `document` / `fetch`. |
| Shapefile | Limitado a manifiesto; exportación binaria completa queda como mejora futura. |
| Preservación topológica | No completa en esta iteración; simplificación por geometría. |

## Cómo ejecutar

```bash
cd geojson
npm install --legacy-peer-deps
npm run dev
```

Build de producción:

```bash
npm run build
```

El resultado en `dist/` es estático y desplegable en Cloudflare Pages.

## Limitaciones conocidas

1. Preservación topológica de bordes compartidos no está activa (cada polígono se simplifica por separado).
2. **Shapefile binario no soportado** (decisión de producto). Usar GeoJSON, TopoJSON o CSV+WKT. La opción se retiró del asistente de exportación.
3. Auto-intersecciones y operaciones topológicas avanzadas usan heurísticas; no JSTS completo.
4. Conjuntos de datos de cientos de miles de features pueden requerir Web Workers (estructura preparada, workers aún no cableados).
5. CRS: se respeta el valor declarado; transformaciones Proj4 están preparadas en dependencias pero no expuestas aún en la UI de exportación.

## Próximos pasos recomendados

1. Completar instalación de dependencias (`npm install --legacy-peer-deps`).
2. Cablear `topojson-server` para arcos compartidos reales.
3. Añadir Web Worker para simplificación/limpieza de capas grandes.
4. Integrar JSTS o `@turf/turf` para `booleanValid`, `unkinkPolygon`, `cleanCoords`.
5. Tests unitarios de DP / VW / evaluador de expresiones con datasets de prueba.

---

*GeoJSON Studio – motor local, sin servidores, sin claves de API.*


## Changelog reciente

- SQL: `INSERT INTO features (...) VALUES (...)`, `ORDER BY`, `LIMIT`, `COUNT(*)`.
- Importación TopoJSON (decodificación de arcos).
- Exportación CSV con columna WKT + BOM UTF-8.
- Transformación CRS 4326 ↔ 3857 en exportación.
- SVG: MultiPoint, MultiLineString, MultiPolygon.
- Limpieza geométrica real (slivers, duplicados, anillos, vértices, fusión de líneas).
- Simplificación Douglas-Peucker + Visvalingam-Whyatt.
- Evaluador de expresiones seguro (sin eval).
- Build Cloudflare Pages: `.npmrc` + Vite 6 + plugin-react 4.

## Prioridad alta (rendimiento) — implementado

1. **Debounce 180ms** en preview de simplificación + cancelación por generación.
2. **Web Worker** (`src/workers/geoWorker.ts`) para simplificar capas grandes; fallback al hilo principal.
3. **Historial con `structuredClone`** y pila limitada a 20 estados (`src/core/history/snapshot.ts`).
4. **Índice espacial en rejilla** para identify y selección rectangular (`src/core/spatial/featureIndex.ts`).
5. **Tabla de atributos**: paginación (pageSize configurable); el índice espacial reduce el coste de selección en mapa.


## Prioridad media — implementado (parcial)

- **Import CSV → puntos**: columnas lon/lat (o equivalentes) y WKT básico (`POINT`, `LINESTRING`, `POLYGON`).
- **CRS exportación**: 4326, 3857, 25829/30/31 (UTM ETRS89 aprox.) vía `src/core/projections/crs.ts`.
- **SQL `IN (...)`** además de AND/OR, LIKE, ORDER BY, LIMIT, COUNT, INSERT.
- **Slivers**: al eliminar, se registra fusión lógica en `_merged_slivers` del vecino más cercano (dissolve geométrico completo requiere JSTS).
- **Preservación topológica estricta / JSTS**: pendiente (prioridad media restante).

## Simbología

Pestaña Geometría → panel **Simbología**:

- **Único**: color de capa.
- **Categorías**: un color por valor distinto del campo.
- **Graduado**: cuantiles o intervalos iguales sobre campo numérico.

La resolución de color por feature está en `src/core/style/classifier.ts` y se aplica en el mapa.

## Tests

```bash
npm install --legacy-peer-deps
npm test
```

Cobertura actual (Vitest):

- Clasificación / colores (`classifier.test.ts`)
- CRS 4326/3857/25830 (`crs.test.ts`)
- Evaluador seguro (`safeEvaluator.test.ts`)
- SQL SELECT/WHERE/ORDER/LIMIT/COUNT/SUM/IN/UPDATE (`sql.test.ts`)

## Prioridad alta (2ª iteración)

- Historial **layer-features** (solo clona features de la capa activa) + full en cambios estructurales.
- Tabla de atributos **virtualizada** si >200 filas.
- `cleanAsync` / `filterAsync` / `simplifyInWorker` con yield al main thread.
- Tests: `simplification.test.ts` (DP/VW + remove-empty).
