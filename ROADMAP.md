# GeoJSON Studio · Revisión y hoja de ruta

_Revisión del 3 de diciembre de 2026 · actualizada tras la tercera pasada._

## 1. Estado tras la revisión

| Comprobación | Antes | Ahora |
|---|---|---|
| `npm run lint` (tsc) | 4 errores | OK, con `strict: true` |
| `npm test` | 1 suite rota (no cargaba) | 37 tests, 6 suites |
| `npm run build` | OK | OK |
| `npm audit` | oculto por `.npmrc` (3 vulnerabilidades, 2 críticas, solo dev) | 0 |
| Dependencias de producción | 14 (7 sin usar) | 7 |

### Fallos corregidos

**Pérdida o corrupción de datos**
- **TopoJSON, importación:** el decodificador propio ignoraba `transform` (cuantización) y decodificaba mal los arcos invertidos. Cualquier TopoJSON "normal" (mapshaper, topojson-server) salía como basura cerca de (0,0). Ahora usa `topojson-client`.
- **Exportación con CRS proyectado:** la fuente estaba fijada a EPSG:4326, así que una capa en UTM exportada a otro CRS se reproyectaba como si fueran grados. Se añade `sourceCrs` y, con alcance "todas las capas", cada capa se lleva a WGS84 antes de unirlas. El CRS por defecto ya no puede quedar en un valor no soportado.
- **CSV ↔ WKT:** el importador solo entendía `POINT`, `LINESTRING` y el anillo exterior de `POLYGON`. Todo `MULTI*` y los huecos se perdían en silencio, incluso en un CSV exportado por la propia app. Parser WKT nuevo (huecos, `MULTI*`, `Z`, `EMPTY`, `SRID=`, `GEOMETRYCOLLECTION`).
- **CSV:** `007` pasaba a `7` (códigos postales, ids); los saltos de línea dentro de comillas rompían filas. Ahora se parsea con `papaparse` y se conservan los ceros a la izquierda.
- **TopoJSON, exportación:** generaba un arco por geometría (sin compartir) y el `bbox` salía en el CRS original. Ahora usa `topojson-server`.
- **Duplicar registros:** el id usaba los 4 últimos dígitos de `Date.now()` y podía colisionar. Ahora es único dentro de la capa.
- **Guardado local:** una excepción de cuota de `localStorage` dejaba la acción rota sin avisar. Ahora devuelve error y muestra un aviso.

**Evaluador de expresiones**
- `properties.x` / `p.x` solo funcionaba si la expresión no contenía `Math.` (p. ej. `Math.round(properties.pop/1000)` fallaba). El atajo vive ahora en el evaluador.
- Acceso a propiedades endurecido (solo propiedades propias; bloqueados `__proto__`, `constructor`, `prototype`).
- Un filtro vacío devuelve error en vez de "coincide todo".

**Otros**
- El worker dejaba peticiones colgadas 60 s si fallaba; ahora las rechaza al instante y la app usa el cálculo en hilo principal.
- Tipos del worker corregidos y código muerto eliminado en `cleanAsync`.
- Atribución "© OpenStreetMap contributors" cuando se usan sus teselas (obligatoria por licencia).
- Texto de privacidad y README ahora mencionan las peticiones a Google Fonts y OSM.
- Eliminado un JPG de 737 KB que no usaba nada y el plugin que lo copiaba a `dist`.
- `.npmrc` y CI sin `legacy-peer-deps` (`npm ci` funciona limpio); `vite`, `tailwind` y plugins pasan a `devDependencies`; `vitest` 3 → 5.

## 2. Qué NO he podido comprobar

- Solo hice una prueba de humo en navegador (carga, sin errores de consola, abre el asistente de exportación). No recorrí a mano cada herramienta.
- El worker se probó en Chromium con mensajes directos (simplificar y limpiar 60 features), no a través de la interfaz.

## 3. Hoja de ruta

### Fase 0 · Antes de publicar (días)
1. ~~**Proveedor de teselas.**~~ Hecho: OSM se mantiene, más Geoapify (con clave) y OpenFreeMap. Pendiente: la política de OSM no permite uso intensivo en producción; si crece el tráfico, hacer de Geoapify/OpenFreeMap el mapa base por defecto.
2. ~~**Open Graph.**~~ Hecho: URLs absolutas de `https://geojson-studio.pages.dev/`, `og:url`, canonical e imagen reducida de 1 MB a 124 KB (JPG). Tras desplegar, validar con el depurador de Facebook/LinkedIn.
3. ~~**Restos de AI Studio.**~~ Hecho: eliminado `metadata.json`; `.env.example` documenta ahora la clave de Geoapify.
4. ~~**`LICENSE`**~~ Hecho (licencia no comercial). Pendiente: actualizar `DOCUMENTATION.md`, que aún habla del origen en AI Studio, y revisar que las licencias de las dependencias sean compatibles con la tuya.
5. **CI:** ~~`npm audit --omit=dev` y `.nvmrc`~~ (hecho en la segunda pasada). Falta el despliegue a Cloudflare Pages.

### Fase 1 · Corrección geoespacial (1–2 semanas)
1. ~~**Operaciones en CRS proyectado.**~~ Hecho: simplificación, limpieza y selección trabajan en metros (hectáreas para áreas) con un marco métrico por capa; identificar/rectángulo/polígono convierten al CRS de la capa. Tests de equivalencia entre 6 CRS. Limitación: en UTM/LAEA se ignora el factor de escala de la proyección (≤ 0,04 %).
2. ~~**Detección de CRS al importar.**~~ Hecho (GeoJSON y CSV): CRS declarado, o deducido por magnitud con aviso; nueva acción «Definir CRS (sin transformar)». Pendiente: el huso UTM no se puede deducir de los valores, se asume 30N (28N en Canarias).
3. **Simplificación.** ~~Unificar worker y servicio~~ (hecho: el worker ejecuta ahora el código del servicio; antes, con 50 o más features, ignoraba `preserveTopology` / `preserveBorders` y el resultado dependía del tamaño de la capa; hay test de paridad). Pendiente: Visvalingam es O(n²) por los `splice`, y la "topología" actual solo bloquea vértices compartidos; para simplificar arcos compartidos de verdad, `topojson-simplify`.
4. ~~**CRS adicionales.**~~ Hecho con `proj4`: 4083, 4082, 4081, 32628, 4258, 3035 y 3042. Las transformaciones ETRS89↔WGS84 usan desplazamiento nulo (error submétrico); no hay rejillas NTv2, así que no es adecuado para trabajos catastrales que exijan precisión centimétrica con datums antiguos (ED50).
5. **Tests de `geospatialService`**: cubierta la parte CRS-dependiente (simplificar, slivers, vértices redundantes, merge); faltan duplicados, solapes y geometrías inválidas.

### Fase 2 · Robustez y rendimiento (2–3 semanas)
1. **Capas grandes:** pruebas con 50 000+ features. ~~Limpieza en el worker~~ (hecho, verificado en Chromium); pendiente mover filtro y SQL.
2. **Vista previa de exportación:** regenera todo el texto en cada cambio de opción. Aplicar debounce y mostrar solo un extracto.
3. **Historial:** límite de 20 pasos con copia completa de features en cada uno. Valorar parches (immer) y deshacer también cambios de estilo. ~~Limitar `changelog`~~ (hecho: 200 entradas).
4. **Persistencia:** `localStorage` tiene unos 5 MB; pasar a IndexedDB. (Las preferencias `autoSaveLocal` y `snapToGrid`, que nada usaba, ya están eliminadas.)
5. **Mapa:** `MapViewport.tsx` (más de 1000 líneas) es un renderer canvas propio con su gestor de teselas. Evaluar MapLibre GL si se quiere zoom suave, rotación o vector tiles.
6. ~~Colisiones de id de capa~~ (hecho: `crypto.randomUUID()`).

### Fase 3 · Producto (1–2 meses)
1. **Más formatos:** Shapefile (zip), KML/GPX, GeoPackage; exportación a GeoJSON RFC 7946 estricto (siempre WGS84) avisando cuando el CRS no lo sea.
2. **Edición de geometría** (mover vértices, dibujar), con snap real.
3. **Accesibilidad e i18n:** teclado y ARIA en modales y tablas; textos en un catálogo (hoy todo está en español en el código).
4. **Estilo y simbología:** más clasificaciones, leyenda exportable, exportar mapa como PNG/PDF.

### Pendiente detectado en la tercera pasada
- **Buffer y Disolver** eran botones que solo registraban un aviso: ahora aparecen desactivados («próximamente»). Necesitan un motor geométrico real (p. ej. `@turf/buffer` / `polyclip-ts`); con los CRS proyectados, el buffer debe calcularse en metros. «Separar multipart» sí se ha implementado.
- La exportación a imagen usa la resolución de la ventana del mapa; añadir factor de escala (2×/3×) requiere repintar el lienzo a mayor resolución.
- Probar Geoapify y OpenFreeMap con red real (en este entorno no había acceso a internet): especialmente CORS de las teselas de Geoapify, necesario para exportar PNG/JPG con ese mapa base.
- El bundle principal creció de 520 a 675 KB por `proj4` (el worker, a 157 KB); MapLibre (1 MB) se carga solo bajo demanda.

### Calidad continua
- ESLint + Prettier (no hay ninguno).
- Tests de componentes (Testing Library) y un E2E con Playwright en CI: importar → simplificar → exportar → reimportar.
- Subir `chunkSizeWarningLimit` solo cuando haya motivo: ahora a 2000 oculta avisos de tamaño del bundle.
