/**
 * Mag de app pakketten, prijzen en knoppen naar kopen of upgraden tonen?
 *
 * Besluit open vraag 2 (22-12-2026): kiezen, upgraden en add-ons kopen gaan
 * via de website. In de browser en de desktop-app (Tauri) toont de app de
 * pakketten en linkt hij naar de website. In de iOS- en Android-app niet: in
 * de EER mag een app daar alleen naar afrekenen buiten de store linken met de
 * External Purchase-entitlement van Apple of het External Offers Program van
 * Google (aanmelding, waarschuwingsscherm en commissie). Daar dus geen
 * prijzen, geen koop- of upgradeknoppen en geen links naar de
 * abonnementenpagina. Status, verbruik, facturen en opzeggen blijven overal.
 */
import { getPlatform, type Platform } from '../platform'

export function canShowPurchaseOptions(platform: Platform = getPlatform()): boolean {
  return platform === 'web' || platform === 'tauri'
}

/**
 * Limiet- en abonnementsmeldingen op iOS en Android (open vraag 16d).
 *
 * Een aantal meldingen van de server zegt "Upgrade je abonnement …" of noemt
 * het pakket waarin iets zit ("Beschikbaar vanaf Plus"). In de browser en
 * Tauri blijft die tekst staan, met de knop naar de website. Op iOS en
 * Android staat er geen knop (canShowPurchaseOptions) en vervangt de app de
 * tekst door een vaste melding: wat er bereikt is, plus dat een groter
 * abonnement meer biedt. Bewust zonder oproep ("Upgrade …") en zonder
 * verwijzing naar de website, vanwege de regels van Apple en Google.
 */
export const MOBILE_NOTICES = {
  analysisLimit: 'Je analyselimiet voor deze maand is bereikt. Met een groter abonnement kun je meer contracten analyseren.',
  storageLimit: 'Je opslaglimiet voor contractanalyses is bereikt. Met een groter abonnement kun je meer analyses bewaren.',
  chatLimit: 'Je AI-chatlimiet voor deze maand is bereikt. Met een groter abonnement kun je meer berichten sturen.',
  notInPlan: 'Dit zit niet in je huidige abonnement, wel in een groter abonnement.',
  formatNotInPlan: 'Dit formaat zit niet in je huidige abonnement, wel in een groter abonnement.',
} as const

/** Zin die op iOS en Android achter een al neutrale limietmelding komt. */
export const CONTRACT_LIMIT_HINT = 'Met een groter abonnement kun je meer contracten analyseren.'

/** Foutcodes van de API (en van een mislukte analyse) met hun melding op iOS en Android. */
const MOBILE_BY_CODE: Record<string, string> = {
  hw_contract_analysis_limit: MOBILE_NOTICES.analysisLimit,
  hw_contract_storage_limit: MOBILE_NOTICES.storageLimit,
  hw_chat_monthly_limit_reached: MOBILE_NOTICES.chatLimit,
  hw_chat_subscription_required: MOBILE_NOTICES.notInPlan,
  hw_chat_support_subscription_required: MOBILE_NOTICES.notInPlan,
  hw_financial_feature_required: MOBILE_NOTICES.notInPlan,
  hw_costs_feature_required: MOBILE_NOTICES.notInPlan,
  hw_contract_costs_feature_required: MOBILE_NOTICES.notInPlan,
  hw_export_feature_required: MOBILE_NOTICES.formatNotInPlan,
  // error_code van een analyse die via cron op de limiet stuitte (analysis-runner.php).
  analysis_limit_reached: MOBILE_NOTICES.analysisLimit,
}

/** De tekst van de server, of op iOS en Android de vaste melding. */
export function purchaseNoticeText(text: string, mobile: string, platform: Platform = getPlatform()): string {
  return canShowPurchaseOptions(platform) ? text : mobile
}

/**
 * Melding bij een API-fout of een mislukte analyse: op iOS en Android de vaste
 * melding als de foutcode over een limiet of het abonnement gaat.
 */
export function purchaseErrorText(code: string | undefined, text: string, platform: Platform = getPlatform()): string {
  const mobile = code ? MOBILE_BY_CODE[code] : undefined
  return mobile ? purchaseNoticeText(text, mobile, platform) : text
}

/** Een al neutrale limietmelding, op iOS en Android met de zin over een groter abonnement erachter. */
export function withPlanHint(text: string, hint: string, platform: Platform = getPlatform()): string {
  return canShowPurchaseOptions(platform) ? text : `${text} ${hint}`
}
