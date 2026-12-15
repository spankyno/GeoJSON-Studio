# Componentes de terceros

Este documento no es asesoramiento legal. Resume las licencias de lo que GeoJSON Studio incorpora o consulta.
La licencia del propio proyecto (`LICENSE`, no comercial) se aplica **solo a su código**; no modifica las licencias de lo que se lista aquí.

## Dependencias de producción

Incluidas en el bundle (algunas solo se descargan bajo demanda). 11 directas y 45 paquetes en total contando
transitivas (`npx license-checker-rseidelsohn --production`, comprobado en diciembre de 2026).
**No hay licencias copyleft fuertes** (GPL/AGPL/LGPL). Las licencias MIT, ISC y BSD exigen conservar el aviso de
copyright y de licencia al redistribuir; los textos completos están en cada paquete de `node_modules/` y en su repositorio.

| Paquete | Licencia | Para qué se usa |
|---|---|---|
| `react`, `react-dom` | MIT | Interfaz |
| `zustand` | MIT | Estado |
| `papaparse` | MIT | CSV |
| `@tmcw/togeojson` | BSD-2-Clause | Leer KML y GPX (bajo demanda; sin dependencias). Solo desarrollo: `@xmldom/xmldom` (MIT) para las pruebas |
| `proj4` | MIT | Proyecciones y CRS |
| `lucide-react` | ISC | Iconos |
| `topojson-client`, `topojson-server` | ISC | TopoJSON y arcos compartidos para simplificar |
| `maplibre-gl` | BSD-3-Clause | Mapas base vectoriales (bajo demanda) |
| `polyclip-ts` | MIT | Unión de polígonos (disolver, fusión de slivers). Arrastra `bignumber.js` (MIT) y `splaytree-ts` (BSD-3-Clause*) |
| `@turf/jsts` | EDL-1.0 **o** EPL-1.0 | Motor de buffer (port de JTS). Se carga solo al usar Buffer |
| Resto de transitivas | MIT, ISC, BSD-2-Clause, BSD-3-Clause, MIT OR Apache-2.0 | |

Notas:

- `@turf/jsts` (y `jsts`, del que procede) declara `(EDL-1.0 OR EPL-1.0)`. `license-checker` lo muestra como
  `UNKNOWN` solo porque «EDL-1.0» no es un identificador SPDX. La Eclipse Distribution License 1.0 tiene el texto de
  BSD-3-Clause y, al ser una alternativa («OR»), se puede usar bajo ella; no se acoge a la EPL (copyleft débil).
- (*) `splaytree-ts` tiene un error tipográfico en el campo `license` de su `package.json` («BDS-3-Clause»); su
  archivo `LICENSE` es BSD 3-Clause.

## Servicios y datos en línea (el navegador los solicita en tiempo de ejecución)

| Servicio | Uso | Obligaciones a respetar |
|---|---|---|
| OpenStreetMap (`tile.openstreetmap.org`) | Mapa base predeterminado | Datos bajo ODbL: atribución «© OpenStreetMap contributors» (se muestra en el mapa y se incluye en las exportaciones de imagen). Su [política de uso de teselas](https://operations.osmfoundation.org/policies/tiles/) no admite uso intensivo: vigilar el tráfico |
| Geoapify | Mapas base opcionales (requieren clave) | Atribución «Powered by Geoapify · © OpenMapTiles · © OpenStreetMap contributors»; respetar los límites y condiciones de su plan |
| OpenFreeMap | Mapas base vectoriales opcionales | Atribución «OpenFreeMap · © OpenMapTiles · Data from OpenStreetMap» |
| Google Fonts | DM Sans, JetBrains Mono, Plus Jakarta Sans | Fuentes con licencia SIL Open Font License; se cargan desde los servidores de Google (ver aviso de privacidad) |

## Herramientas de desarrollo

Vite, Tailwind CSS, TypeScript, Vitest, `vite-node` y `fake-indexeddb` son dependencias de desarrollo: no se incluyen en el sitio publicado.
