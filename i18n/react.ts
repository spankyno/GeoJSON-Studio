import { useSyncExternalStore } from 'react';
import { getLocale, subscribeLocale, t, type Locale } from './index';

/** For React components: re-renders when the language changes. Kept apart from `index` so the worker never bundles React. */
export function useT(): { t: typeof t; locale: Locale } {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale);
  return { t, locale };
}
