import { describe, expect, it } from 'vitest'
import { canShowPurchaseOptions, CONTRACT_LIMIT_HINT, MOBILE_NOTICES, purchaseErrorText, purchaseNoticeText, withPlanHint } from './purchaseLinks'

const UPGRADE_LIMIT = 'Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.'
const ANALYSIS = 'Je analyselimiet voor deze maand is bereikt. Met een groter abonnement kun je meer contracten analyseren.'
const NOT_IN_PLAN = 'Dit zit niet in je huidige abonnement, wel in een groter abonnement.'

describe('canShowPurchaseOptions', () => {
  it('alleen in de browser en Tauri, niet in de iOS- en Android-app (besluit open vraag 2)', () => {
    expect(canShowPurchaseOptions('web')).toBe(true)
    expect(canShowPurchaseOptions('tauri')).toBe(true)
    expect(canShowPurchaseOptions('capacitor-ios')).toBe(false)
    expect(canShowPurchaseOptions('capacitor-android')).toBe(false)
  })
})

describe('limiet- en abonnementsmeldingen (open vraag 16d)', () => {
  it.each(['web', 'tauri'] as const)('%s: de tekst van de server', (platform) => {
    expect(purchaseNoticeText('Beschikbaar vanaf Pro', MOBILE_NOTICES.formatNotInPlan, platform)).toBe('Beschikbaar vanaf Pro')
    expect(purchaseErrorText('hw_contract_analysis_limit', UPGRADE_LIMIT, platform)).toBe(UPGRADE_LIMIT)
    expect(purchaseErrorText('analysis_limit_reached', UPGRADE_LIMIT, platform)).toBe(UPGRADE_LIMIT)
    expect(withPlanHint('Je hebt je analyselimiet voor deze maand al bereikt.', CONTRACT_LIMIT_HINT, platform)).toBe('Je hebt je analyselimiet voor deze maand al bereikt.')
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: wat er bereikt is plus een groter abonnement, per foutcode', (platform) => {
    expect(purchaseNoticeText('Beschikbaar vanaf Pro', MOBILE_NOTICES.formatNotInPlan, platform)).toBe(
      'Dit formaat zit niet in je huidige abonnement, wel in een groter abonnement.',
    )
    expect(purchaseErrorText('hw_contract_analysis_limit', UPGRADE_LIMIT, platform)).toBe(ANALYSIS)
    expect(purchaseErrorText('analysis_limit_reached', UPGRADE_LIMIT, platform)).toBe(ANALYSIS)
    expect(purchaseErrorText('hw_contract_storage_limit', 'Je opslaglimiet voor contractanalyses is bereikt.', platform)).toBe(
      'Je opslaglimiet voor contractanalyses is bereikt. Met een groter abonnement kun je meer analyses bewaren.',
    )
    expect(purchaseErrorText('hw_chat_monthly_limit_reached', 'Je AI-chatlimiet voor deze maand is bereikt. Upgrade je abonnement voor meer berichten.', platform)).toBe(
      'Je AI-chatlimiet voor deze maand is bereikt. Met een groter abonnement kun je meer berichten sturen.',
    )
    expect(purchaseErrorText('hw_chat_subscription_required', 'Beschikbaar vanaf Basic', platform)).toBe(NOT_IN_PLAN)
    expect(purchaseErrorText('hw_chat_support_subscription_required', 'Beschikbaar vanaf Basic', platform)).toBe(NOT_IN_PLAN)
    expect(purchaseErrorText('hw_financial_feature_required', 'Beschikbaar vanaf Basic', platform)).toBe(NOT_IN_PLAN)
    expect(purchaseErrorText('hw_contract_costs_feature_required', 'Upgrade je abonnement om financiële invoer te gebruiken.', platform)).toBe(NOT_IN_PLAN)
    expect(purchaseErrorText('hw_export_feature_required', 'Beschikbaar vanaf Plus', platform)).toBe(MOBILE_NOTICES.formatNotInPlan)
    expect(withPlanHint('Je hebt je analyselimiet voor deze maand al bereikt.', CONTRACT_LIMIT_HINT, platform)).toBe(
      'Je hebt je analyselimiet voor deze maand al bereikt. Met een groter abonnement kun je meer contracten analyseren.',
    )
  })

  it('geen oproep tot upgraden en geen verwijzing naar de website in de meldingen op iOS en Android', () => {
    for (const text of [...Object.values(MOBILE_NOTICES), CONTRACT_LIMIT_HINT]) {
      expect(text).not.toMatch(/upgrade|website|bekijk|kies|bijkopen|vanaf/i)
    }
  })

  it('laat andere meldingen staan, ook op iOS en Android; zonder foutcode de tekst van de server', () => {
    expect(purchaseErrorText('hw_chat_rate_limited', 'Je stuurt te snel berichten.', 'capacitor-android')).toBe('Je stuurt te snel berichten.')
    expect(purchaseErrorText('hw_claude_http_error', 'De analyse kon niet worden uitgevoerd.', 'capacitor-ios')).toBe('De analyse kon niet worden uitgevoerd.')
    expect(purchaseErrorText(undefined, UPGRADE_LIMIT, 'capacitor-ios')).toBe(UPGRADE_LIMIT)
    expect(purchaseErrorText('', 'Iets anders.', 'capacitor-ios')).toBe('Iets anders.')
  })
})
