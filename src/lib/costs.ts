import type { CostCategory, CostItem, CostSaved, CostStatus } from '../api/costs'
import { isApiError } from '../api/http'
import { formatCents } from './format'

export const CATEGORY_LABELS: Record<CostCategory, string> = {
  inkoopkosten: 'Inkoopkosten',
  personeelskosten: 'Personeelskosten',
  huurkosten: 'Huurkosten',
  overige_kosten: 'Overige kosten',
}

export const STATUS_TABS: Array<{ status: CostStatus; label: string }> = [
  { status: 'pending', label: 'Te bevestigen' },
  { status: 'confirmed', label: 'Bevestigd' },
  { status: 'rejected', label: 'Geweigerd' },
]

export const STATUS_LABELS: Record<string, string> = {
  pending: 'te bevestigen',
  confirmed: 'bevestigd',
  rejected: 'geweigerd',
}

const SOURCE_LABELS: Record<string, string> = {
  contract: 'Uit een contract',
  receipt: 'Van een bon',
  hours: 'Uit de uren',
  invoice: 'Van een e-factuur',
}

/** Herkomst van een post die niet met de hand is ingevoerd, anders null. */
export function sourceLabel(source: string): string | null {
  return source === 'manual' ? null : (SOURCE_LABELS[source] ?? 'Automatisch toegevoegd')
}

export const VAT_RATES = [0, 9, 21] as const

/** Zo lang wacht het formulier op POST /costs; daarna is onbekend of de post is opgeslagen. */
export const COST_SAVE_TIMEOUT_MS = 30_000

/** Kan het verzoek de server bereikt hebben zonder dat we het antwoord kregen? */
export function outcomeUnknown(error: unknown, timedOut: boolean): boolean {
  if (timedOut) return true
  return isApiError(error) && (error.status === 0 || error.status === 502 || error.status === 503 || error.status === 504)
}

/** Melding na bevestigen: het nieuwe weekbedrag, of dat de post niet meetelt. */
export function confirmedNotice(saved: CostSaved): { tone: 'success' | 'info'; text: string } {
  const category = saved.item.category
  const amount = saved.week.categories[category]?.week_cents ?? 0
  if (saved.item.counts === false) {
    return { tone: 'info', text: `${costTitle(saved.item)} is bevestigd, maar telt niet mee: het handmatige weekbedrag is leidend.` }
  }
  return { tone: 'success', text: `${costTitle(saved.item)} is bevestigd. ${CATEGORY_LABELS[category]} in ${weekLabel(saved.week.week_key)}: ${formatCents(amount)}.` }
}

/** Leverancier, anders de omschrijving, anders een vaste tekst. */
export function costTitle(item: Pick<CostItem, 'supplier' | 'description'>): string {
  return item.supplier.trim() || item.description.trim() || 'Zonder omschrijving'
}

/** "2026-W53" -> "week 53 (2026)". Onbekende vorm komt ongewijzigd terug. */
export function weekLabel(weekKey: string): string {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekKey)
  return match ? `week ${Number(match[2])} (${match[1]})` : weekKey
}

/**
 * ISO-week van een datum (YYYY-MM-DD), zoals de server (PHP "o-\WW"):
 * 2027-01-02 -> "2026-W53". Leeg bij een ongeldige datum.
 */
export function isoWeekKey(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!match) return ''
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (date.getUTCMonth() !== Number(match[2]) - 1 || date.getUTCDate() !== Number(match[3])) return ''
  const weekday = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - weekday) // donderdag van die week bepaalt het jaar
  const year = date.getUTCFullYear()
  const week = Math.ceil(((date.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7)
  return `${year}-W${String(week).padStart(2, '0')}`
}

/** Maandag van een ISO-week (YYYY-MM-DD), voor het datumveld van het weekfilter. */
export function mondayOfWeek(weekKey: string): string {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekKey)
  if (!match) return ''
  const jan4 = new Date(Date.UTC(Number(match[1]), 0, 4))
  const monday = new Date(jan4.getTime() - ((jan4.getUTCDay() || 7) - 1) * 86_400_000 + (Number(match[2]) - 1) * 7 * 86_400_000)
  return monday.toISOString().slice(0, 10)
}

/** Vijf jaar voor vandaag (YYYY-MM-DD): de oudste datum die de server aanneemt. */
export function fiveYearsBefore(today: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today)
  if (!match) return ''
  const day = match[2] === '02' && match[3] === '29' ? '28' : match[3]
  return `${Number(match[1]) - 5}-${match[2]}-${day}`
}
