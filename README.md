# GeoJSON Studio

Editor geoespacial profesional que funciona **íntegramente en el navegador**.

- Importación / exportación de GeoJSON, TopoJSON, CSV, SVG
- Simplificación Douglas-Peucker y Visvalingam-Whyatt
- Limpieza de geometrías y detección de slivers
- Consultas SQL y filtros por expresión JavaScript segura
- Calculadora de campos y truncado de decimales
- Historial completo undo/redo
- Sin API keys, sin servidores externos, compatible con Cloudflare Pages

## Desarrollo

```bash
npm install --legacy-peer-deps
npm run dev
```

Abre http://localhost:3000

## Build 

```bash
npm run build
```

El contenido de `dist/` puede desplegarse como sitio estático.

## Documentación

Ver [DOCUMENTATION.md](./DOCUMENTATION.md) para arquitectura, decisiones técnicas y limitaciones.

Proyecto original generado en Google AI Studio y convertido a herramienta GIS real.
