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
    geometry/      simplify (DP, Visvalingam, topológica, ajuste de vértices), polygonOps (unión),
                   clipper (carga diferida de polyclip-ts), bufferEngine (JSTS), lineOverlap
    export/        Estimación del tamaño de una exportación por muestreo
    markdown/      Mini renderizador seguro para el texto legal
    spatial/       Índice espacial de features (selección, identificar)
    style/         Clasificación de simbología (categorizada, graduada)
    history/       Snapshots por referencia para undo/redo
    basemaps.ts    Catálogo de mapas base
    __tests__/     Tests (vitest)
  content/         privacidad.md (texto de la política de privacidad, mostrado en la app)
  services/
    geospatialService.ts     Limpieza, métricas, selección
    geometryOpsService.ts    Buffer y Disolver
    dataOperationsService.ts SQL, filtros, calculadora de campos, truncado
    fileService.ts           Importación / exportación
    projectStorage.ts        Guardado del proyecto (IndexedDB, migración desde localStorage)
    geoWorkerClient.ts       Cliente del Web Worker (progreso, cancelación, respaldo)
  workers/geoWorker.ts       simplificar, limpiar, buffer y disolver fuera del hilo principal
  store/useStudioStore.ts    Estado global (zustand)
  components/                Interfaz: layout, mapa, paneles, modales
    common/lazy.tsx          Carga diferida (lazyNamed, LazyArea) y límite de errores de chunk
    common/prefetch.ts       Precarga en tiempo ocioso
    layout/panels.ts         Pestañas que no están a la vista al arrancar (chunks aparte)
scripts/
  benchmark.ts               npm run bench: tiempos y memoria con capas grandes
  check-bundle.mjs           npm run check:bundle: presupuesto del bundle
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

- Douglas-Peucker (iterativo, sin límite de recursión) y Visvalingam-Whyatt (montículo, O(n log n)), con tolerancia en metros.
- **Modo topológico** (por defecto, con «Preservar topología compartida» o «Preservar bordes exteriores»): la capa se
  descompone en arcos con `topojson-server`; cada arco compartido por varios polígonos se simplifica **una sola vez**
  y lo reutilizan todos, de modo que los vecinos siguen encajando (sin huecos ni solapes), incluso en nudos en T.
  «Preservar bordes exteriores» deja intactos los arcos que pertenecen a un solo polígono (el contorno del conjunto) y
  simplifica solo los bordes compartidos.
- **Modo independiente** (ambas casillas desactivadas): cada geometría por separado; los vecinos pueden divergir.
- **Ajuste de vértices casi coincidentes** (opcional, en metros; 0 = desactivado): el modo topológico solo comparte
  bordes cuyas coordenadas son **exactamente** iguales, y los datos de distintas fuentes suelen diferir por redondeo
  (1e-9° o milímetros). Antes de simplificar, cada vértice se ajusta a un vértice anterior que esté a menos de esa
  distancia (rejilla uniforme, lineal). Solo se mueve sobre vértices existentes (sin promediar), nunca más lejos que la
  tolerancia, y una línea o anillo que colapsaría conserva sus coordenadas originales. **Mueve vértices y el cambio
  queda en la capa**; las métricas indican cuántos se ajustaron. Solo actúa en modo topológico.
- Un anillo que colapsaría (menos de 4 vértices o área nula) conserva su forma original en lugar de degenerar.
  La decisión es por anillo: si colapsa, se restauran sus arcos originales (que pueden ser compartidos).
- Sin el ajuste de vértices, la descomposición en arcos exige que los bordes compartidos tengan **coordenadas
  idénticas**; si difieren por un redondeo, se tratan como bordes distintos. Si la descomposición falla (geometría malformada), se simplifica en
  modo independiente.
- Métricas: vértices antes/después, bytes y % de reducción.
- Se ejecuta en un Web Worker con el mismo código que el hilo principal; si el worker falla, se usa el hilo principal.

### Limpieza

Operaciones: eliminar slivers, corregir autointersecciones, detectar geometrías inválidas, reparar polígonos,
eliminar vacías, eliminar duplicadas, detectar líneas solapadas, unir segmentos, eliminar vértices redundantes y
normalizar geometrías. Los umbrales (hectáreas, metros) son independientes del CRS. También se ejecuta en el worker.

- **Slivers**: cada sliver se **une** (unión de polígonos con `polyclip-ts`) al vecino con el que comparte el borde
  más largo, de modo que el área se conserva y el borde entre ambos desaparece. Los slivers que solo tocan a otros
  slivers se fusionan en rondas posteriores. Un sliver que no toca a ningún polígono se elimina, **y se avisa**: el
  informe de la operación (`applyCleaningDetailed`: `notes` y `warnings`) cuenta cuántos se fusionaron y lista los
  ids de los eliminados (hasta 10); la interfaz lo muestra como aviso, lo anota en la consola de operaciones y en el
  registro de cambios, y se puede deshacer. El vecino recibe la propiedad `_merged_slivers` con los ids absorbidos.
- **Duplicados**: respeta las casillas «comparar geometría» y «comparar atributos» (por defecto, solo geometría).
  Los registros sin geometría no son duplicados entre sí (los trata «eliminar vacías»).
- **Geometrías inválidas / reparar**: revisan todos los anillos (exterior y huecos, también en MultiPolygon): anillo
  con menos de 4 vértices, sin cerrar o con coordenadas no numéricas (esto último solo al detectar).
- **Autointersecciones** (heurística): un vértice repetido en una posición no adyacente indica que el trazado se toca
  o cruza ahí; el vértice de cierre de un anillo no cuenta. La corrección elimina la copia repetida, anillo a anillo
  (los huecos y las demás partes se conservan). No resuelve cruces entre segmentos que no comparten vértice.
- **Líneas solapadas** (solo diagnóstico): dos líneas distintas se consideran solapadas cuando tramos suyos van
  **casi paralelos** (ángulo ≤ 15°) a menos de la tolerancia (la de «Tolerancia de snap», en metros) durante al menos
  2 × tolerancia por par de segmentos y 5 × tolerancia en total. Un cruce con ángulo, un contacto en extremo o en T, o
  un paralelismo a más distancia que la tolerancia **no** cuentan. Se mide exactamente cada par de segmentos contra la
  «cápsula» de radio tolerancia del otro, con una rejilla uniforme como índice (2 500 líneas con 1,25 millones de
  cruces, en menos de 3 s); la longitud en común es aproximada (≈, hasta ~2 × tolerancia de más por cada unión de
  segmentos). Se informa de cada par con su longitud y se marcan ambas líneas. También se detectan los tramos que
  retroceden sobre sí mismos dentro de una línea (parte a parte en un MultiLineString).

### Buffer y Disolver (`services/geometryOpsService.ts`)

- **Buffer**: distancia en **metros reales** sea cual sea el CRS de la capa, con opción de unir los buffers solapados.
  Cada geometría se pasa a WGS84 y se bufferiza (JSTS, un port de JTS) en una proyección azimutal equidistante local
  sobre el elipsoide WGS84 (`proj4 aeqd`), centrada en la propia geometría; después vuelve al CRS de la capa. Los
  tests lo comprueban contra una distancia geodésica independiente (Vincenty): error < 1 cm en EPSG:4326, 3857 y UTM.
  Un modelo esférico (como el de `@turf/buffer`) se desvía hasta ±0,15 %. Radio entre 0 y 1 000 000 m. El resultado
  es una capa nueva con los atributos de origen más `buffer_m`. JSTS (≈ 270 KB, 59 KB gzip) se descarga la primera vez.
- **Disolver**: une los polígonos en uno por cada valor del campo elegido (o todos en uno). El resultado es una capa
  nueva con el campo de agrupación y `_count`; el resto de atributos se descartan. Solo polígonos (los demás se omiten
  y se informa). La unión se hace en árbol equilibrado (divide y vencerás).
- Ambas se ejecutan en el hilo principal; con capas muy grandes pueden bloquear la interfaz unos segundos.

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
deducir** de los números: se asume 30N (28N si las coordenadas caen en Canarias) y se abre un **diálogo de selección
de huso** que, para cada candidato (UTM 29N, 30N, 31N, REGCAN95 27N/28N, WGS 84 28N), muestra dónde caería el centro
de la capa en latitud/longitud. Solo cambia la etiqueta del CRS (no transforma coordenadas); queda anotado en la consola
de operaciones. Con varias capas por confirmar, se van preguntando una a una.
Las transformaciones ETRS89↔WGS84 usan desplazamiento nulo (error submétrico); no hay rejillas NTv2.

### Importación / exportación

| Formato | Importar | Exportar |
|---|---|---|
| GeoJSON / JSON (FeatureCollection, Feature, geometría suelta, varios archivos) | Sí | Sí |
| TopoJSON (`topojson-client` / `topojson-server`, arcos compartidos) | Sí | Sí |
| CSV con geometría WKT (`papaparse`; huecos, `MULTI*`, `Z`, `EMPTY`, `SRID=`) | Sí | Sí |
| KML 2.2 (`@tmcw/togeojson`; exportador propio) | Sí | Sí |
| GPX 1.1 (`@tmcw/togeojson`; exportador propio) | Sí | Sí |
| SVG | No | Sí |
| PNG / JPG (vista actual del mapa, con mapa base, escala y atribución) | No | Sí |

**Shapefile no está soportado ni previsto.** Usar GeoJSON, TopoJSON o CSV+WKT. Tampoco KMZ (KML comprimido): se avisa y hay que descomprimirlo.

**CRS al exportar.** GeoJSON (RFC 7946), KML y GPX son estándares solo WGS84: se escriben **siempre en EPSG:4326**, sin miembro `crs`, y el asistente bloquea el selector de CRS y avisa de qué capas se reproyectarán. El GeoJSON además orienta los anillos por la regla de la mano derecha. CSV y SVG conservan el CRS de la capa y TopoJSON deja elegir. Si el CRS de la capa no es conocido, o salen coordenadas fuera de ±180/±90, se avisa en el asistente y queda en el registro de operaciones.

**KML / GPX.** Importar: siempre WGS84; los objetos anidados (`timespan`, tiempos por vértice) se aplanan o se descartan con aviso. Exportar KML: atributos en `ExtendedData` (como texto; `name` y `description` van a sus campos propios). Exportar GPX: puntos → waypoints, líneas → tracks (rutas si venían de una `rte`), **sin polígonos** (se omiten y se avisa) y solo nombre, descripción, comentario, tipo, símbolo y hora. La importación necesita `DOMParser`, que no existe en workers, así que se hace en el hilo principal.

**Archivo en el worker.** A partir de 5 000 registros el archivo se genera en el worker (progreso y cancelación desde el propio asistente) y vuelve como `ArrayBuffer` transferido. Con varias capas, cada una se reproyecta a WGS84 dentro del worker.

**Vista previa y descarga.** El tamaño que muestra el asistente se estima sin generar el archivo completo: exacto
hasta 2 000 registros y, por encima, extrapolado desde una muestra de 300 registros repartidos por toda la capa
(error < 5 % en GeoJSON, CSV y SVG; en TopoJSON solo el orden de magnitud, porque comparte arcos). El archivo se
genera al pulsar Descargar y es entonces cuando se informa del tamaño real. Cambiar una opción o escribir el nombre
del archivo no vuelve a procesar la capa.

**Imagen (PNG/JPG).** La resolución se elige como múltiplo (1×, 2×, 3×) del tamaño del mapa en pantalla. La escena se
**vuelve a dibujar** a esa resolución (no se amplía una captura): capas, rejilla, texto y barra de escala quedan nítidos;
las teselas raster se piden a mayor zoom (con un máximo de 120 teselas por exportación, para no descargar en masa de
servidores como el de OSM; si no caben, se amplían las de menor zoom); el mapa vectorial se re-renderiza con mayor
`pixelRatio`. Las escalas que superarían el límite de memoria de canvas de los navegadores (16,7 Mpx; iOS Safari) no se
ofrecen. La escala por defecto sigue la densidad de la pantalla (2× si `devicePixelRatio ≥ 1,5`).

### Persistencia del proyecto

El proyecto se guarda con el botón *Guardar* en **IndexedDB** (base `geojson-studio`, almacén `projects`): guarda las
capas como datos estructurados (sin pasar por una cadena JSON) y su cuota es una parte del disco, no los ~5 MB de
`localStorage`. Al guardar se pide al navegador almacenamiento persistente (no desalojable, por mejor esfuerzo).

- **Migración**: un proyecto guardado por versiones anteriores en `localStorage` se copia a IndexedDB al abrir y la copia
  antigua se borra **solo cuando la nueva se ha escrito con éxito**. Un dato corrupto nunca se borra.
- **Respaldo**: si IndexedDB no está disponible (algunos modos privados), se usa `localStorage` con su límite antiguo.
- **Arranque**: el store ya no lee de forma síncrona; `App` muestra «Cargando proyecto…» mientras se hidrata (con un
  tiempo máximo de 4 s tras el cual se abre el proyecto de demostración con un aviso).
- Si no queda espacio, se avisa y el proyecto sigue marcado como modificado.

### Historial

- Undo/redo de hasta **50 pasos** (y un tope de 2 millones de features alcanzables entre todos los pasos; se descartan los
  más antiguos). El registro de cambios guarda 200 entradas.
- **Snapshots por referencia.** El store nunca modifica capas ni features en sitio (siempre crea objetos nuevos y reutiliza
  los que no cambian), así que un snapshot solo guarda *referencias* a lo que existía: crearlo es O(1) y la memoria que
  retiene es solo lo que ya se ha reemplazado. Medido con 50 000 polígonos y 20 ediciones: ~8 MB y 67 ms, frente a
  ~1 GB y 14,6 s con una copia profunda por paso (que con 100 000 polígonos agotaba la memoria).
  **Contrato:** nada puede mutar una capa o feature ya guardada en el store. Los tests congelan el estado en profundidad
  y ejecutan todas las acciones y servicios que alimentan capas: cualquier escritura en sitio lanzaría un `TypeError`.
- Tres tipos de snapshot, para que deshacer una cosa no deshaga otras: *features de una capa* (incluye su CRS y tipo de
  geometría: reproyectar y deshacer es una sola operación coherente), *propiedades de una capa* (nombre, color, opacidad,
  simbología, CRS) y *capas completas* (añadir, duplicar, eliminar, importar).
- Entran en el historial: ediciones de datos, **renombrar, color, opacidad, simbología y «Definir CRS»** (antes no: deshacer
  «Renombrar capa» no cambiaba el nombre y los cambios de estilo no eran deshacibles).
- **Ráfagas:** el mismo cambio sobre la misma capa en menos de 1 s es un solo paso (arrastrar el deslizador de opacidad
  no genera 30 pasos). Ocultar/bloquear capas y la selección no entran en el historial.
- El historial no se guarda con el proyecto: al recargar la página empieza vacío.

### Mapas base

Ver el README. El predeterminado es **OpenStreetMap** (teselas raster). Geoapify requiere
`VITE_GEOAPIFY_API_KEY`; OpenFreeMap se carga bajo demanda con MapLibre GL.

## Rendimiento: qué va al worker y qué no

`postMessage` **copia** los datos en el hilo principal. Con 50 000 / 100 000 polígonos, copiar la capa cuesta ~0,4 / ~1,2 s
(medido con `npm run bench`). Por eso solo va al worker lo que tarda mucho más que eso:

| Operación (50 000 polígonos) | Tiempo | Dónde |
|---|---|---|
| Filtro por expresión | ~35 ms | hilo principal |
| SQL SELECT / UPDATE / DELETE | ~80 / ~40 / ~35 ms | hilo principal |
| Calculadora de campos | ~35 ms | hilo principal |
| Simplificar (topológico) | ~1 s | worker |
| Limpiar | 0,1 – varios s | worker |
| Disolver 5 000 polígonos (50 grupos / todos en uno) | ~1,2 / ~1,4 s | worker |
| Buffer de 5 000 polígonos | ~3,7 s (≈ 0,7 ms por polígono) | worker |

Mover filtro, SQL o calculadora al worker los haría más lentos (la copia cuesta 10× más que el cálculo). Los trabajos del
worker informan del **progreso** (0-100 %), se pueden **cancelar** (se termina el worker, porque un bucle síncrono no se
puede interrumpir de otro modo) y, si el worker no está disponible, se hacen en el hilo principal cediendo el control
cada 50 ms. El trabajo en curso vive en el store (no en un componente): se ve desde cualquier pestaña y solo se admite
uno a la vez. La unión de polígonos se hace por bloques de 64 en una sola pasada (2-5× más rápida que por pares).

## Carga diferida y presupuesto de bundle

Al arrancar solo se descarga el chunk principal (≈ 188 KB gzip). Aparte, bajo demanda: MapLibre (mapas vectoriales,
1 MB), el motor de buffer (JSTS, 270 KB), el motor de uniones (`polyclip-ts`, 43 KB), cada diálogo y cada pestaña de
herramientas que no está a la vista. Pasado el arranque, se precargan en tiempo ocioso de uno en uno (no los motores
pesados; tampoco con ahorro de datos o conexión 2G). Si un chunk no se puede descargar (sin conexión, o la web se
actualizó con la pestaña abierta) aparece un aviso con «Recargar la página» en lugar de una pantalla en blanco.
`npm run check:bundle` (parte de `npm run check` y de la CI) falla si el arranque supera 205 KB gzip, si un chunk
supera su límite o si algo pesado pasa a cargarse al inicio. (El motor de buffer aparece dos veces en `dist/`: una copia
para el hilo principal y otra para el worker, que se empaquetan por separado; cada contexto descarga solo la suya.) Regla para el motor de uniones: antes de la primera unión,
`await loadClipper()` (el worker y los envoltorios `*Async` ya lo hacen).

## Decisiones técnicas

| Tema | Decisión |
|---|---|
| Algoritmos de geometría | Douglas-Peucker, Visvalingam (con montículo) y áreas en TypeScript propio. Unión de polígonos con `polyclip-ts`; buffer con JSTS (`@turf/jsts`) cargado bajo demanda |
| Simplificación topológica | Arcos con `topojson-server` + simplificación propia en metros (no `topojson-simplify`: solo hace Visvalingam y en unidades de coordenada) |
| SQL | Motor propio (sin sql.js) para evitar WASM; suficiente para consultar propiedades |
| Expresiones | AST propio con lista blanca |
| Mapa | Renderer canvas propio; MapLibre GL solo para mapas base vectoriales, cargado bajo demanda |
| Proyecciones | `proj4` |

## Desarrollo

```bash
nvm use            # Node 22 (.nvmrc); mínimo 20
npm ci
npm run dev        # http://localhost:3000
npm run check      # formato + lint + tipos + tests + build + presupuesto de bundle, lo mismo que ejecuta la CI
npm run e2e        # Playwright (necesita `npm run e2e:install` una vez); en la CI es un job aparte
npm run bench      # tiempos y memoria con 50 000 y 100 000 polígonos (BENCH_SIZES=20000,200000 para otros)
```

La CI (`.github/workflows/ci.yml`) tiene dos jobs. **quality**: `npm ci`, `npm audit --omit=dev`, `format:check`, `lint`, `typecheck`, `npm test`, `build` y `check:bundle`. **e2e**: instala Chromium y ejecuta `npm run e2e`; sube el informe de Playwright como artefacto.

**Calidad del código**
- *ESLint* (`eslint.config.js`): `@eslint/js` + `typescript-eslint` + `react-hooks` (`rules-of-hooks` en error, `exhaustive-deps` en aviso; `--max-warnings=0`). Las tres excepciones a `exhaustive-deps` llevan un comentario que explica por qué (`t` es una función de módulo estable; `useT()` solo suscribe al idioma).
- *Prettier* (`.prettierrc.json`): comillas simples, `printWidth` 140. Los `.md` no se formatean.
- *Tests de componentes* (`src/components/__tests__/*.test.tsx`): Testing Library + jsdom, activado por fichero con `// @vitest-environment jsdom`. `src/test/fixtures.ts` da `makeLayer()` y `resetStore()` para empezar cada test con un store limpio. Cubren los modales (confirmación, preferencias, CRS, privacidad), la tabla de atributos y la consola SQL.
- *E2E* (`e2e/*.spec.ts`): se ejecutan contra el **build de producción** (`vite preview`), con el idioma del navegador en `es-ES` y **sin red** (se abortan las peticiones que no son locales). Cada test falla si la app escribe un error en consola. Flujo principal: importar → simplificar → deshacer/rehacer → exportar → reimportar. Para usar un Chromium ya instalado: `PW_CHROMIUM_PATH=/ruta/chromium npm run e2e`.

## Despliegue en Cloudflare Pages

- Build command: `npm run build` · Output directory: `dist`.
- Node: Cloudflare lee `.nvmrc`.
- Variable `VITE_GEOAPIFY_API_KEY` (Settings → Variables and Secrets). Vite la **incrusta en el código público**:
  restríngela por dominio en el panel de Geoapify.
- Tras el primer despliegue, validar la tarjeta social (Open Graph) con el depurador de Facebook y LinkedIn.

## Limitaciones conocidas

1. **Simplificación topológica**: sin el ajuste de vértices, requiere coordenadas idénticas en los bordes compartidos.
   Con el ajuste (opcional) se mueven vértices hasta la distancia indicada.
2. Autointersecciones y operaciones topológicas avanzadas usan heurísticas, no un motor completo. Las líneas solapadas
   usan ángulo y distancia fijos (≤ 15°; tolerancia en metros) y su longitud es aproximada.
3. Filtro, SQL y calculadora de campos se ejecutan en el hilo principal (decisión medida, ver arriba): con cientos de
   miles de registros pueden notarse. **Generar el archivo al exportar** también se hace en el hilo principal: con
   50 000+ registros puede bloquear la interfaz 1-3 s.
4. El buffer cuesta ≈ 0,7 ms por polígono: 50 000 polígonos son del orden de 30 s (en el worker, con progreso y se puede
   cancelar). Un trabajo de más de 20 minutos se aborta por tiempo.
5. La fusión de slivers solo une polígonos que se tocan por un borde (no por un único punto); un sliver sin vecino se
   elimina (con aviso).
6. En UTM/LAEA se ignora el factor de escala de la proyección (≤ 0,04 %) en las herramientas que usan el marco métrico
   (el buffer no depende de él).
7. Sin rejillas NTv2: ED50 no es adecuado para trabajo catastral centimétrico.
8. Imagen a 2×/3×: con muchas teselas raster se limita la descarga a 120 por exportación (las demás se amplían); la
   escala 3× no está disponible en ventanas grandes (límite de memoria de canvas). Si el proveedor de teselas no envía
   cabeceras CORS, el navegador bloquea la exportación (se avisa).
9. El historial no se conserva al recargar y se limita a 50 pasos.
10. El selector de huso solo ofrece los husos registrados en `CRS_REGISTRY`.
11. `proj4` (≈ 300 KB sin minificar con sus dependencias) forma parte del arranque porque el pintado lo necesita de forma
    síncrona.

Ver [ROADMAP.md](./ROADMAP.md) para lo planificado y [THIRD_PARTY.md](./THIRD_PARTY.md) para licencias de terceros.


## Idiomas (i18n) y formatos regionales (l10n)

La interfaz está en **español** (idioma de origen) e **inglés**. Se elige en *Preferencias → Idioma*; si nunca se ha elegido, se usa el idioma del navegador y, si no es uno de los admitidos, español. La elección se guarda en `localStorage` (`geojson-studio-locale`) y actualiza `<html lang>`, el título de la pestaña y las metaetiquetas.

**Cómo funciona** (`src/i18n/`, sin librerías: i18next costaría ~40 KB gzip):

- `locales/es.ts` es la referencia; `locales/en.ts` es un `Record<MessageKey, Message>`, así que **una clave que falte es un error de compilación**. Cada idioma es un trozo aparte: solo se descarga el activo (~18 KB gzip) y cuenta en el presupuesto de arranque.
- `t('clave', { param })` en código normal; `const { t } = useT()` en componentes (se vuelven a pintar al cambiar de idioma). Los mensajes pueden ser plurales (`{ one, other }` + parámetro `count`, con `Intl.PluralRules`) o llevar etiquetas (`<b>…</b>`) que se pintan con `<Trans k="clave" tags={{ b: … }} />`, para que el traductor pueda mover el énfasis donde su idioma lo necesite.
- Los textos en **constantes de módulo** (pestañas, listas) guardan la clave con `msg('clave')` y se traducen al pintar: `t(item.label)`.
- El **worker** recibe el idioma en cada trabajo, así que sus avisos (limpieza, exportación) llegan ya traducidos.
- `i18n/format.ts` (l10n): números, porcentajes, fechas, listas y ordenación según idioma **y región** (un navegador en `es-MX` o `en-US` usa su variante). Los archivos exportados **nunca** se localizan: GeoJSON, CSV, WKT y KML siempre usan `.` y fechas ISO.

**Añadir un idioma:** (1) añadirlo a `LOCALES` y a `loaders` en `i18n/index.ts` y al tipo `Locale`; (2) crear `locales/xx.ts` con todas las claves (el compilador dice cuáles faltan); (3) añadir `content/privacy.xx.md` y su entrada en `PrivacyModal`. Los tests comprueban que no falte ninguna clave, que cada mensaje conserve los mismos `{marcadores}`, que no haya claves muertas y que nadie escriba texto en español directamente en el código.

**Qué no se traduce, a propósito:** los datos del proyecto de demostración (nombres de distritos, capas), los nombres de producto (Geoapify, OpenFreeMap…), los códigos EPSG, los errores internos de programación, y el texto de los avisos y del historial *ya generados* (se guardan en el idioma en que se crearon). La política de privacidad inglesa es una traducción de cortesía: **conviene que su titular la revise**. No hay idiomas de derecha a izquierda: el diseño no está preparado.
