/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Basis-URL van de API: relatief (browser + Vite-proxy) of een volledige https-URL. */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
