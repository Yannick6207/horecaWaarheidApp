/**
 * Bedragen als hele centen. De kostenposten-API werkt alleen met hele centen;
 * invoer wordt hier met tekstbewerkingen omgezet, nooit via een float
 * (0,1 + 0,2 en 1,005 * 100 geven dan afrondingsfouten).
 */

/** Geldige centen uit de invoer, of een fout als de invoer onduidelijk is. */
export type ParsedCents = { ok: true; cents: number } | { ok: false; error: string }

/** Meer cijfers voor de komma passen niet veilig in een getal (Number.MAX_SAFE_INTEGER). */
const MAX_EURO_DIGITS = 12

const INVALID = 'Vul een bedrag in zoals 12,50 of 1.234,56.'

/**
 * Euro's als tekst naar centen. Toegestaan:
 * - komma als decimaalteken, met 1 of 2 cijfers erachter: 12,5 / 12,50 / 1.234,56
 * - punten als duizendtal-scheiding in groepjes van 3: 1.234,56 / 1.234.567 / 1.234.567,89
 * - punt als decimaalteken als er 1 of 2 cijfers achter staan en verder geen punt of komma: 12.50
 * - een € en spaties eromheen, een min-teken vooraan
 *
 * Geweigerd: lege invoer, meer dan 2 decimalen, 1,234.56 (Engelse notatie),
 * 1.23.45, spaties of letters in het bedrag, en 1.234 zonder komma: dat kan
 * 1234 of 1,234 bedoeld zijn (en 1.500 tegenover 1.50 scheelt een factor 1000).
 */
export function parseEuroCents(input: string): ParsedCents {
  let text = input.replace(/\u00a0/g, ' ').trim()
  if (text.startsWith('€')) text = text.slice(1).trim()
  if (text.endsWith('€')) text = text.slice(0, -1).trim()

  let negative = false
  if (text.startsWith('-')) {
    negative = true
    text = text.slice(1).trim()
    if (text.startsWith('€')) text = text.slice(1).trim()
  }

  if (text === '') return { ok: false, error: 'Vul een bedrag in.' }

  let whole: string
  let fraction = ''

  const comma = /^(\d{1,3}(?:\.\d{3})+|\d+),(\d{1,2})$/.exec(text) ?? /^(\d{1,3}(?:\.\d{3}){2,}|\d+)$/.exec(text)
  const dotDecimal = /^(\d+)\.(\d{1,2})$/.exec(text)

  if (dotDecimal) {
    whole = dotDecimal[1]
    fraction = dotDecimal[2]
  } else if (comma) {
    whole = comma[1].replace(/\./g, '')
    fraction = comma[2] ?? ''
  } else if (/^\d{1,3}\.\d{3}$/.test(text)) {
    return { ok: false, error: `Bedoel je ${text.replace('.', '')} of ${text.replace('.', ',')}? Schrijf bijvoorbeeld ${text.replace('.', '')},00.` }
  } else {
    return { ok: false, error: INVALID }
  }

  whole = whole.replace(/^0+(?=\d)/, '')
  if (whole.length > MAX_EURO_DIGITS) return { ok: false, error: 'Dit bedrag is te groot.' }

  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return { ok: true, cents: negative && cents !== 0 ? -cents : cents }
}

/** Centen naar invoertekst zonder duizendtallen, bijv. 123456 -> "1234,56", -50 -> "-0,50". */
export function centsToInput(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(Math.trunc(cents))
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`
}

/** Btw in hele centen bij een percentage (0, 9 of 21), half naar boven afgerond. */
export function vatCents(netCents: number, ratePercent: number): number {
  const raw = netCents * ratePercent // exact: twee gehele getallen
  const sign = raw < 0 ? -1 : 1
  const abs = Math.abs(raw)
  return sign * (Math.floor(abs / 100) + (abs % 100 >= 50 ? 1 : 0))
}
