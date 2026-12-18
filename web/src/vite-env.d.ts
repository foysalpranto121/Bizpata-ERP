/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" answers every /api call in the browser with demo data. */
  readonly VITE_USE_MOCKS?: string
  /** Backend address when it differs from the web app's own address. */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
