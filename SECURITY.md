# Seguridad · GeoJSON Studio

GeoJSON Studio es una aplicación **100 % cliente** (sitio estático en Cloudflare Pages): no tiene servidor propio, base de datos ni
cuentas de usuario. Los archivos del usuario se procesan en el navegador y no se envían a ningún sitio.

## Cómo avisar de una vulnerabilidad

Usa el contacto de `/.well-known/security.txt` (https://aitorsanchez.pages.dev/contacto/). Por favor, no publiques el detalle antes de
que haya arreglo. Renueva el campo `Expires` de `public/.well-known/security.txt` cada año.

## Superficie y qué la protege

| Frontera | Riesgo | Control |
|---|---|---|
| Archivo importado (GeoJSON, TopoJSON, CSV, KML, GPX) → la app | XSS, ejecución de código | No hay `innerHTML`, `eval` ni `new Function`; React escapa todo; los enlaces del markdown solo admiten `http`, `https` y `mailto` |
| Archivo importado → archivo exportado | Inyección de fórmulas en CSV (CWE-1236) | `src/core/export/csv.ts` antepone `'` a las celdas que una hoja de cálculo leería como fórmula; KML/GPX con escape XML; SVG solo con números |
| Archivo importado → memoria del navegador | Pestaña colgada por archivos enormes | Límite de 200 MB por archivo (`MAX_IMPORT_BYTES`) con mensaje claro |
| Expresiones y SQL escritos por el usuario | Escape del sandbox | Evaluador propio con lista blanca; no alcanza la cadena de prototipos (`__proto__`, `constructor`, `prototype` bloqueados) |
| Nombres de campo / cabeceras CSV hostiles | Contaminación de prototipos | Los valores asignados son primitivos, que JS ignora al escribir en `__proto__` (probado en `security.test.ts`) |
| Scripts de terceros | Ejecución con acceso a los datos locales | Solo el tracker de tu dashboard; CSP restringe los orígenes (ver abajo) |
| Dependencias | Cadena de suministro | `npm audit --omit=dev` en la CI, Dependabot semanal, CI con token de solo lectura |

## Cabeceras (`public/_headers`)

Aplicadas por el CDN de Cloudflare Pages (no consumen cuota de Functions/Workers):

- `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`.
- **CSP en dos capas.** En modo bloqueo van solo las directivas que no pueden romper la app (`object-src`, `base-uri`, `form-action`,
  `frame-ancestors`). La política completa (`script-src`, `connect-src`, `img-src`…) va en `Content-Security-Policy-Report-Only`.
- **Para activar la CSP completa:** abre el sitio desplegado con DevTools, recorre los mapas base, importa, simplifica y exporta; si la
  consola no muestra avisos `[Report Only]`, cambia el nombre de la cabecera a `Content-Security-Policy` y vuelve a desplegar. Si el tracker
  usa algún origen que no esté en la lista, el aviso te dirá cuál.
- Si algún día embebes la app en otra web (por ejemplo, en tu hub), añade ese origen a `frame-ancestors` y quita `X-Frame-Options`.

## Lo que NO se puede resolver desde el código (revisión del propietario)

1. **Clave de Geoapify.** Vite la incrusta en el JavaScript público: cualquiera puede copiarla. En el panel de Geoapify, restríngela por
   *HTTP referrer* a `geojson-studio.pages.dev` (y `localhost` si desarrollas) y fija un límite diario. Si aun así hubiera abuso, la salida
   es un proxy con caché y comprobación de `Origin` (Pages Function); consume cuota de Functions, por eso no está activado.
2. **Tracker (`aitors-hub-dashboard…workers.dev`).** La clave `data-key` es pública por diseño, así que cualquiera puede enviar eventos
   falsos o inflar el uso de tu Worker. En el propio Worker: comprueba la cabecera `Origin` contra una lista de orígenes permitidos para
   cada `data-app`, limita el tamaño del cuerpo, y añade una regla de *Rate Limiting* de Cloudflare por IP. Además, el tracker se ejecuta con
   los mismos privilegios que la app (podría leer los proyectos guardados en IndexedDB): protege el despliegue de ese Worker (2FA en
   Cloudflare, tokens de despliegue mínimos).
3. **Mapa base OpenStreetMap.** `tile.openstreetmap.org` solo admite un uso moderado (su política de teselas). Si la web crece, cambia el
   mapa por defecto a OpenFreeMap (sin clave) o aloja teselas propias.
4. **Cloudflare.** Activa «Always use HTTPS», 2FA en la cuenta y, si quieres, *Bot Fight Mode* para el dominio.
