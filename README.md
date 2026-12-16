# Horecawaarheid app

React + TypeScript (Vite) app voor Horecawaarheid. Dit is de eerste versie, alleen voor de browser.
Later wordt dezelfde code verpakt met Capacitor (iOS/Android) en Tauri (Windows/macOS).

De backend is de WordPress-plugin `horecawaarheid-mvp` (REST namespace `horecawaarheid/v1`).

## Starten

Vereist Node 20+ (getest met Node 21.6; daarom Vite 6 en Vitest 3).

```bash
npm install
cp .env.example .env    # VITE_API_BASE=/wp-json/horecawaarheid/v1
npm run dev             # http://localhost:5173
```

In dev stuurt de Vite-proxy (`vite.config.ts`) alles onder `/wp-json` door naar
`http://dev.horecawaarheid.nl`, zodat de browser geen CORS nodig heeft.

## Scripts

| Script              | Wat                                   |
| ------------------- | ------------------------------------- |
| `npm run dev`       | Ontwikkelserver met proxy             |
| `npm run build`     | Typecheck + productiebuild in `dist/` |
| `npm test`          | Vitest (eenmalig)                     |
| `npm run test:watch`| Vitest in watch-modus                 |
| `npm run lint`      | ESLint                                |

## Structuur

```
src/
  api/
    types.ts       request/response-vormen, overgenomen uit de plugin
    api.ts         createApiClient: Bearer, 401 -> single-flight refresh -> 1 retry, ApiError
    client.ts      de gedeelde client-instantie (hier wordt de TokenStorage gekozen)
    api.test.ts    tests van de API-laag met een gemockte fetch
  auth/
    tokenStorage.ts  TokenStorage-interface + WebTokenStorage (alleen browser)
    authContext.ts   AuthContext + useAuth()
    AuthProvider.tsx sessiestatus, opstarten (stil refreshen + /me), login, 2FA, logout
  components/      ProtectedRoute, PublicOnlyRoute, layout
  pages/           LoginPage, TwoFactorPage, DashboardPage
```

## Tokens

- Access token `hwa_…` (15 min) gaat mee als `Authorization: Bearer …`.
- Refresh token `hwr_…` (30 dagen) roteert bij elke `/auth/refresh`. Daarom loopt er
  hoogstens één refresh tegelijk: gelijktijdige 401's wachten op dezelfde promise.
- Browser: access token alleen in het geheugen, refresh token in `localStorage`.
  De native builds krijgen een eigen `TokenStorage` met veilige opslag; pas daarvoor
  alleen `src/api/client.ts` aan.

## Bekend aandachtspunt (backend)

De plugin accepteert Bearer-tokens alleen via HTTPS (`hw_api_transport_is_secure()`).
Via de http-proxy werken `/auth/login` en `/auth/refresh` wel, maar `/me` en `/dashboard`
geven `403 hw_api_https_required`. HTTPS op dev.horecawaarheid.nl gaf bij het bouwen een
TLS-fout ("tlsv1 alert internal error"). Zodra HTTPS op dev werkt, zet het proxy-doel op
`https://dev.horecawaarheid.nl`.
