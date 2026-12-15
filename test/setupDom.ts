// DOM-only setup for component tests. In Node tests (no `document`) it does nothing.
import { afterEach } from 'vitest';

if (typeof document !== 'undefined') {
  const [{ cleanup }] = await Promise.all([import('@testing-library/react'), import('@testing-library/jest-dom/vitest')]);
  // Without vitest globals Testing Library cannot register its own cleanup
  afterEach(() => cleanup());
}
