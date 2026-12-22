/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Zonder VITE_-prefix: deze waarden zijn alleen voor de dev-server en komen
  // niet in de app-bundle terecht.
  const env = loadEnv(mode, '.', '')
  // Standaard de online dev-server via HTTPS. In .env kun je naar een lokale
  // WordPress wijzen (DEV_PROXY_TARGET / DEV_PROXY_WP_PATH, zie .env.example).
  // De CORS-regels op de server blijven ongewijzigd: de browser praat alleen met
  // de Vite-server (zelfde origin) en de app gebruikt in dev relatieve URL's.
  const target = env.DEV_PROXY_TARGET || 'https://dev.horecawaarheid.nl'
  // Optioneel: pad van een WordPress in een submap zonder nette permalinks,
  // bijv. "/php projecten/dev". Dan wordt /wp-json/... -> <pad>/index.php?rest_route=/...
  const wpPath = (env.DEV_PROXY_WP_PATH || '').replace(/\/+$/, '')

  return {
    plugins: [react()],
    build: {
      rollupOptions: {
        output: {
          // De pdf.js-worker is een .mjs-bestand. De iOS-assethandler van Capacitor
          // kent die extensie niet altijd en geeft dan application/octet-stream,
          // wat een module-worker weigert. Met .js klopt het type overal.
          assetFileNames: (asset) =>
            asset.names.some((name) => name.endsWith('.mjs')) ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]',
        },
      },
    },
    server: {
      proxy: {
        // In dev praat de browser alleen met de Vite-server (zelfde origin, dus geen
        // CORS nodig). Vite stuurt /wp-json door naar WordPress.
        //
        // Let op: de plugin accepteert Bearer-tokens alleen via HTTPS of als de
        // WordPress-omgeving 'local' is (hw_api_transport_is_secure()). Zie README.
        '/wp-json': {
          target,
          changeOrigin: true,
          rewrite: wpPath
            ? (path) => {
                const [route, query] = path.replace(/^\/wp-json/, '').split('?')
                const base = `${encodeURI(wpPath)}/index.php?rest_route=${encodeURIComponent(route)}`
                return query ? `${base}&${query}` : base
              }
            : undefined,
        },
      },
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      restoreMocks: true,
      env: { VITE_API_BASE_URL: '/wp-json/horecawaarheid/v1', VITE_SITE_URL: 'https://horecawaarheid.nl' },
      // Node 25+ heeft een eigen (lege) localStorage die die van jsdom verdringt.
      // De tests moeten de jsdom-versie zien.
      poolOptions: {
        forks: { execArgv: ['--no-experimental-webstorage'] },
        threads: { execArgv: ['--no-experimental-webstorage'] },
      },
    },
  }
})
