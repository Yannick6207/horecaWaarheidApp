/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // In dev praat de browser alleen met de Vite-server (zelfde origin, dus geen
      // CORS nodig). Vite stuurt /wp-json door naar de WordPress-backend.
      //
      // Let op: de plugin accepteert Bearer-tokens alleen via HTTPS (of als de
      // WordPress-omgeving 'local' is), zie hw_api_transport_is_secure(). Geven
      // /me of /dashboard 403 hw_api_https_required, of stuurt de server http
      // door naar https, zet het doel dan op https://dev.horecawaarheid.nl.
      '/wp-json': {
        target: 'http://dev.horecawaarheid.nl',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
})
