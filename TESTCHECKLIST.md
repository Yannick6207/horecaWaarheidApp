# Testchecklist: browser, Android en Windows

Doel: controleren dat inloggen, de tokens en de beveiliging op elk platform werken.
Wat al automatisch getest is, staat onderaan. Vink per platform af.

## Voorbereiding

| Platform | Starten | Welke API | Inspecteren |
|---|---|---|---|
| Browser | `npm run dev`, open http://localhost:5173 | Proxydoel uit `.env` | DevTools (F12) |
| Android-emulator | `npm run build:android` (prod) of `npm run build:android:devapi`, daarna `npm run run:android` | Productie of dev | Chrome: `chrome://inspect` |
| Windows-app | Installeer `src-tauri\target\release\bundle\nsis\Horecawaarheid_0.1.0_x64-setup.exe` | Productie | Zie hieronder |

- **De dev-API werkt in de apps pas als dev.horecawaarheid.nl een geldig HTTPS-certificaat heeft.**
  Test de apps tot die tijd tegen productie.
- De Windows-installer heeft geen DevTools. Gebruik daarvoor `npm run tauri:build:debug` en start
  `src-tauri\target\debug\horecawaarheid.exe` (rechtsklik → Inspect).
- Gebruik twee testaccounts: één met en één zonder 2FA
  (2FA zet je aan op de website onder `/beveiliging`).

**Waar staat het refresh token?**

| Platform | Plek | Zo bekijk je het |
|---|---|---|
| Browser (dev) | `sessionStorage["hw_dev_refresh"]` | DevTools → Application → Session storage |
| Browser (productie) | Alleen in het geheugen | — |
| Android | Versleuteld in `cap_sec.xml`, sleutel in de Keystore | `adb shell run-as nl.horecawaarheid.app cat shared_prefs/cap_sec.xml` (alleen debug-build) |
| Windows | Credential Manager, item `refresh_token.nl.horecawaarheid.desktop` | Configuratiescherm → Referentiebeheer → Windows-referenties, of `cmdkey /list:refresh_token*` |

## Checklist

| # | Test | Browser | Android | Windows |
|---|---|:-:|:-:|:-:|
| 1 | Inloggen **zonder** 2FA → dashboard | ☐ | ☐ | ☐ |
| 2 | Inloggen **met** 2FA: code uit de mail → dashboard. Een verkeerde code geeft een melding. | ☐ | ☐ | ☐ |
| 3 | Het dashboard laadt data (naam, e-mail, abonnement) van de gekozen API | ☐ | ☐ | ☐ |
| 4 | Laat de app 15+ minuten openstaan en klik dan iets aan. Je blijft ingelogd; in Network zie je een `/auth/refresh` | ☐ | ☐ | ☐ |
| 5 | Sluit de app helemaal (Android: wegvegen uit recente apps; Windows: venster sluiten) en open opnieuw: je bent nog ingelogd | n.v.t.¹ | ☐ | ☐ |
| 6 | Android: zet de app 15+ minuten op de achtergrond en open hem weer. Het token wordt ververst, geen uitlog | n.v.t. | ☐ | n.v.t. |
| 7 | Uitloggen → loginscherm. Het token is weg van de plek uit de tabel hierboven, ook na herstarten | ☐ | ☐ | ☐ |
| 8 | Ongeldig of ingetrokken refresh token, herstart → nette terugkeer naar het loginscherm (zie *Test 8* hieronder) | ☐ | ☐ | ☐ |
| 9 | Geen netwerk (vliegtuigmodus of wifi uit): inloggen geeft "Geen verbinding met de server…", geen crash | ☐ | ☐ | ☐ |
| 10 | Geen netwerk **bij het opstarten** terwijl je ingelogd bent: scherm "Geen verbinding". "Opnieuw proberen" werkt zodra er weer netwerk is | ☐ | ☐ | ☐ |
| 11 | Android: de terugknop op het dashboard of het loginscherm sluit de app; op het 2FA-scherm gaat hij terug | n.v.t. | ☐ | n.v.t. |
| 12 | De layout valt niet onder de statusbalk, de notch of de gebarenbalk (ook bij liggend scherm) | n.v.t. | ☐ | n.v.t. |
| 13 | CORS: in Network slaagt de preflight (`OPTIONS`) met de header `Authorization` | n.v.t.² | ☐ | ☐ |
| 14 | Geen tokens in localStorage, in de Console of in foutmeldingen | ☐ | ☐ | ☐ |
| 15 | In de browser werkt alles nog zoals voorheen | ☐ | n.v.t. | n.v.t. |
| 16 | Account aanmaken (`/registreren`): foutmeldingen per veld; na verzenden "Controleer je e-mail"; inloggen lukt pas na de verificatielink. *Vereist `/auth/register` op de server, zie docs/API-ACCOUNT.md.* | ☐ | ☐ | ☐ |
| 17 | De links Algemene Voorwaarden en Privacyverklaring openen de website (browser: nieuw tabblad; Android: in-app browser; Windows: standaardbrowser) | ☐ | ☐ | ☐ |
| 18 | Account verwijderen (dashboard → onderaan): een fout wachtwoord geeft een melding; na verwijderen volgt de bevestiging, ben je uitgelogd en is het token weg uit de veilige opslag. *Vereist `/account/delete`.* | ☐ | ☐ | ☐ |
| 19 | Na verwijderen werkt een tweede apparaat met hetzelfde account niet meer (bij de volgende refresh: terug naar het loginscherm) | ☐ | ☐ | ☐ |
| 20 | Zolang de endpoints ontbreken: registreren en verwijderen tonen "nog niet beschikbaar" met een link naar de website | ☐ | ☐ | ☐ |
| 21 | Account verwijderen met 2FA aan: het formulier kondigt de code aan; na "Verder met verificatiecode" komt er een mail en een codeveld; met de juiste code is het account verwijderd. Een foute code geeft een melding; "Nieuwe code aanvragen" stuurt een nieuwe mail | ☐ | ☐ | ☐ |
| 22 | Account met een lopende minimumtermijn: het verwijderscherm toont de einddatum en de knop "Abonnement opzeggen op de website", en geen formulier. De knop opent de pagina Mijn abonnement op de website | ☐ | ☐ | ☐ |
| 23 | Hetzelfde account na opzeggen: het scherm zegt dat het abonnement op de einddatum stopt, zonder opzegknop | ☐ | ☐ | ☐ |
| 24 | Kassakoppeling (Invoer → knop Kassakoppeling rechtsboven, Plus- of Pro-account, dev met testkassa): "Kassakoppeling" staat niet meer onder Meer of in de zijbalk; op /kassa licht Invoer op en gaat de terugknop naar Financiële invoer. Onder "Kies je kassasysteem" staat alleen de tegel "Testkassa (inloggen)" (de testkassa met API-sleutel alleen met `HW_POS_ENABLE_TEST_KEY_PROVIDER`; met die constante: koppelen met een API-sleutel → "gekoppeld en de verbinding werkt", met sleutel `invalid` → waarschuwing en status Fout). Koppelen via inloggen (zie onder) → openen → één periode (standaard 7 dagen t/m gisteren) → Omzet ophalen → melding "N dagen opgehaald", de lijst eronder ververst met per dag "Verwerkt", en de dagen staan in Invoer. Andere datums kiezen → de lijst toont na een ogenblik die periode (er is geen knop Tonen). Periode van 40 dagen → de lijst laadt, Omzet ophalen staat uit met uitleg (max. 31). Periode t/m vandaag → melding dat vandaag nog niet volledig is. Twee keer snel Verbinding testen of Omzet ophalen → wachttijd. Verwijderen vraagt eerst om bevestiging. Met een gratis account: alleen de melding over Plus en Pro (Android: zonder abonnementsknop). Zonder testkassa (`HW_POS_ENABLE_TEST_PROVIDER` op false of weg, opnieuw inloggen): geen knop Kassakoppeling op Invoer. **Inloggen** (tegel "Testkassa (inloggen)"): klik op de tegel → inlogpagina opent meteen (browser: tabblad; Android/iOS: in-app-browser; Windows: standaardbrowser) → elke gebruikersnaam + wachtwoord → Toestaan → "Kassa gekoppeld" → terug naar de app → de koppeling opent met "gekoppeld en de verbinding werkt". Weigeren → melding "geen toestemming". Wachtwoord `invalid` → "onjuist" op de inlogpagina. Gebruikersnaam `revoked` → omzet ophalen geeft "Log opnieuw in" → Opnieuw inloggen herstelt de koppeling. Annuleren tijdens het wachten stopt het wachten | ☐ | ☐ | ☐ |
| 25 | Bon scannen (Kosten → Bon scannen, account met volledige financiële invoer, dev). **Toestellen:** Android met en zonder Google Play-services (zonder: geen knop Bon scannen, wel Bestand kiezen), iPhone (nog niet gebouwd: `npx cap sync ios` op een Mac), Windows en macOS (alleen Bestand kiezen). **Windows:** zonder OCR-taalpakket (Instellingen → Tijd en taal → Taal, Nederlands of Engels met "Optische tekenherkenning") verschijnt de melding en een leeg formulier; met het pakket wordt de bon gelezen. Controleer: een kassabon met 9% en 21% → beide regels en het totaal ingevuld met labels; de leverancier is altijd Onzeker; de kostensoort is leeg; zonder vinkje niet opslaan. Opslaan en bevestigen → klaar-scherm met het weekbedrag; Naar Kosten opent de juiste week en tab. Hetzelfde bestand nog eens → "was al opgeslagen". Een geweigerde bon nog eens → Heropenen. Wifi uit vlak voor Opslaan → melding met Opnieuw proberen; wifi aan en opnieuw → één post. Een PDF-bon uit de mail → gelezen zonder tekstherkenning. Een HEIC-foto → voorbeeld of de melding dat het niet lukt. Een creditbon → opslaan staat uit. In de browser: melding dat een foto alleen in de app wordt uitgelezen. Gratis account: alleen de melding (Android: zonder abonnementsknop). De foto komt niet op de server (Network: alleen JSON met `receipt_hash`) | ☐ | ☐ | ☐ |

¹ In de browser bewaart dev-modus het token tot je het tabblad sluit; een productie-webbuild bewaart het alleen in het geheugen. Na sluiten moet je dus opnieuw inloggen. Dat is de bedoeling.
² In de browser loopt alles via de Vite-proxy (dezelfde origin), dus daar is geen CORS.

### Test 8: zo maak je een token ongeldig

- **Browser (dev), hergebruik:**
  1. Kopieer in DevTools de waarde van `sessionStorage["hw_dev_refresh"]`.
  2. Herlaad de pagina; het token roteert.
  3. Zet de oude waarde terug en herlaad opnieuw.

  De server ziet hergebruik en trekt de sessie in (`hw_api_token_reused`).
- **Windows (debug-build):** typ in de Console
  `__TAURI_INTERNALS__.invoke('refresh_token_set', { token: 'hwr_ongeldig' })` en herstart de app.
- **Android:** typ in `chrome://inspect` → Console
  `Capacitor.Plugins.SecureStoragePlugin.set({ key: 'hw_refresh_token', value: 'hwr_ongeldig' })` en herstart de app.
- **Alternatief:** de plugin staat maximaal 10 app-sessies per gebruiker toe. Bij een 11e login vervalt de oudste.

## Al automatisch getest (17-12-2026)

- **Vitest (102 tests), ook registreren, verwijderen (met 2FA en minimumtermijn) en meldingen per veld:**
  - single-flight refresh;
  - rotatie (het nieuwe refresh token direct opgeslagen);
  - 401 → refresh → één nieuwe poging → logout;
  - een ongeldig of hergebruikt token geeft de loginpagina;
  - een netwerkfout laat het token staan;
  - offline opstarten geeft "Geen verbinding" en "Opnieuw proberen";
  - adapters voor Capacitor en Tauri;
  - API-URL per modus (in app-builds geen http en geen relatief pad);
  - de Android-terugknop;
  - alleen `secureStorage.ts` raakt een storage-API aan.
- **Rust (`cargo test`):** schrijven, lezen en wissen in de echte Windows Credential Manager, met persistentie "Local". Ongeldige tokens worden geweigerd.
- **CORS** op horecawaarheid.nl en dev.horecawaarheid.nl (http):
  - de preflight voor `https://localhost`, `capacitor://localhost`, `http://tauri.localhost` en `tauri://localhost` geeft de juiste `Access-Control-Allow-Origin` en staat `Authorization` toe;
  - `https://evil.example` en `http://localhost:5173` krijgen geen CORS-headers (de browser blokkeert);
  - geen wildcard en geen `allow-credentials`.
- **Draaiende Windows-app** (debug-build, via WebView2-remote-debugging):
  - de origin is `http://tauri.localhost`;
  - `fetch` naar productie met een Bearer-header werkt (HTTP 401 leesbaar, dus CORS in orde);
  - de CSP blokkeert `https://example.com`;
  - de keychain-commands werken en weigeren ongeldige tokens;
  - een niet-toegestaan command (`window.close`) wordt geweigerd;
  - links openen kan alleen naar horecawaarheid.nl (ook `horecawaarheid.nl.evil.example` wordt geweigerd), en "toon in map" is niet toegestaan;
  - localStorage en sessionStorage zijn leeg.
- **Android-emulator (18-12-2026, API 37, productie-API, debug-build via CDP en adb):**
  - origin `https://localhost`; `fetch` met Bearer naar productie geeft een leesbare 401 (CORS in orde, test 13);
  - opstarten zonder token → loginscherm. *Hierbij gevonden en opgelost: de app bleef hangen op
    "Sessie herstellen…", omdat `await` het plugin-proxy van Capacitor als promise zag;*
  - `cap_sec.xml` bevat alleen een versleutelde waarde; geen `ALLOW_BACKUP` in de pakketvlaggen;
  - ongeldig refresh token + herstart → loginscherm en het token is gewist (test 8);
  - inloggen in vliegtuigmodus → "Geen verbinding met de server…" (test 9);
  - opstarten in vliegtuigmodus met token → "Geen verbinding", het token blijft staan; "Opnieuw proberen" werkt weer online (test 10);
  - terugknop op het loginscherm sluit de app (test 11);
  - layout staand en liggend niet onder de statusbalk of de gebarenbalk (test 12);
  - localStorage, sessionStorage en cookies leeg (test 14);
  - registreren toont "nog niet beschikbaar" met een link naar de website (test 20);
  - de Privacyverklaring opent in een Custom Tab; terug brengt je in de app (test 17).
- **Niet getest:**
  - Android: alles met een echt account (test 1–7, 16, 18, 19);
  - iOS en macOS: er is geen Mac;
  - echte logins: daar zijn inloggegevens voor nodig, die test je zelf;
  - de dev-API via HTTPS: het certificaat ontbreekt nog.
