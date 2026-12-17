/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Alleen buiten dev; in dev gebruikt de app altijd relatieve URL's via de Vite-proxy. */
  readonly VITE_API_BASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
