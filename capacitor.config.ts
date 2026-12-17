import type { CapacitorConfig } from '@capacitor/cli'

/**
 * De origins moeten precies overeenkomen met de CORS-lijst van de API:
 *   Android: https://localhost     (androidScheme 'https' + hostname 'localhost')
 *   iOS:     capacitor://localhost (iosScheme 'capacitor' + hostname 'localhost')
 * Dit zijn ook de standaardwaarden; ze staan hier expliciet zodat een wijziging opvalt.
 */
const config: CapacitorConfig = {
  appId: 'nl.horecawaarheid.app',
  appName: 'Horecawaarheid',
  webDir: 'dist',
  server: {
    hostname: 'localhost',
    androidScheme: 'https',
    iosScheme: 'capacitor',
    // Alleen https: geen cleartext (http) verkeer.
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
  plugins: {
    // Bewust uit: de gewone fetch met CORS, net als in productie. Niet aanzetten
    // om CORS te omzeilen.
    CapacitorHttp: {
      enabled: false,
    },
    SystemBars: {
      // Edge-to-edge; de app vangt de insets op met env(safe-area-inset-*) (index.html heeft viewport-fit=cover).
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
    },
  },
}

export default config
