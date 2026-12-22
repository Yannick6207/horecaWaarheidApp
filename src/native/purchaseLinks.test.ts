import { describe, expect, it } from 'vitest'
import { canShowPurchaseOptions, contractErrorText, NEUTRAL_NOTICES, purchaseErrorText, purchaseNoticeText } from './purchaseLinks'

const UPGRADE_LIMIT = 'Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.'

describe('canShowPurchaseOptions', () => {
  it('alleen in de browser en Tauri, niet in de iOS- en Android-app (besluit open vraag 2)', () => {
    expect(canShowPurchaseOptions('web')).toBe(true)
    expect(canShowPurchaseOptions('tauri')).toBe(true)
    expect(canShowPurchaseOptions('capacitor-ios')).toBe(false)
    expect(canShowPurchaseOptions('capacitor-android')).toBe(false)
  })
})

describe('neutrale meldingen (besluit open vraag 16d)', () => {
  it.each(['web', 'tauri'] as const)('%s: de tekst van de server', (platform) => {
    expect(purchaseNoticeText('Beschikbaar vanaf Pro', NEUTRAL_NOTICES.formatNotInPlan, platform)).toBe('Beschikbaar vanaf Pro')
    expect(purchaseErrorText('hw_contract_analysis_limit', UPGRADE_LIMIT, platform)).toBe(UPGRADE_LIMIT)
    expect(contractErrorText(UPGRADE_LIMIT, platform)).toBe(UPGRADE_LIMIT)
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: een vaste neutrale tekst per foutcode', (platform) => {
    expect(purchaseNoticeText('Beschikbaar vanaf Pro', NEUTRAL_NOTICES.formatNotInPlan, platform)).toBe('Dit formaat zit niet in je abonnement.')
    expect(purchaseErrorText('hw_contract_analysis_limit', UPGRADE_LIMIT, platform)).toBe('Je analyselimiet voor deze maand is bereikt.')
    expect(purchaseErrorText('hw_chat_monthly_limit_reached', 'Je AI-chatlimiet voor deze maand is bereikt. Upgrade je abonnement voor meer berichten.', platform)).toBe(
      'Je AI-chatlimiet voor deze maand is bereikt.',
    )
    expect(purchaseErrorText('hw_chat_subscription_required', 'Beschikbaar vanaf Basic', platform)).toBe('Dit zit niet in je abonnement.')
    expect(purchaseErrorText('hw_chat_support_subscription_required', 'Beschikbaar vanaf Basic', platform)).toBe('Dit zit niet in je abonnement.')
    expect(purchaseErrorText('hw_financial_feature_required', 'Beschikbaar vanaf Basic', platform)).toBe('Dit zit niet in je abonnement.')
    expect(purchaseErrorText('hw_export_feature_required', 'Beschikbaar vanaf Plus', platform)).toBe('Dit formaat zit niet in je abonnement.')
    expect(contractErrorText(UPGRADE_LIMIT, platform)).toBe('Je analyselimiet voor deze maand is bereikt.')
  })

  it('laat andere meldingen staan, ook op iOS en Android', () => {
    expect(purchaseErrorText('hw_contract_storage_limit', 'Je opslaglimiet voor contractanalyses is bereikt.', 'capacitor-ios')).toBe(
      'Je opslaglimiet voor contractanalyses is bereikt.',
    )
    expect(purchaseErrorText('hw_chat_rate_limited', 'Je stuurt te snel berichten.', 'capacitor-android')).toBe('Je stuurt te snel berichten.')
    expect(contractErrorText('De PDF bevat geen tekst.', 'capacitor-ios')).toBe('De PDF bevat geen tekst.')
  })
})
