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
 * Neutrale meldingen voor iOS en Android (besluit open vraag 16d, 22-12-2026).
 *
 * Een aantal meldingen van de server verwijst naar upgraden of naar een hoger
 * pakket, bijv. "Je analyselimiet voor deze maand is bereikt. Upgrade je
 * abonnement om verder te analyseren." of "Beschikbaar vanaf Plus". Op iOS en
 * Android vervangt de app die door een vaste neutrale tekst; in de browser en
 * Tauri blijft de tekst van de server staan (net als op de website).
 */
export const NEUTRAL_NOTICES = {
  analysisLimit: 'Je analyselimiet voor deze maand is bereikt.',
  chatLimit: 'Je AI-chatlimiet voor deze maand is bereikt.',
  notInPlan: 'Dit zit niet in je abonnement.',
  formatNotInPlan: 'Dit formaat zit niet in je abonnement.',
} as const

/** Foutcodes van de API waarvan de tekst naar upgraden verwijst. */
const NEUTRAL_BY_CODE: Record<string, string> = {
  hw_contract_analysis_limit: NEUTRAL_NOTICES.analysisLimit,
  hw_chat_monthly_limit_reached: NEUTRAL_NOTICES.chatLimit,
  hw_chat_subscription_required: NEUTRAL_NOTICES.notInPlan,
  hw_chat_support_subscription_required: NEUTRAL_NOTICES.notInPlan,
  hw_financial_feature_required: NEUTRAL_NOTICES.notInPlan,
  hw_export_feature_required: NEUTRAL_NOTICES.formatNotInPlan,
}

/**
 * Begin van de fout die de analyse op een contract zet als de limiet tijdens
 * het analyseren bereikt is (analysis-runner.php). De API geeft daar geen
 * foutcode bij, dus alleen hier herkent de app de melding aan de tekst.
 */
const ANALYSIS_LIMIT_ERROR_PREFIX = 'Je analyselimiet voor deze maand is bereikt'

/** De tekst van de server, of op iOS en Android de neutrale tekst. */
export function purchaseNoticeText(text: string, neutral: string, platform: Platform = getPlatform()): string {
  return canShowPurchaseOptions(platform) ? text : neutral
}

/** Melding bij een API-fout: op iOS en Android neutraal als de code naar upgraden verwijst. */
export function purchaseErrorText(code: string, text: string, platform: Platform = getPlatform()): string {
  const neutral = NEUTRAL_BY_CODE[code]
  return neutral ? purchaseNoticeText(text, neutral, platform) : text
}

/** Foutmelding van een contractanalyse: op iOS en Android neutraal bij de analyselimiet. */
export function contractErrorText(text: string, platform: Platform = getPlatform()): string {
  return text.startsWith(ANALYSIS_LIMIT_ERROR_PREFIX) ? purchaseNoticeText(text, NEUTRAL_NOTICES.analysisLimit, platform) : text
}
