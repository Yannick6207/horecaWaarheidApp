import { sitePage } from '../config'
import { canShowPurchaseOptions } from '../native/purchaseLinks'
import { isSiteUrl, openExternal } from '../native/openExternal'

/**
 * Knop naar de abonnementenpagina van de website. Op iOS en Android niets
 * (zie canShowPurchaseOptions); de melding ernaast blijft wel staan.
 */
export function UpgradeLink({ label = 'Bekijk abonnementen op de website', url }: { label?: string; url?: unknown }) {
  if (!canShowPurchaseOptions()) return null

  const target = typeof url === 'string' && isSiteUrl(url) ? url : sitePage('abonnementen')
  return (
    <button className="button button-link" type="button" onClick={() => void openExternal(target)}>
      {label}
    </button>
  )
}
