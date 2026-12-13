import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // loads the lazy polygon clipper once, so tests can call the synchronous union functions
    setupFiles: ['./src/test/setup.ts'],
  },
});
