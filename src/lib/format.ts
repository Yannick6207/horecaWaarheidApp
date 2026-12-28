const euro = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' })
const percent = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const dateTime = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })

export function formatEuro(value: number): string {
  return euro.format(value)
}

export function formatPercent(value: number | null): string {
  return value === null ? '–' : `${percent.format(value)}%`
}

export function formatDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : dateTime.format(date)
}

/** 542 -> "9 minuten en 2 seconden", 45 -> "45 seconden". */
export function formatWait(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds))
  const minutes = Math.floor(s / 60)
  const rest = s % 60
  const sec = `${rest} ${rest === 1 ? 'seconde' : 'seconden'}`
  if (minutes === 0) return sec
  const min = `${minutes} ${minutes === 1 ? 'minuut' : 'minuten'}`
  return rest === 0 ? min : `${min} en ${sec}`
}

const longDate = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })

/** "2027-09-30" -> "30 september 2027". Als lokale datum, zodat de tijdzone geen dag verschuift. */
export function formatDay(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!match) return ymd
  return longDate.format(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
}

/** Bedrag in centen, bijv. 4900 -> "€ 49,00". */
export function formatCents(cents: number, currency = 'EUR'): string {
  try {
    return new Intl.NumberFormat('nl-NL', { style: 'currency', currency }).format(cents / 100)
  } catch {
    return euro.format(cents / 100)
  }
}

/** MySQL-tijd van de site, bijv. "2026-12-21 14:32:00" -> "14:32". Leeg als er geen tijd in staat. */
export function formatChatTime(mysql?: string): string {
  const match = /\s(\d{2}):(\d{2})/.exec(mysql ?? '')
  return match ? `${match[1]}:${match[2]}` : ''
}

const dateAndTime = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** ISO-tijd -> "23 dec 2026, 06:01" in de tijdzone van het toestel. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : dateAndTime.format(date)
}

/** Lokale datum als YYYY-MM-DD (niet via toISOString, dat rekent in UTC). */
export function toYmd(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** "2026-12-23" + 1 -> "2026-12-24". Ongeldige invoer komt ongewijzigd terug. */
export function shiftDay(ymd: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!match) return ymd
  return toYmd(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days))
}
