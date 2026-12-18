# App bouwen en publiceren

Eén React-codebase, drie verpakkingen:

| Platform | Techniek | Map | App-id | Origin (CORS) |
|---|---|---|---|---|
| Browser | Vite | `dist/` | — | eigen site / Vite-proxy |
| Android | Capacitor 9 | `android/` | `nl.horecawaarheid.app` | `https://localhost` |
| iOS | Capacitor 9 | `ios/` | `nl.horecawaarheid.app` | `capacitor://localhost` |
| Windows | Tauri 2 | `src-tauri/` | `nl.horecawaarheid.desktop` | `http://tauri.localhost` |
| macOS | Tauri 2 | `src-tauri/` | `nl.horecawaarheid.desktop` | `tauri://localhost` |

De origins moeten precies overeenkomen met de CORS-lijst van de API. Verander daarom
`androidScheme`, `iosScheme`, `hostname` (in `capacitor.config.ts`) en `useHttpsScheme`
(in `src-tauri/tauri.conf.json`) niet.

Zie ook:
- [README.md](README.md): webontwikkeling en de lokale WordPress;
- [TESTCHECKLIST.md](TESTCHECKLIST.md): handmatige tests per platform;
- [docs/API-ACCOUNT.md](docs/API-ACCOUNT.md): de endpoints voor registreren en verwijderen die de server nog nodig heeft.

---

## 1. Vereisten

**Altijd**
- Node **24 of hoger** (Capacitor CLI 9). Getest met Node 26.15.
- `npm install` in de projectmap.

**Android** (Windows, macOS of Linux)
- Android Studio met de Android SDK (compileSdk/targetSdk 37, minSdk 26) en een emulator of toestel.
- JDK 21 (Android Studio levert er een mee).
- Buiten Android Studio (Git Bash) per sessie:
  `export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk" JAVA_HOME="/c/Program Files/Android/Android Studio/jbr"`.
- Emulator op Windows: hardwareversnelling via het Windows-onderdeel **Windows Hypervisor Platform**
  (daarna herstarten). Controleren met `emulator -accel-check`.

**iOS** (alleen op een Mac)
- Xcode (iOS 16.0 of hoger als deployment target).
- Een Apple Developer-account voor installatie op een toestel en voor de App Store.

**Windows-desktop**
- Rust via rustup (`rust-version` 1.92 of hoger). In Git Bash eerst:
  `export PATH="$USERPROFILE/.cargo/bin:$PATH"`.
- Visual Studio 2022 Build Tools met "Desktop development with C++".
- WebView2 (standaard op Windows 11; de installer haalt hem anders zelf op).

**macOS-desktop** (alleen op een Mac)
- Rust via rustup, Xcode Command Line Tools (`xcode-select --install`).

---

## 2. API-omgeving kiezen

De API-URL wordt bij het bouwen vastgezet, via Vite-modi:

| Modus | Bestand | API | Gebruikt door |
|---|---|---|---|
| development | `.env.development` | relatief, via de Vite-proxy | `npm run dev`, `npm run tauri:dev` |
| devapi | `.env.devapi` | `https://dev.horecawaarheid.nl` | alle scripts met `:devapi` |
| production | `.env.production` | `https://horecawaarheid.nl` | alle andere build-scripts |

- Wisselen doe je dus door het juiste script te kiezen; er is niets om aan of uit te zetten.
- Een app-build weigert een relatieve of `http://`-URL (`src/config.ts`).
- Deze drie bestanden bevatten alleen publieke URL's en staan in git. Je eigen `.env`
  (proxydoel) en `*.local` niet.
- **Zolang dev.horecawaarheid.nl geen geldig HTTPS-certificaat heeft, werken de
  `:devapi`-builds niet.** Test de apps tot die tijd tegen productie.

---

## 3. Bouwen en draaien

### Browser

| Script | Wat |
|---|---|
| `npm run dev` | Ontwikkelserver op http://localhost:5173 |
| `npm run build` / `build:devapi` | Typecheck en build in `dist/` |
| `npm test`, `npm run lint`, `npx tsc -b` | Tests, lint, typecheck |

### Android

| Script | Wat |
|---|---|
| `npm run build:android` | Build (productie) en `cap sync android` |
| `npm run build:android:devapi` | Idem tegen de dev-API |
| `npm run run:android` | Installeren en starten op emulator/toestel |
| `npm run open:android` | Openen in Android Studio |

Debuggen: Chrome → `chrome://inspect`.

**Release-build (voor Google Play):** in Android Studio *Build → Generate Signed App Bundle*
(`.aab`). Maak daar een upload-keystore aan en bewaar die **buiten de repo**, met een
back-up (bijvoorbeeld in een wachtwoordmanager). `*.jks`, `*.keystore` en
`keystore.properties` staan in `.gitignore`. Gebruik Play App Signing: Google bewaart dan
de echte signing-sleutel en een verloren upload-sleutel kan worden vervangen.

### iOS

Op Windows kan alleen de webcode naar het iOS-project worden gekopieerd:

| Script | Waar | Wat |
|---|---|---|
| `npm run build:ios` / `build:ios:devapi` | Windows of Mac | Build en `cap copy ios` |
| `npm run sync:ios` | **Mac** | `cap sync ios`: koppelt de native plugins (Swift Package Manager) |
| `npm run open:ios` | **Mac** | Openen in Xcode |

`cap sync ios` faalt op Windows (symlinks, EPERM). Daarom gebruikt Windows `cap copy ios`.

### Windows en macOS (Tauri)

| Script | Wat |
|---|---|
| `npm run tauri:dev` | App met hot reload (start zelf Vite op poort 5173; laat daar niets anders draaien) |
| `npm run tauri:build` | Release-build tegen productie |
| `npm run tauri:build:devapi` | Release-build tegen de dev-API |
| `npm run tauri:build:debug` | Debug-build met DevTools (rechtsklik → Inspect) |

Uitvoer op Windows:
- installer: `src-tauri/target/release/bundle/nsis/Horecawaarheid_<versie>_x64-setup.exe`
- MSI: `src-tauri/target/release/bundle/msi/Horecawaarheid_<versie>_x64_en-US.msi`

Uitvoer op macOS: `src-tauri/target/release/bundle/macos/` (`.app`) en `bundle/dmg/`.

Rust-tests: `cargo test --lib` in `src-tauri` (schrijft echt naar de keychain, met een apart testaccount).

### Versie ophogen

- Tauri: `version` in `src-tauri/tauri.conf.json` en `src-tauri/Cargo.toml`.
- Android: `versionCode` (altijd +1) en `versionName` in `android/app/build.gradle`.
- iOS: *Version* en *Build* in Xcode (target App → General).

### App-icons

Het logo staat in `assets/logo.png` (nu 421 px; gebruik liefst een bron van 1024 px of meer).
Daarna:

```bash
npm run assets                       # Android en iOS
npx tauri icon assets/logo.png       # Windows en macOS
```

---

## 4. Wat nog op een Mac moet

### iOS
1. `git pull`, `npm install`, `npm run build:ios` en dan `npm run sync:ios`.
   Dat vult `ios/App/CapApp-SPM/Package.swift` met de plugins (app, browser, secure storage). Commit die wijziging.
2. `npm run open:ios`. Kies in Xcode bij *Signing & Capabilities* het team van het Apple Developer-account;
   laat *Automatically manage signing* aan. Bundle-id: `nl.horecawaarheid.app`.
3. Test op simulator en toestel met [TESTCHECKLIST.md](TESTCHECKLIST.md). Debuggen met Safari → *Ontwikkel*.
4. *Product → Archive* → *Distribute App* → *App Store Connect*. De build verschijnt daarna in TestFlight.

### macOS
1. `npm install` en `npm run tauri:build`. Ongesigneerd start de app alleen met rechtsklik → Open.
2. Signing voor distributie buiten de App Store: een **Developer ID Application**-certificaat
   (alleen de Account Holder kan dat aanmaken). Notarization is daarbij verplicht.
3. Tauri leest de signing-gegevens uit omgevingsvariabelen:

   | Variabele | Inhoud |
   |---|---|
   | `APPLE_SIGNING_IDENTITY` | Naam van het certificaat (`security find-identity -v -p codesigning`) |
   | `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD` | Alleen in CI: `.p12` als base64 en het wachtwoord |
   | `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | Notarization met Apple-ID en app-specifiek wachtwoord |
   | `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_PATH` | Of: notarization met een App Store Connect API-sleutel |

   Zet deze nooit in een bestand in de repo.
4. De opslag in de sleutelhanger (`apple-native-keyring-store`) is nog niet getest. Een
   ongesigneerde of opnieuw gesigneerde app kan om toegang tot de sleutelhanger vragen.
   Test checklist-punt 5 en 7 daarom met de gesigneerde build.

**Alternatief zonder eigen Mac:** GitHub Actions met een macOS-runner en
[`tauri-apps/tauri-action`](https://v2.tauri.app/distribute/pipelines/github/).
- Runner `macos-latest`, met `--target aarch64-apple-darwin` (Apple Silicon) en
  `--target x86_64-apple-darwin` (Intel).
- Zet de variabelen hierboven als **Repository secrets** (Settings → Secrets and variables → Actions)
  en geef ze in de workflow door via `env:`. Nooit als bestand in de repo.
- Voor iOS kan dat ook (Xcode op een macOS-runner), maar signing met provisioning profiles is
  daar lastiger; begin met een Mac (eigen of gehuurd).

---

## 5. Code signing op Windows

Een ongesigneerde installer toont SmartScreen ("Meer informatie" → "Toch uitvoeren"), en
Smart App Control op Windows 11 kan hem blokkeren. Opties:

| Optie | Wat | Opmerking |
|---|---|---|
| Geen signing | Zoals nu | Prima voor interne tests |
| **Azure Artifact Signing** (voorheen Trusted Signing) | Microsoft beheert het certificaat; maandabonnement | Meestal het goedkoopst en eenvoudigst. Vereist een geverifieerde organisatie |
| OV-certificaat van een CA | Sleutel op een hardware-token of in een cloud-HSM (zoals Azure Key Vault) | Reputatie bij SmartScreen bouwt langzaam op |
| EV-certificaat | Duurder | Geeft sinds 2024 **geen** directe SmartScreen-reputatie meer |

Instellen in `src-tauri/tauri.conf.json` onder `bundle.windows`:
- certificaat in de Windows-certificaatopslag: `certificateThumbprint`, `digestAlgorithm` (`"sha256"`) en `timestampUrl`;
- Azure Artifact Signing of Key Vault: `signCommand` met `%1` als plaats voor het bestand,
  bijvoorbeeld met `artifact-signing-cli` (`AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_CLIENT_SECRET` als omgevingsvariabelen).

Zie https://v2.tauri.app/distribute/sign/windows/. Sign elke release met hetzelfde certificaat, zodat de reputatie behouden blijft.
Publiceren kan ook via de Microsoft Store; die signt de app zelf.

---

## 6. Publiceren

### Accounts
- **Google Play Console**: eenmalig registratiegeld, als organisatie (D-U-N-S-nummer nodig).
  Nieuwe persoonlijke accounts moeten eerst een gesloten test met testers draaien.
- **Apple Developer Program**: jaarlijks abonnement, als organisatie (ook D-U-N-S).
  Nodig voor iOS (App Store/TestFlight) én voor macOS-signing.

### Verplichte gegevens in de stores

| | Google Play | App Store |
|---|---|---|
| Privacybeleid | `https://horecawaarheid.nl/privacybeleid/` | idem |
| Account verwijderen | In de app (dashboard → *Account verwijderen*) **en** een web-URL: `https://horecawaarheid.nl/account-verwijderen/` | In de app (richtlijn 5.1.1(v)) |
| Privacy | Formulier *Data safety* | *App Privacy* (privacy-labels) |
| Testaccount voor de review | Bij *App access* | Bij *App Review Information* |

- **Voordat je indient:** de endpoints `POST /auth/register` en `POST /account/delete` moeten
  live zijn ([docs/API-ACCOUNT.md](docs/API-ACCOUNT.md)), en de pagina
  `/account-verwijderen/` moet bestaan op de site.
- Geef de reviewers een testaccount **zonder** 2FA, of leg uit hoe ze de code krijgen.

**Wat de app verzamelt** (voor Data safety en de privacy-labels; laat dit controleren door wie het privacybeleid beheert):
- naam, e-mailadres, telefoonnummer (optioneel), bedrijfsgegevens en KvK-nummer: voor het account;
- wachtwoord: alleen verstuurd bij inloggen, registreren en verwijderen, niet bewaard in de app;
- apparaatnaam: voor de sessielijst;
- alles versleuteld verzonden (HTTPS); niet gedeeld met derden; geen tracking, geen advertenties, geen analytics in de app;
- de gebruiker kan het account verwijderen.

---

## 7. Beveiliging: niet doen

- Geen tokens in localStorage, sessionStorage, Preferences of logs. Alleen `src/auth/secureStorage.ts`
  gebruikt opslag; `storageGuard.test.ts` bewaakt dat.
- `CapacitorHttp` niet aanzetten om CORS te omzeilen.
- Geen cleartext (http) toestaan in Android of de Tauri-CSP verruimen.
- De Tauri-capabilities niet verruimen (bijvoorbeeld de standaardpermissie van de opener-plugin).
- Geen keystores, certificaten, `.p12`/`.p8`/`.pfx`, provisioning profiles of wachtwoorden in de repo.
