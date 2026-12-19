/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" answers every /api call in the browser with demo data. */
  readonly VITE_USE_MOCKS?: string
  /** Backend address when it differs from the web app's own address. */
  readonly VITE_API_BASE_URL?: string
  /** Modules answered by the real backend while the rest stay on demo data, e.g. "lots-qc". */
  readonly VITE_LIVE_MODULES?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
