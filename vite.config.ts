import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        // Analytics must only count real visits: drop the tracker block from index.html while developing
        name: 'strip-tracker-in-dev',
        apply: 'serve' as const,
        transformIndexHtml: (html: string) => html.replace(/<!-- tracker:start -->[\s\S]*?<!-- tracker:end -->/, ''),
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    // ES-module workers can lazy-load chunks (the buffer engine, ~270 KB, is only fetched when used)
    worker: {
      format: 'es' as const,
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      // MapLibre (~1.06 MB) is a lazy chunk that cannot be split, so this stays just above it. The real
      // guard is scripts/check-bundle.mjs (start-up budget + per-chunk limits), part of `npm run check`.
      chunkSizeWarningLimit: 1100,
    },
  };
});
