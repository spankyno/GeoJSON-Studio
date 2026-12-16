import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { DEFAULT_LOCALE, detectLocale, setLocale } from './i18n';

// The Google Fonts stylesheet is in index.html with media="print" so it does not block the first paint; activate it now.
// (An inline `onload` handler would do the same, but it needs `script-src 'unsafe-inline'` in the CSP.)
document.querySelectorAll<HTMLLinkElement>('link[data-font-swap]').forEach((l) => (l.media = 'all'));

// The language is loaded before the first paint: a flash of untranslated keys is worse than waiting one small chunk.
async function boot(): Promise<void> {
  try {
    await setLocale(detectLocale());
  } catch {
    await setLocale(DEFAULT_LOCALE).catch(() => undefined);
  }
  createRoot(document.getElementById('root')!).render(<App />);
}

void boot();
