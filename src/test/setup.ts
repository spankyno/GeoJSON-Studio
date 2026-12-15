// Unit tests call the (synchronous) union functions directly, so load the lazy clipper once up front.
import { afterEach } from 'vitest';
// Registers the DOM matchers (toBeInTheDocument...) and, being inside src/, also makes their types visible to `tsc`.
import '@testing-library/jest-dom/vitest';
import { loadClipper } from '../core/geometry/clipper';

await loadClipper();

// Messages are looked up at call time: load the Spanish dictionary so existing tests keep asserting the original texts.
import { setLocale } from '../i18n';

await setLocale('es');

// Component tests (`// @vitest-environment jsdom`) have a `document`; Node tests do not, and skip this.
// Without vitest globals Testing Library cannot register its own cleanup, so do it here.
if (typeof document !== 'undefined') {
  const { cleanup } = await import('@testing-library/react');
  afterEach(() => cleanup());
}
