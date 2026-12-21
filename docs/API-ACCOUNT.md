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

### Verwerking

1. Rate limiting, in deze volgorde:
   - een eigen limiet per IP voor de app (`hw_api_client_ip`, standaard 10 pogingen per 15 minuten, filter `hw_api_register_rate_limit`). Elke poging telt, ook een geslaagde;
   - daarna dezelfde limiet als de website: `hw_frontend_registration_rate_limit_allowed($kvk, $email)`.

   Bij een blokkade: **429**.
2. Validatie met `hw_validate_company_registration()`. Die functie gebruikt de website ook, dus de regels zijn altijd gelijk:
   - `kvk_nummer`: aanwezig, 8 cijfers, en bij de KvK een horecabedrijf met een bedrijfsnaam;
   - `contactpersoon` is niet leeg;
   - `email` is geldig;
   - `password` voldoet aan `hw_validate_password_criteria()`;
   - `accepted_terms === true`.
3. **Bestaand e-mailadres:** dit is géén veldfout. Zijn de andere velden goed, dan krijgt de app hetzelfde 201-antwoord als bij een nieuwe aanvraag. De eigenaar van het account krijgt een mail "Je hebt al een account", maximaal één per uur per adres. De website doet nu precies hetzelfde. Zo verraadt geen van beide of een adres bekend is.
4. Geen fouten? Dan `hw_company_registration_verification_decision()` en `hw_create_pending_company_registration()`. Het account krijgt de rol `subscriber` en wacht op verificatie. De verificatiemail gaat weg, net als op de site.

### Responses

**201 Created**: aanvraag ontvangen. Dit is ook het antwoord bij een bestaand e-mailadres. Er komen **geen tokens** mee: inloggen kan pas na de verificatie.
```json
{ "status": "verification_pending", "message": "Je aanvraag is ontvangen. Open de link in de verificatiemail om je registratie af te ronden." }
```

**400** `hw_register_invalid`: validatiefouten per veld in `data.fields`.
```json
{
  "code": "hw_register_invalid",
  "message": "Controleer de gemarkeerde velden.",
  "data": {
    "status": 400,
    "fields": {
      "kvk_nummer": "Vul een geldig KVK-nummer van 8 cijfers in.",
      "password": "Je wachtwoord voldoet nog niet aan alle eisen."
    }
  }
}
```
Mogelijke veldnamen: `kvk_nummer`, `contactpersoon`, `email`, `password` en `accepted_terms`. Fouten die niet bij één veld horen (bijvoorbeeld "Voor dit bedrijf zijn recent al meerdere verificatieaanvragen gedaan"), komen ook als 400 `hw_register_invalid`, maar alleen met een `message` en zonder `fields`.

**429** `hw_api_rate_limited`: met `Retry-After`-header **en** `data.retry_after` (seconden). De app kan de header niet lezen, omdat `Access-Control-Expose-Headers` hem niet bevat; daarom staat de waarde ook in de body.
```json
{ "code": "hw_api_rate_limited", "message": "Te veel registratiepogingen. Wacht 15 minuten en probeer het opnieuw.", "data": { "status": 429, "retry_after": 900 } }
```

**503** `hw_register_unavailable`: de KvK-koppeling is niet bereikbaar of de verificatiemail kon niet worden verstuurd. Er is dan geen account aangemaakt.

---

## 2. `GET /horecawaarheid/v1/account/delete-preview`

Alleen met een geldig Bearer access token (`hw_api_require_bearer_user`). Roep dit aan voordat je het verwijderscherm toont.

### Response 200
Kan verwijderen:
```json
{
  "can_delete": true,
  "blocked_reason": null,
  "blocked_until": null,
  "two_factor_required": true,
  "minimum_term": null
}
```

Geblokkeerd door een lopende minimumtermijn:
```json
{
  "can_delete": false,
  "blocked_reason": "minimum_term_active",
  "blocked_until": "2027-09-30",
  "two_factor_required": false,
  "minimum_term": {
    "ends_at": "2027-09-30",
    "remaining_payments": 9,
    "amount_cents": 4900,
    "currency": "EUR",
    "next_payment_at": "2027-01-01",
    "cancellation_requested": false
  }
}
```

| Veld | Betekenis |
|---|---|
| `can_delete` | `false` als verwijderen nu niet kan; toon dan geen verwijderformulier. |
| `blocked_reason` | `null`, `"admin"` (beheerdersaccount) of `"minimum_term_active"` (lopende minimumtermijn). |
| `blocked_until` | Bij `minimum_term_active`: de datum (`YYYY-MM-DD`) waarop de minimumtermijn eindigt. Anders `null`. |
| `two_factor_required` | `true` als de gebruiker 2FA aan heeft. Het verwijderen vraagt dan ook een code (zie hieronder). |
| `minimum_term` | Bij `minimum_term_active`: de lopende termijn. `ends_at` en `next_payment_at` zijn datums (`YYYY-MM-DD`), `amount_cents` is het bedrag per termijn en `cancellation_requested` is `true` als de klant al heeft opgezegd. Anders `null`. |

**Minimumtermijn:** zolang die loopt, kan het account niet worden verwijderd, niet in de app en niet op de website. Toon in plaats van het formulier een melding, bijvoorbeeld:
- nog niet opgezegd: "Je abonnement heeft een minimumtermijn tot 30-09-2027. Tot die datum kun je je account niet verwijderen. Je kunt wel opzeggen, dan stopt het abonnement aan het einde van de termijn.";
- al opgezegd (`cancellation_requested: true`): "Je hebt je abonnement opgezegd. Het stopt op 30-09-2027. Daarna kun je je account verwijderen."

Alleen een beheerder kan zo'n account in wp-admin verwijderen. wp-admin toont dan een waarschuwing; het Mollie-abonnement wordt direct geannuleerd.

---

## 3. `POST /horecawaarheid/v1/account/delete`

Alleen met een geldig Bearer access token (`permission_callback => 'hw_api_require_bearer_user'`). Een websitecookie is niet genoeg.

### Request (JSON)

| Veld | Type | Verplicht | Opmerking |
|---|---|---|---|
| `password` | string | ja | Opnieuw bevestigen. Een gestolen access token mag niet genoeg zijn om een account te verwijderen. |
| `confirm_email` | string | ja | Hoofdletterongevoelig gelijk aan `user_email`, net als op de site. |
| `challenge_token` | string | bij 2FA, tweede stap | Uit `data.challenge_token` van het antwoord `hw_account_delete_2fa_required`. |
| `code` | string | bij 2FA, tweede stap | De 6-cijferige code uit de mail. |

### Verwerking

1. Beheerders (`manage_options`) worden geweigerd. Loopt er een minimumtermijn, dan volgt 409 `hw_account_delete_minimum_term_active`. Dat gebeurt vóór het wachtwoord en de 2FA: er wordt geen code gemaild en er telt geen mislukte poging.
2. Rate limit: de login-limiter op het e-mailadres van de gebruiker (`hw_api_login_retry_after()`). Een fout wachtwoord, een fout e-mailadres en een foute 2FA-code tellen elk als mislukte poging. Na 5 fouten in 15 minuten volgt 429.
3. `wp_check_password()` en de controle van `confirm_email`.
4. **2FA** (alleen als de gebruiker 2FA aan heeft):
   - zonder `challenge_token` en `code` mailt de server een code en antwoordt met 400 `hw_account_delete_2fa_required`;
   - stuur daarna hetzelfde verzoek opnieuw, mét `challenge_token` en `code`. Stuur `password` en `confirm_email` ook weer mee.

   Een code voor inloggen werkt hier niet, en andersom. De code is 10 minuten geldig, en na 5 foute codes vervalt hij.
5. `hw_delete_user_platform_data($user_id)`, net als op de website:
   - eerst Mollie (`hw_prepare_user_billing_for_deletion()`): alle abonnementen en add-ons worden geannuleerd en het klantobject bij Mollie wordt verwijderd. Lukt een van deze stappen niet, dan wordt er **niets** verwijderd (503);
   - daarna worden het account en de bijbehorende data verwijderd. Alle rijen van de gebruiker in `{prefix}hw_api_tokens` worden verwijderd, dus elk access en refresh token van die gebruiker is direct ongeldig.

### Responses

**200**
```json
{ "status": "deleted" }
```
Er staat geen `minimum_term` meer in: een account met een lopende minimumtermijn wordt niet verwijderd (409).

**400** `hw_account_delete_2fa_required`: code gemaild, nog niets verwijderd.
```json
{
  "code": "hw_account_delete_2fa_required",
  "message": "We hebben een verificatiecode naar je e-mailadres gestuurd. Vul die in om het verwijderen te bevestigen.",
  "data": { "status": 400, "challenge_token": "Ab3...", "expires_in": 600, "delivery": "email" }
}
```

**400** `hw_2fa_invalid`, `hw_2fa_missing`, `hw_2fa_expired`, `hw_2fa_locked` of `hw_2fa_user_missing`: de 2FA-code is fout of niet meer geldig.
- Is `data.restart_two_factor` gelijk aan `false` (`hw_2fa_invalid`, `hw_2fa_missing`), laat de gebruiker de code dan opnieuw invullen.
- Is het `true`, vraag dan een nieuwe code aan door het verzoek te sturen zonder `challenge_token` en `code`.

Deze fouten zijn bewust 400 en geen 401. Bij een 401 ververst de app zijn token en stuurt hij het verzoek opnieuw, waardoor er een tweede code gemaild zou worden.

**400** `hw_account_delete_confirm_mismatch`: het e-mailadres klopt niet.

**400** `hw_account_delete_admin_forbidden`: een beheerdersaccount kan niet via de app worden verwijderd. Dit is bewust geen 403, omdat de app een 403 als "wachtwoord onjuist" toont.

**401** `hw_api_unauthorized`: geen of een ongeldig token (de app ververst dan één keer).

**403** `hw_account_delete_invalid_password`: het wachtwoord is onjuist.

**409** `hw_account_delete_minimum_term_active`: er loopt een minimumtermijn, er is niets verwijderd. `data` bevat dezelfde velden als de preview. Toon `message`, of je eigen tekst met `blocked_until`.
```json
{
  "code": "hw_account_delete_minimum_term_active",
  "message": "Je abonnement heeft een minimumtermijn tot 30 september 2027. Tot die datum kun je je account niet verwijderen. Je kunt wel opzeggen, dan stopt het abonnement aan het einde van de termijn.",
  "data": {
    "status": 409,
    "can_delete": false,
    "blocked_reason": "minimum_term_active",
    "blocked_until": "2027-09-30",
    "minimum_term": { "ends_at": "2027-09-30", "remaining_payments": 9, "amount_cents": 4900, "currency": "EUR", "next_payment_at": "2027-01-01", "cancellation_requested": false }
  }
}
```

**429** `hw_api_rate_limited`: met `data.retry_after`. Komt na te veel mislukte pogingen, of als er te veel 2FA-codes zijn aangevraagd (3 per 10 minuten).

**503**: nog niets verwijderd, later opnieuw proberen. Mogelijke codes:
- `hw_account_delete_billing_failed`: Mollie kon niet worden bijgewerkt;
- `hw_2fa_mail_failed`: de 2FA-code kon niet worden gemaild.

**500** `hw_account_delete_failed`: het verwijderen zelf is mislukt.

De app wist na een 200 zelf zijn lokale tokens en toont de bevestiging.

---

## Wat de app moet aanpassen

1. **2FA bij verwijderen.**
   - Vang 400 `hw_account_delete_2fa_required` af.
   - Toon een invoerveld voor de code en bewaar `data.challenge_token`.
   - Stuur daarna `password`, `confirm_email`, `challenge_token` en `code` mee.
   - Bij `hw_2fa_*` met `restart_two_factor: true`: vraag een nieuwe code aan.

   Nu toont de app bij 2FA-gebruikers alleen de melding, en kunnen die hun account in de app niet verwijderen.
2. **Preview.**
   - Roep `GET /account/delete-preview` aan bij het openen van het verwijderscherm.
   - Verberg het formulier als `can_delete` `false` is.
   - Bij `blocked_reason` `minimum_term_active`: toon de einddatum (`blocked_until`) en dat de klant kan opzeggen, of, bij `cancellation_requested: true`, dat het abonnement op die datum stopt.
   - Kondig het codeveld aan als `two_factor_required` `true` is.
3. **409 afvangen.** Komt `hw_account_delete_minimum_term_active` toch terug (bijvoorbeeld omdat de preview oud was), toon dan dezelfde melding als bij de preview. Het 200-antwoord heeft geen `minimum_term` meer.
4. **Types.**
   - Voeg in `src/api/types.ts` de nieuwe codes toe: `hw_account_delete_2fa_required`, `hw_account_delete_admin_forbidden`, `hw_account_delete_billing_failed`, `hw_account_delete_minimum_term_active` en `hw_account_delete_failed`.
   - Voeg ook de velden `data.challenge_token`, `data.restart_two_factor`, `data.blocked_reason`, `data.blocked_until` en `data.minimum_term` toe, en in de preview `blocked_until` en `minimum_term.cancellation_requested`.
   - `ApiError` in `src/api/http.ts` neemt `data.challenge_token` en `data.restart_two_factor` nog niet over.
5. **Registreren:** de melding "Er bestaat al een account met dit e-mailadres" komt niet meer. Hier hoeft niets te veranderen.

---

## Testen

- **CORS:** de preflight van `OPTIONS /auth/register`, `/account/delete-preview` en `/account/delete` vanaf `https://localhost`, `capacitor://localhost`, `http://tauri.localhost` en `tauri://localhost` geeft 200 met de juiste `Access-Control-Allow-Origin`.
- **Registreren:**
  - het account staat als *pending* en de verificatiemail komt aan;
  - inloggen vóór de verificatie faalt, en inloggen erna lukt;
  - met een bestaand e-mailadres komt hetzelfde 201-antwoord, en de eigenaar krijgt één mail.
- **Verwijderen:**
  - na een 200 is de gebruiker weg en zijn al zijn tokenrijen verwijderd;
  - elk refresh token van die gebruiker geeft 401 op `/auth/refresh`;
  - een fout wachtwoord geeft 403, en na 5 fouten volgt een 429;
  - met 2FA komt eerst `hw_account_delete_2fa_required`, en daarna lukt het met de code uit de mail;
  - met een lopende minimumtermijn geeft de preview `can_delete: false` met `blocked_reason` `minimum_term_active` en `blocked_until`, en geeft verwijderen 409 zonder dat er een 2FA-code wordt gemaild; ook na opzeggen blijft het geblokkeerd tot de einddatum;
  - zonder minimumtermijn zijn na het verwijderen het Mollie-abonnement en de Mollie-klant verwijderd.
- Plugin-test: `tests/api-account-smoke.php` (zie de README van de plugin).
