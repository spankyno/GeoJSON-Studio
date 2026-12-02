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
2. Exportación Shapefile no genera `.shp/.shx/.dbf` binarios reales.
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
