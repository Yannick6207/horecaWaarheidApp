# Horecawaarheid app

React + TypeScript (Vite) app voor Horecawaarheid. Dezelfde code draait in de browser en wordt
verpakt met Capacitor (iOS/Android) en Tauri (Windows/macOS). Bouwen, signen en publiceren van
de apps: zie [APP-BUILD.md](APP-BUILD.md).

De backend is de WordPress-plugin `horecawaarheid-mvp` (REST namespace `horecawaarheid/v1`).

## Starten

Vereist Node 24+ (voor de Capacitor CLI 9; getest met Node 26.15).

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
| `npm run build`     | Typecheck + productiebuild in `dist/` (API: horecawaarheid.nl) |
| `npm run build:devapi` | Idem, maar tegen dev.horecawaarheid.nl (voor app-builds) |
| `npm test`          | Vitest (eenmalig)                     |
| `npm run test:watch`| Vitest in watch-modus                 |
| `npm run lint`      | ESLint                                |

## Structuur

```
src/
  config.ts          API-basis-URL uit VITE_API_BASE_URL (+ controle: app-builds alleen https)
  platform.ts        web / capacitor-ios / capacitor-android / tauri, en de apparaatnaam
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

## API-URL per modus

`VITE_API_BASE_URL` staat in `.env.development` (relatief, via de proxy), `.env.devapi`
(dev.horecawaarheid.nl) en `.env.production` (horecawaarheid.nl). App-builds weigeren
een relatieve of http-URL. Je eigen `.env` bevat alleen nog het proxydoel; een oude
regel `VITE_API_BASE=` daarin wordt niet meer gebruikt.

## Tokens

- Access token `hwa_…` (15 min): alleen in het geheugen (`accessToken.ts`). Na herladen weg;
  dan haalt `restoreSession()` een nieuw op met het refresh token.
- Refresh token `hwr_…` (30 dagen) roteert bij elke `/auth/refresh`. Daarom loopt er
  hoogstens één refresh tegelijk en wordt het nieuwe token direct opgeslagen.
- Opslag van het refresh token alleen via `getSecureStorage()`:
  - browser, dev: `sessionStorage["hw_dev_refresh"]` (TIJDELIJK, weg als het tabblad sluit);
  - browser, productie: alleen in het geheugen;
  - iOS / Android: Keychain / Keystore via `capacitor-secure-storage-plugin` (alleen geladen in de app);
  - Windows / macOS: OS-keychain via eigen Tauri-commands met de `keyring`-crate (Rust-kant: fase 3).
- Nooit tokens in localStorage, cookies, de URL, React-state of logs.

## Bekend aandachtspunt (backend)

HTTPS op dev.horecawaarheid.nl gaf bij het bouwen een TLS-fout ("tlsv1 alert internal error").
Via http geeft de online dev-server `403 hw_api_https_required` op `/me` en `/dashboard`.
Daarom gebruikt de dev-server standaard de lokale WordPress (zie hierboven).
