import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { DEFAULT_LOCALE, detectLocale, setLocale } from './i18n';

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
