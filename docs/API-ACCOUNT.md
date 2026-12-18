# Nieuwe API-endpoints: registreren en account verwijderen

**Voor:** de ontwikkelaar van de WordPress-plugin `horecawaarheid-plugin`.
**Waarom:** de app moet een account kunnen aanmaken. Daarom eisen Apple (App Store-richtlijn 5.1.1(v)) en Google Play dat je het account ook **in de app** kunt verwijderen. De app is al gebouwd tegen deze specificatie (zie `src/api/account.ts`).

Beide endpoints vallen onder namespace `horecawaarheid/v1`. Zo gelden de bestaande CORS-allowlist en de HTTPS-eis vanzelf.
**Gebruik `POST`, niet `DELETE`.** De CORS-preflight staat alleen `GET, POST, OPTIONS` toe.

---

## 1. `POST /horecawaarheid/v1/auth/register`

Openbaar (`permission_callback => '__return_true'`). Doet hetzelfde als `hw_register_shortcode()`, maar zonder nonce en zonder HTML.

### Request (JSON)

| Veld | Type | Verplicht | Opmerking |
|---|---|---|---|
| `kvk_nummer` | string | ja | `hw_normalize_kvk_number()` |
| `contactpersoon` | string | ja | |
| `email` | string | ja | `sanitize_email()` |
| `telefoon` | string | nee | |
| `plaats` | string | nee | Wordt overschreven door de KvK-gegevens, net als op de site |
| `password` | string | ja | `hw_validate_password_criteria()` |
| `accepted_terms` | boolean | ja | moet `true` zijn |
| `device_name` | string | nee | Alleen voor logging, net als bij login |

`bedrijfsnaam` stuurt de app **niet** mee. De server haalt die uit de KvK, net als op de site.
`password_confirm` controleert de app zelf; de server hoeft dat niet te doen.

### Verwerking (hergebruik bestaande functies)

1. Rate limit: `hw_frontend_registration_rate_limit_allowed($kvk, $email)`. Is de limiet bereikt, antwoord dan met **429**.
2. Valideer precies zoals `hw_register_shortcode()`:
   - `kvk_nummer`: aanwezig en geldig (`hw_is_valid_kvk_number`). Daarna `hw_lookup_horeca_kvk_company()`; bij een WP_Error, of als er geen bedrijfsnaam terugkomt, wordt dat een fout op `kvk_nummer`.
   - `contactpersoon` is niet leeg.
   - `email` is geldig (`is_email`) en bestaat nog niet (`email_exists`).
   - `password` voldoet aan `hw_validate_password_criteria()`.
   - `accepted_terms === true`.
3. Geen fouten? Dan `hw_company_registration_verification_decision()` en `hw_create_pending_company_registration()`. Daarmee gaat de verificatiemail weg, net als op de site.

**Advies:** haal de validatie uit stap 2 uit de shortcode, naar een gedeelde functie
(bijv. `hw_validate_company_registration(array $values, $password, $accepted_terms): array{errors, kvk_company, values}`).
Dan gebruiken de website en de API altijd exact dezelfde regels.

### Responses

**201 Created**: account aangemaakt, wacht op e-mailverificatie. Er komen **geen tokens** mee: inloggen kan pas na de verificatie.
```json
{ "status": "verification_pending", "message": "Je aanvraag is ontvangen. Open de link in de verificatiemail om je registratie af te ronden." }
```

**400**: validatiefouten, per veld. De app toont `data.fields` bij het juiste veld.
```json
{
  "code": "hw_register_invalid",
  "message": "Controleer de gemarkeerde velden.",
  "data": {
    "status": 400,
    "fields": {
      "kvk_nummer": "Vul een geldig KVK-nummer van 8 cijfers in.",
      "email": "Er bestaat al een account met dit e-mailadres."
    }
  }
}
```
Gebruik als veldnamen `kvk_nummer`, `contactpersoon`, `email`, `telefoon`, `plaats`, `password` en `accepted_terms`. Fouten die niet bij één veld horen, komen in `message` (zonder `fields`).

**429**: te veel pogingen. Zet `Retry-After` **en** `data.retry_after` (seconden). De app kan de header niet lezen, omdat `Access-Control-Expose-Headers` hem niet bevat; daarom ook in de body.
```json
{ "code": "hw_api_rate_limited", "message": "Te veel registratiepogingen. Wacht 15 minuten en probeer het opnieuw.", "data": { "status": 429, "retry_after": 900 } }
```

**503**: KvK-koppeling of mail tijdelijk niet beschikbaar: `{ "code": "hw_register_unavailable", ... }`.

**Let op:** "Er bestaat al een account met dit e-mailadres" verraadt of een e-mailadres bekend is. De website doet dat nu ook. Wil je dat niet, geef dan in beide gevallen 201 en stuur de bestaande gebruiker een mail. De app hoeft daarvoor niet te veranderen.

---

## 2. `POST /horecawaarheid/v1/account/delete`

Alleen met een geldig Bearer access token (`permission_callback => 'hw_api_require_bearer_user'`, net als `/auth/logout`).

### Request (JSON)

| Veld | Type | Verplicht | Opmerking |
|---|---|---|---|
| `password` | string | ja | Opnieuw bevestigen. Een gestolen access token mag niet genoeg zijn om een account te verwijderen. |
| `confirm_email` | string | ja | Hoofdletterongevoelig gelijk aan `user_email`, net als op de site |

### Verwerking

1. Rate limit: gebruik de login-limiter op het e-mailadres van de gebruiker (`hw_api_login_retry_after()`). Een fout wachtwoord telt als mislukte poging.
2. `wp_check_password($password, $user->user_pass, $user->ID)` moet slagen.
3. `strtolower($confirm_email) === strtolower($user->user_email)`.
4. `hw_delete_user_platform_data($user_id)`. Die roept `wp_delete_user()` aan, en via de bestaande hook `deleted_user` → `hw_api_revoke_all_user_tokens` worden **alle** app-sessies ingetrokken.

### Responses

**200**
```json
{ "status": "deleted" }
```
**400** `hw_account_delete_confirm_mismatch`: het e-mailadres klopt niet.
**403** `hw_account_delete_invalid_password`: het wachtwoord is onjuist.
**401** `hw_api_unauthorized`: geen of een ongeldig token (de app ververst dan één keer).
**429** `hw_api_rate_limited`: met `data.retry_after`.

De app wist na een 200 zelf zijn lokale tokens en toont de bevestiging.

---

## Testen

- **CORS:** de preflight van `OPTIONS /auth/register` en `/account/delete` vanaf `https://localhost`, `capacitor://localhost`, `http://tauri.localhost` en `tauri://localhost` geeft 200 met de juiste `Access-Control-Allow-Origin`.
- **Registreren:** het account staat als *pending*, de verificatiemail komt aan, inloggen vóór de verificatie faalt, en inloggen erna lukt.
- **Verwijderen:**
  - na een 200 is de gebruiker weg;
  - elk refresh token van die gebruiker geeft 401 op `/auth/refresh`;
  - een fout wachtwoord geeft 403;
  - na 5 fouten volgt een 429.
