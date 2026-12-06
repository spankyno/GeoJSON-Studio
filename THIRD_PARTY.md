# Componentes de terceros

Este documento no es asesoramiento legal. Resume las licencias de lo que GeoJSON Studio incorpora o consulta.
La licencia del propio proyecto (`LICENSE`, no comercial) se aplica **solo a su código**; no modifica las licencias de lo que se lista aquí.

## Dependencias de producción

Incluidas en el bundle. 9 directas y 40 paquetes en total contando transitivas
(`npx license-checker-rseidelsohn --production`, comprobado el 6-12-2026). No hay licencias copyleft (GPL/AGPL/LGPL).

| Paquete | Licencia |
|---|---|
| `react`, `react-dom` | MIT |
| `zustand` | MIT |
| `papaparse` | MIT |
| `proj4` | MIT |
| `lucide-react` | ISC |
| `topojson-client`, `topojson-server` | ISC |
| `maplibre-gl` | BSD-3-Clause |
| Transitivas (31 más) | MIT, ISC, BSD-2-Clause, BSD-3-Clause, MIT OR Apache-2.0 |

Las licencias MIT, ISC y BSD exigen conservar el aviso de copyright y de licencia al redistribuir.
Los textos completos están en cada paquete de `node_modules/` y en su repositorio.

## Servicios y datos en línea (el navegador los solicita en tiempo de ejecución)

| Servicio | Uso | Obligaciones a respetar |
|---|---|---|
| OpenStreetMap (`tile.openstreetmap.org`) | Mapa base predeterminado | Datos bajo ODbL: atribución «© OpenStreetMap contributors» (se muestra en el mapa y se incluye en las exportaciones de imagen). Su [política de uso de teselas](https://operations.osmfoundation.org/policies/tiles/) no admite uso intensivo: vigilar el tráfico |
| Geoapify | Mapas base opcionales (requieren clave) | Atribución «Powered by Geoapify · © OpenMapTiles · © OpenStreetMap contributors»; respetar los límites y condiciones de su plan |
| OpenFreeMap | Mapas base vectoriales opcionales | Atribución «OpenFreeMap · © OpenMapTiles · Data from OpenStreetMap» |
| Google Fonts | DM Sans, JetBrains Mono, Plus Jakarta Sans | Fuentes con licencia SIL Open Font License; se cargan desde los servidores de Google (ver aviso de privacidad) |

## Herramientas de desarrollo

Vite, Tailwind CSS, TypeScript y Vitest son dependencias de desarrollo: no se incluyen en el sitio publicado.
