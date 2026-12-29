# Dashboardfuncties: inventarisatie voor de app

Stand: 21 december 2026. Gebaseerd op `horecawaarheid-mvp` (plugin, commit `c7fe06e` plus de nog niet gecommitte wijzigingen in `api-auth.php`, `helpers.php`, `shortcodes-account.php` en `profile-account.css`) en `horecawaarheid-app` (commit `b004c8b`).

Doel: per functie van het ondernemersdashboard vastleggen wat het doet, waar het in de code zit, welke data erin en eruit gaat, hoe het nu wordt aangeroepen en of er al een app-endpoint met Bearer-token is.

## Hoe het dashboard is opgebouwd

- De ondernemer ziet de pagina's uit `hw_nav_items()` en `templates/header.php`: Dashboard, Financiële invoer, Contracten, Adviezen, Rapporten, Mijn abonnement, Bedrijfsprofiel en Instellingen. Onder Instellingen hangen Meldingen, Beveiliging, Export-instellingen en Account verwijderen.
- Elke pagina is een WordPress-pagina met een shortcode (zie README, regel 179 e.v.). De HTML wordt aan de serverkant gerenderd met `hw_render_template()` en `hw_render_app_page()`.
- Mutaties lopen nu via drie routes:
  - **Formulier-post naar de pagina zelf** (de shortcode verwerkt `$_POST`), met een WordPress-nonce.
  - **`admin-post.php?action=...`** (`admin_post_*`), met een nonce in POST of in de URL.
  - **`admin-ajax.php`** (`wp_ajax_*`), met de nonce `hw_contract_ajax`. Dit wordt alleen bij contracten gebruikt.
- REST onder `horecawaarheid/v1` bestaat al voor de app-API (`includes/api/`), de chat (`includes/ai-chat.php`), het supportpaneel voor medewerkers (`includes/support/rest-routes.php`) en de Mollie-webhook.
- Alles wat via cookie + nonce werkt, werkt **niet** vanuit de app. `hw_api_determine_current_user()` zet bij een Bearer-header de cookie-auth uit, en `admin-post.php`/`admin-ajax.php` zijn geen REST-requests, dus daar wordt een token sowieso niet gelezen.

### Authenticatie op bestaande REST-routes

| Permission callback | Werkt met Bearer? | Gebruikt door |
|---|---|---|
| `hw_api_require_bearer_user` | Ja, alleen Bearer | `/auth/logout`, `/account/*` |
| `hw_api_require_user` | Ja (en ook cookie) | `/me`, `/dashboard` |
| `hw_ai_chat_permission_check_with_bearer` | Ja (Bearer of cookie + nonce) | `POST /chat` |
| `hw_ai_chat_permission_check` | **Nee**, vereist `X-WP-Nonce` | `/chat/history`, `/chat/session/messages`, `/chat/tickets/{id}/messages` |
| `hw_support_rest_permission` | Ja (Bearer of cookie + nonce, sinds plugin bafe6f8), alleen beheerders en medewerkers | `/support/*` |

### Wat de app al heeft

- Schermen: Login, 2FA, Registreren, Dashboard, Account verwijderen.
- `src/api/client.ts`: centrale client die bij een 401 één keer `/auth/refresh` doet en bij een tweede 401 uitlogt.
- `src/auth/secureStorage.ts`: refresh token in `capacitor-secure-storage-plugin`, access token alleen in het geheugen (`accessToken.ts`), plus een storage-guard-test.
- Er is nog geen navigatie (onderbalk of zijbalk) en geen camera- of bestandsplugin.

---

## Overzicht

| # | Functie | Huidige aanroep | Bearer-endpoint? |
|---|---|---|---|
| 1 | Dashboard (KPI's, trends, waarschuwingen) | shortcode (GET) | **Ja**: `GET /dashboard` |
| 2 | Financiële invoer | formulier-post + nonce | **Ja** (sinds stap 2 van fase 2): `/financial`, `/financial/preview`, `/financial/entries` |
| 3 | Contracten: overzicht en detail/analyse | shortcode (GET) | **Ja** (stap 3): `GET /contracts`, `GET /contracts/{id}` |
| 4 | Contract uploaden + AI-analyse | `wp_ajax_hw_contract_upload` + nonce (fallback: formulier-post) | **Ja** (stap 4): `POST /contracts` (multipart) |
| 5 | Analysestatus, herstel na onderbroken upload | `wp_ajax_*` + nonce | **Ja**: `GET /contracts/{id}/status`, `GET /contracts/recover?upload_token=` (stap 4) |
| 6 | Contract opnieuw analyseren | `wp_ajax_hw_contract_reanalyse` / `admin_post_*` + nonce | **Ja** (stap 3): `POST /contracts/{id}/reanalyse` |
| 7 | Contract verwijderen | `admin_post_hw_contract_delete` + nonce in URL | **Ja** (stap 3): `POST /contracts/{id}/delete` |
| 8 | Contract bekijken (preview) | `admin_post_hw_contract_privacy_view` + nonce | **Ja** (stap 5): `GET /contracts/{id}/preview` |
| 9 | Voorbeeldcontracten | shortcode (GET) + `admin_post_*` preview | **Ja** (stap 5): `GET /contracts/examples`, `/contracts/examples/{key}` (+ `/preview`) |
| 10 | Adviezen | shortcode (GET) | **Ja** (stap 6): `GET /advice?period=latest\|week\|month` |
| 11 | Rapporten | shortcode (GET) | **Ja** (stap 7): `GET /reports?period=week\|month\|quarter\|year&anchor=` |
| 12 | Export (PDF/KPI-PDF/XLS/CSV/JSON, mailen) | `init`-hook op `?hw_export=1` + nonce | **Ja** (stap 8): `GET /exports/options`, `GET /exports`, `POST /exports/mail` |
| 13 | AI-chat | REST | **Ja** (sinds stap 1 van fase 2): alle klantroutes |
| 14 | Bedrijfsprofiel (bekijken, bewerken, richtlijnen) | formulier-post + nonce | **Ja** (stap 9): `GET /profile`, `POST /profile` |
| 15 | Meldingen-instellingen | formulier-post + nonce | **Ja** (stap 10): `GET /settings`, `POST /settings/notifications` |
| 16 | Beveiligingsinstellingen | formulier-post + nonce | **Ja** (stap 10): `GET /settings`, `POST /settings/security` |
| 17 | Export-instellingen | formulier-post + nonce | **Ja** (stap 10): `GET /settings`, `POST /settings/export` |
| 18 | Mijn abonnement (status, verbruik, betalingen) | shortcode (GET) | **Ja** (stap 11): `GET /subscription`, `GET /subscription/payments` |
| 19 | Abonnement opzeggen | `admin_post_hw_subscription_cancel` + nonce | **Ja** (stap 11): `GET /subscription/cancel-preview`, `POST /subscription/cancel` |
| 20 | Abonnement kiezen en afrekenen (Mollie) | `admin_post_*` + nonce, redirect naar Mollie | **Alleen lezen** (stap 12): `GET /subscription/plans`; kiezen en afrekenen op de website (open vraag 2) |
| 21 | Capaciteit-add-ons kopen of stoppen | `admin_post_*` + nonce, redirect naar Mollie | **Ja** (stap 12): `GET /subscription/addons`, `POST /subscription/addons/{id}/cancel`; kopen op de website |
| 22 | Facturen (lijst, PDF downloaden, factuurgegevens) | shortcode + `admin_post_hw_invoice_download` + nonce | **Ja** (stap 11): `GET /invoices`, `GET /invoices/{id}/pdf` (factuurgegevens niet) |
| 23 | Account verwijderen | `admin_post_hw_delete_account` + nonce | **Ja**: `/account/delete-preview`, `/account/delete` |
| 24 | Login, 2FA, uitloggen, registreren | formulier-post | **Ja**: `/auth/*`, `/me` |
| 25 | Kassakoppeling (omzet uit de kassa) | nieuw, geen websitescherm | **Ja** (plugin 364b2f9, branch `feature/pos-basis`): `/pos/providers`, `/pos/connections(/{id}(/delete\|/test\|/import\|/revenue))`; schermen `/kassa` en `/kassa/:id` |
| 26 | Kostenposten met "Te bevestigen" | nieuw, geen websitescherm | **Ja** (plugin ccb39d8, branch `feature/costs-basis`): `/costs`, `/costs/{id}(/confirm\|/reject\|/reopen\|/delete)`, `/costs/confirm`; scherm `/kosten` (app-branch `feature/costs-screen`) |
| 27 | Vaste kosten uit contracten | nieuw, geen websitescherm | **Ja, alleen plugin** (branch `feature/contract-costs`): `/contracts/{id}/costs(/amounts\|/amounts/delete\|/running)`, `/contracts/{id}/details`; nog geen scherm |
| 28 | Bonnen scannen | nieuw, geen websitescherm | **Ja** (plugin bf3d2de, branch `feature/receipt-scan`): `POST /costs/receipts`; scherm `/kosten/bon` |
| — | Rol en rechten | — | **Ja** (stap 13): `role` en `permissions` in `/me` en in de loginrespons |
| — | Supportpaneel `/support/*` | REST, alleen beheerders en medewerkers | **Ja** (stap 14): Bearer op de bestaande routes; schermen `/support`, `/support/tickets/:id`, `/support/klanten/:id` |
| — | Backoffice/notities | `admin_post_*`, alleen `manage_options` | **Ja** (stap 15, plugin 838944b): `GET /backoffice`, `POST /backoffice/tasks(/{id}(/status\|/delete))`, `POST /backoffice/notes(/{id}(/delete))`; scherm `/notities` |

---

## 1. Dashboard

**Wat de gebruiker doet:** ziet de cijfers van de nieuwste week (of een gekozen invoer): omzet, kosten, winst, KPI-percentages met beoordeling, trends ten opzichte van de vorige week met data, waarschuwingen, de top 3 adviezen, het aantal contracten en het abonnementsverbruik.

- **Bestanden:** `includes/shortcodes-dashboard.php` (`hw_build_dashboard_context`, `hw_dashboard_week_calculation`, `hw_dashboard_kpi_rows`, `hw_dashboard_trends`), `templates/dashboard.php`, `includes/calculations.php`, `includes/api/api-routes-dashboard.php`.
- **In:** optioneel `entry_id` (website: `?hw_financiele_invoer=`).
- **Uit:** `figures` (omzet, vier kostensoorten, totale kosten, bruto- en nettowinst), `percentages`, `kpis[]` (label, waarde, status, tone), `warnings[]`, `trends[]`, `advices[]` (max. 3), `contract_count`, `entries[]` (id, week_key, mode, created_at), `subscription` (plan, status, verbruik).
- **Berekening:** dagomzet in een week wordt opgeteld; van de weekkosten telt alleen de laatst gewijzigde invoer.
- **Aanroep nu:** shortcode, alleen lezen.
- **Bearer-endpoint:** **ja**, `GET /dashboard` (accepteert ook cookie).
- **In de app:** `DashboardPage.tsx` bestaat al.

## 2. Financiële invoer

**Wat de gebruiker doet:** voert dagomzet in per btw-tarief (0, 9 en 21%, inclusief btw) of, met het juiste abonnement, weekkosten (inkoop, personeel, huur, overig). Ziet direct een live doorrekening en een lijst van eerdere dag- en weekregistraties. Als er voor die dag al een registratie is, kiest de gebruiker *toevoegen*, *vervangen* of *verwijderen*.

- **Bestanden:** `includes/shortcodes-financial.php` (`hw_financial_shortcode`, `hw_save_financial_entry`, lock- en duplicaatlogica), `includes/validation.php` (`hw_validate_financial_submission`), `includes/calculations.php` (`hw_calculate_financial_values`, `hw_get_financial_posts_for_week`, `hw_create_advice_posts_for_financial`, `hw_maybe_send_kpi_warning_email`), `templates/invoer.php` (formulier en lijst met eerdere registraties), `assets/js/financial-live.js` (liveberekening in de browser, een JS-kopie van de PHP-formules).
- **In:** `invoer_mode` (`daily`/`weekly`), `invoer_datum` (Y-m-d), `omzet_0_btw`, `omzet_9_btw`, `omzet_21_btw` (incl. btw), `inkoopkosten`, `personeelskosten`, `huurkosten`, `overige_kosten`, `hw_financial_duplicate_action` (`add`/`replace`/`delete`/leeg).
- **Uit:** succes- of foutmelding per veld, `duplicate_prompt` als er al een dagregistratie bestaat, de bijgewerkte lijst met registraties. Bij opslaan worden ook adviezen aangemaakt en eventueel een KPI-waarschuwingsmail verstuurd (afhankelijk van het abonnement).
- **Abonnement:** zonder feature `financial_input` mag alleen dagomzet worden ingevoerd en worden kosten op 0 gezet.
- **Aanroep nu:** formulier-post naar de pagina, nonce `hw_save_financial` (`hw_financial_nonce`).
- **Bearer-endpoint:** **ja**, alleen Bearer (`includes/api/api-routes-financial.php`):
  - `GET /financial`: dag- en weekregistraties en `can_use_weekly`
  - `POST /financial/preview`: liveberekening zonder opslaan
  - `POST /financial/entries`: opslaan. 201 bij een nieuwe invoer en 200 bij een bijgewerkte, 409 `hw_financial_duplicate` met `existing` en `actions`, en `duplicate_action=add|replace|delete`.
- **In de app:** `src/api/financial.ts` en `src/pages/FinancialPage.tsx` (route `/invoer`). Test: `tests/api-financial-smoke.php`.

## 3. Contracten: overzicht en detail

**Wat de gebruiker doet:** ziet een lijst van eigen contracten met type, status, risico, score en waarschuwingen voor contracten die binnen 90 dagen aflopen. Opent een contract voor de volledige AI-analyse.

- **Bestanden:** `includes/shortcodes-contracts.php`, `templates/contract.php`, `includes/contracts/shortcode/analysis-view-model.php` (`hw_contract_analysis_data`), `includes/contracts/shortcode/examples.php` (`hw_contract_expiry_alerts`, risico- en statussleutels), `includes/contracts/shortcode/checklists.php`.
- **In:** optioneel `hw_contract` (id) voor de detailweergave.
- **Uit (lijst):** per contract id, `contract_naam`, `contract_type`, `contract_status` (Actief/Loopt af/Verlopen/Concept), `contract_risico`, `contract_einddatum`, analysestatus. Daarnaast verloopwaarschuwingen (`id`, `name`, `days`).
- **Uit (detail, `hw_contract_analysis_data`):** `title`, `status`, `error`, `score`, `risk`, `points`, `positive_points`, `hidden_risks`, `advice_items`, `checklist_control`, `missing_parts`, `main_risks`, `improvement_advice`, `summary`, `confidence`, `clauses_reviewed`, `analyzed_at`, `analyzed_at_requires_reanalysis`.
- **Aanroep nu:** shortcode (GET), eigenaarscontrole via `hw_user_can_view_post()`.
- **Bearer-endpoint:** **ja** (`includes/api/api-routes-contracts.php`): `GET /contracts` en `GET /contracts/{id}`. In de app ziet ook een beheerder alleen de eigen contracten; een contract van een ander geeft 404.
- **In de app:** `src/pages/ContractsPage.tsx` (`/contracten`) en `src/pages/ContractDetailPage.tsx` (`/contracten/:id`). Test: `tests/api-contracts-smoke.php`.

## 4. Contract uploaden en AI-analyse

**Wat de gebruiker doet:** kiest een bestand, eventueel met naam, type en status, en uploadt het. De analyse start direct.

- **Bestanden:** `includes/contracts/shortcode/ajax.php` (`hw_ajax_contract_upload`), `includes/contracts/shortcode/upload-storage.php` (`hw_upload_contract_file`, `hw_save_uploaded_contract`, private opslag), `includes/contracts/shortcode/analysis-runner.php` (`hw_analyze_contract_with_ai`), `includes/contracts/contract-text-extraction.php`, `includes/contracts/contract-analysis-service.php`, `includes/safe-contract-downloads.php` (private map, bestanden worden verwijderd samen met de post), `includes/validation.php` (`hw_validate_contract_submission`), `assets/js/contracts.js`.
- **In (multipart):** `contract_bestand` (bestand), `contract_naam`, `contract_type`, `contract_status`, `upload_token` (client-ID om de upload na een time-out terug te vinden).
- **Validatie (identiek overnemen):** alleen PDF, DOCX en TXT (`wp_check_filetype_and_ext`), maximaal 10 MB (`hw_contract_max_upload_size()`), geblokkeerde extensies (php, js, html, svg, enz.).
- **Limieten:** opslaglimiet (`hw_user_has_remaining_storage`), maandelijkse analyselimiet (`hw_user_has_remaining_analyses`) en een rate limit van 6 uploads per uur per gebruiker en IP.
- **Uit:** `contract_id`, `status` (`processing`/`completed`/`failed`), `error`.
- **Let op:** tekstextractie werkt zonder OCR. Een PDF zonder tekstlaag geeft *"Deze PDF bevat geen tekst die zonder OCR kan worden uitgelezen"*. Zie open vraag 1 over de camera.
- **Aanroep nu:** `wp_ajax_hw_contract_upload` met de nonces `hw_contract_ajax` én `hw_save_contract`. Fallback: formulier-post naar de pagina.
- **Bearer-endpoint:** **ja** (stap 4), `POST /contracts` (multipart, `includes/api/api-routes-contracts.php`):
  - zelfde velden, validatie (`hw_validate_contract_submission`), rate limit (scope `contract_upload`, 6 per uur per gebruiker en IP, gedeeld met de website) en opslag- en analyselimiet als `hw_ajax_contract_upload`
  - 400 `hw_contract_invalid` met `data.fields.contract_bestand`, 403 `hw_contract_storage_limit` of `hw_contract_analysis_limit`, 429 `hw_api_rate_limited`
  - **Afwijkend van de AJAX-route:** de analyse loopt niet in het request maar wordt via cron ingepland (`hw_save_uploaded_contract(..., true)`, zoals het websiteformulier zonder JavaScript). Antwoord 202 `processing` met `contract_id` en de lijstregel; 201 met `failed` als inplannen mislukt. De app pollt daarna op het detailscherm.
  - Een ingeplande eerste analyse wordt opgeslagen met bron `upload` (meta `_hw_contract_queued_analysis_source`). Voorheen werd dat via cron `reanalysis`, ook bij het websiteformulier.
  - Testfilter `hw_contract_upload_allow_test_sideload` (standaard uit), omdat `is_uploaded_file()` in een test zonder HTTP faalt.
- **In de app:** `src/pages/ContractUploadPage.tsx` (`/contracten/nieuw`): bestand kiezen (`<input type="file">`, werkt in de Android- en iOS-WebView en in Tauri), naam en type. Status is altijd Actief, net als op de website. Controle vooraf op extensie en 10 MB. Knop "Contract uploaden" op de contractenlijst (niet als de opslag- of analyselimiet bereikt is). Test: `tests/api-contracts-upload-smoke.php`.
- **Nog niet:** de documentscanner (zie open vraag 1).

## 5. Analysestatus en herstel na een onderbroken upload

**Wat de gebruiker doet:** niets zelf. De pagina pollt de status tot de analyse klaar is en zoekt na een afgebroken request het contract terug via `upload_token`.

- **Bestanden:** `includes/contracts/shortcode/ajax.php` (`hw_ajax_contract_analysis_status`, `hw_ajax_contract_upload_recover`), `analysis-view-model.php` (`hw_contract_effective_analysis_status`).
- **In:** `contract_id`, of `upload_token`.
- **Uit:** `contract_id`, `status`, `error`, `last_run`.
- **Limiet:** 120 statusverzoeken per minuut per contract.
- **Aanroep nu:** `wp_ajax_*` + nonce `hw_contract_ajax`.
- **Bearer-endpoint:** **ja**. `GET /contracts/{id}/status` (zelfde limiet, gedeeld met de website). De app pollt elke 2,5 seconden zolang de status `processing` is. `GET /contracts/recover?upload_token=` (stap 4) zoekt alleen in de eigen contracten; 400 zonder token, anders 404. De app stuurt bij elke upload een nieuw `upload_token` (`crypto.randomUUID()`, alleen in het geheugen) en zoekt na een netwerkfout of 5xx tot 8 keer (elke 1,5 s, zoals de website) het contract terug. Na een 4xx zoekt de app niet, want dan is er niets aangemaakt.
- **Foutcode (sinds 16d, plugin f5cd448):** de status, de upload-respons, de 202 van opnieuw analyseren en de analyse in `GET /contracts/{id}` geven naast `error` ook `error_code`: de code die `hw_mark_contract_analysis_failed()` bewaart (`_hw_contract_analysis_error_code`, bijv. `analysis_limit_reached`). Alleen gevuld als er ook een melding is. Test: `tests/api-contracts-smoke.php`.

## 6. Contract opnieuw analyseren

- **Bestanden:** `ajax.php` (`hw_ajax_contract_reanalyse`, wordt gepland via `hw_schedule_contract_reanalysis` en cron `hw_contract_reanalyse_event`), `actions.php` (`hw_handle_contract_reanalyse`, synchroon).
- **In:** `contract_id`.
- **Uit:** `status` (`processing`, of de huidige status als plannen niet lukt), `error`.
- **Limieten:** 5 keer per uur per contract, plus de maandelijkse analyselimiet.
- **Aanroep nu:** AJAX + nonce, of `admin_post` + nonce `hw_contract_reanalyse_{id}` in de URL.
- **Bearer-endpoint:** **ja**, `POST /contracts/{id}/reanalyse`: plant via cron in, zoals de AJAX-route (202 `processing`; 403 `hw_contract_analysis_limit`; 429 na 5 pogingen per uur).

## 7. Contract verwijderen

- **Bestanden:** `actions.php` (`hw_handle_contract_delete` → `wp_trash_post`). Het private bestand wordt opgeruimd via `hw_delete_contract_files_with_post` in `safe-contract-downloads.php`.
- **In:** `contract_id`.
- **Uit:** redirect met `hw_contract_deleted=1`.
- **Aanroep nu:** `admin_post_hw_contract_delete` + nonce `hw_contract_delete_{id}` in de URL (GET).
- **Bearer-endpoint:** **ja**, `POST /contracts/{id}/delete` (naar de prullenbak, zoals de website). POST in plaats van DELETE vanwege de CORS-regels.

## 8. Contract bekijken (preview)

**Wat de gebruiker doet:** opent het eigen, originele document. Downloaden is bewust geblokkeerd (`hw_handle_contract_download` geeft altijd 403). Beheerders en support krijgen een geredigeerde preview.

- **Bestanden:** `actions.php` (`hw_handle_secure_contract_preview_request`, `hw_require_contract_preview_action`), `includes/contracts/contract-preview-redaction.php`, `safe-contract-downloads.php`.
- **In:** `contract_id`.
- **Uit:** het document inline (PDF) voor de eigenaar.
- **Aanroep nu:** `admin_post_hw_contract_privacy_view` + nonce in de URL.
- **Bearer-endpoint:** **ja** (stap 5), `GET /contracts/{id}/preview` (`includes/api/api-routes-contracts.php`, antwoord via `HW_API_File_Response` in `api-file-response.php`):
  - alleen voor de eigenaar; ook een beheerder krijgt voor een contract van een ander 404 (de app toont altijd het origineel, nooit de geredigeerde supportversie)
  - de PDF inline met `Cache-Control: no-store`; zelfde bestandskeuze en DOCX-naar-PDF-conversie als de website
  - **Afwijkend:** een TXT-contract heeft geen preview: 422 `hw_contract_preview_unavailable`. 404 `hw_contract_file_missing` als het bestand ontbreekt, 500 `hw_contract_preview_failed` als de conversie mislukt.
- **In de app:** `src/pages/ContractDocumentPage.tsx` (`/contracten/:id/document`), geopend met de knop "Document bekijken" op het detailscherm. De PDF wordt in de app getekend met pdf.js (`src/lib/pdfRender.ts`, legacy-build, lazy geladen in een eigen chunk, canvassen zonder tekst-, annotatie- of scriptinglaag) via `src/components/PdfViewer.tsx`. Geen native viewer en geen download: de bytes blijven in het geheugen. Bij 404 en 422 geen knop "Opnieuw proberen". Test: `tests/api-contracts-preview-smoke.php`.

## 9. Voorbeeldcontracten

**Wat de gebruiker doet:** bekijkt een goede en een risicovolle voorbeeld-arbeidsovereenkomst, inclusief AI-analyse, om te zien wat de analyse oplevert.

- **Bestanden:** `examples.php` (`hw_contract_examples`, `hw_get_active_example_contract`), `analysis-view-model.php` (`$example`-tak, roept `hw_analyze_example_contract_with_ai` aan), `actions.php` (`hw_handle_example_contract_privacy_view`).
- **In:** `hw_example_contract` = `goed` of `slecht`.
- **Uit:** dezelfde analysestructuur als bij functie 3, plus het voorbeeld-PDF.
- **Aanroep nu:** shortcode (GET) en `admin_post` voor de preview.
- **Bearer-endpoint:** **ja** (stap 5):
  - `GET /contracts/examples`: `key`, `title`, `label`, `description`, `tone` per voorbeeld
  - `GET /contracts/examples/{key}`: `example` plus `analysis` (dezelfde vorm als `GET /contracts/{id}`); 404 `hw_example_contract_not_found`
  - `GET /contracts/examples/{key}/preview`: het voorbeeld-PDF
  - **Cache:** de analyse wordt 30 dagen bewaard per voorbeeld, analysediepte, model en bestandsversie, en gedeeld met de website. Alleen de eerste weergave kost een Claude-aanroep; een mislukte analyse wordt niet bewaard. Een voorbeeld telt niet mee voor de analyselimiet.
  - **Afwijkend:** de API geeft voor een voorbeeld altijd het originele PDF, ook aan medewerkers. De website redigeert de preview voor support; bij een voorbeeld staan geen persoonsgegevens, dus dat is in de app niet nodig.
- **In de app:** kaart "Voorbeeldcontracten" op `ContractsPage.tsx` (verborgen als het laden mislukt), `src/pages/ExampleContractPage.tsx` (`/contracten/voorbeelden/:key`, analyse via `src/components/ContractAnalysisView.tsx`, gedeeld met het detailscherm) en het document via `ContractDocumentPage.tsx` (`/contracten/voorbeelden/:key/document`).

## 10. Adviezen

**Wat de gebruiker doet:** ziet adviezen op basis van de nieuwste invoer, de laatste week of de laatste maand.

- **Bestanden:** `includes/shortcodes-advice.php` (`hw_advice_shortcode`, `hw_get_advice_for_calculation`, `hw_aggregate_advice_financials`), `includes/advice/advice-helpers.php`, `templates/advies.php`.
- **In:** `hw_advice_period` = `latest`/`week`/`month`.
- **Uit:** `period_label`, de berekening (omzet, kosten, percentages) en een lijst met adviezen.
- **Aanroep nu:** shortcode (GET). `hw_get_selected_advice_period($period = null)` krijgt sinds stap 6 de periode als argument en leest `$_GET` alleen zonder argument (de website).
- **Refactor (stap 6):** `hw_build_advice_data($period)` bevat de berekening uit de shortcode. De kaarten, gezondheidsscore en prioriteiten die in `templates/advies.php` werden gemaakt, staan nu in `hw_advice_view_model()` (`includes/advice/advice-helpers.php`). De website en de API gebruiken allebei deze functies; de adviespagina is gelijk gebleven.
- **Bearer-endpoint:** **ja** (stap 6), `GET /advice?period=latest|week|month` (`includes/api/api-routes-advice.php`): `period`, `periods`, `period_label`, `has_data`, `entry_count`, `figures`, `percentages`, `summary` (score 0-100 of `null`, `score_note`, `focus`, aantallen), `advices` (tone, category, title, text, badge, metric, action, reasons) en `priorities` (top 3).
  - **Afwijkend:** zonder invoer geeft de API geen voorbeeldkaarten (de website toont er dan drie, waaronder een energiecontract) en vult de prioriteiten niet aan tot drie. Elke kaart staat één keer in de prioriteiten; de website kan een kaart twee keer tonen als er minder dan drie kaarten zijn. Een ongeldige periode geeft 400 `rest_invalid_param`; de website valt dan terug op `latest`.
  - Geen feature-check: elke ingelogde gebruiker ziet adviezen, net als op de website.
- **In de app:** `src/api/advice.ts` en `src/pages/AdvicePage.tsx` (`/adviezen`, in de navigatie): periodekeuze, samenvatting met score, kaarten met "Waarom krijg ik dit advies?", prioriteiten en cijfers. Zonder invoer een link naar `/invoer`. Het adviesblok op het dashboard linkt naar dit scherm. Test: `tests/api-advice-smoke.php`.
- **Label van de periode:** het week- en maandlabel komt uit de invoerdatum, net als de selectie van de invoer (sinds de fix na stap 6, zie open vraag 10). Voorheen kwam het uit de postdatum, het moment van invoeren. Het label voor "nieuwste invoer" noemt nog steeds de datum van invoeren ("ingevoerd op …"), want dat staat er ook letterlijk.

## 11. Rapporten

**Wat de gebruiker doet:** kiest een periodetype (bijv. week, maand) en een ankerperiode. Ziet KPI-kaarten met groei ten opzichte van de vorige periode met data, een grafiek van omzet en winst, inzichtkaarten (omzettrend, marge, kosten, personeel) en een historietabel.

- **Bestanden:** `includes/shortcodes-history.php`, `includes/reports/report-view-model.php` (`hw_history_report_view_model`), `includes/reports/report-query.php` (`hw_build_report_rows`), `includes/reports/report-formatting.php` (`hw_report_growth`, periode-opties), `templates/reports/history.php`, `assets/js/reports.js` (alleen UI: menu's, animaties).
- **In:** `hw_report_period`, `hw_report_anchor`.
- **Uit:** rijen per periode (`periode`, `omzet`, `winst`, `marge`, `costs`, `personnel`, `has_data`), groeicijfers, inzichtkaarten, periode-opties, gegenereerd-op.
- **Aanroep nu:** shortcode (GET). `hw_get_selected_report_period($period = null)` en `hw_get_selected_report_anchor($period, $options, $selected = null)` krijgen sinds stap 7 de keuze als argument en lezen `$_GET` alleen zonder argument (de website).
- **Refactor (stap 7):** `hw_build_report_data($period, $anchor)` (`includes/reports/report-view-model.php`) bevat de rijen, de vergelijking met de vorige periode met data, groei, KPI's, inzichten, periode-opties en gegenereerd-op, zonder SVG, URL's of nonces. `hw_history_report_view_model()` bouwt daarop de SVG-coördinaten, export-URL's, exportkaarten en meldingen. De rapportpagina is byte-voor-byte gelijk gebleven (HTML vóór en na vergeleken voor week, maand, kwartaal, jaar, met een keuze en met een ongeldige periode).
- **Opnieuw genereren:** bestond op de website alleen als melding en status "Wordt verwerkt"; er werd niets gegenereerd. Sinds open vraag 11a weggehaald, samen met "Verwijder" (alleen tekst). De cijfers worden bij elke weergave live berekend, dus elke `GET /reports` is al de nieuwste versie.
- **Bearer-endpoint:** **ja** (stap 7), `GET /reports?period=week|month|quarter|year&anchor=` (`includes/api/api-routes-reports.php`): `period`, `anchor`, `periods` (met de keuzes per periode in `anchors`, oudste eerst zoals op de website), `context` (rapport-, tabel- en grafieknaam), `has_data`, `comparison` (label, `has_previous_data`), `kpis` (key, label, waarde, formaat, `trend` met waarde/label/tone), `rows` (nieuwste eerst: key, label, short_label, `has_data`, omzet, kosten, nettowinst, winstmarge, personeelskosten, inkoopkosten, status), `insights` (key, tone, label, title, text, details; sinds open vraag 11d zonder `confidence`) en `generated_at` (ISO 8601) plus `generated_at_label`.
  - **Afwijkend:** een ongeldige periode geeft 400 `rest_invalid_param`; de website valt dan terug op `month`. Een onbekende `anchor` valt net als op de website terug op de nieuwste keuze; `anchor` in het antwoord zegt welke is gebruikt. Geen SVG-coördinaten en geen exportkaarten (vaste grootte, "Gedeeld met", tags en export-URL's); exporteren komt in stap 8.
  - Geen feature-check en geen limiet: elke ingelogde gebruiker ziet rapporten, net als op de website.
- **In de app:** `src/api/reports.ts` en `src/pages/ReportsPage.tsx` (`/rapporten`): periodekeuze (week, maand, kwartaal, jaar), keuzelijst met de concrete periode (nieuwste eerst), KPI's met groei, een eigen SVG-lijngrafiek van omzet en nettowinst (`src/components/ReportChart.tsx`, zonder library: één as met 0 als lijn, legenda, uitlezing bij aanwijzen/tikken en met de pijltjestoetsen), de analysekaarten met toelichting en de tabel. In de zijbalk (vanaf 900px), op de telefoon onder "Meer" (sinds stap 10) en via de knop "Rapporten en trends" op het dashboard. Test: `tests/api-reports-smoke.php`.
  - **Sinds open vraag 11 gelijk aan de website:** een periode zonder invoer heeft status "Geen invoer" (ook als er helemaal geen invoer is; voorheen "Risico" of "Geen data"); het kosteninzicht heeft label "risico" alleen als de kosten stijgen, anders "positief signaal", of zonder vergelijking "geen vergelijking" (toon neutraal, titel "Kostenvergelijking niet beschikbaar"); geen vaste betrouwbaarheidspercentages, bestandsgroottes of "Gedeeld met".
- **Let op bij het testen:** weekkosten tellen in het rapport op de maandag van hun week (`periode_startdatum`), niet op de invoerdatum. Kosten ingevoerd op dinsdag 1 december tellen dus in november als die week op maandag 30 november begint. Dat is bestaand gedrag.

## 12. Export en rapport mailen

**Wat de gebruiker doet:** downloadt een PDF-rapport, KPI-PDF, Excel- of CSV-bestand van financiële gegevens en/of contracten, of laat de PDF naar het eigen e-mailadres sturen.

- **Bestanden:** `includes/shortcodes-account.php` (`hw_handle_data_export`, `hw_build_export_data`, `hw_send_csv_export`, `hw_send_xls_export`, `hw_mail_pdf_export`, `hw_export_preferences`), `includes/account/export-pdf.php` (`hw_send_pdf_export`, `hw_send_kpi_pdf_export`, beide met `$return_content`).
- **In (query):** `hw_export=1`, `hw_export_nonce`, `hw_export_default_format` (pdf/xls/csv/json), `hw_export_default_period`, `hw_report_anchor` (de gekozen periode van de rapportpagina, sinds plugin 000d0db), `hw_report_template` (`kpi`), `hw_export_include_financials`, `hw_export_include_contracts`, `hw_mail_report`.
- **Uit:** het bestand als download, of een redirect met `hw_report_mail=sent|failed`.
- **Abonnement:** feature `export_pdf`/`export_xls`/`export_csv`/`export_json`.
- **Limiet:** 10 exports per minuut.
- **Formaten (sinds plugin 000d0db, open vraag 12):** Excel is een echte `.xlsx` (`hw_xlsx_build()`, eigen zip zonder ZipArchive; de sleutel blijft `xls`). CSV en Excel komen uit `hw_export_table_rows()`: gewone tekens in plaats van HTML-entiteiten; CSV begint met een UTF-8-BOM en tekst die met `=`, `+`, `-` of `@` begint krijgt een apostrof (`hw_export_csv_cell()`, CSV-injectie). In `.xlsx` is tekst altijd tekst.
- **Aanroep nu:** `init`-hook op een GET-URL + nonce `hw_export_data`.
- **Bearer-endpoint:** **ja** (stap 8), alleen Bearer (`includes/api/api-routes-exports.php`). Zelfde inhoud als de website: `hw_export_preferences()`, `hw_export_selected_post_types()`, `hw_build_export_data()` en `hw_export_file_content()`; een veld dat niet wordt meegestuurd, komt uit de export-instellingen.
  - `GET /exports/options`: `formats` (key, label, `available`, `upgrade_message`), `periods` (de vijf van de pagina Export-instellingen), `templates` (Maandrapport, KPI-analyse), `defaults` uit de export-instellingen, `email` en `upgrade_url`
  - `GET /exports?format=pdf|xls|csv|json&template=default|kpi&period=&include_financials=&include_contracts=&include_advices=&anchor=`: het bestand, binair met `Content-Disposition: attachment` (via `Access-Control-Expose-Headers` leesbaar voor de app, plugin `30909f3`)
  - `POST /exports/mail`: altijd PDF, vereist `export_pdf`; 200 `{status: 'sent', email, template}`
  - `anchor` (ook bij mailen): de periode van het rapportscherm (`2026-W48`, `2026-11`, `2026-Q4`, `2026`); 400 `hw_api_invalid_anchor` als het niet bij `period` past of in de toekomst ligt (de website laat het dan stil weg)
  - 403 `hw_export_feature_required` met `data.feature` en `data.upgrade_url`; 429 `hw_api_rate_limited` na 10 per minuut, gedeeld met de website (mailen telt mee)
  - **Afwijkend:** een ongeldige waarde geeft 400 `rest_invalid_param`; de website valt dan stil terug op de instelling of de standaard. Een mislukte mail geeft 500 `hw_export_mail_failed` met een eigen melding ("Het rapport kon niet worden verzonden. Probeer het later opnieuw."); de website stuurt terug met `hw_report_mail=failed` en toont "Het rapport kon niet worden verzonden. Controleer je mailinstellingen of SMTP-configuratie." (`hw_get_report_mail_notice()`), wat voor een klant niet bruikbaar is. Bij succes gebruikt de app dezelfde tekst als de website ("Het rapport is verzonden naar …").
  - Test: `tests/api-exports-smoke.php`.
- **In de app:** `src/api/exports.ts` en `src/pages/ExportPage.tsx` (`/rapporten/export`, via de knop "Exporteren" op het rapportscherm): formaat (een vergrendeld formaat toont de upgrade-melding van de server en "Bekijk abonnementen", die `upgrade_url` opent via `openExternal`), sjabloon (alleen bij PDF), periode, wat erin zit (financiën, contracten, adviezen), "Downloaden" (op de telefoon "Delen") en "Mail rapport" met een bevestiging die het e-mailadres noemt. Meldingen bij 403 (met de upgradelink), 429 ("Probeer het zo opnieuw") en een mislukte mail. De startkeuzes komen uit `defaults`; is het standaardformaat niet in het pakket, dan staat het eerste beschikbare formaat geselecteerd. `current_quarter`/`current_year` uit oudere instellingen worden `quarter`/`year` (dezelfde periode volgens `hw_export_period_bounds()`). Mailen bij een ander formaat dan PDF stuurt het Maandrapport; de bevestiging noemt het sjabloon. Vanaf het rapportscherm geeft "Exporteren" de gekozen periode mee (router-state); de periodekeuze begint dan op "November 2026 (uit het rapport)" en stuurt `anchor` mee; een andere periode kiezen laat het anker los.
  - **Opslaan en delen** (`src/native/saveExport.ts`, bestandsnaam uit `Content-Disposition` via `apiRequestFile()` in `src/api/client.ts`):
    - Android/iOS: `@capacitor/filesystem` schrijft de base64 in `Directory.Cache` (`exports/<naam>`), `@capacitor/share` opent het deelmenu met dat bestand, daarna wordt het cachebestand verwijderd (ook bij annuleren of een fout). Android deelt via de bestaande FileProvider (`cache-path` in `res/xml/file_paths.xml`).
    - Tauri: eigen command `save_export` (`src-tauri/src/save_export.rs`) met de Rust-crate `tauri-plugin-dialog`: de bytes gaan als ruwe body mee, de naam (URL-gecodeerd) in de header `X-Export-Filename`. Het command opent het opslaan-venster van het systeem en schrijft met `std::fs`; de frontend ziet het pad niet. Geen `plugin-fs` en geen JS-permissie voor de dialog-plugin; in `capabilities/default.json` staat alleen `allow-save-export`. Maximaal 50 MB, de naam wordt een kale bestandsnaam.
    - Browser (dev): Blob + `<a download>`.

## 13. AI-chat

**Wat de gebruiker doet:** stelt vragen aan de assistent (Claude). Bij escalatie ontstaat een supportticket en chat de gebruiker verder met een medewerker. Eerdere gesprekken zijn terug te lezen.

- **Bestanden:** `includes/ai-chat.php` (`hw_handle_ai_chat_request`, escalatie, limieten), `includes/ai-chat/chat-rate-limit.php`, `includes/support/rest-routes.php` en `rest-handlers.php` (klantroutes), `includes/support/tickets.php`, `assets/js/ai-chat.js` en `ai-chat-dom.js`.
- **In:** `POST /chat`: `message`, `session_id`, optioneel `history`, `ticket_id`. Overige routes: `session_id`, ticket-id.
- **Uit:** het antwoord, escalatiestatus en ticket-id, berichtenlijsten en de chatgeschiedenis per sessie.
- **Abonnement:** feature `ai_chat`/`ai_chat_limited` en de maandlimiet `hw_user_has_remaining_ai_chat`.
- **Aanroep nu:** REST.
- **Bearer-endpoint:**
  - `POST /chat`: **ja** (`hw_ai_chat_permission_check_with_bearer`)
  - `GET /chat/session/messages`: nee (vereist nonce)
  - `GET /chat/history` en `GET /chat/history/{session_id}`: nee
  - `GET/POST /chat/tickets/{id}/messages`: nee

  Oplossing: deze routes dezelfde permission callback geven als `POST /chat`. De handlers controleren het eigendom van de sessie al.

## 14. Bedrijfsprofiel

**Wat de gebruiker doet:** bekijkt en bewerkt de bedrijfsgegevens en ziet KPI-richtlijnen voor het eigen horecatype, met de eigen cijfers ernaast.

- **Bestanden:** `includes/shortcodes-profile.php` (`hw_profile_fields`, `hw_get_profile_values`, `hw_save_profile_values`, `hw_profile_guideline_rows`, `hw_profile_latest_kpi_values`), `assets/css/pages/profile-account.css`.
- **In:** `bedrijfsnaam`, `kvk_nummer` (8 cijfers), `branche`, `horecatype` (restaurant/cafe/lunchroom/hotel/fastfood), `plaats`, `aantal_medewerkers`, `gemiddelde_maandomzet`, `doel_winstpercentage`.
- **Uit:** de opgeslagen waarden (als user meta `hw_*`), veldfouten en richtlijnrijen (KPI, grens, huidige waarde, status).
- **Validatie:** geen cijfers in tekstvelden, KVK van 8 cijfers, bedrag ≥ 0, percentage tussen 0 en 100. Verplicht: bedrijfsnaam en horecatype; maandomzet en doelpercentage mogen sinds plugin f72f868 leeg blijven.
- **Lege velden (sinds plugin f72f868, open vraag 13a):** geen demowaarden meer; een leeg veld blijft leeg met een voorbeeld als placeholder (`placeholder` in `hw_profile_fields()`), en de weergave zegt "Niet ingevuld". Alleen het horecatype heeft `restaurant` als standaardkeuze. Al opgeslagen (demo)waarden blijven staan.
- **Richtlijnen (open vraag 13b):** over de nieuwste invoerweek op invoerdatum (`hw_profile_latest_financial_entry()`), niet over de laatst aangemaakte post.
- **Aanroep nu:** formulier-post, nonce `hw_save_profile`.
- **Bearer-endpoint:** **ja** (stap 9), alleen Bearer (`includes/api/api-routes-profile.php`):
  - `GET /profile`: `fields` in de volgorde van de website (key, label, kind, `value`, `edit_value` via `hw_profile_edit_value()`, `display_value`, `options` bij het horecatype, `maxlength`, `placeholder`) en `guidelines` uit `hw_profile_guideline_rows()` (type, type_label, `has_latest_entry`, per KPI de richtlijn, huidige waarde, verschil, status, tone, uitleg en de schaal van de meter, zodat de app niets herberekent)
  - `POST /profile`: opslaan via `hw_save_profile_values()`; 200 met het bijgewerkte profiel en `message`, 400 `hw_profile_invalid` met een melding per veld in `data.fields`
  - **Afwijkend:** POST in plaats van PUT vanwege de CORS-regels. Een ontbrekend veld telt als leeg, net als in het websiteformulier (de app stuurt altijd alle velden).
  - Test: `tests/api-profile-smoke.php` (vergelijkt de opgeslagen meta en de richtlijnen met de websitefuncties).
- **In de app:** `src/api/profile.ts` en `src/pages/ProfilePage.tsx` (`/profiel`): de gegevens, "Bedrijfsprofiel bewerken" met dezelfde velden (numeriek toetsenbord bij KVK, medewerkers, omzet en percentage; keuzelijst voor het horecatype), veldfouten van de server onder het veld, en de KPI-richtlijnen met meter, status en uitleg. In de zijbalk (vanaf 900px), op de telefoon onder "Meer" (sinds stap 10) en via de knop "Bedrijfsprofiel" op de accountkaart van het dashboard. De app filtert tijdens het typen geen tekens weg zoals de website; de server valideert.

## 15-17. Instellingen: meldingen, beveiliging en export

Drie pagina's onder Instellingen op de website, in de app één scherm met drie blokken (stap 10).

- **Bestanden:** `includes/shortcodes-account.php` (`hw_notifications_settings_shortcode`, `hw_security_settings_shortcode`, `hw_export_settings_shortcode`, `hw_send_login_email_notification`), `includes/api/api-routes-settings.php`.
- **Meldingen (15), in en uit:** alleen `hw_notify_kpi` (standaard aan). De KPI-mail gaat altijd direct na een nieuwe financiële invoer. Alleen lezen: status en tijdstip van de laatste KPI-mail (`hw_last_kpi_email_*`). Nonce `hw_save_notifications`. Sinds open vraag 14 (b-d) zijn Contractmeldingen (`hw_notify_contracts`), Nieuwe adviezen (`hw_notify_advice`) en de e-mailfrequentie (`hw_notify_frequency`) weg: ze deden niets, of hielden de KPI-mail juist tegen. `hw_maybe_send_kpi_warning_email()` leest de frequentie niet meer, en opslaan ruimt de drie oude meta op. Een oude status `skipped_frequency` heet nu "Overgeslagen door de oude frequentie-instelling", met als toelichting "Nieuwe KPI-waarschuwingen worden weer direct gemaild."
- **Beveiliging (16), in en uit:** `hw_security_login_email` (standaard aan), `hw_security_2fa_preference` (standaard uit; `hw_two_factor_enabled()` leest hem bij het inloggen op de website en in de app) en `hw_security_session_timeout` (30/60/120/240 minuten, standaard 120). Alleen lezen: de laatste 2FA- en loginmail. Nonce `hw_save_security`.
- **Sessietime-out (sinds open vraag 14a):** `includes/session-timeout.php` (`hw_enforce_session_timeout()` op `init`) logt een websitesessie uit na de gekozen tijd zonder activiteit. Het tijdstip van de laatste activiteit staat per sessie in de WordPress-sessietokens (`hw_last_activity`), dus elke browser telt apart. Activiteit is een gewone paginaweergave of formulier-POST, hooguit eens per minuut opgeslagen. AJAX-, REST- en cronverzoeken tellen niet mee (een open tabblad dat ververst, zoals de supportchat, is geen activiteit), maar worden wel uitgelogd als de tijd om is. Een verlopen paginaweergave gaat naar `/login/?sessie=verlopen` met de melding "Je bent uitgelogd omdat je een tijd niet actief was. Log opnieuw in."; in wp-admin stuurt WordPress zelf naar wp-login. Een sessie van vóór deze functie begint bij het eerste verzoek te tellen. App-verzoeken (Bearer, geen inlogcookie) vallen erbuiten. De pagina Beveiliging zegt: "Zonder activiteit op de website word je na deze tijd automatisch uitgelogd. In de app blijf je ingelogd."
- **Export (17), in en uit:** `hw_export_default_period` (5 periodes), `hw_export_default_format` (pdf/xls/csv/json) en `hw_export_include_financials`/`_contracts` (standaard aan) en `_advices` (standaard uit). Dit zijn de standaardkeuzes van de export (functie 12). Nonce `hw_save_export_settings`.
- **Refactor (stap 10):** de opslaglogica uit de drie shortcodes staat nu in `hw_save_notification_settings()`, `hw_save_security_settings()` en `hw_save_export_settings()` (argument: de formulierwaarden, zoals `$_POST`). De keuzelijsten staan in `hw_notification_frequency_options()`, `hw_security_session_timeout_options()`, `hw_export_settings_period_options()` en `hw_export_settings_format_options()`, en de mailstatus (label, tijd, toelichting) in `hw_settings_mail_status()`. De pagina's gebruiken dezelfde functies en zijn byte voor byte gelijk gebleven: de HTML is vóór en na vergeleken in zes toestanden (leeg, met verschillende mailstatussen, na een geldige POST, na een POST met ongeldige waarden en met een foute nonce), en de opgeslagen meta ook. `GET /exports/options` gebruikt sindsdien dezelfde lijst met periodes en formaten als de pagina Export-instellingen (voorheen een kopie).
- **Bearer-endpoint:** **ja** (stap 10), alleen Bearer:
  - `GET /settings`: `notifications` (kpi, `last_kpi_mail`), `security` (login_email, two_factor, session_timeout, `session_timeout_options`, `last_two_factor_mail`, `last_login_mail`) en `export` (default_period, default_format, include_financials, include_contracts, include_advices, `period_options`, `format_options`). Zonder opgeslagen waarde staat de standaard van het formulier erin. Een mailstatus is `null` of `{status, label, time (ISO 8601), time_label, hint}` met de teksten van de website.
  - `POST /settings/notifications`, `POST /settings/security`, `POST /settings/export`: opslaan via de functies hierboven; 200 met alle instellingen en `message` (de melding van de website).
  - **Afwijkend:** POST in plaats van PUT vanwege de CORS-regels. Een ontbrekende of ongeldige waarde geeft 400 (`rest_missing_callback_param` of `rest_invalid_param`); de website zet dan stil de standaard of zet een vinkje uit. `session_timeout` mag ontbreken: dan blijft de opgeslagen waarde staan (anders zou opslaan vanuit de app hem terugzetten naar 120). `POST /settings/notifications` accepteert `contracts`, `advice` en `frequency` nog (oude appversies) maar negeert ze. `current_quarter`/`current_year` zijn geen keuze voor de standaardperiode, net als op de pagina.
  - Test: `tests/api-settings-smoke.php` (slaat dezelfde keuzes op via de API en via de echte websiteformulieren met nonce en vergelijkt de meta, controleert de mailstatus op de pagina's, dat 2FA bij de volgende login gevraagd wordt en dat `GET /exports/options` de nieuwe standaard overneemt).
- **In de app:** `src/api/settings.ts` en `src/pages/SettingsPage.tsx` (`/instellingen`): blokken Meldingen, Beveiliging en Export-instellingen, elk met een eigen knop Opslaan en een eigen melding (net als de drie pagina's op de website); een blok houdt zijn nog niet opgeslagen keuzes als een ander blok opslaat. Export-instellingen heeft de knop "Data exporteren" naar `/rapporten/export`, en het exportscherm linkt terug naar `/instellingen#export`. Bereikbaar via de zijbalk (vanaf 900px), "Meer" op de telefoon en de knop "Instellingen" op de accountkaart van het dashboard.
  - **Afwijkend in de weergave:** geen sessietime-out (besluit bij open vraag 5); de API stuurt hem ook niet mee bij opslaan. Bij een mislukte mail toont de app de status zonder de SMTP-uitleg van de website (die is voor de beheerder). De uitleg bij loginmeldingen zegt dat de mail ook bij inloggen in de app komt (`/auth/login` roept de `wp_login`-hook aan); 2FA geldt in de app vanaf de volgende keer inloggen, bestaande tokens blijven geldig. Een opgeslagen waarde die geen keuze is, wordt in de keuzelijst de eerste keuze, zoals de browser dat op de website doet.
  - Blok Meldingen: alleen de schakelaar KPI-waarschuwingen ("Ontvang direct een e-mail als …") en de status van de laatste KPI-mail (open vraag 14b-d).
  - Zie open vraag 14 voor wat ik in de bestaande logica opmerkte en wat daarvan gebouwd is.

### Navigatie op de telefoon (stap 10)

De onderbalk heeft vijf knoppen: Dashboard, Invoer, Contracten, Assistent en **Meer**. Het scherm `/meer` (`src/pages/MorePage.tsx`) toont Adviezen, Rapporten, Bedrijfsprofiel, Instellingen en (sinds stap 11) Abonnement. "Meer" staat aan op `/meer` en op de schermen eronder. Vanaf 900px staat alles in de zijbalk en is "Meer" verborgen. De lijsten staan in `src/components/navigation.tsx` (`NAV_ITEMS`, `MORE_ITEMS`). Adviezen stond eerst in de onderbalk en staat nu onder Meer (besluit 22-12-2026); het adviesblok op het dashboard linkt er nog steeds naar.

## 18. Mijn abonnement

**Wat de gebruiker doet:** ziet het huidige pakket, de status, de looptijd en minimumtermijn, het verbruik (analyses, opslag, AI-chat, inclusief add-on-tegoed) en de betaalhistorie.

- **Bestanden:** `includes/subscriptions.php` (`hw_user_subscription_summary`, `hw_subscription_usage_items`, `hw_subscription_plans`), `includes/subscription-payments/customer-history.php` (`hw_my_subscription_shortcode`, `hw_get_user_payments_page`), `includes/capacity-addons.php` (`hw_capacity_addon_active_credits`).
- **Uit:** plan, naam, status, bron, datums, verbruiksitems (gebruikt, limiet, resterend) en betalingen (gepagineerd, filterbaar).
- **Aanroep nu:** shortcode (GET).
- **Refactor (stap 11):** de gegevens van het blok Mijn abonnement staan nu in `hw_subscription_details()` (abonnement, samenvatting, labels, `can_cancel`), gedeeld door de pagina en de API. De pagina is byte voor byte gelijk gebleven.
- **Bearer-endpoint:** **ja** (stap 11, `includes/api/api-routes-subscription.php`), alleen Bearer:
  - `GET /subscription`: plan, naam, `plan_label`, status en `status_label`, bron, `amount_cents`/`amount_label` ("Prijs per maand": sinds open vraag 15d wat Mollie de volgende keer afschrijft, via `hw_subscription_paid_amount()`: het bedrag van het abonnement, anders de laatste betaalde termijn, anders de pakketprijs (plugin 3da03df); `amount_source` is `payment`, `subscription` of `plan`), periode, start, minimale looptijd, volgende betaling, automatische verlenging, `is_cancelled`, `active_until` (ISO 8601) en `active_until_label` (alleen als opgezegd), mandaatstatus, `can_cancel`, `usage[]` (met `usage_text` en `remaining_text`, de zinnen van de website) en `manage_url` (de abonnementenpagina).
  - `GET /subscription/payments?page=&status=&plan=`: `items` (datum, pakket, bedrag, korting, status met `status_label` en `status_tone`, `reference` alleen als echte Mollie-referentie), `page`, `per_page` (10), `total`, `total_pages` en `filters` (statussen en pakketten die voorkomen).
  - Test: `tests/api-subscription-smoke.php`.
  - **Afwijkend:** de betaalreferentie alleen van de eigen gebruiker, zoals een klant hem op de website ziet; beheerders zien op de website ook interne referenties.
- **In de app:** `src/api/subscription.ts` en `src/pages/SubscriptionPage.tsx` (`/abonnement`): de gegevens zoals op de website, het verbruik met balk (onbeperkt: geen balk), de waarschuwing bij 80% en het add-on-tegoed als tekst, de betalingsgeschiedenis en de facturen (functie 22), elk met statusfilter (betalingen ook per pakket), "Vorige"/"Volgende" en een eigen laad-, lege- en foutstatus. "Wijzigen" gaat (sinds stap 12) naar `/abonnement/pakketten` en staat er alleen in de browser en Tauri (open vraag 2); "Opzeggen" staat er alleen als `can_cancel`, op alle platforms. Bereikbaar via de zijbalk (vanaf 900px), "Meer" op de telefoon en de knop "Mijn abonnement" op de abonnementskaart van het dashboard.
  - **Afwijkend in de weergave:** filteren gebeurt meteen bij een keuze (geen knop "Filteren"). Bij een bereikte limiet staan "Extra capaciteit kopen" (niet bij Free) en "Upgrade abonnement" (niet bij Pro) er sinds stap 12, zoals op de website, maar alleen in de browser en Tauri; ze gaan naar `/abonnement/pakketten`.
  - `GET /subscription` doet hetzelfde als de pagina: `hw_ensure_user_subscription_history()` kan betaalrecords en facturen aanmaken en Mollie aanroepen. Sinds open vraag 15c draait dat herstel hooguit eens per 10 minuten per gebruiker (transient `hw_sub_repair_history_<id>`, via `hw_subscription_repair_due()`), op de website en in de API; een opgezegd abonnement over zijn einddatum verloopt wel altijd.

## 19. Abonnement opzeggen

- **Bestanden:** `customer-history.php` (`hw_subscription_cancel_shortcode`, `hw_subscription_cancel_reasons`, `hw_handle_subscription_cancel`, `hw_send_subscription_cancel_email`), `includes/subscription-payments/mollie-provider.php` (`hw_cancel_provider_subscription`).
- **In:** `cancel_reason` (sleutel uit de lijst met redenen), `cancel_note`.
- **Uit:** de einddatum (`hw_subscription_active_until`) of een fout. Bij een minimumtermijn blijven de resterende betalingen staan.
- **Limiet:** 5 per uur.
- **Aanroep nu:** `admin_post_hw_subscription_cancel` + nonce.
- **Refactor (stap 11):** de opzeglogica staat nu in `hw_cancel_user_subscription()` (incasso stoppen bij de provider, opzegging lokaal klaarzetten, add-on-verlengingen stoppen, mail), de gegevens van de opzegpagina in `hw_subscription_cancel_preview()` en het aantal resterende afschrijvingen in `hw_subscription_remaining_payments()`. Rate limit en nonce regelt de aanroeper. De pagina is byte voor byte gelijk gebleven.
- **Bearer-endpoint:** **ja** (stap 11), alleen Bearer:
  - `GET /subscription/cancel-preview`: `cancellable`, `reasons` (de zes redenen van de website), en als opzegbaar: naam, prijs, startdatum, `effective_at`/`effective_at_label`, `remaining_payments` en `confirmation` (`title`, `text`, `payments`: de teksten van de bevestigingsvraag op de website). Zonder betaald abonnement of als het al is opgezegd: `cancellable: false` met `message`.
  - `POST /subscription/cancel` met `reason` en `note`: 200 met `message` ("Je abonnement is opgezegd en blijft actief tot …") en het nieuwe `subscription`. Fouten: 400 `hw_cancel_reason_required` (met `data.fields.reason`), 409 `hw_subscription_not_cancellable`, 429 `hw_api_rate_limited` (5 per uur, gedeeld met de website), 502 `hw_cancel_provider_failed`, 500 `hw_cancel_save_failed`.
  - `GET /subscription/cancel-preview` geeft bij niet opzegbaar ook `already_cancelled` (true: de melding noemt de einddatum). De logica staat in `hw_subscription_cancel_preview()`, gedeeld met de website.
  - Sinds open vraag 15a, b en e doet de website hetzelfde als de API: een al opgezegd abonnement toont op de opzegpagina "Je abonnement is opgezegd en blijft actief tot …" zonder formulier, en `hw_cancel_user_subscription()` weigert opnieuw opzeggen (`hw_subscription_already_cancelled`, geen tweede mail, de eerste reden blijft). Zonder betaald abonnement gaat het formulier terug naar de opzegpagina ("Er is geen actief betaald abonnement om op te zeggen.") in plaats van "opgezegd". De melding na opzeggen (`hw_subscription_cancelled_message()`) noemt de datum alleen als die er is; Mijn abonnement toont hem alleen als het abonnement ook echt is opgezegd.
- **In de app:** `src/pages/CancelSubscriptionPage.tsx` (`/abonnement/opzeggen`, via "Opzeggen" op Mijn abonnement): de gegevens, de reden (verplicht, met de melding van de website), de toelichting en een bevestigingsdialoog met de teksten uit `confirmation` ("Abonnement behouden" heeft de focus). Na opzeggen terug naar `/abonnement` met de melding van de server. Een 409 (bijv. intussen op de website opgezegd) toont de melding van de server in plaats van het formulier en haalt de opzeggegevens opnieuw op. Al opgezegd (`already_cancelled`): de melding als bevestiging (groen), zonder "Opnieuw proberen". "Terug" gaat naar Mijn abonnement; op de website gaat die knop naar de abonnementenpagina.

## 20. Abonnement kiezen en afrekenen

- **Bestanden:** `includes/subscriptions.php` (plannen, `hw_handle_subscription_select`, kortingscode, toegangscode), `includes/subscription-payments.php` (`hw_subscription_order_shortcode`, periodes, korting), `includes/subscription-payments/processing/checkout.php` (`hw_handle_subscription_checkout` → Mollie), `processing/webhook.php`, `processing/activation.php`.
- **In:** plan, periode (maanden), korting- of toegangscode en factuurgegevens van de klant (`hw_save_invoice_customer_meta`).
- **Uit:** een redirect naar de Mollie-checkout. Na betaling activeert de webhook het abonnement en volgt de bevestigingspagina.
- **Aanroep nu:** `admin_post_*` + nonce, redirect naar een externe URL.
- **Bearer-endpoint:** alleen lezen (stap 12, besluit open vraag 2):
  - `GET /subscription/plans`: `current_plan`, `plans[]` (id, naam, `amount_cents`, `price_label`, doelgroep, `popular`, `features` (alle functies; sinds open vraag 16e), `features_visible` (7: zoveel toont de kaart voordat "+N meer" de rest uitklapt), `limits`, `limit_labels` (de vier regels van de kaart) en `current`) en `manage_url` (de pagina Abonnementen).
  - **Afwijkend:** roept `hw_ensure_user_subscription_history()` niet aan; de pagina Abonnementen doet dat wel (na het bepalen van het huidige pakket, dus zonder invloed op de kaarten).
  - Test: `tests/api-subscription-plans-smoke.php` (ook: alle functies, en per kaart het uitklapblok met het juiste aantal).
- **Gebouwd (23-12-2026, open vraag 16e; plugin 7027a85):** de kaarten op de pagina Abonnementen (`hw_render_subscription_plan_cards`) tonen de eerste 7 functies en de rest achter "+N meer" (`<details class="hw-plan-more">`, CSS in `profile-account.css`); aantal via `hw_subscription_card_visible_features()`.
- **In de app:** `src/pages/PlansPage.tsx` (`/abonnement/pakketten`, via "Wijzigen" op Mijn abonnement): de pakketkaarten (eerste `features_visible` functies, knop "+N meer" / "Minder tonen"; zonder `features_visible` van de server geldt 7) en het blok Extra capaciteit (functie 21). "Kies pakket" en "Upgrade abonnement" openen de pagina Abonnementen in de browser; daar kies je opnieuw, want een pakket kiezen gaat met een nonce-formulier en heeft geen link per pakket. De app zegt erbij dat je op de website inlogt met hetzelfde account. **Alleen in de browser en Tauri** (`canShowPurchaseOptions()` in `src/native/purchaseLinks.ts`); op iOS en Android gaat dit scherm terug naar Mijn abonnement.

## 21. Capaciteit-add-ons

- **Bestanden:** `includes/capacity-addons.php` (`hw_capacity_addon_catalog`, `hw_handle_capacity_addon_checkout`, `hw_handle_capacity_addon_cancel`, `hw_render_capacity_addons`).
- **In:** add-on-sleutel, of een order-id om te stoppen.
- **Uit:** een redirect naar Mollie, of een melding dat de add-on gestopt is.
- **Aanroep nu:** `admin_post_*` + nonce.
- **Refactor (stap 12):** een extra gebruiker stoppen staat nu in `hw_cancel_capacity_addon_order($user_id, $order_id)` (geeft `true` of `hw_addon_not_found`/`hw_addon_cancel_failed`), de meldingen van het blok in `hw_capacity_addon_notices()`. De handler en `hw_render_capacity_addons()` gebruiken ze; de HTML is byte voor byte gelijk gebleven (Free en Plus met tegoed en een extra gebruiker, met vier meldingen, plus het tegoedblok op het dashboard).
- **Bearer-endpoint:** **ja** (stap 12), alleen Bearer:
  - `GET /subscription/addons`: `plan`, `intro`, `available` (false bij Free, met `message` van de website), `products[]` (sleutel, label, `amount_label` met " p/m" bij een extra gebruiker), `credits[]` (label, `text` zoals "7 van 10 resterend - geldig t/m 01-03-2027", vervaldatum), `extra_users[]` (`text` "Actief t/m …", `can_cancel` als de verlenging loopt) en `manage_url` (`mijn-abonnement#extra-capaciteit`).
  - `POST /subscription/addons/{id}/cancel`: 200 met `message` en de bijgewerkte `addons`; 404 `hw_addon_not_found` (geen extra gebruiker van jou), 409 `hw_addon_already_cancelled` ("De extra gebruiker is al opgezegd …", zonder Mollie-aanroep), 429 `hw_api_rate_limited` (10 per uur, gedeeld met de website), 502 `hw_addon_cancel_failed` (Mollie). Sinds open vraag 16c; de website toont dezelfde meldingen.
  - Labels en teksten van het tegoed komen uit `hw_capacity_addon_resource_label()` en `hw_capacity_addon_credit_text()`: overal Analyses, Opslag en AI-chat en "7 van 10 resterend" (open vraag 16b; het blok Extra capaciteit zei eerst "Storage"/"Ai chat", het tegoedblok "7 resterend"). Het herstel van extra gebruikers bij Mollie draait hooguit eens per 10 minuten per gebruiker (open vraag 16a, transient `hw_sub_repair_addons_<id>`).
  - **Afwijkend:** bijkopen kan niet via de API.
  - Test: `tests/api-subscription-plans-smoke.php` (vergelijkt met de pagina's, stopt via de API en via de websitefunctie en vergelijkt de bestelling, en controleert dat een fout bij Mollie niets verandert).
- **In de app:** blok "Extra capaciteit" op `/abonnement`, op alle platforms: het tegoed, de extra gebruikers en "Opzeggen" (met een bevestigingsvraag; de website zegt meteen op). "Extra capaciteit bijkopen" en de producten met prijs alleen in de browser en Tauri, via `/abonnement/pakketten#extra-capaciteit`; "Bijkopen" opent het blok op de website.

## 22. Facturen

- **Bestanden:** `includes/subscription-invoices.php` (`hw_get_user_invoices_page`, `hw_user_can_view_invoice`, `hw_handle_invoice_download`, `hw_generate_invoice_pdf`, `hw_invoice_customer_meta`).
- **Uit:** de factuurlijst (nummer, datum, bedrag excl. en incl. btw, betaalstatus, periode) en het PDF-bestand.
- **Aanroep nu:** shortcode + `admin_post_hw_invoice_download` + nonce `hw_invoice_download_{id}`.
- **Refactor (stap 11):** het pad van de PDF (zo nodig eerst aanmaken) staat nu in `hw_invoice_pdf_path()`, gedeeld door de download op de website en de API.
- **Bearer-endpoint:** **ja** (stap 11), alleen Bearer:
  - `GET /invoices?page=&status=`: `items` (factuurnummer, datum, periode, bedrag, status met `status_label`/`status_tone`), `page`, `per_page` (10), `total`, `total_pages` en `filters.statuses`.
  - `GET /invoices/{id}/pdf`: de PDF als attachment met `Content-Disposition` (`<factuurnummer>.pdf`) en `Cache-Control: no-store`.
  - **Afwijkend:** facturen alleen voor de eigenaar, anders 404. Op de website mogen beheerders en support (`hw_user_can_view_invoice`) ook andermans factuur openen.
  - Factuurgegevens van de klant (`hw_invoice_customer_meta`) staan niet in de API; die worden bij het afrekenen ingevuld (functie 20).
- **In de app:** in het blok Facturen op `/abonnement`: per factuur een knop "PDF" (op de telefoon "Delen") die `apiRequestFile` gebruikt en het bestand via `saveExport` opslaat of deelt, net als de export (functie 12).

## 23. Account verwijderen

- **Bearer-endpoint:** **ja**: `GET /account/delete-preview` en `POST /account/delete`. Staat al in de app (`DeleteAccountPage.tsx`, `docs/API-ACCOUNT.md`).

## 24. Inloggen, 2FA, registreren en uitloggen

- **Bearer-endpoint:** **ja**: `/auth/login`, `/auth/two-factor`, `/auth/refresh`, `/auth/logout`, `/auth/register`, `/me`. Staat al in de app.
- **Nog niet in de app:** wachtwoord vergeten (`includes/password-reset.php`). Op de website gaat dit via formulier-post. Voor de app is het openen van de websitepagina in de browser voldoende (zie open vraag 7).

## 25. Kassakoppeling

- **Plugin:** `includes/pos/` en `includes/api/api-routes-pos.php` op branch `feature/pos-basis` (zie de README van de plugin, "Kassakoppelingen"). Elke avond rond 23:00 (WordPress-tijdzone; besluit 23-12-2026, eerst 06:00) haalt WP-Cron vandaag en de 3 dagen ervoor op en zet ze om naar dagregistraties; vandaag wordt de volgende avond bijgewerkt, handinvoer wint altijd (plugin 3ba1d3c).
- **Pakket:** Plus en Pro (`pos_integration`). Zonder pakket blijven koppelingen en opgehaalde omzet zichtbaar en te verwijderen; koppelen, wijzigen, testen en ophalen geven 403. Op iOS en Android staat er dan alleen de melding, zonder abonnementsknop (`UpgradeLink`).
- **In de app (`src/api/pos.ts`, `src/pages/PosPage.tsx`, `src/pages/PosConnectionPage.tsx`):**
  - **Geen menu-item** (besluit 23-12-2026): op Financiële invoer (`/invoer`) staat rechts in de kop de knop "Kassakoppeling" naar `/kassa`, alleen als `GET /pos/providers` minstens één kassa geeft (`src/components/usePosAvailable.ts`, één verzoek per ingelogde gebruiker; mislukt het, dan geen knop en later opnieuw). Zo is de functie verborgen tot er een echte kassa is, net als op de website; op dev en lokaal maakt de testkassa hem zichtbaar. `/kassa` zelf blijft bereikbaar; daar en op `/kassa/:id` licht "Invoer" op in de navigatie (`activeFor` in `navigation.tsx`), en de terugknop op `/kassa` gaat naar Financiële invoer.
  - `/kassa`: "Kies je kassasysteem" met een tegel per kassa uit `GET /pos/providers` (logo, naam en "Inloggen bij …"). Het logo komt als `data:`-URI in `icon` (plugin 80e6f3d; bestand in `assets/images/pos/` van de plugin, genoemd in `describe()`); de app neemt alleen `data:image/svg+xml|png|webp;base64` over. Zonder logo, of als het niet laadt, de beginletter. De testkassa's hebben geen logo. Klik op een kassa met inloggen (`auth` `oauth`): de inlogpagina van die kassa opent meteen, zonder tussenformulier (de naam wijzig je later via Bewerken); tijdens het wachten staan de tegels er niet. Een kassa met velden (`auth` `fields`, nu alleen met `HW_POS_ENABLE_TEST_KEY_PROVIDER`) opent een formulier met de velden die de kassa beschrijft (geheime velden als wachtwoordveld), meteen getest. Bij het maximum (10) staan de tegels uit. Daaronder de koppelingen met status, laatste ophaalmoment en foutmelding; verbinding testen, aan/uit en verwijderen (met bevestiging).
  - `/kassa/:id`: gegevens, bewerken (naam, locatie, en na "Inloggegevens wijzigen" nieuwe inloggegevens; een leeg geheim veld houdt de opgeslagen waarde), en één sectie Omzet met één periode (standaard de 7 dagen t/m gisteren, max. 92 dagen, t/m vandaag). De lijst eronder volgt de periode zonder knop (na een pauze van 400 ms, Enter meteen) en toont de opgehaalde omzet (bedragen, btw per tarief en de syncstatus per dag); "Omzet ophalen" haalt dezelfde periode op bij de kassa (alleen met Plus/Pro, een beschikbare kassa en een koppeling die aan staat), geeft een korte melding ("N dagen opgehaald" of "gestopt bij <dag>: <reden>"; een fout zoals de wachttijd bij 429 staat ook in de sectie) en laadt de lijst van die periode opnieuw. **Besluit (23-12-2026):** geen knop "Tonen". Bij meer dan 31 dagen staat de ophaalknop uit met uitleg; zit vandaag in de periode, dan zegt de app dat die dag nog niet volledig is. **Besluit (23-12-2026):** één periode in plaats van twee periodekiezers (eerst: ophalen standaard 7 dagen t/m gisteren, tonen standaard 14 dagen t/m vandaag).
  - Testen en ophalen mogen eens per minuut per koppeling: bij 429 toont de app de wachttijd.
  - **Inloggen bij de kassa** (kassa met `auth` `oauth`, zoals de testkassa `test_oauth`; `src/components/usePosOauth.ts`): klik op de tegel. De app start een sessie (`POST /pos/oauth/start`), opent `start_url` buiten de app (`openExternal`: tabblad, in-app-browser of standaardbrowser; die pagina op de eigen website stuurt door naar de kassa) en vraagt elke 2 seconden en bij terugkeer in de app `GET /pos/oauth/status` op. Gekoppeld: de app opent de koppeling. Geweigerd, mislukt of verlopen (10 minuten): melding, de tegels staan er weer. Ging de inlogpagina niet vanzelf open (pop-upblokkering), dan een knop om hem te openen. Op `/kassa/:id` staat "Opnieuw inloggen" in plaats van inloggegevens wijzigen; bij `hw_pos_reauthorization_required` is dat de hoofdknop. Teruggaan naar de app na het inloggen doet de gebruiker zelf (besluit 23-12-2026: geen app-link voor nu).
  - De inloggegevens gaan alleen naar de server en komen nooit terug.
- **Nog niet:** een echte kassa (er is alleen de testkassa met inloggen `test_oauth`, alleen op dev/lokaal met `HW_POS_ENABLE_TEST_PROVIDER`). **Besluit (23-12-2026):** bij koppelen staat alleen nog de testkassa met inloggen; de testkassa met API-sleutel (`test`) komt er alleen bij met `HW_POS_ENABLE_TEST_KEY_PROVIDER` (plugin cefb559). De app heeft daar niets voor nodig: hij toont wat `GET /pos/providers` geeft. Bestaande `test`-koppelingen blijven zichtbaar en te verwijderen, maar met "kassa niet beschikbaar". Zonder kassa toont `/kassa` "Er zijn op dit moment nog geen kassa's beschikbaar om te koppelen."
- **Nog te testen op toestellen** (Android, iOS, Windows): zie TESTCHECKLIST.md, test 24.

## 26. Kostenposten

- **Website:** nog geen scherm. **API** (plugin `includes/api/api-routes-costs.php`, README "Kostenposten"): hele centen, alleen bevestigde posten tellen mee in de weekpost.
- **App:** `/kosten` (`src/pages/CostsPage.tsx`, onderdelen in `src/components/CostParts.tsx`), onder Meer en in de zijbalk, met het aantal te bevestigen posten (ook op "Meer" in de onderbalk; `src/lib/costsStore.ts`).
  - Tabs Te bevestigen (met `pending_count`), Bevestigd en Geweigerd, 50 per pagina. Per post leverancier of omschrijving, kostensoort, datum, week (klik = weekfilter), excl. en incl. btw. Week kiezen via een datum (ISO-week); dan per kostensoort het weekbedrag. Met de posten leidend en `base_cents` niet 0: "Handmatig deel" (positief) of "Handmatige correctie" (negatief) plus de som van de posten. Met het handmatige bedrag leidend: "Handmatig weekbedrag is leidend" en de som van de posten die niet meetellen (geen handmatig deel, want dat telt dan niet).
  - Formulier: bedragen als tekst naar hele centen zonder floats (`src/lib/money.ts`; `1.234` zonder komma wordt geweigerd: 1234 of 1,234?). Knoppen 0/9/21% vullen de btw (rekent mee met het bedrag tot je de btw zelf aanpast). Datum standaard en hoogstens `today`. Geen antwoord op POST /costs (time-out 30 s, netwerk, 502-504): niet opnieuw versturen, de lijst verversen en de gebruiker laten controleren.
  - Bevestigen (`src/lib/costsConfirm.ts`): herkenning op code. Dubbel → "Toch bevestigen" (`allow_duplicate=1`); handmatig weekbedrag → "Toevoegen, wordt €…" / "Vervangen, wordt €…"; de laatste poging stuurt beide mee. `hw_costs_busy` → opnieuw proberen met dezelfde keuzes; `invalid_state` / `not_found` → melding en verversen. Groep (max. 100 per verzoek): eerst per dubbele post een keuze, opnieuw versturen met `allow_duplicate_ids`, dan per week en kostensoort één keer add/replace met de bedragen uit het nieuwste antwoord, tot slot een samenvatting.
  - `can_write=false`: alleen lezen met de upgrade-melding (op iOS/Android de vaste melding, zonder knop). Na elke wijziging laden dashboard, rapporten, adviezen en invoer opnieuw (`notifyFinancialChanged`).
- **Nog niet:** de bronnen uren en e-factuur. Posten uit contracten staan in 27, bonnen in 28.

## 27. Vaste kosten uit contracten

- **Plugin:** branch `feature/contract-costs` (vanaf `feature/financial-periods`); README "Vaste kosten uit contracten". Een contract (niet Personeel) kan elke week een kostenpost maken met bron `contract`; die loopt door dezelfde kostenservice als de handmatige posten (zie 26). Nog geen scherm op de website.
- **Regels in het kort:**
  - Bedragregels met ingangsdatum, periode (`week`, `4weeks`, `month`, `quarter`, `year`) en bedrag excl. btw en btw in hele centen. Het weekbedrag rekent per dag (bedrag × factor / 364) en rondt pas aan het eind af: 2.000 per maand = 461,54 per week.
  - Eén post per week (`source_ref` `contract:{id}:{week}`), vanaf de week van aanzetten (of de ingangsdatum als die later is); eerdere weken niet. Nooit een post met een datum na vandaag.
  - Automatisch bevestigen staat standaard aan; lukt het niet (handmatig weekbedrag leidend, mogelijk dubbel, losse post van dezelfde leverancier en kostensoort in die week), dan blijft de post in Te bevestigen.
  - Leverancier verplicht bij aanzetten. Een handmatige post met dezelfde leverancier en kostensoort als een actief contract krijgt een waarschuwing (`warnings[]` in `POST /costs`, vlag `contract_overlap`), niet blokkerend.
  - Een nieuw bedrag of het verwijderen van een bedragregel verandert bestaande posten niet (`unchanged_items`). Een nieuwe stopdatum met posten erna geeft 409 `hw_contract_costs_after_end`: houden, of hele weken erna weigeren.
  - Is `contract_einddatum` voorbij en is er geen stopdatum: `needs_running_check`, de app vraagt "Loopt dit contract nog?" (`POST …/costs/running`).
  - Cron elke nacht om 01:00.
- **API** (Bearer, alleen eigen contracten; schrijven vraagt `financial_input`, behalve `/details`): `GET`/`POST /contracts/{id}/costs`, `POST /contracts/{id}/costs/amounts`, `POST /contracts/{id}/costs/amounts/delete` (POST vanwege CORS), `POST /contracts/{id}/costs/running`, `POST /contracts/{id}/details` (einddatum en leverancier). Alle schrijfroutes kennen `dry_run=1`. `GET /contracts` geeft per contract `supplier` en `costs`; `GET /costs` geeft bij een contractpost `contract` `{id, name}`.
- **App:** branch `feature/contract-costs` (vanaf `feature/costs-screen`). API in `src/api/contractCosts.ts`, scherm in `src/components/ContractCosts.tsx` en `ContractDetailsCard.tsx`, hulpjes in `src/lib/contractCosts.ts`.
  - Contractdetail: blok "Contractgegevens" (einddatum en leverancier via `/details`, ook zonder `can_write`, met de uitleg einddatum ↔ "Kosten stoppen op") en blok "Meetellen als vaste kosten": aanzetten (kostensoort uit `default_category`, leverancier verplicht, bedrag excl. btw met 0/9/21%, periode, ingangsdatum, optioneel "Kosten stoppen op", "Automatisch bevestigen" standaard aan), "Nieuw bedrag vanaf", bedragregel verwijderen (niet de laatste), instellingen, uitzetten, laatste posten en `last_error`.
  - Het weekbedrag komt altijd van de server: dry_run 400 ms na het typen, een ouder antwoord wordt genegeerd. Fouten van een dry run (400 en 409) staan bij het veld, zonder dialoog. De dry run bij aanzetten stuurt `enabled` en de leverancier mee zodra die is ingevuld (dezelfde controles als het echte aanzetten); met een lege leverancier zonder `enabled`, zodat het weekbedrag toch verschijnt. Een dry run maakt geen posten, dus `cost_overlap`/`contract_overlap` komen pas bij het echte aanzetten. Btw in hele centen via 0/9/21%; een opgeslagen afwijkend btw-bedrag blijft ongewijzigd tot het bedrag of de btw-knop verandert. De melding bij contract verwijderen ("posten blijven staan en tellen mee") staat er alleen als er posten zijn die meetellen of als dat onbekend is.
  - 409 `hw_contract_costs_after_end`: dialoog met "Alles laten staan" (`keep`) of gekozen hele weken weigeren (`reject` + `reject_ids`); een gedeeltelijke week is niet te kiezen en toont het voorgestelde bedrag met een link naar die week in Kosten. `rejected[]` wordt per post nagekeken.
  - "Loopt dit contract nog?" op de detailpagina en als markering in de contractenlijst; de lijst toont ook "Vaste kosten: € x per week incl. btw".
  - Kosten: "Contract · naam" met link of "Contract (verwijderd)", label "Automatisch bevestigd", niet-blokkerende waarschuwingen bij `cost_overlap`/`contract_overlap` en direct na invoeren (`warnings[]`), en `/kosten?week=…&status=…` om naar één week te linken.
  - Geen antwoord (time-out 30 s, netwerk, 502-504): gegevens verversen, niet opnieuw versturen. Na elke wijziging: badge, Kosten, dashboard, rapporten, invoer en adviezen opnieuw (`costsChangedElsewhere`). `hw_contract_costs_feature_required` staat in `purchaseLinks` (iOS en Android: vaste melding zonder knop).
  - Nog niet op dev of toestellen getest.

---

## 28. Bonnen scannen

- **Website:** geen scherm. **API** (plugin bf3d2de, branch `feature/receipt-scan`; README "Kostenposten" → "Bonnen"): `POST /costs/receipts` met dezelfde velden als `POST /costs`, plus `receipt_hash` (sha256 hex van het originele bestand) en `vat_lines` (`[{rate, net_cents, vat_cents}]`, opgeteld gelijk aan `net_cents` en `vat_cents`; max. 10; een regel mag negatief zijn, het totaal niet). Bron `receipt`, `source_ref` `receipt:{hash}`. Hetzelfde bestand opnieuw: 200 `created:false` met de bestaande post, in welke status ook. 429 `hw_api_rate_limited` boven 30 per minuut. Bonnen mogen worden verwijderd. Kolom `vat_lines` in `hw_cost_items` (DB_VERSION 2).
- **Besluiten (29-12-2026):** de foto wordt niet bewaard en gaat niet naar de server, alleen de hash. Btw-uitsplitsing in `vat_lines`. Een creditbon wordt herkend maar niet opgeslagen. In de browser geen tekstherkenning. Excl. = incl. − btw mag, gemarkeerd als "Berekend"; zonder btw blijft het btw-veld leeg. De leverancier is altijd "Onzeker". ML Kit-documentscanner op Android; macOS minimaal 10.15.
- **App:** `/kosten/bon` (`src/pages/ReceiptScanPage.tsx`, apart geladen via `lazyPage`), knop "Bon scannen" op `/kosten` (alleen met `can_write`).
  - Tekstherkenning op het toestel (`src/native/textRecognition.ts`): Android ML Kit, iOS Vision (eigen plugin `HwScanner`), Windows `Windows.Media.Ocr` en macOS Vision (Tauri-command `recognize_text`). Scanner (`src/native/documentScan.ts`): Android ML Kit Document Scanner (vraagt Google Play-services), iOS VisionKit; op Windows, macOS en in de browser alleen "Bestand kiezen". `src/lib/documentText.ts` leest een foto, een scan of een PDF (eerst de tekstlaag, anders de pagina als afbeelding herkennen), 1 pagina per bon, max. 20 MB; grote foto's worden verkleind tot 2400 px.
  - Uitlezen (`src/lib/receiptParse.ts`): leverancier, datum, bonnummer, totaal en btw-regels per tarief, met per veld Gevonden / Onzeker / Berekend / Niet gevonden en uitleg (notes). Er wordt niets verzonnen.
  - Controleren (`src/lib/receiptForm.ts`): de kostensoort blijft leeg, de datum alleen als hij gelezen is (nooit vandaag). Een veld dat de gebruiker aanpast verliest zijn label. Onzeker = oranje rand, niet gevonden = rode rand. Btw-regels toevoegen en verwijderen; "Telt mee: € x excl. btw". Verplicht: kostensoort, datum (vandaag min 5 jaar t/m vandaag), minstens één btw-regel (tarief 0-100), totaal incl. = excl. + btw, en het vinkje "Ik heb de gegevens gecontroleerd". Een btw die niet bij het tarief past geeft een waarschuwing, maar blokkeert niet. Preview als `data:`-URL (de Tauri-CSP staat geen `blob:` toe); lukt die niet (bijv. HEIC in een WebView), dan een melding. De herkende tekst staat in een uitklapblok.
  - Niet leesbaar, fout bij herkennen of browser: melding, een leeg formulier om zelf in te vullen en "Opnieuw". In de browser wordt een PDF met tekstlaag wel gelezen (dat is geen tekstherkenning), een foto niet. Creditbon: melding, opslaan staat uit.
  - Opslaan: "Opslaan en bevestigen" of "Bewaren in Te bevestigen". Time-out 30 s. Geen antwoord (time-out, netwerk, 502-504): alles blijft staan, met "Opnieuw proberen"; dat is veilig door de hash. `created:false`: melding per status (de gegevens van toen blijven staan); bij geweigerd "Heropenen", bij te bevestigen gaat "Opslaan en bevestigen" door met bevestigen. Bevestigen loopt via `confirmCost()` met dezelfde dialogen als Kosten; bij `hw_costs_busy` wordt alleen het bevestigen herhaald, nooit het aanmaken. Veldfouten van de server staan bij het juiste veld; 403 via `purchaseErrorText` (iOS/Android: vaste melding zonder knop); 429 met een eigen melding. Na elke schrijfactie `costsChangedElsewhere`.
  - Klaar-scherm: dezelfde tekst als na bevestigen in Kosten, de `warnings` (bijv. `contract_overlap`) met een link naar het contract, "Naar Kosten" (`/kosten?week=…&status=…`) en "Nog een bon".
  - Nog niet op dev of toestellen getest (zie TESTCHECKLIST, test 25). Swift en de volledige macOS-build zijn niet gecompileerd.

## Ontbrekende API-endpoints

Alle endpoints onder `/horecawaarheid/v1/`, met `hw_api_require_bearer_user`, eigenaarscontrole en dezelfde abonnementscontroles en rate limits als de website.

**Chat: klaar.** De permission callback van deze routes is aangepast; test: `tests/api-chat-smoke.php`; scherm: `src/pages/ChatPage.tsx`.
- `GET /chat/history`
- `GET /chat/history/{session_id}`
- `GET /chat/session/messages?session_id=`
- `GET /chat/tickets/{id}/messages`, `POST /chat/tickets/{id}/messages`

**Financiële invoer: klaar.** Test: `tests/api-financial-smoke.php`; scherm: `src/pages/FinancialPage.tsx`. Afwijkend van het plan hieronder:
- `GET /financial` in plaats van `GET /financial/entries`. `GET /financial/entries/{id}` is er niet: de lijst bevat al alle waarden.
- Geen `DELETE /financial/daily/{date}`. Verwijderen gaat via `POST /financial/entries` met `duplicate_action=delete`, want de CORS-regels van de API staan alleen GET en POST toe.
- `POST /financial/preview` rekent via `hw_calculate_financial_values()` (zie open vraag 4).

Oorspronkelijk plan:
- ~~`GET /financial/entries`~~, ~~`GET /financial/entries/{id}`~~, `POST /financial/entries`, ~~`DELETE /financial/daily/{date}`~~, `POST /financial/preview`

**Contracten: klaar.** Lijst, detail, status, opnieuw analyseren en verwijderen in stap 3; uploaden en herstel in stap 4; preview en voorbeelden in stap 5. Tests: `tests/api-contracts-smoke.php`, `tests/api-contracts-upload-smoke.php` en `tests/api-contracts-preview-smoke.php`; schermen: `ContractsPage.tsx`, `ContractDetailPage.tsx`, `ContractUploadPage.tsx`, `ContractDocumentPage.tsx` en `ExampleContractPage.tsx`. Verwijderen is `POST /contracts/{id}/delete` in plaats van `DELETE /contracts/{id}`. Uploaden geeft 202 en analyseert via cron in plaats van synchroon. De preview van een TXT-contract geeft 422. Alleen de documentscanner (stap 4b) staat nog open.
- ~~`GET /contracts`~~, ~~`GET /contracts/{id}`~~
- ~~`POST /contracts` (multipart)~~
- ~~`GET /contracts/{id}/status`~~
- ~~`GET /contracts/recover?upload_token=`~~
- ~~`POST /contracts/{id}/reanalyse`~~
- ~~`DELETE /contracts/{id}`~~
- ~~`GET /contracts/{id}/preview`: originele preview als binair bestand, alleen voor de eigenaar~~
- ~~`GET /contracts/examples` en `GET /contracts/examples/{key}` (+ `/preview`)~~

**Adviezen: klaar (stap 6).** Test: `tests/api-advice-smoke.php`; scherm: `src/pages/AdvicePage.tsx`.
- ~~`GET /advice?period=latest|week|month`~~

**Rapporten: klaar (stap 7).** Test: `tests/api-reports-smoke.php`; scherm: `src/pages/ReportsPage.tsx`. Geen POST voor "opnieuw genereren": die actie doet op de website niets behalve een melding tonen.
- ~~`GET /reports?period=&anchor=`: rijen, KPI's met groei, inzichtkaarten en periode-opties, zonder SVG-coördinaten~~

**Export: klaar (stap 8).** Test: `tests/api-exports-smoke.php`; scherm: `src/pages/ExportPage.tsx`. Extra: `GET /exports/options` (formaten met beschikbaarheid, periodes, sjablonen, standaardkeuzes) en `include_advices`. Een ongeldige waarde geeft 400.
- ~~`GET /exports?format=pdf|xls|csv|json&template=&period=&include_financials=&include_contracts=`: binair antwoord met `Content-Disposition`~~
- ~~`POST /exports/mail`: PDF naar het eigen e-mailadres~~

**Profiel: klaar (stap 9).** Test: `tests/api-profile-smoke.php`; scherm: `src/pages/ProfilePage.tsx`. `POST /profile` in plaats van `PUT`.
- ~~`GET /profile`, `PUT /profile`: via `hw_get_profile_values`/`hw_save_profile_values`, plus de richtlijnrijen en horecatype-opties~~

**Instellingen: klaar (stap 10).** Test: `tests/api-settings-smoke.php`; scherm: `src/pages/SettingsPage.tsx`. POST in plaats van PUT; een ongeldige waarde geeft 400; `session_timeout` mag ontbreken.
- ~~`GET /settings`, `PUT /settings/notifications`, `PUT /settings/security`, `PUT /settings/export`~~

**Abonnement en facturen: klaar (stap 11).** Test: `tests/api-subscription-smoke.php`; schermen: `src/pages/SubscriptionPage.tsx` en `src/pages/CancelSubscriptionPage.tsx`. Filters op status (en pakket bij betalingen) zijn erbij. Opnieuw opzeggen geeft 409; facturen alleen voor de eigenaar. Add-ons staan nog niet in de app.
- ~~`GET /subscription`: volledige samenvatting, verbruik en add-on-tegoed~~
- ~~`GET /subscription/payments?page=`~~
- ~~`GET /subscription/cancel-preview`: redenen, einddatum en of opzeggen mogelijk is~~
- ~~`POST /subscription/cancel`~~
- ~~`GET /invoices?page=`, `GET /invoices/{id}/pdf`~~
- Afrekenen en add-ons: **klaar (stap 12)** volgens het besluit bij open vraag 2. Test: `tests/api-subscription-plans-smoke.php`; schermen: `src/pages/PlansPage.tsx` en het blok Extra capaciteit op `SubscriptionPage.tsx`.
- ~~`GET /subscription/plans` (alleen lezen)~~, ~~`GET /subscription/addons`~~, ~~`POST /subscription/addons/{id}/cancel`~~; de checkout blijft op de website. Bijvoorbeeld `GET /subscription/plans` (alleen lezen) en de checkout via de website in de externe browser.

## Voorgestelde bouwvolgorde

1. **Chat-routes op Bearer.** Klein en zonder nieuwe logica, en de chat werkt dan meteen volledig in de app.
2. **Financiële invoer.** De kern van de app: zonder invoer blijft het dashboard leeg. Inclusief de preview-berekening.
3. **Contracten: lijst, detail, status, opnieuw analyseren, verwijderen.** Eerst de leesroutes, daarna de mutaties.
4. **Contract uploaden (multipart).** Met de beslissing over de camera (open vraag 1). Klaar, met bestand kiezen.
   - 4b. **Documentscanner** (scan + OCR op het toestel + PDF met tekstlaag). Zie open vraag 1.
5. **Contract-preview en voorbeeldcontracten.** Klaar: pdf.js in de app, en een gedeelde cache voor de voorbeeldanalyse (open vraag 6).
6. **Adviezen.** Kleine refactor (periode als argument in plaats van `$_GET`). Klaar, met het view model van de adviespagina gedeeld met de API.
7. **Rapporten.** Refactor van het view model (data los van SVG). Klaar, met `hw_build_report_data()` gedeeld door de rapportpagina en de API.
8. **Export en mail.** Klaar: CSV, XLS en JSON geven de inhoud terug zoals de PDF-functies; opslaan/delen per platform (deelmenu op de telefoon, opslaan-venster in Tauri). Zie open vraag 12.
9. **Bedrijfsprofiel.** Klaar, met de richtlijnen uit `hw_profile_guideline_rows()`. Zie open vraag 13.
10. **Instellingen** (meldingen, beveiliging, export). Klaar, met de opslaglogica als functies die de website en de API delen, en een "Meer"-menu op de telefoon. Zie open vragen 5 en 14.
11. **Abonnement: status, betalingen, facturen, opzeggen.** Klaar, met de abonnements-, opzeg- en factuurlogica als functies die de website en de API delen. Zie open vraag 15.
12. **Afrekenen en add-ons.** Klaar, volgens het besluit bij open vraag 2: pakketten en add-ons alleen lezen, kopen via de website (alleen vanuit de browser en Tauri), een extra gebruiker stoppen in de app. Zie open vraag 16.

Elke stap volgt de afgesproken werkwijze: endpoint → smoke-test in `tests/` → scherm in de app → commit.

---

## Open vragen (graag beslissen vóór fase 2)

1. **Foto maken bij een contractupload.** De server accepteert alleen PDF, DOCX en TXT, en de tekstextractie heeft geen OCR. Een foto, ook omgezet naar PDF, levert geen tekst op en de analyse faalt dan. Opties:
   - (a) in de app alleen "bestand kiezen", en de camera later
   - (b) aan de serverkant OCR toevoegen (nieuwe businesslogica en een externe dienst, met gevolgen voor privacy)
   - (c) de scanner van het toestel gebruiken (iOS en Android maken dan een PDF met een tekstlaag). Ik moet nog uitzoeken of dat met een Capacitor-plugin betrouwbaar lukt.

   **Besluit (21-12-2026):** eerst (a), in stap 4 gebouwd. Daarna een aparte stap 4b met de scanner. Uitgezocht: geen gratis Capacitor-plugin levert een PDF met tekstlaag. De ML Kit-scanner (Android) en VisionKit (iOS) geven beelden of een beeld-PDF; de Capawesome-scanner zegt zelf dat er geen OCR in zit (en is een betaalde Insiders-plugin); de Capgo-scanner geeft alleen afbeeldingen. Alleen de commerciële Docutain-SDK zet herkende tekst in de PDF. Plan voor 4b: scanner + OCR op het toestel (ML Kit Text Recognition / Apple Vision) en in de app een PDF bouwen met de scan en een onzichtbare tekstlaag (pdf-lib). Eerst op een echt toestel testen of de OCR goed genoeg is en of Smalot die tekstlaag leest. Tauri houdt alleen bestand kiezen.
2. **Afrekenen in de iOS- en Android-app.** Een digitaal abonnement verkopen via Mollie binnen de app kan in strijd zijn met de regels van Apple en Google. Mijn voorstel: de app toont status, verbruik en facturen en laat opzeggen toe, en voor kiezen, upgraden en add-ons opent de app de website in de externe browser. Akkoord, of wil je dit anders?

   **Besluit (22-12-2026):** akkoord, per platform. Bij het uitwerken bleek dat ook een link naar afrekenen op de website in de EER niet zomaar mag: Apple vraagt daarvoor de External Purchase-entitlement, Google het External Offers Program (aanmelding, een waarschuwingsscherm en commissie; de exacte voorwaarden en percentages vóór publicatie nakijken bij Apple en Google). Daarom:
   - **Browser en Tauri:** pakketten en extra capaciteit met prijzen (`/abonnement/pakketten`), "Wijzigen", "Kies pakket", "Bijkopen" en de knoppen "Bekijk abonnementen" naar de website.
   - **iOS en Android:** geen prijzen van pakketten of add-ons en geen knoppen of links naar kopen, upgraden of de abonnementenpagina (`canShowPurchaseOptions()` in `src/native/purchaseLinks.ts`, `src/components/UpgradeLink.tsx`). Wel status, verbruik, het eigen bedrag, betalingen, facturen, opzeggen en een extra gebruiker stoppen.
   - "Abonnement opzeggen" op het scherm Account verwijderen gaat nu naar `/abonnement/opzeggen` in de app in plaats van naar de website.
   - Meldingen van de server die naar upgraden of een hoger pakket verwijzen, vervangt de app op iOS en Android door een vaste melding: wat er bereikt is, plus dat een groter abonnement meer biedt, zonder knop of link (besluit open vraag 16d). In de browser en Tauri blijft de tekst van de server staan, met de knop.
3. **Backoffice/notities** (`[horecawaarheid_notities]`) is alleen voor beheerders (`manage_options`). Ik laat dit buiten de app, tenzij je het wel wilt.

   **Besluit (23-12-2026):** wel in de app, samen met rol en supportpaneel:
   - **Stap 13, rol (klaar; plugin bafe6f8):** `/me` geeft `role` (`admin` = `manage_options`, `staff` = `hw_view_support`, anders `customer`) en `permissions` (`support`, `support_customers`, `notes`). De app toont daarop de navigatie; de server controleert elk endpoint zelf. Op `/abonnement` zien beheerder en medewerker "Toegang: Beheerderstoegang/Medewerkerstoegang", zonder "Wijzigen" en zonder Extra capaciteit (de website blokkeert afrekenen voor hen ook).
   - **Contracten:** een beheerder ziet in de app alleen de eigen contracten (besluit 23-12-2026), anders dan de contractlijst op de website.
   - **Stap 14, supportpaneel (klaar):** voor wie `permissions.support` heeft, staat "Support" op de plek van "Assistent" (net als de chatknop op de website) en `/chat` stuurt door naar `/support`. Scherm `/support`: eigen status, team, tellers, tickets met de filters van de website en (met `support_customers`) klanten zoeken. `/support/tickets/:id`: gesprek, Beantwoorden (oppakken), antwoorden en Afronden (alleen de toegewezen medewerker), interne notitie, klant, technische status (alleen beheerder) en activiteitenhistorie. Bedrijfsverificaties rondt de app niet af: het bewijs is een cookie-download op de website. Polling elke 15 s, geen pushmeldingen.
   - **Stap 15, notities (klaar; plugin 838944b):** alleen met `permissions.notes` (beheerder), onder Meer. Scherm `/notities`: week vorige/volgende, tellers, filters (status, prioriteit, categorie, sortering), taken per Deze week / Later gepland / Afgerond met Afronden, Bezig, Heropenen, Bewerken en Verwijderen (met bevestiging), en notities toevoegen, bewerken en verwijderen. Opslaan via dezelfde functies als de website (`hw_backoffice_save_task_values()` enz.); de pagina Notities is byte-gelijk gebleven. Niet overgenomen: de "Snelle checklist" en "Gerelateerde taken" uit de zijbalk van het websiteformulier (alleen weergave).
   - **Vervolgbesluiten (23-12-2026):** (a) beheerder en medewerker houden in de app alleen Support, zonder AI-assistent (zoals op de website). (b) Bedrijfsverificaties blijven op de website: geen Bearer-endpoint voor het bewijs en geen scherm in de app. (c) Gecontroleerd: `hw_support_customer_usage_summary()` stuurt `unlimited` wel mee (sinds 74ff500, uit `hw_subscription_usage_items()`, limiet −1), dus `support-dashboard.js` werkt goed en er hoeft niets te veranderen. (d) Geen pushmeldingen; polling elke 15 s blijft.
4. **Liveberekening bij financiële invoer.** Mijn voorstel is `POST /financial/preview` (server rekent, de app debouncet), zodat er geen derde kopie van de formules komt. Het nadeel is dat dit offline niet werkt. Akkoord?
5. **Sessietime-out (beveiliging).** Die instelling geldt nu voor de websitesessie. Moet die in de app ook de levensduur van de tokens beperken, of tonen we hem in de app alleen als website-instelling?

   **Uitgezocht (22-12-2026):** `hw_security_session_timeout` wordt alleen opgeslagen en op de pagina Beveiliging getoond. Er is geen code die hem toepast: geen `auth_cookie_expiration`-filter en geen controle bij een verzoek. Ook op de website verloopt een sessie dus niet na 30-240 minuten. App-tokens: access 15 minuten, refresh 30 dagen (`HW_API_ACCESS_TTL`, `HW_API_REFRESH_TTL`).

   **Besluit (22-12-2026):** niet tonen in de app. De API geeft en bewaart hem wel (zoals de website), en opslaan vanuit de app laat hem staan. Of de website hem moet gaan toepassen, staat bij open vraag 14 (a).
6. **Voorbeeldcontracten.** `hw_analyze_example_contract_with_ai()` wordt bij elke weergave aangeroepen. Ik heb nog niet gecontroleerd of het resultaat wordt gecachet. Als dat niet zo is, kost elke weergave in de app een AI-aanroep. Wil je dat ik dit eerst uitzoek of cache?

   **Antwoord (21-12-2026):** er was geen cache; elke weergave op de website kostte een Claude-aanroep. In stap 5 is een cache toegevoegd (30 dagen, per voorbeeld, analysediepte, model en bestandsversie), gedeeld door de website en de app. Een fout wordt niet gecachet.
7. **Wachtwoord vergeten.** Is het voldoende om de websitepagina in de externe browser te openen, of wil je een eigen endpoint?
8. **Niet-gecommitte wijzigingen in de plugin.** Er staan wijzigingen klaar in `api-auth.php`, `helpers.php`, `shortcodes-account.php` en `profile-account.css`. Wil je die eerst zelf committen voordat ik in fase 2 in dezelfde bestanden ga werken?
9. **Naamgeving.** Je noemde `api-routes-contracts.php` als voorbeeld, maar dat bestand bestaat nog niet. Ik ga ervan uit dat je bedoelt: nieuwe bestanden per domein in dezelfde stijl als `api-routes-account.php` en `api-routes-dashboard.php` (dus `api-routes-financial.php`, `api-routes-contracts.php`, enz.), geladen in `horecawaarheid-plugin.php`. Klopt dat?
10. **Label van de adviesperiode.** `hw_advice_period_label()` haalt het week- en maandlabel uit de postdatum van de nieuwste invoer, niet uit de invoerdatum. Na het invoeren van vorige week staat er dus het nummer van deze week, terwijl de cijfers wel bij vorige week horen. Wil je dat ik het label uit de invoerdatum haal (op de website en in de app)?

    **Besluit (22-12-2026):** ja. `hw_advice_period_label()` gebruikt nu `hw_advice_post_week_key()` en `hw_advice_post_month_key()`, dezelfde sleutels als de selectie; de postdatum alleen nog als terugval voor oude invoer zonder datum. Geldt voor de website en de app.

11. **Opvallend in de bestaande rapportlogica (stap 7, niet aangepast).** Bij het bouwen van de rapport-API vielen me een paar dingen op de website op. Ik heb niets veranderd; de API geeft dezelfde waarden als de website. Wil je dat ik hier iets aan doe (op de website en in de app)?
    - (a) **"Opnieuw genereren"** doet niets behalve de melding "Nieuwe versie wordt gegenereerd" en de status "Wordt verwerkt" tonen. Ook "Verwijder" in hetzelfde menu is alleen tekst, zonder actie. Weghalen, of laten staan?
    - (b) Het kosteninzicht heeft altijd het label **"risico"**, ook als de kosten "blijven beheerst" en de kaart groen is.
    - (c) Een periode **zonder invoer** krijgt in de tabel de status **"Risico"** (winst 0 telt als verlies). Alleen als er helemaal geen invoer is, staat er "Geen data". De app toont "Geen invoer" voor zo'n rij.
    - (d) De **betrouwbaarheid** van de inzichten (92%, 86%, 78% en 81%) en op de exportkaarten de **grootte** (248 KB, 312 KB, 212 KB) en **"Gedeeld met: Boekhouder/Intern"** zijn vaste waarden, geen gemeten cijfers. De app toont ze niet.
    - (e) De verandering van de **winstmarge** staat er als "+6,7%", maar het is een verschil in procentpunten (van 13,3% naar 20,0%). "+6,7 procentpunt" zou duidelijker zijn.

    **Besluit (23-12-2026):** (a) "Opnieuw genereren" en "Verwijder" weghalen. (b) Het label van het kosteninzicht volgt de toestand (alleen "risico" als de kosten echt oplopen), op de website en in de app. (c) Ook de website toont "Geen invoer" voor een periode zonder invoer. (d) Betrouwbaarheid, bestandsgrootte en "Gedeeld met" weghalen op de website. (e) Laten zoals het is.
    **Gebouwd (23-12-2026):** a-d (plugin eed76c8, zie functie 11). Bij (b) ook: zonder vergelijkingsperiode is het kosteninzicht neutraal ("geen vergelijking") in plaats van groen "blijven beheerst". Bij (c) heet ook een rapport helemaal zonder invoer nu "Geen invoer" (was "Geen data"). Niet aangepast, wel opgemerkt: de tags op de exportkaarten ("Nieuw", "Gegenereerd", "Favoriet", "Fintech", "Risico") zijn ook vaste tekst. **Besluit (23-12-2026):** die tags blijven staan.

12. **Opvallend in de bestaande exportlogica (stap 8, niet aangepast).** De API geeft dezelfde bestanden als de website. Wil je dat ik hier iets aan doe?
    - (a) De **exportknoppen op de rapportpagina** sturen `hw_report_period`/`hw_report_anchor` mee, maar de export gebruikt `current_<periode>`. De gekozen periode (bijv. november) wordt dus genegeerd; je krijgt de huidige maand.
    - (b) De **Excel-export** is een HTML-tabel met de extensie `.xls`. Excel waarschuwt bij het openen, en Numbers en Google Sheets openen hem mogelijk niet goed.
    - (c) Titels in **CSV/Excel** bevatten HTML-entiteiten (bijv. `&#8211;` in plaats van –).
    - (d) Een titel die met `=`, `+`, `-` of `@` begint, kan in Excel als **formule** worden uitgevoerd (CSV-injectie).
    - (e) De pagina **Export-instellingen** kent 5 periodes, de export accepteert er 7 (ook `current_quarter` en `current_year`, met dezelfde grenzen als `quarter` en `year`). De app toont de 5 en zet een opgeslagen `current_quarter`/`current_year` om naar `quarter`/`year`.

    **Besluit (23-12-2026):** (a) De export gebruikt de gekozen periode en het ankerpunt van het rapport; `GET /exports` krijgt ook `anchor`. (b) Een echte `.xlsx` in plaats van een HTML-tabel. (c) HTML-entiteiten omzetten naar gewone tekens en (d) cellen die met `=`, `+`, `-` of `@` beginnen een apostrof ervoor (CSV-injectie). (e) Laten zoals het is.
    **Gebouwd (23-12-2026):** a-d in plugin 000d0db en de app (zie functie 12). CSV heeft daarbij een UTF-8-BOM gekregen, zodat Excel de tekens goed toont. De `.xlsx` is in Excel geopend: geen waarschuwing, formuletekst blijft tekst, getallen zijn getallen.

13. **Opvallend in de bestaande profiellogica (stap 9, niet aangepast).** De API geeft en bewaart hetzelfde als de website. Wil je dat ik hier iets aan doe?
    - (a) Een leeg veld toont een **standaardwaarde** alsof het de eigen gegevens zijn: "Horecawaarheid Demo", Restaurant / horeca, Arnhem, 12 medewerkers, € 18.000 maandomzet en 30% doel. Wie zonder te kijken op opslaan drukt, bewaart die waarden ook.
    - (b) De **KPI-richtlijnen** gaan over de week van de laatst *aangemaakte* invoer (`hw_get_latest_post_for_user()` sorteert op postdatum; `hw_calculate_financials()` telt daarna de dagomzet en weekkosten van die week op). Voer je achteraf een oudere week in, dan tonen de richtlijnen die oudere week in plaats van de nieuwste. Hetzelfde soort verschil als bij open vraag 10.
    - (c) Een **backslash** in een tekstveld verdwijnt bij opslaan: `hw_save_profile_values()` doet `wp_unslash()` en `update_user_meta()` doet dat nog een keer. Op de website en in de app.
    - (d) De bedragen worden opgeslagen als tekst met een **harde spatie** na het euroteken ("€ 25.000"); de API geeft die zo door in `value` en `display_value`.

    **Besluit (23-12-2026):** (a) Lege velden blijven leeg, met het voorbeeld als placeholder; opgeslagen waarden blijven ongemoeid. (b) De richtlijnen gaan over de nieuwste invoerweek (sorteren op invoerdatum, zoals bij open vraag 10). (c) Backslash repareren (`wp_slash()` vóór `update_user_meta()`). (d) Laten zoals het is.
    **Gebouwd (23-12-2026):** a-c in plugin f72f868 en de app (placeholder in de invoervelden). Gevolg van (a): maandomzet en doelpercentage zijn niet meer verplicht (voorheen altijd gevuld door de demowaarde). (c) Een backslash blijft nu staan, op de website en in de app.

14. **Opvallend in de bestaande instellingenlogica (stap 10, niet aangepast).** De API geeft en bewaart hetzelfde als de website. Wil je dat ik hier iets aan doe?
    - (a) **"Sessie verloopt na"** wordt nergens toegepast (zie open vraag 5). Op de website belooft de pagina iets wat niet gebeurt. Toepassen (bijv. via `auth_cookie_expiration` of een controle op de laatste activiteit), of de keuze weghalen?
    - (b) **Contractmeldingen** en **Nieuwe adviezen** worden opgeslagen, maar geen code leest `hw_notify_contracts` of `hw_notify_advice`. Er worden geen contract- of adviesmeldingen verstuurd, wat de schakelaars ook zeggen.
    - (c) **"Dagelijks overzicht"** en **"Wekelijks overzicht"** bestaan niet. Bij een andere frequentie dan Direct slaat `hw_maybe_send_kpi_warning_email()` de KPI-mail over (status `skipped_frequency`), en er is geen cron die later een overzicht stuurt. Wie Wekelijks kiest, krijgt dus nooit een KPI-mail.
    - (d) Zonder opgeslagen frequentie toont de pagina (en de app) **"Wekelijks overzicht"**, maar `hw_maybe_send_kpi_warning_email()` stuurt dan juist **direct** (lege waarde telt als direct). Pas na de eerste keer opslaan geldt Wekelijks echt, en dan krijgt de gebruiker geen mail meer (zie c).
    - (e) De toelichting bij **Loginmeldingen per e-mail** op de website ("Bewaar je voorkeur om bij nieuwe aanmeldingen een waarschuwing te ontvangen.") klinkt alsof er alleen een voorkeur wordt bewaard; de mail wordt wel echt verstuurd. De app zegt: "Ontvang een waarschuwing per e-mail bij elke nieuwe aanmelding, ook in de app."

    **Besluit (23-12-2026):** (a) Echt toepassen op de website: na de gekozen tijd zonder activiteit uitloggen (controle op de laatste activiteit). De app toont de instelling nog steeds niet en app-tokens blijven zoals ze zijn (besluit open vraag 5). (b) De schakelaars Contractmeldingen en Nieuwe adviezen weghalen (website en app). (c, d) Alleen "Direct": Dagelijks en Wekelijks weghalen, standaard Direct, en wie Dagelijks/Wekelijks had opgeslagen krijgt weer mail. (e) De websitetekst wordt gelijk aan die van de app.

    **Gebouwd (23-12-2026):** a-e in plugin 14764c5 en de app (zie functie 15-17). (a) `includes/session-timeout.php`: per sessie de laatste activiteit; alleen paginaweergaven tellen als activiteit, achtergrondverzoeken (AJAX/REST/cron) niet. Een verlopen sessie gaat naar de login met een melding. (c, d) Met maar één keuze is de keuzelijst E-mail frequentie helemaal weg; de KPI-mail gaat altijd direct, ook bij een oude opgeslagen "weekly", en opslaan ruimt de oude meta op. Ook aangepast: de inleiding van de pagina Meldingen ("Beheer de KPI-waarschuwingen per e-mail.") en de KPI-tekst ("Ontvang direct een e-mail als …"). Niet aangepast: de regel "Waarschuwingen over KPIs en contracten aanzetten" op het instellingenoverzicht, omdat die regel in jouw klaargezette wijziging in `shortcodes-account.php` staat.

15. **Opvallend in de bestaande abonnementslogica (stap 11, niet aangepast).** De API geeft dezelfde gegevens als de website; alleen opnieuw opzeggen weigert de API (409). Wil je dat ik hier iets aan doe?
    - (a) Zonder betaald abonnement (bijv. Free) geeft `hw_cancel_user_subscription()` "niets opgezegd" terug, maar `hw_handle_subscription_cancel` stuurt toch door naar Mijn abonnement met de melding "opgezegd" en een **lege datum**. Normaal komt niemand daar, want de opzegpagina toont dan geen formulier; alleen met een oud of zelfgemaakt formulier.
    - (b) Een **al opgezegd** abonnement kan op de website **opnieuw opgezegd** worden: `hw_get_active_paid_subscription()` vindt het nog (status `pending_cancel`), dus de opzegpagina toont het formulier weer. Opnieuw opzeggen stuurt een nieuwe bevestigingsmail en overschrijft de eerste reden en toelichting.
    - (c) **Mijn abonnement bekijken** maakt gegevens aan: `hw_ensure_user_subscription_history()` maakt zo nodig betaalrecords, facturen en factuurmails aan en kan Mollie aanroepen om de laatste betaling te synchroniseren. `GET /subscription` doet dat dus ook, bij elke keer dat de app het scherm opent. Een GET die schrijft en mails kan sturen, is onverwacht.
    - (d) **"Prijs per maand"** komt uit de pakketconfiguratie (`hw_user_subscription_summary()`), niet uit wat de klant werkelijk betaalt. Met korting of een oude prijs klopt het niet: in de test staat er € 64,95 tegenover een betaling van € 49,00.
    - (e) Na de opzegbevestiging toont de website **"blijft actief tot"** met de datum uit het abonnement (`hw_subscription_cancel_effective_at()`), niet uit de redirect (`hw_subscription_active_until` wordt niet gelezen). Is die datum leeg, dan staat er een lege datum (samen met (a)).

    **Besluit (23-12-2026):** (a, e) De juiste melding tonen ("geen betaald abonnement om op te zeggen"), en de datum alleen als die er is. (b) Opnieuw opzeggen blokkeren, zoals de API: "al opgezegd, blijft actief tot …" zonder formulier. (c) Het herstel en de synchronisatie bij bekijken hooguit eens per 10 minuten per gebruiker (transient); geldt ook voor 16a. (d) Het werkelijk betaalde bedrag tonen (laatste betaalde termijn of het Mollie-abonnement), met de pakketprijs alleen als terugval.

    **Gebouwd (23-12-2026):** a-e in plugin 878eab5 en de app (zie functie 18 en 19). (c) De transient wordt vóór het herstel gezet, zodat parallelle verzoeken het niet ook doen; een opgezegd abonnement over zijn einddatum verloopt wel bij elke weergave (lokaal, zonder Mollie). Gevolg: direct na een betaling kan Mijn abonnement tot 10 minuten de oude stand tonen als de webhook nog niet kwam; de bevestigingspagina na het betalen synchroniseert wel altijd. (d) Het Mollie-abonnement zelf wordt niet opgevraagd (dat zou weer een aanroep bij bekijken zijn): het bedrag komt uit de laatste betaalde termijn, dan uit het abonnement in de database. Ook de opzegpagina ("Prijs") gebruikt dit bedrag. Let op: na een korting op de eerste termijn toont "Prijs per maand" dus het kortingsbedrag tot de volgende termijn betaald is.

    **Vervolgbesluit (23-12-2026):** "Prijs per maand" toont wat Mollie de volgende keer afschrijft. **Gebouwd** in plugin 3da03df: `hw_subscription_paid_amount()` geeft nu eerst het bedrag van het abonnement (`amount_source` `subscription`), dan de laatste betaalde termijn, dan de pakketprijs. Geldt ook voor "Prijs" op de opzegpagina en in de app. Opgemerkt bij het bouwen: in deze code geldt een kortingscode voor **elke** termijn, niet alleen de eerste. Het Mollie-abonnement wordt aangemaakt met het bedrag na korting (`processing/webhook.php`), en een terugkerende betaling met een ander bedrag wordt geweigerd (`hw_mollie_recurring_amount_mismatch`). Het kortingsbedrag is dus ook wat Mollie de volgende keer afschrijft; de "Let op" hierboven klopte niet. **Besluit (23-12-2026):** zo laten; een kortingscode geldt voorlopig voor alle termijnen. De gebruiker geeft het aan als dat verandert.

16. **Opvallend bij pakketten en extra capaciteit (stap 12, niet aangepast).** De API geeft dezelfde gegevens als de website. Wil je dat ik hier iets aan doe?
    - (a) **Extra capaciteit bekijken kan Mollie aanroepen:** `hw_capacity_addon_active_user_orders()` roept `hw_maybe_recover_capacity_addon_recurring()` aan, die voor een extra gebruiker zonder Mollie-abonnement (na 10 minuten) alsnog een abonnement bij Mollie aanmaakt. Dat gebeurt bij Mijn abonnement, het tegoedblok op het dashboard en dus ook bij `GET /subscription/addons`. Zelfde soort punt als open vraag 15c.
    - (b) Het blok **Extra capaciteit** op Mijn abonnement noemt het tegoed "Analyses", "**Storage**" en "**Ai chat**" (`ucfirst(str_replace('_', ' ', …))`), het tegoedblok op het dashboard "Analyses", "Opslag" en "AI-chat". Ook de tekst verschilt: "7 van 10 resterend" tegenover "7 resterend". De app gebruikt de Nederlandse labels en de langere tekst.
    - (c) **Een extra gebruiker stoppen** heeft geen rate limit, en een al gestopte kan opnieuw gestopt worden: de website meldt dan weer "opgezegd", of probeert het Mollie-abonnement nog eens te stoppen (dat waarschijnlijk al gestopt is) en meldt dan "kon niet veilig worden opgezegd". De app toont "Opzeggen" alleen als de verlenging nog loopt.
    - (d) Op **iOS en Android** staan nog meldingen van de server die naar upgraden verwijzen, zonder knop: bijv. "Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren." en de `upgrade_message` bij een exportformaat. Of Apple en Google dat als verwijzing naar kopen buiten de app zien, weet ik niet zeker. Wil je dat de app die teksten daar vervangt door een neutrale melding (bijv. "Dit zit niet in je abonnement")?

      **Besluit (22-12-2026):** ja, alleen op iOS en Android; de browser, Tauri en de website blijven gelijk. Aangevuld op 22-12-2026: de melding moet wel laten merken dat een groter abonnement helpt ("je limiet is bereikt, upgrade om verder te gaan, of zoiets"). Op iOS en Android staat er dus wat er bereikt is plus een zin over een groter abonnement, zonder knop, link of oproep "Upgrade …" (regels van Apple en Google, open vraag 2). De app vervangt de tekst zelf met `purchaseNoticeText()`, `purchaseErrorText()` en `withPlanHint()` naast `canShowPurchaseOptions()` in `src/native/purchaseLinks.ts`. De herkenning gaat altijd op foutcode of op de vlag `available`, nooit op tekst: de API geeft daarvoor nu ook bij een mislukte analyse `error_code` mee (plugin f5cd448, zie functie 5).

      | Scherm | Wanneer (herkenning) | Tekst van de server (browser, Tauri) | Op iOS en Android |
      |---|---|---|---|
      | Contract (detail): opnieuw analyseren; Contract uploaden | `hw_contract_analysis_limit` | Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren. | Je analyselimiet voor deze maand is bereikt. Met een groter abonnement kun je meer contracten analyseren. |
      | Contract (detail): mislukte analyse, in de melding na het volgen en in het analyseblok | `error_code` = `analysis_limit_reached` | idem (gezet door `analysis-runner.php`) | idem |
      | Contract (detail): opnieuw analyseren kan niet | `can_reanalyse: false` (vaste tekst in de app) | Je analyselimiet voor deze maand is bereikt. + knop | Je analyselimiet voor deze maand is bereikt. Met een groter abonnement kun je meer contracten analyseren. |
      | Contracten (lijst) | `limit_notice` niet leeg | Je hebt je analyselimiet voor deze maand al bereikt. (of: Je hebt je opslaglimiet voor contractanalyses al bereikt.) + knop | dezelfde tekst + "Met een groter abonnement kun je meer contracten analyseren." |
      | Contract uploaden | `hw_contract_storage_limit` | Je opslaglimiet voor contractanalyses is bereikt. + knop | Je opslaglimiet voor contractanalyses is bereikt. Met een groter abonnement kun je meer analyses bewaren. |
      | Assistent (chat) | `hw_chat_monthly_limit_reached` | Je AI-chatlimiet voor deze maand is bereikt. Upgrade je abonnement voor meer berichten. | Je AI-chatlimiet voor deze maand is bereikt. Met een groter abonnement kun je meer berichten sturen. |
      | Assistent (chat) | `hw_chat_subscription_required`, `hw_chat_support_subscription_required` | Beschikbaar vanaf Basic + knop | Dit zit niet in je huidige abonnement, wel in een groter abonnement. |
      | Financiële invoer | `hw_financial_feature_required` | Beschikbaar vanaf Basic + knop | Dit zit niet in je huidige abonnement, wel in een groter abonnement. |
      | Export: vergrendeld formaat | `available: false` (`upgrade_message`) | Beschikbaar vanaf Plus / Pro + knop | Dit formaat zit niet in je huidige abonnement, wel in een groter abonnement. |
      | Export: downloaden, delen of mailen | `hw_export_feature_required` | Beschikbaar vanaf Basic / Plus / Pro + knop | Dit formaat zit niet in je huidige abonnement, wel in een groter abonnement. |

      De knop "Bekijk abonnementen" staat op iOS en Android nergens (besluit open vraag 2). De meldingen noemen geen pakketnaam en niet de website; "Beschikbaar vanaf …" valt er ook onder, want dat noemt een hoger pakket. Of Apple en Google ook deze informatieve zin goedkeuren, vóór publicatie nakijken in de review-richtlijnen (Apple 3.1.1/3.1.3, het Payments-beleid van Google).

      Niet vervangen: "Weekkosten invoeren kan met een abonnement met volledige financiële invoer." (Financiële invoer; zegt al dat een ander abonnement het kan), 🔒 "(niet in je abonnement)" en "PDF zit niet in je abonnement." (Export), en op Mijn abonnement "Je hebt 80% of meer van deze pakketlimiet gebruikt." en de meldingen bij een extra gebruiker stoppen. Mijn abonnement, Abonnement opzeggen en Account verwijderen tonen op iOS en Android geen "Wijzigen", "Upgrade abonnement" of "Bijkopen"; `/abonnement/pakketten` stuurt daar terug naar `/abonnement`. De meldingen "Bijkopen is alleen beschikbaar met een actief betaald abonnement. Upgrade eerst je pakket." en "Met Free kun je geen capaciteit bijkopen. Kies Basic, Plus of Pro om verder te gaan." komen in de app alleen op `/abonnement/pakketten` (browser en Tauri) of helemaal niet.

      Opgemerkt (niet aangepast): in de browser en Tauri staat bij `hw_chat_monthly_limit_reached` geen knop "Bekijk abonnementen", terwijl de tekst wel "Upgrade je abonnement" zegt (de knop staat alleen bij de twee `…_subscription_required`-codes). Zo was het al vóór deze stap.
    - (e) De pakketkaarten op de website tonen alleen de **eerste zeven functies**. Bij Pro (19 functies) vallen o.a. Excel- en JSON-export, prioriteit support en bulk-upload weg, terwijl dat juist de verschillen met Plus zijn. De app doet hetzelfde.

    **Besluit (23-12-2026):** (a) Zie 15c: hooguit eens per 10 minuten per gebruiker. (b) Overal de Nederlandse labels (Analyses, Opslag, AI-chat) en "7 van 10 resterend". (c) Een al gestopte extra gebruiker geeft "is al opgezegd" zonder Mollie-aanroep, plus een rate limit per gebruiker. (e) Alle functies tonen: de eerste 7 en "+N meer" om uit te klappen, op de website en in de app.

    **Gebouwd (23-12-2026):** a-c in plugin 878eab5 en de app (zie functie 21). (c) Rate limit: 10 pogingen per uur per gebruiker, website en API samen; de app haalt na "al opgezegd" de lijst opnieuw op. Opgemerkt (niet aangepast): een extra gebruiker waarvan het Mollie-abonnement bij de start mislukte (verlenging uit, nog geen Mollie-id), geeft nu ook "al opgezegd", maar die kon je al niet stoppen (geen knop). (e) Gebouwd in plugin 7027a85 en de app (zie functie 20): op de website toont de kaart de eerste 7 functies en de rest in een `<details>` "+N meer" / "Minder tonen" (werkt zonder JavaScript); Free heeft er 7 (geen knop), Basic +3, Plus +8, Pro +12. `hw_subscription_card_visible_features()` (7) geldt voor website en API. `GET /subscription/plans` geeft nu alle functies in `features` plus `features_visible`; de app toont er zoveel en heeft een knop "+N meer" / "Minder tonen" (`aria-expanded`).
