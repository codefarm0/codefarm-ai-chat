/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" to run against the in-browser MSW mock API */
  readonly VITE_API_MOCK?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
