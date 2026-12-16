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
