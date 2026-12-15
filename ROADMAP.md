# GeoJSON Studio · Hoja de ruta

_Actualizada el 10 de diciembre de 2026 tras ejecutar las Fases 0, 1 (sin 1.5) y 2 (sin 2.7)._

**Cómo leer el coste.** Es esfuerzo estimado de una persona con el código ya conocido, en días de trabajo efectivo (no de calendario). Tamaños: **S** ≤ 1 día · **M** 2–5 días · **L** 1–3 semanas · **XL** > 3 semanas. Son estimaciones, no medidas: las de Fase 3 tienen mucha incertidumbre.

---

## 1. Estado verificado

Ejecutado desde cero con `npm ci` y `npm run check`:

| Comprobación | Resultado |
|---|---|
| `npm run lint` (ESLint, 0 avisos) · `npm run typecheck` (tsc estricto) · `npm run format:check` | OK |
| `npm test` | **416 tests, 28 suites**, en verde (371 antes de Q.2; 73 al empezar la Fase 1) |
| `npm run build` | OK · arranque: **un solo chunk de 611 KB (193 KB gzip) + un paquete de idioma de 17 KB gzip**; worker 187 KB; `togeojson` 13 KB aparte (bajo demanda); bajo demanda: MapLibre 1 057 KB, JSTS 271 KB, motor de uniones 43 KB, y un chunk por diálogo y pestaña (< 21 KB cada uno) |
| `npm run check:bundle` (nuevo) | OK · presupuesto de arranque 205 KB gzip; comprueba además que nada pesado se cargue al inicio |
| `npm audit --omit=dev` | 0 vulnerabilidades |
| Licencias de producción | Sin copyleft fuerte; JSTS bajo EDL-1.0 (ver `THIRD_PARTY.md`) |
| Prueba en navegador (Chromium con Playwright, 27 comprobaciones) | Todas correctas, sin errores de ejecución: carga diferida y precarga, Web Worker real con módulos dinámicos, buffer/disolver/limpieza en el worker, progreso y cancelación, guardado en IndexedDB y recarga, migración desde localStorage, deshacer un cambio de estilo, política de privacidad, tamaño estimado y PNG a 2× y 3× con las dimensiones exactas. Esa pasada manual sigue sin estar en el repositorio; Q.3 añade una suite de 9 flujos nueva (ver abajo) |

## 2. Decisiones de producto

- **OpenStreetMap es el mapa base predeterminado** y se mantiene así. Geoapify y OpenFreeMap quedan como alternativas.
- **Shapefile queda descartado**: no se importará ni exportará.
- `VITE_GEOAPIFY_API_KEY` ya está configurada en Cloudflare.

## 3. Fase 0 · Hecho

| # | Qué se hizo |
|---|---|
| 0.1 | Eliminados `metadata.json` (con la capacidad de Gemini), `src/assets/` (JPG de 737 KB sin uso) y `public/og-image.png` (1 MB sin uso). `.env.example` reescrito con `VITE_GEOAPIFY_API_KEY`. `.npmrc` sin `legacy-peer-deps` ni `audit=false`; el CI usa `npm ci` normal, `npm audit --omit=dev` y `.nvmrc` (Node 22). Comprobado que `npm ci` pasa limpio |
| 0.3 | `DOCUMENTATION.md` reescrito (estaba muy desfasado: hablaba de Turf, 30 snapshots, workers sin cablear). README sin el relato de AI Studio, con el SVG como solo exportación y una sección de despliegue |
| 0.4 | Comprobado que OSM ya era el predeterminado (`basemap: 'osm-tiles'`); no se toca. El aviso de privacidad decía que OSM se pedía «solo si eliges» ese mapa, lo cual era falso al ser el predeterminado; corregido, y ahora menciona también Geoapify y OpenFreeMap |
| 0.5 | `THIRD_PARTY.md` con licencias de dependencias (9 directas, 40 en total) y condiciones de los servicios de mapas y fuentes |
| 0.6 | Retirado el código muerto de Shapefile (`fileService.ts`, tipo `ExportFormat`) y el texto de «Acerca de» que lo anunciaba. **Rectifico lo dicho en la versión anterior:** el asistente de exportación nunca mostraba Shapefile; era código muerto y publicidad en «Acerca de», no una opción engañosa en el exportador |
| 0.2 | Despliegue en Cloudflare Pages correcto y clave de Geoapify restringida al dominio (confirmado por ti) |
| 0.7 | La política de privacidad (`Privacidad.md`) está integrada en el aviso de privacidad de la app como texto propio (`src/content/privacidad.md`), con un renderizador Markdown pequeño y seguro (sin HTML inyectado; solo enlaces http, https y mailto) y probado con el documento real |

### Fase 0 · Pendiente (decisión tuya)

| # | Tarea | Qué se hace | Coste |
|---|---|---|---|
| 0.8 | Alcance de la política de privacidad | Tu documento describe la **analítica de tu sitio web** (IP, navegador, URL, hash de sesión, Cloudflare Workers/D1), pero **esta app no carga ningún script de analítica** (`index.html` solo tiene el de la propia app). Hay que decidir si la política debe decir otra cosa para la app (p. ej. «no recoge datos») o si la app debe llevar ese script. El aviso de la app ya explica, encima del documento, qué peticiones hace el navegador a terceros (OSM, Google Fonts, Geoapify, OpenFreeMap) y que los datos no salen del equipo | **S** · 0,25 d (necesita tu decisión) |

## 4. Fases 1 a 3 y calidad

### Fase 1 · Corrección geoespacial — hecha, salvo 1.5

| # | Qué se hizo |
|---|---|
| 1.1 | **Buffer y Disolver reales.** Buffer en metros reales en cualquier CRS (JSTS en proyección azimutal equidistante local sobre el elipsoide WGS84; error < 1 cm contra una distancia geodésica independiente), con opción de unir solapes. Disolver por campo o todo en uno, con `polyclip-ts`. **Fusión de slivers real**: unión con el vecino que comparte el borde más largo (antes solo anotaba una propiedad y descartaba la geometría, y ni siquiera comprobaba que se tocaran) |
| 1.2 | **Simplificación topológica real.** Los arcos compartidos se simplifican una vez y se reutilizan (incluye nudos en T); «Preservar bordes exteriores» ahora significa algo (los arcos de un solo polígono no se tocan). Visvalingam pasa de O(n²) a O(n log n); Douglas-Peucker es iterativo (sin límite de pila) |
| 1.3 | **Tests de limpieza** (40 nuevos, 19 de ellos fallan contra el código original) y los fallos que destaparon, ya corregidos: ver abajo |
| 1.4 | **Selector de huso UTM al importar.** Diálogo que muestra, para cada huso candidato, dónde cae el centro de la capa; varias capas se preguntan una a una |
| 1.6 | **Ajuste de vértices casi coincidentes** antes de simplificar (opcional, en metros, 0 = desactivado). Vértices a menos de esa distancia se ajustan a uno anterior para que vecinos con ruido de redondeo compartan exactamente el mismo borde; solo mueve sobre vértices existentes y nunca más que la tolerancia. Las métricas indican cuántos se ajustaron |
| 1.7 | **Aviso de slivers eliminados sin vecino.** La limpieza devuelve un informe (`notes`/`warnings`) con cuántos se fusionaron y los ids de los eliminados; la UI lo muestra como aviso, lo anota en el log y en el registro de cambios |
| 1.8 | **Líneas solapadas entre features distintas.** Detecta pares de líneas que van por el mismo trazado (casi paralelas, a menos de la tolerancia) con un índice de rejilla; informa de cada par con su longitud en común |

Fallos del código original que aparecieron al escribir los tests de 1.3 y que **ya están corregidos**:

- `fix-self-intersections` marcaba **todos** los polígonos (el vértice de cierre repite el primero) y, al aplicarse, fusionaba exterior y huecos en un único anillo: **se perdían los huecos**.
- Eliminar duplicados comparaba cada par con `JSON.stringify` (O(n²)): 20 000 registros tardaban ~32 s; ahora < 2 s.
- Las casillas «comparar geometría» y «comparar atributos» de la UI **no hacían nada**; ahora funcionan.
- Dos registros sin geometría se consideraban duplicados entre sí.
- «Detectar inválidas» solo miraba el anillo exterior: ahora revisa también huecos y las partes de un MultiPolygon, y detecta coordenadas NaN/infinitas.
- Una línea cerrada se marcaba como autointersección.
- El chequeo de «tramo que retrocede» aplanaba las partes de un MultiLineString y unía el final de una parte con el inicio de la siguiente (falsos positivos); ahora revisa cada parte por separado.
- El cliente del worker copiaba la configuración de simplificación campo a campo (un campo nuevo se perdía en silencio en capas de ≥ 50 registros); ahora pasa la configuración completa.

### Fase 1 · Pendiente

| # | Tarea | Qué se hace | Coste |
|---|---|---|---|
| 1.5 | _(Condicional)_ Rejillas NTv2 para ED50 | Solo si se necesita precisión centimétrica con datums antiguos (catastro). Hoy el error es submétrico con ETRS89↔WGS84 | **L** · 5–10 d |

### Fase 2 · Robustez y rendimiento — hecha, salvo 2.7 (decisión)

En varios puntos **no he hecho lo que el plan decía, porque la medición lo desaconsejaba**. Están marcados.

| # | Qué se hizo |
|---|---|
| 2.1 | **Medido primero.** Pasar la capa a un worker cuesta ~0,4 s (50 000 polígonos) y ~1,2 s (100 000), porque `postMessage` copia los datos en el hilo principal; filtro, SQL y calculadora tardan 35–123 ms. **Mover filtro y SQL al worker los habría hecho más lentos, así que NO lo he hecho** (queda documentado con las cifras). Sí se han movido **Buffer y Disolver**, que tardaban 3–11 s con solo 5–10 mil polígonos, con **progreso**, **cancelación real** (se termina el worker) y respaldo en el hilo principal. La unión de polígonos va por bloques de 64 (2–5× más rápida): disolver 5 000 polígonos pasó de 2,4 → 1,2 s y de 4,3 → 1,4 s; 10 000, de 10,7 → 3,1 s. Nuevo `npm run bench` (tiempo y memoria con 50 000 y 100 000 polígonos) y tests con capas de 50 000 |
| 2.2 | El asistente no tenía texto de vista previa: **generaba el archivo entero en cada cambio de opción (incluso al teclear el nombre)** solo para mostrar un tamaño. Ahora se estima por muestreo (exacto hasta 2 000 registros; error < 5 % en GeoJSON/CSV/SVG) y el tamaño real se calcula al descargar. Tampoco se reproyecta toda la capa hasta ese momento |
| 2.3 | **Snapshots por referencia, no parches con `immer`** (decisión mía, ver abajo). Cada paso del historial pasó de copiar la capa entera a guardar referencias: con 50 000 polígonos y 20 ediciones, de **~1 GB y 14,6 s** (con 100 000 se agotaba la memoria) a **~8 MB y 67 ms**. Hasta 50 pasos. Ahora también son deshacibles **renombrar, color, opacidad, simbología y «Definir CRS»**; arrastrar un deslizador cuenta como un solo paso |
| 2.4 | **Guardado en IndexedDB** (sin dependencia nueva: ~150 líneas propias), con migración automática desde `localStorage` (la copia antigua se borra solo tras confirmar la nueva), respaldo en `localStorage` si no hay IndexedDB, petición de almacenamiento persistente y pantalla de carga mientras se hidrata. Probado también con 6 MB (por encima del límite antiguo) |
| 2.5 | **Exportar imagen a 1×, 2× y 3×**, repintando la escena a esa resolución (no ampliando una captura): teselas raster a mayor zoom con un tope de 120 por exportación, mapa vectorial con mayor `pixelRatio`, y solo se ofrecen las escalas que caben en el límite de memoria de canvas. Probado: el PNG tiene exactamente las dimensiones que anuncia el diálogo |
| 2.6 | **Carga diferida.** Chunk de arranque de 747 → 594 KB (−20 %; 226 → 188 KB en gzip, −17 %) y worker de 217 → 178 KB: diálogos y pestañas en chunks aparte (con precarga en tiempo ocioso, que respeta el ahorro de datos) y el motor de uniones solo al usarlo. Si un chunk no baja (sin conexión o web actualizada con la pestaña abierta) sale un aviso con «Recargar», no una pantalla en blanco. **`chunkSizeWarningLimit` queda en 1 100 KB y no más bajo**: MapLibre (1 MB, indivisible y diferido) dispararía el aviso en cada build; en su lugar `npm run check:bundle` (en la CI) vigila el arranque y cada chunk |
| 2.8 | **Medido primero** (`npm run bench`): exportar 50 000 polígonos cuesta 0,8–2,1 s según el formato (100 000: 1,4–3,6 s) frente a 0,3 s (0,65 s) de copiar la capa al worker, así que aquí sí compensa. El archivo se genera en el worker (mensaje `export`), con **progreso** y **cancelación** reales, y vuelve como `ArrayBuffer` **transferido** (sin copia ni cadena gigante en el hilo principal). Con varias capas (`Todas`) cada una se reproyecta a WGS84 dentro del worker, no antes. Por debajo de 5 000 registros se genera directo (la copia y el viaje costarían más). Mientras se genera, el modal tapa el indicador del pie, así que el botón **Cancelar exportación** está dentro del modal y el botón de descarga muestra el porcentaje. Para no inflar el worker (216 → 185 KB, límite 200) la generación de texto salió de `fileService` a `core/export/generate.ts` |

Dónde me he desviado y por qué:

- **2.1:** no se mueven filtro/SQL (más lentos con worker, medido). Si algún día se quisiera, habría que mantener la capa viva dentro del worker para no copiarla en cada operación.
- **2.3:** el plan decía «parches con immer». El store ya actualiza de forma inmutable, así que guardar referencias consigue lo mismo (memoria proporcional a lo que cambia) sin reescribir los ~50 setters para usar borradores de immer. Lo que lo hace seguro es un contrato (nada muta datos del store) que los tests hacen cumplir congelando el estado en profundidad.
- **2.4:** no se usa `idb-keyval`: el módulo propio es corto y permite la migración segura y el respaldo.

Fallos que aparecieron por el camino y ya están corregidos:

- Deshacer «Renombrar capa» **no cambiaba el nombre** (el snapshot solo guardaba las features).
- Deshacer una **reproyección** dejaba las coordenadas antiguas con la etiqueta de CRS nueva (capa inconsistente).
- El estado del trabajo en curso vivía en el componente de la pestaña: **al cambiar de pestaña y volver se perdían el progreso y el botón Cancelar** y se podía lanzar un segundo trabajo. Lo detectó la prueba en navegador. Ahora vive en el store, hay un indicador global con «Cancelar trabajo» y solo se admite un trabajo a la vez.

### Fase 3 · 3.2 y 3.3 hechas

| # | Qué se hizo |
|---|---|
| 3.2 | **KML y GPX** (importar y exportar). **No he usado `tokml`** como decía el plan: arrastra `strxml`, que declara `tap@0.4` como dependencia **de producción** (100+ paquetes y 10 avisos de seguridad, 3 críticos), con lo que `npm audit --omit=dev` de la CI fallaba. El exportador KML/GPX es propio (≈ 100 líneas, sin dependencias ni DOM, así que corre también en el worker). Importación con `@tmcw/togeojson` (sin dependencias, 4,4 KB gzip, **cargado bajo demanda**; `@xmldom/xmldom` solo en tests). Límites, todos avisados al usuario: GPX no tiene polígonos (se omiten y se cuentan) y solo conserva nombre, descripción, comentario, tipo, símbolo y hora; los tiempos por vértice de un track no se conservan al importar; KMZ se rechaza con un mensaje claro; en KML los atributos viajan como texto (`ExtendedData`) |
| 3.3 | **GeoJSON RFC 7946 estricto**. GeoJSON, KML y GPX se escriben **siempre en WGS84**, sin miembro `crs`, con los anillos orientados por la regla de la mano derecha (exterior antihorario, huecos horarios). El selector de CRS queda bloqueado para esos formatos y el asistente avisa, con el nombre de cada capa, cuáles se reproyectarán; también se avisa si el CRS es desconocido (no se puede reproyectar) o si salen coordenadas fuera del rango WGS84 / NaN. **Consecuencia:** ya no se puede exportar GeoJSON en un CRS proyectado con el miembro `crs` antiguo; para eso queda TopoJSON, CSV o SVG |

### i18n y l10n (petición aparte) — hecha

| # | Qué se hizo |
|---|---|
| i18n | Motor propio de ~100 líneas (`src/i18n`), 757 mensajes tipados en español e inglés, plurales con `Intl.PluralRules`, etiquetas en mensajes (`<Trans>`), un trozo por idioma, idioma propagado al worker y política de privacidad en ambos idiomas. Un codemod con el compilador de TypeScript extrajo los textos; lo que no podía tocar con seguridad (constantes de módulo, frases partidas por etiquetas, nombres de CRS y mapas base) se hizo a mano |
| l10n | Números, fechas, listas y ordenación con `Intl` según idioma y región; `ñ` ordena como en español; los archivos exportados nunca se localizan |
| Calidad | 24 tests nuevos: claves y `{marcadores}` idénticos en todos los idiomas, sin claves muertas, **ningún texto en español escrito en el código**, componentes reales renderizados en ambos idiomas |

### Fase 2 · Pendiente

| # | Tarea | Qué se hace | Coste |
|---|---|---|---|
| 2.7 | _(Decisión)_ Mapa propio vs MapLibre | `MapViewport.tsx` es un renderer canvas propio; MapLibre ya se carga para el mapa vectorial. Decidir si unificar para ganar zoom suave y rotación. Probablemente no compense hasta tener edición de geometría | **L** · 5–10 d si se hace |
| 2.9 | _(Nuevo, opcional)_ Buffer más rápido | Cuesta ≈ 0,7 ms por polígono (50 000 ≈ 30 s). Reutilizar convertidores de `proj4` y repartir el trabajo entre 2–4 workers | **M** · 2–3 d |
| 2.10 | _(Nuevo, opcional)_ Cargar `proj4` bajo demanda | Pesa ≈ 300 KB sin minificar con sus dependencias y está en el arranque porque el pintado lo necesita de forma síncrona. Exigiría precargarlo al importar una capa que no esté en WGS84 | **M** · 2–3 d, con riesgo |
| 2.11 | _(Nuevo, opcional)_ Autoguardado e historial persistente | Guardar solo (con un tiempo de espera tras el último cambio) y conservar el historial al recargar | **S–M** · 1–2 d |

### Fase 3 · Producto (≈ 6–8 semanas con edición de geometría; muy incierto)

| # | Tarea | Qué se hace | Coste |
|---|---|---|---|
| 3.1 | ~~Shapefile~~ | Descartado por decisión de producto | — |
| 3.4 | GeoPackage | Requiere SQLite en WASM (`sql.js`, cientos de KB) y cargarlo bajo demanda. Solo si hay demanda real | **L** · 5–10 d |
| 3.5 | Edición de geometría | Mover vértices, dibujar, borrar, con snap real al índice espacial y undo integrado (depende de 2.3). Es la tarea más grande del proyecto | **XL** · 15–20 d |
| 3.6 | Accesibilidad | Teclado y ARIA en modales y tabla de atributos (hoy hay ARIA en solo 7 ficheros), foco gestionado, contraste | **M** · 4–5 d |
| 3.7 | Internacionalización | Todos los textos están en español dentro del código. Extraer a un catálogo y añadir inglés | **M** · 4–5 d |
| 3.8 | Simbología | Más clasificaciones, leyenda exportable, exportar mapa a PDF | **M–L** · 5–10 d |

### Calidad continua — hecha (Q.1–Q.3)

| # | Qué se hizo |
|---|---|
| Q.1 | **ESLint + Prettier** enganchados a `npm run check` y a la CI. ESLint con `typescript-eslint` y `react-hooks`, sin avisos permitidos. Encontró 22 errores reales que se corrigieron: 11 imports y variables sin uso (incluido un estado `previewing` de Simplificación que se escribía y no se leía nunca), 4 `any` en el evaluador de expresiones (ahora tipados), un `try/catch` que solo relanzaba, 3 asignaciones inútiles, y un `throw` sin `cause`. Tres avisos de `exhaustive-deps` eran falsos positivos (`t` es estable) y se silencian con comentario. Prettier se aplicó a todo el código una vez (90 ficheros); el test de «ningún texto en español en el código» miraba una línea y se ha hecho robusto al formato multilínea |
| Q.2 | **45 tests de componentes** con Testing Library + jsdom: `ConfirmDialog`, `PreferencesModal`, `CrsSelectModal`, `PrivacyModal` (12), `AttributeTable` (19: orden, búsqueda, paginación, ventana virtual, selección, edición de celdas, borrado con confirmación y deshacer) y `SqlConsole` (14: SELECT/UPDATE/DELETE, errores, capa bloqueada, autocompletado). No se probó `ExportWizardModal` (ver más abajo) |
| Q.3 | **Suite E2E con Playwright** (`e2e/`, `npm run e2e`, job `e2e` de la CI): 9 tests. Flujo principal importar → simplificar → deshacer/rehacer → exportar GeoJSON → reimportar, comprobando el número de vértices en el archivo descargado; importación fallida y CSV; guardar en IndexedDB y recargar (botón y Ctrl+S); idioma que sobrevive a la recarga; recorrido de las pestañas. Corre contra el build de producción, sin red, y falla si hay errores de consola |

**Pendiente de Q:** el asistente de exportación no tiene tests de componente (es el modal más grande y depende del worker y del canvas; lo cubre el E2E de GeoJSON). Del recorrido manual de 27 comprobaciones no están en la suite el progreso/cancelación de trabajos al cambiar de pestaña, el PNG a 2×/3× ni la migración desde localStorage.

---

## 5. Resumen de coste (lo que queda)

| Bloque | Estimación |
|---|---|
| Fase 0 (decisión 0.8) | ≈ 0,25 días |
| ~~Calidad (Q.1–Q.3)~~ | hecha |
| **Hasta tener una v1 sólida** | **≈ 0,25 días (solo la decisión 0.8)** |
| Opcionales: 2.9, 2.10, 2.11 | ≈ 5–8 días |
| Fase 3 (sin shapefile ni GeoPackage) | ≈ 6–8 semanas |

## 6. Orden recomendado

1. **Decidir 0.8** (qué debe decir la política para esta app) y publicar. Antes de abrirla: la clave de Geoapify ya está restringida.
2. ~~Q.1 a Q.3~~ hechas. **Antes de fiarte de la suite E2E, ejecútala una vez en tu máquina o en la CI** (ver sección 8).
3. Con 2.8, 3.2, 3.3 y la calidad ya hechas, lo siguiente es **3.5** (edición de geometría) o los opcionales.
4. 2.9–2.11 solo si los usuarios trabajan con capas de decenas de miles de registros o piden autoguardado.

## 7. Limitaciones conocidas que se aceptan

- En UTM/LAEA se ignora el factor de escala de la proyección (≤ 0,04 %).
- Sin rejillas NTv2, ED50 no es adecuado para trabajo catastral centimétrico (ver 1.5).
- El historial no sobrevive a recargar la página y se limita a 50 pasos (ver 2.11).

## 8. Qué no he podido comprobar

- **La suite E2E de Playwright (Q.3) no se ha ejecutado.** El entorno donde la escribí no podía descargar el navegador de Playwright y un Chromium alternativo no arrancaba. Sí está comprobado que compila, pasa ESLint y que `playwright test --list` encuentra los 9 tests, y los textos y selectores se contrastaron con el código, pero **es probable que algún selector necesite ajuste en la primera ejecución real**. Los tests de componentes (Q.2), ESLint, Prettier, tsc, el build y el presupuesto de bundle sí se ejecutaron y pasan.
- **Con internet real:** teselas de OSM, Geoapify (CORS al exportar PNG/JPG) y OpenFreeMap. El entorno de pruebas no tiene red: la exportación a 2×/3× se probó sin fondo de teselas, y el re-render del mapa vectorial a mayor resolución (`setPixelRatio` de MapLibre) **no se ha probado**.
- **Dispositivos reales:** los límites de memoria de canvas (p. ej. iOS Safari) son los publicados, no medidos. La memoria y los tiempos del benchmark son de Node, no del navegador.
- El despliegue en Cloudflare lo has confirmado tú; no he podido probarlo.
- Los costes son estimaciones por analogía, no medidas. Los de 3.5 y 3.8 son los menos fiables.
