/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Geoapify API key (build time). Restrict it to your domain in the Geoapify dashboard. */
  readonly VITE_GEOAPIFY_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
