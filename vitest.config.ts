import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Pure logic runs in Node. Component tests (*.test.tsx) opt in to jsdom with a `@vitest-environment jsdom` docblock.
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    // loads the lazy polygon clipper once, so tests can call the synchronous union functions
    setupFiles: ['./src/test/setup.ts', './src/test/setupDom.ts'],
  },
});
