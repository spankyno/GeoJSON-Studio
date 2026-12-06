# GeoJSON Studio · Documentación técnica

## Objetivo

Editor geoespacial que procesa los datos **íntegramente en el navegador**: sin backend, sin APIs de IA y sin claves
para su funcionamiento básico. Se despliega como sitio estático (Cloudflare Pages).

## Arquitectura

```
src/
  core/
    expressions/   Evaluador seguro de expresiones (parser + AST + lista blanca)
    projections/   CRS (proj4), detección de CRS al importar, marco métrico por capa
    spatial/       Índice espacial de features (selección, identificar)
    style/         Clasificación de simbología (categorizada, graduada)
    history/       Snapshots para undo/redo
    basemaps.ts    Catálogo de mapas base
    __tests__/     Tests (vitest)
  services/
    geospatialService.ts     Simplificación, limpieza y métricas
    dataOperationsService.ts SQL, filtros, calculadora de campos, truncado
    fileService.ts           Importación / exportación y guardado local
    geoWorkerClient.ts       Cliente del Web Worker
  workers/geoWorker.ts       Ejecuta geospatialService fuera del hilo principal
  store/useStudioStore.ts    Estado global (zustand)
  components/                Interfaz: layout, mapa, paneles, modales
```

### Principios

- Procesamiento 100 % en el cliente.
- TypeScript estricto (`strict: true`).
- Las operaciones destructivas piden confirmación y son deshacibles.
- **Las herramientas trabajan en metros** sea cual sea el CRS de la capa: cada capa tiene un marco métrico
  (`core/projections/frame.ts`) que se usa para tolerancias de simplificación, limpieza y selección.

## Funcionalidades

### Motor de expresiones (`core/expressions/safeEvaluator.ts`)

- Parser recursivo descendente. Sin `eval`, sin `new Function`, sin acceso a `window`/`document`/`fetch`.
- Operadores de comparación, lógicos y aritméticos; acceso a `properties.*` / `p.*`, `geometry.type`, `index`, `Math.*`.
- Métodos de cadena en lista blanca. Solo propiedades propias (bloqueados `__proto__`, `constructor`, `prototype`).
- Límites de longitud y de tiempo. Un filtro vacío devuelve error.
- Lo usan el filtro por expresión y la calculadora de campos.

### Simplificación

- Douglas-Peucker y Visvalingam-Whyatt, con tolerancia en metros.
- Opciones de preservar topología y bordes: **solo bloquean vértices compartidos**; no simplifican arcos compartidos
  (ver limitaciones).
- Métricas: vértices antes/después, bytes y % de reducción.
- Se ejecuta en un Web Worker con el mismo código que el hilo principal; si el worker falla, se usa el hilo principal.

### Limpieza

Operaciones: eliminar slivers, corregir autointersecciones, detectar geometrías inválidas, reparar polígonos,
eliminar vacías, eliminar duplicadas, detectar líneas solapadas, unir segmentos, eliminar vértices redundantes y
normalizar geometrías. Los umbrales (hectáreas, metros) son independientes del CRS. También se ejecuta en el worker.

### Datos

- **Filtros y SQL**: motor SQL propio sobre las propiedades (`SELECT`, `UPDATE`, `DELETE`; comparaciones, `IS NULL`,
  `LIKE`). Las consultas destructivas piden confirmación.
- **Calculadora de campos**: crear, actualizar, renombrar, eliminar y convertir tipo de campos, sobre todos los
  registros o la selección, con vista previa.
- **Truncado / redondeo** de decimales en campos numéricos.
- **Separar multipart** y **definir CRS** (cambia la etiqueta, no transforma coordenadas).
- Tabla de atributos con edición en línea, estadísticas, registro de cambios y consola de operaciones.

### CRS

EPSG:4326, 4258, 4081 (geográficas) · 3857 · 25829, 25830, 25831, 3042 · 4082, 4083 · 32628 · 3035.
Para añadir otro basta una línea en `CRS_REGISTRY` (`core/projections/crs.ts`).
Al importar GeoJSON o CSV se usa el CRS declarado o se deduce por magnitud, con aviso. **El huso UTM no se puede
deducir**: se asume 30N (28N si las coordenadas caen en Canarias).
Las transformaciones ETRS89↔WGS84 usan desplazamiento nulo (error submétrico); no hay rejillas NTv2.

### Importación / exportación

| Formato | Importar | Exportar |
|---|---|---|
| GeoJSON / JSON (FeatureCollection, Feature, geometría suelta, varios archivos) | Sí | Sí |
| TopoJSON (`topojson-client` / `topojson-server`, arcos compartidos) | Sí | Sí |
| CSV con geometría WKT (`papaparse`; huecos, `MULTI*`, `Z`, `EMPTY`, `SRID=`) | Sí | Sí |
| SVG | No | Sí |
| PNG / JPG (vista actual del mapa, con mapa base, escala y atribución) | No | Sí |

**Shapefile no está soportado ni previsto.** Usar GeoJSON, TopoJSON o CSV+WKT.

El proyecto se guarda en `localStorage` (≈ 5 MB; si se supera la cuota se avisa).

### Historial

- Undo/redo de hasta 20 pasos (snapshots de capa completa o solo de sus features).
- Registro de cambios con un máximo de 200 entradas.
- Los cambios de estilo no entran en el historial.

### Mapas base

Ver el README. El predeterminado es **OpenStreetMap** (teselas raster). Geoapify requiere
`VITE_GEOAPIFY_API_KEY`; OpenFreeMap se carga bajo demanda con MapLibre GL.

## Decisiones técnicas

| Tema | Decisión |
|---|---|
| Algoritmos de geometría | Douglas-Peucker, Visvalingam y áreas implementados en TypeScript propio. Sin Turf ni JSTS por ahora |
| SQL | Motor propio (sin sql.js) para evitar WASM; suficiente para consultar propiedades |
| Expresiones | AST propio con lista blanca |
| Mapa | Renderer canvas propio; MapLibre GL solo para mapas base vectoriales, cargado bajo demanda |
| Proyecciones | `proj4` |

## Desarrollo

```bash
nvm use            # Node 22 (.nvmrc); mínimo 20
npm ci
npm run dev        # http://localhost:3000
npm run check      # lint (tsc) + tests + build, lo mismo que ejecuta la CI
```

La CI (`.github/workflows/ci.yml`) ejecuta `npm ci`, `npm audit --omit=dev`, `npm run lint`, `npm test` y `npm run build`.

## Despliegue en Cloudflare Pages

- Build command: `npm run build` · Output directory: `dist`.
- Node: Cloudflare lee `.nvmrc`.
- Variable `VITE_GEOAPIFY_API_KEY` (Settings → Variables and Secrets). Vite la **incrusta en el código público**:
  restríngela por dominio en el panel de Geoapify.
- Tras el primer despliegue, validar la tarjeta social (Open Graph) con el depurador de Facebook y LinkedIn.

## Limitaciones conocidas

1. **Simplificación topológica**: no se simplifican arcos compartidos entre polígonos vecinos; pueden aparecer huecos
   o solapes. Visvalingam es O(n²).
2. **Buffer y Disolver** no están implementados (botones desactivados). La fusión de slivers, según el código actual,
   solo anota la fusión en las propiedades del vecino sin unir geometrías.
3. Autointersecciones y operaciones topológicas avanzadas usan heurísticas, no un motor completo.
4. Filtro y SQL se ejecutan en el hilo principal: capas de decenas de miles de features pueden bloquear la interfaz.
5. En UTM/LAEA se ignora el factor de escala de la proyección (≤ 0,04 %).
6. Sin rejillas NTv2: ED50 no es adecuado para trabajo catastral centimétrico.
7. La exportación a imagen usa la resolución de la ventana del mapa.

Ver [ROADMAP.md](./ROADMAP.md) para lo planificado y [THIRD_PARTY.md](./THIRD_PARTY.md) para licencias de terceros.
