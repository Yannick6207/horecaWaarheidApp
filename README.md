# Horecawaarheid app

React + TypeScript (Vite) app voor Horecawaarheid. Dit is de eerste versie, alleen voor de browser.
Later wordt dezelfde code verpakt met Capacitor (iOS/Android) en Tauri (Windows/macOS).

De backend is de WordPress-plugin `horecawaarheid-mvp` (REST namespace `horecawaarheid/v1`).

## Starten

Vereist Node 20+ (getest met Node 21.6; daarom Vite 6 en Vitest 3).

1. Start in het XAMPP Control Panel **Apache** en **MySQL**.
2. Dan:

```bash
npm install
cp .env.example .env
npm run dev             # http://localhost:5173
```

### Welke backend gebruikt de dev-server?

De Vite-proxy (`vite.config.ts`) stuurt alles onder `/wp-json` door. Het doel staat in `.env`:

- **Standaard: lokale WordPress** (`htdocs/php projecten/dev`, kopie van dev met de plugin).
  `DEV_PROXY_TARGET=http://localhost` en `DEV_PROXY_WP_PATH=/php projecten/dev`.
  De proxy zet `/wp-json/...` om naar `/php projecten/dev/index.php?rest_route=/...`.
- **Online dev-server:** `DEV_PROXY_TARGET=https://dev.horecawaarheid.nl` en `DEV_PROXY_WP_PATH` leeg.
  Werkt pas volledig als HTTPS op dev in orde is.

Waarom lokaal: de plugin accepteert Bearer-tokens alleen via HTTPS, of als de
WordPress-omgeving `local` is (`hw_api_transport_is_secure()`). De lokale WordPress
draait als `local` via `C:\Users\yanni\xampp\apache\conf\extra\horecawaarheid-dev-local.conf`
(`SetEnv WP_ENVIRONMENT_TYPE local`, alleen voor die map, ingeladen onderaan `httpd.conf`).
Dat staat bewust niet in `wp-config.php` of `.htaccess`, zodat het nooit mee naar een server gaat.

Let op: de lokale WordPress gebruikt dezelfde SMTP-instellingen als dev, dus 2FA-codes
worden echt gemaild. Tokens van de lokale WordPress werken alleen lokaal.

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
    types.ts         request/response-vormen, overgenomen uit de plugin
    http.ts          één request + ApiError (weet niets van tokenopslag)
    client.ts        api.me()/api.dashboard(): Bearer, proactief verversen, 401 -> refresh -> 1 retry -> logout
  auth/
    accessToken.ts   access token, alleen in het geheugen
    secureStorage.ts SecureStorage-interface + web/Capacitor/Tauri-adapters (enige plek met storage-API's)
    session.ts       login, 2FA, restoreSession, refreshAccessToken (single-flight), logout
    redact.ts        maskTokens(): hwa_/hwr_ maskeren
    authContext.ts   AuthContext + useAuth() (alleen status + gebruiker, nooit tokens)
    AuthProvider.tsx sessiestatus, opstarten, login, 2FA, logout
  components/      ProtectedRoute, PublicOnlyRoute, layout
  pages/           LoginPage, TwoFactorPage, DashboardPage
  test/helpers.ts  nep-SecureStorage en fetch-helpers voor de tests
```

## Tokens

- Access token `hwa_…` (15 min): alleen in het geheugen (`accessToken.ts`). Na herladen weg;
  dan haalt `restoreSession()` een nieuw op met het refresh token.
- Refresh token `hwr_…` (30 dagen) roteert bij elke `/auth/refresh`. Daarom loopt er
  hoogstens één refresh tegelijk en wordt het nieuwe token direct opgeslagen.
- Opslag van het refresh token alleen via `getSecureStorage()`:
  - browser, dev: `sessionStorage["hw_dev_refresh"]` (TIJDELIJK, weg als het tabblad sluit);
  - browser, productie: alleen in het geheugen;
  - Capacitor / Tauri: stubs die `not implemented` gooien, nog te bouwen.
- Nooit tokens in localStorage, cookies, de URL, React-state of logs.

## Bekend aandachtspunt (backend)

HTTPS op dev.horecawaarheid.nl gaf bij het bouwen een TLS-fout ("tlsv1 alert internal error").
Via http geeft de online dev-server `403 hw_api_https_required` op `/me` en `/dashboard`.
Daarom gebruikt de dev-server standaard de lokale WordPress (zie hierboven).
