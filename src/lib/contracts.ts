/**
 * Weergave van contractgegevens: dezelfde labels als de contractpagina op de
 * website (templates/contract.php, hw_contract_risk_badge()).
 */
import type { AnalysisStatus, ContractSummary, RiskKey } from '../api/contracts'
import { formatDay } from './format'

const RISK_LABELS: Record<Exclude<RiskKey, ''>, string> = { laag: 'Laag', middel: 'Gemiddeld', hoog: 'Hoog' }
const RISK_TONES: Record<Exclude<RiskKey, ''>, string> = { laag: 'tone-green', middel: 'tone-orange', hoog: 'tone-red' }

export function riskLabel(key: RiskKey): string {
  return key ? RISK_LABELS[key] : 'Niet beschikbaar'
}

export function riskTone(key: RiskKey): string {
  return key ? RISK_TONES[key] : 'tone-neutral'
}

/** Score 75+ laag risico, 50–74 gemiddeld, lager hoog (hw_contract_score_risk_key). */
export function scoreTone(score: number): string {
  return score >= 75 ? 'tone-green' : score >= 50 ? 'tone-orange' : 'tone-red'
}

export function statusTone(contract: Pick<ContractSummary, 'status_key'>): string {
  if (contract.status_key === 'verlopen') return 'tone-red'
  if (contract.status_key === 'loopt-af') return 'tone-orange'
  return 'tone-neutral'
}

export function endDateLabel(contract: Pick<ContractSummary, 'end_date'>): string {
  return contract.end_date ? formatDay(contract.end_date) : 'Doorlopend'
}

/** "loopt over 30 dagen af", "loopt vandaag af", "is 10 dagen geleden verlopen". */
export function expiryText(days: number): string {
  if (days === 0) return 'loopt vandaag af'
  if (days === 1) return 'loopt morgen af'
  if (days > 1) return `loopt over ${days} dagen af`
  if (days === -1) return 'is gisteren verlopen'
  return `is ${-days} dagen geleden verlopen`
}

/** Alleen voor statussen die aandacht vragen; null bij een afgeronde analyse. */
export function analysisStatusLabel(status: AnalysisStatus): string | null {
  if (status === 'processing') return 'Wordt geanalyseerd'
  if (status === 'failed') return 'Analyse mislukt'
  if (status === 'missing') return 'Niet geanalyseerd'
  return null
}
