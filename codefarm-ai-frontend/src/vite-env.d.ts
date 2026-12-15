/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" to run against the in-browser MSW mock API */
  readonly VITE_API_MOCK?: string
  /** With the mock on: features served by Spring Boot, for example "system,auth" */
  readonly VITE_API_REAL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
