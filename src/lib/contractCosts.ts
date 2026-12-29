import type { ContractCostError, ContractCostPeriod, ContractCosts } from '../api/contractCosts'
import { formatDateTime } from './format'

export const PERIOD_LABELS: Record<ContractCostPeriod, string> = {
  week: 'Per week',
  '4weeks': 'Per 4 weken',
  month: 'Per maand',
  quarter: 'Per kwartaal',
  year: 'Per jaar',
}

/** Kort, achter een bedrag: "€ 2.000,00 per maand". */
export const PERIOD_SUFFIX: Record<ContractCostPeriod, string> = {
  week: 'per week',
  '4weeks': 'per 4 weken',
  month: 'per maand',
  quarter: 'per kwartaal',
  year: 'per jaar',
}

/** Zo lang wacht de app op dry_run na het typen. */
export const DRY_RUN_DELAY_MS = 400

/** Zo lang wacht een schrijfverzoek; daarna is onbekend of het is opgeslagen. */
export const CONTRACT_COSTS_TIMEOUT_MS = 30_000

export const AUTO_CONFIRM_HINT = 'Elke week komt er een kostenpost bij die meteen meetelt. Lijkt die op een post die al bestaat, dan zet de app hem bij Te bevestigen.'

export const END_DATE_HINT = 'De contracteinddatum gebruikt de app alleen voor de waarschuwing dat het contract afloopt. De kosten stoppen pas op de datum bij "Kosten stoppen op".'

export const STOP_DATE_HINT = 'Na deze datum komen er geen kostenposten meer bij. Een week met deze datum erin telt alleen de dagen tot en met deze datum.'

export const COST_OVERLAP_TEXT = 'Er staat al een losse kostenpost van deze leverancier in deze week.'

export const UNSUPPORTED_TEXT = 'Vaste kosten voor personeelscontracten komen later. Voor dit contracttype kun je ze nu nog niet aanzetten.'

export const READ_ONLY_TEXT = 'Vaste kosten aanzetten en wijzigen kan met een abonnement met volledige financiële invoer. Je kunt ze wel bekijken.'

/** Melding bij last_error: wat er misging, en dat het vanzelf opnieuw wordt geprobeerd. */
export function lastErrorText(error: ContractCostError): string {
  const when = error.at ? ` (${formatDateTime(error.at)})` : ''
  const retry = 'De app probeert het vannacht opnieuw.'
  switch (error.code) {
    case 'hw_costs_busy':
      return `De kostenpost van deze week kon niet worden aangemaakt, omdat de week op dat moment werd bijgewerkt${when}. ${retry}`
    case 'hw_costs_negative_total':
      return `De kostenpost kon niet worden aangemaakt: het totaal van de week zou negatief worden${when}. Controleer de kosten van die week. ${retry}`
    case 'hw_costs_invalid':
      return `De kostenpost kon niet worden aangemaakt, omdat een gegeven niet klopt${when}. Controleer het bedrag, de leverancier en de kostensoort. ${retry}`
    case 'hw_costs_save_failed':
    case 'hw_costs_update_failed':
    case 'hw_contract_costs_exception':
      return `Het aanmaken van de kostenpost is mislukt door een fout op de server${when}. ${retry}`
    default:
      return `Het aanmaken van de kostenpost is mislukt${when}${error.message ? `: ${error.message}` : '.'} ${retry}`
  }
}

/** Uitleg bij een post die niet geweigerd kon worden (rejected[] met status error). */
export function rejectErrorText(code: string | null): string {
  switch (code) {
    case 'hw_costs_busy':
      return 'de week werd net bijgewerkt; probeer het opnieuw'
    case 'hw_costs_invalid_state':
      return 'de post is intussen al gewijzigd'
    case 'hw_costs_not_found':
      return 'de post bestaat niet meer'
    default:
      return 'weigeren is mislukt'
  }
}

/** Link naar een week in Kosten, op het tabblad van de status van de post. */
export function costsWeekLink(weekKey: string, status = 'pending'): string {
  const params = new URLSearchParams({ week: weekKey })
  if (status === 'confirmed' || status === 'rejected') params.set('status', status)
  return `/kosten?${params.toString()}`
}

/** Aantal posten van GET /contracts/{id}/costs (de laatste 10). */
const ITEMS_LIMIT = 10

/**
 * Melding bij verwijderen tonen ("bestaande kostenposten blijven staan en
 * meetellen")? Ja als er posten zijn die meetellen (pending of bevestigd), ook
 * als de vaste kosten nu uitstaan, en als het onbekend is: nog niet geladen,
 * ophalen mislukt, of een volle lijst met alleen geweigerde posten (oudere
 * posten zijn dan niet te zien). Nee bij nul posten of een contracttype zonder
 * vaste kosten.
 */
export function showCostsDeleteNote(data: ContractCosts | null | undefined): boolean {
  if (!data) return true
  if (!data.supported) return false
  if (data.items.some((item) => item.status !== 'rejected')) return true
  return data.items.length >= ITEMS_LIMIT
}
