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
