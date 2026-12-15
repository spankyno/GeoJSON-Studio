/**
 * Internationalisation (i18n): message lookup, interpolation and plurals, plus the active locale.
 *
 * Deliberately tiny (no i18next: ~40 KB gzip would eat the start-up budget): Spanish is the source
 * language, every other language is a typed dictionary that must have exactly the same keys
 * (`Record<MessageKey, Message>` makes a missing key a compile error), and each dictionary is its own
 * chunk, so a user only downloads the language they use.
 *
 * Works the same on the main thread and inside the worker (core code that produces user-facing
 * warnings calls `t()` in both; the worker is told the locale with every job).
 */
import type { MessageKey } from './locales/es';

export type { MessageKey } from './locales/es';

export type Locale = 'es' | 'en';

/** A message is a string, or the plural forms of one (`Intl.PluralRules` categories; `other` is required). */
export type Message = string | ({ other: string } & Partial<Record<'zero' | 'one' | 'two' | 'few' | 'many', string>>);
export type Messages = Record<string, Message>;
export type Params = Record<string, string | number>;

export interface LocaleInfo {
  code: Locale;
  /** Name in its own language, for the selector. */
  name: string;
  /** BCP 47 tag used for `Intl` when the browser does not suggest a regional variant. */
  intl: string;
}

export const LOCALES: readonly LocaleInfo[] = [
  { code: 'es', name: 'Español', intl: 'es-ES' },
  { code: 'en', name: 'English', intl: 'en-GB' },
];
export const DEFAULT_LOCALE: Locale = 'es';
export const LOCALE_STORAGE_KEY = 'geojson-studio-locale';

const loaders: Record<Locale, () => Promise<{ default: Messages }>> = {
  es: () => import('./locales/es').then((m) => ({ default: m.es as unknown as Messages })),
  en: () => import('./locales/en').then((m) => ({ default: m.en as unknown as Messages })),
};

let current: Locale = DEFAULT_LOCALE;
let messages: Messages = {};
const cache = new Map<Locale, Messages>();
const listeners = new Set<() => void>();

export const isLocale = (v: unknown): v is Locale => LOCALES.some((l) => l.code === v);
export const getLocale = (): Locale => current;

/** Loads a dictionary (cached) without activating it. */
export async function loadLocale(locale: Locale): Promise<Messages> {
  let m = cache.get(locale);
  if (!m) {
    m = (await loaders[locale]()).default;
    cache.set(locale, m);
  }
  return m;
}

/** Activates a locale: loads it, updates `<html lang>`, tells subscribers. Does not persist (see `chooseLocale`). */
export async function setLocale(locale: Locale): Promise<void> {
  const m = await loadLocale(locale);
  current = locale;
  messages = m;
  pluralRules = null;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
    applyDocumentMeta();
  }
  for (const l of listeners) l();
}

/** Title and description of the page follow the language (browser tab, bookmarks, share previews). */
function applyDocumentMeta(): void {
  document.title = t('meta.titulo');
  const desc = t('meta.descripcion');
  for (const sel of ['meta[name="description"]', 'meta[property="og:description"]'])
    document.querySelector(sel)?.setAttribute('content', desc);
  document.querySelector('meta[property="og:title"]')?.setAttribute('content', document.title);
  document.querySelector('meta[property="og:locale"]')?.setAttribute('content', current === 'es' ? 'es_ES' : 'en_GB');
}

/** User-initiated change: activates the locale and remembers it for the next visit. */
export async function chooseLocale(locale: Locale): Promise<void> {
  await setLocale(locale);
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    /* private mode: the choice just does not survive a reload */
  }
}

/** Saved choice, else the browser's preferred language, else Spanish. */
export function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    /* ignore */
  }
  const prefs = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  for (const p of prefs) {
    const base = String(p ?? '')
      .toLowerCase()
      .split('-')[0];
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}

let pluralRules: Intl.PluralRules | null = null;
const rules = (): Intl.PluralRules => (pluralRules ??= new Intl.PluralRules(current));

function format(msg: Message, params?: Params): string {
  let text: string;
  if (typeof msg === 'string') text = msg;
  else {
    const n = Number(params?.count);
    text = (Number.isFinite(n) && msg[rules().select(n) as keyof typeof msg]) || msg.other;
  }
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}

/** Translates `key` into the active locale. A plural message needs a numeric `count` param. */
export function t(key: MessageKey, params?: Params): string {
  const msg = messages[key];
  // Never throw from here: a missing key must not take the UI down. The tests make sure none is missing.
  return msg === undefined ? key : format(msg, params);
}

export function subscribeLocale(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Marks a message key inside static data (arrays of tabs, option lists...). Such data is built when the
 * module loads, before the language is known, so it stores the KEY (checked by the compiler) and the
 * component translates it when rendering: `t(item.label)`.
 */
export const msg = (key: MessageKey): MessageKey => key;
