# GeoJSON Studio

Editor geoespacial profesional que funciona **íntegramente en el navegador**.

- Importación de GeoJSON, TopoJSON, CSV (WKT), KML y GPX; exportación a GeoJSON (RFC 7946, siempre WGS84), TopoJSON, CSV, SVG, KML, GPX, PNG y JPG
- Simplificación Douglas-Peucker y Visvalingam-Whyatt, con modo topológico (los bordes compartidos entre polígonos vecinos se simplifican una sola vez) y ajuste opcional de vértices casi coincidentes
- Limpieza de geometrías; los slivers se unen de verdad al vecino con el que comparten más borde (y se avisa de los que hay que eliminar); detección de líneas solapadas entre registros distintos
- Buffer en metros reales (cualquier CRS) y Disolver polígonos por campo
- Selector de huso UTM al importar archivos sin CRS declarado
- Deshacer/rehacer también para nombre, color, opacidad, simbología y CRS; guardado del proyecto en IndexedDB
- Interfaz en español e inglés, con números, fechas y orden según el idioma y la región del navegador
- Buffer, Disolver, simplificar, limpiar y generar el archivo de exportación en un Web Worker, con progreso y cancelación
- Exportación de imagen hasta 3× (se vuelve a dibujar a esa resolución)
- Consultas SQL y filtros por expresión JavaScript segura
- Calculadora de campos y truncado de decimales
- Historial completo undo/redo
- Sin backend: tus datos nunca salen del navegador. Solo se piden a terceros las tipografías (Google Fonts) y, si eliges un mapa base en línea, sus teselas (OpenStreetMap, Geoapify u OpenFreeMap)
- Compatible con Cloudflare Pages

## Desarrollo

```bash
nvm use   # Node 22 (.nvmrc)
npm ci
npm run dev
```

Abre http://localhost:3000

## Mapas base

| Mapa base | Tipo | Requiere |
|---|---|---|
| Vector grafito / claro, retícula, ninguno | dibujado por la app | nada |
| OpenStreetMap (predeterminado) | teselas raster | nada |
| Geoapify (Bright, Positron, Dark Matter) | teselas raster | `VITE_GEOAPIFY_API_KEY` |
| OpenFreeMap (Liberty, Positron) | vectorial (MapLibre GL, carga bajo demanda) | nada |

La clave de Geoapify se define en `.env.local` (ver `.env.example`) o como variable en Cloudflare Pages.
**Vite la incrusta en el código público**, así que restríngela a tu dominio en el panel de Geoapify.
Sin clave, esas opciones aparecen desactivadas.

## CRS soportados

EPSG:4326, 4258, 4081 (geográficas) · 3857 · 25829, 25830, 25831, 3042 · 4082, 4083 · 32628 · 3035.
Para añadir otro basta una línea en `CRS_REGISTRY` (`src/core/projections/crs.ts`).
Las herramientas (simplificación, limpieza, selección) trabajan en **metros** sea cual sea el CRS de la capa.
Nota: EPSG:3042 se interpreta con X = este, Y = norte (orden habitual en archivos GeoJSON/GIS), igual que 25830.

## Exportar a imagen

El asistente de exportación incluye PNG y JPG: renderiza la vista actual del mapa con el mapa base,
las capas visibles, la escala y la atribución del proveedor.

## Calidad

```bash
npm run lint          # ESLint (reglas de React hooks), sin avisos permitidos
npm run typecheck     # tsc --noEmit (strict)
npm run format        # Prettier (format:check solo comprueba)
npm test              # vitest: lógica (Node) y componentes (jsdom + Testing Library)
npm run e2e           # Playwright: compila, sirve el build y prueba flujos en Chromium
npm run e2e:install   # una vez: descarga Chromium para Playwright
npm run check         # formato + lint + tipos + tests + build + bundle (la CI añade e2e)
```

## Build

```bash
npm run build
```

El contenido de `dist/` puede desplegarse como sitio estático.

## Despliegue

Cloudflare Pages: build `npm run build`, salida `dist`, variable `VITE_GEOAPIFY_API_KEY` (opcional). Detalles en `DOCUMENTATION.md`.

## Documentación

Ver [DOCUMENTATION.md](./DOCUMENTATION.md) para arquitectura, decisiones técnicas y limitaciones, [ROADMAP.md](./ROADMAP.md) para lo planificado y [THIRD_PARTY.md](./THIRD_PARTY.md) para licencias de terceros.

## Licencia

Licencia no comercial de estilo MIT, © 2026 Aitor Sánchez Gutiérrez. Consulta [`LICENSE`](./LICENSE):
el uso comercial (ingresos directos o indirectos, publicidad, integración en productos o servicios comerciales) no está permitido. 
