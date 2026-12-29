/**
 * Gegevens van een bon uit de herkende tekst halen: leverancier, datum,
 * documentnummer, totaal incl. btw en de btw-regels (ook meerdere tarieven).
 *
 * Werkt op OcrLine[] van elke engine (ML Kit, Vision, Windows, PDF-tekstlaag).
 * Eerst worden de stukken tekst met hun kaders tot rijen samengevoegd: Windows
 * geeft bijvoorbeeld "Totaal" en "38,19" als losse regels.
 *
 * Elke waarde krijgt een status, zodat het scherm laat zien wat de gebruiker
 * moet nakijken. Er wordt nooit iets verzonnen:
 * - found     gelezen en consistent
 * - uncertain gelezen, maar twijfel (lage zekerheid, klopt niet met de rest,
 *             leverancier altijd)
 * - derived   berekend uit andere gelezen waarden (bijv. excl. = incl. − btw,
 *             of het tarief uit btw / excl.)
 * - missing   niet gevonden: leeg laten, de gebruiker vult in
 *
 * Bedragen zijn hele centen, zonder floats.
 */
import type { OcrLine } from '../native/textRecognition'
import { vatCents } from './money'

export type FieldState = 'found' | 'uncertain' | 'derived' | 'missing'

export interface Field<T> {
  value: T | null
  state: FieldState
}

export interface DraftVatLine {
  /** Tarief in hele procenten. */
  rate: Field<number>
  /** Bedrag excl. btw, in centen. */
  net: Field<number>
  /** Btw in centen. */
  vat: Field<number>
}

export interface ReceiptDraft {
  supplier: Field<string>
  /** YYYY-MM-DD */
  date: Field<string>
  documentNumber: Field<string>
  /** Totaal incl. btw in centen (negatief bij een creditbon). */
  total: Field<number>
  vatLines: DraftVatLine[]
  /** Creditbon of retour: kan (nog) niet als kostenpost worden opgeslagen. */
  credit: boolean
  /** false: er is (bijna) niets bruikbaars gelezen. */
  readable: boolean
  /** Uitleg bij onzekere waarden, voor boven het formulier. */
  notes: string[]
  /** De herkende rijen, om na te lezen. */
  text: string[]
}

/** Tarieven die we herkennen bij het afleiden (6% gold tot 2019). */
export const KNOWN_RATES = [0, 6, 9, 21] as const

/** Onder deze zekerheid (0..1) is een gelezen waarde onzeker. */
const LOW_CONFIDENCE = 0.5

const missing = <T>(): Field<T> => ({ value: null, state: 'missing' })
const field = <T>(value: T, state: FieldState): Field<T> => ({ value, state })

/* -------------------------------------------------------------------------
 * Rijen
 * ---------------------------------------------------------------------- */

interface Cell {
  text: string
  x: number
  center: number
  confidence: number | null
}

export interface Row {
  cells: Cell[]
  text: string
  /** Kleine letters zonder accenten, voor de trefwoorden. */
  lower: string
  confidence: number | null
}

/** Voegt stukken tekst op dezelfde hoogte samen tot rijen, van links naar rechts. */
export function buildRows(lines: OcrLine[]): Row[] {
  const sorted = lines
    .filter((line) => line.text.trim() !== '')
    .map((line) => ({ line, height: line.box.height > 0 ? line.box.height : 0.012, middle: line.box.y + (line.box.height > 0 ? line.box.height : 0.012) / 2 }))
    .sort((a, b) => a.middle - b.middle)

  const groups: { middle: number; height: number; lines: OcrLine[] }[] = []
  for (const item of sorted) {
    const last = groups[groups.length - 1]
    if (last && Math.abs(item.middle - last.middle) <= Math.min(item.height, last.height) / 2) {
      last.lines.push(item.line)
      last.middle = (last.middle * (last.lines.length - 1) + item.middle) / last.lines.length
    } else {
      groups.push({ middle: item.middle, height: item.height, lines: [item.line] })
    }
  }

  return groups.map((group) => {
    const cells = group.lines
      .slice()
      .sort((a, b) => a.box.x - b.box.x)
      .map((line) => ({ text: line.text.trim(), x: line.box.x, center: line.box.x + line.box.width / 2, confidence: line.confidence }))
    const text = cells.map((cell) => cell.text).join('  ')
    const known = cells.map((cell) => cell.confidence).filter((value): value is number => value !== null)
    return { cells, text, lower: plain(text), confidence: known.length ? Math.min(...known) : null }
  })
}

function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/* -------------------------------------------------------------------------
 * Bedragen
 * ---------------------------------------------------------------------- */

export interface Amount {
  cents: number
  /** Positie in de rijtekst. */
  index: number
  /** Kader-midden van de cel waar het bedrag in staat (0..1). */
  center: number
  /** OCR-verwarring hersteld (O→0, l→1 ...). */
  repaired: boolean
}

/**
 * Bedragen met precies twee decimalen: 12,50 / 1.234,56 / 12.50 / € 3,00 /
 * -2,50 / 2,50- (min achteraan, zoals op veel kassabonnen). Geen
 * percentages, datums of tijden.
 */
const AMOUNT_RE = /(?<![\d.,])(-\s?)?(?:€\s?)?(\d{1,3}(?:\.\d{3})+|\d+)\s?[,.]\s?(\d{2})(?![\d])(?!\s?%)(-(?!\d))?/g

/** Tekens die OCR in getallen vaak verwisselt. */
const CONFUSION: Record<string, string> = { O: '0', o: '0', D: '0', Q: '0', l: '1', I: '1', '|': '1', S: '5', B: '8' }

function repairToken(token: string): { text: string; repaired: boolean } {
  if (!/^[-€]?[\dOoDQlI|SB.,]+-?$/.test(token) || !/[.,]/.test(token) || (token.match(/\d/g) ?? []).length < 2 || /^[-€]?[\d.,]+-?$/.test(token)) {
    return { text: token, repaired: false }
  }
  return { text: token.replace(/[OoDQlI|SB]/g, (char) => CONFUSION[char]), repaired: true }
}

function cellAmounts(cell: Cell, offset: number): Amount[] {
  let repairedAny = false
  const text = cell.text
    .split(/(\s+)/)
    .map((part) => {
      const fixed = repairToken(part)
      repairedAny ||= fixed.repaired
      return fixed.text
    })
    .join('')

  const found: Amount[] = []
  for (const match of text.matchAll(AMOUNT_RE)) {
    const cents = Number(match[2].replace(/\./g, '')) * 100 + Number(match[3])
    const negative = Boolean(match[1] || match[4])
    found.push({ cents: negative && cents !== 0 ? -cents : cents, index: offset + (match.index ?? 0), center: cell.center, repaired: repairedAny })
  }
  return found
}

/** Alle bedragen in een rij, van links naar rechts. */
export function rowAmounts(row: Row): Amount[] {
  const result: Amount[] = []
  let offset = 0
  for (const cell of row.cells) {
    result.push(...cellAmounts(cell, offset))
    offset += cell.text.length + 2
  }
  return result
}

/** "12,50" -> 1250, of null. Voor tests en losse tekst. */
export function parseAmount(text: string): number | null {
  const amounts = rowAmounts({ cells: [{ text, x: 0, center: 0, confidence: null }], text, lower: plain(text), confidence: null })
  return amounts.length === 1 ? amounts[0].cents : null
}

/* -------------------------------------------------------------------------
 * Totaal
 * ---------------------------------------------------------------------- */

const TOTAL_STRONG = /\b(te betalen|totaalbedrag|eindtotaal|totaal incl|total incl|totaal te betalen|amount due|grand total)\b/
const TOTAL = /\b(totaal|total|tot\.)(?![a-z])/
const NOT_TOTAL = /subtota|totaal btw|btw totaal|totaal excl|total excl|excl\.? btw totaal|korting|aantal|items|artikelen|besparing|voordeel/
const PAYMENT = /\b(pin|pinnen|pinbetaling|contant|betaald|maestro|v ?pay|visa|mastercard|creditcard|debit|bankpas|ideal|card)\b/
const NOT_PAYMENT = /terug|wisselgeld|retour/

interface TotalCandidate {
  amount: Amount
  row: Row
  priority: number
}

function totalCandidate(rows: Row[]): TotalCandidate | null {
  let best: TotalCandidate | null = null
  rows.forEach((row, index) => {
    const priority = TOTAL_STRONG.test(row.lower) ? 3 : TOTAL.test(row.lower) && !NOT_TOTAL.test(row.lower) ? 2 : PAYMENT.test(row.lower) && !NOT_PAYMENT.test(row.lower) ? 1 : 0
    if (priority === 0) return
    let amounts = rowAmounts(row)
    let source = row
    // Trefwoord zonder bedrag: het bedrag staat soms op de volgende rij.
    if (amounts.length === 0 && rows[index + 1] && !/[a-z]{3,}/.test(rows[index + 1].lower)) {
      source = rows[index + 1]
      amounts = rowAmounts(source)
    }
    if (amounts.length === 0) return
    if (!best || priority > best.priority) best = { amount: amounts[amounts.length - 1], row: source, priority }
  })
  return best
}

/* -------------------------------------------------------------------------
 * Btw
 * ---------------------------------------------------------------------- */

const RATE_RE = /(?<![\d,.])(\d{1,2})(?:[,.]0{1,2})?\s?%/
const VAT_WORD = /\b(btw|b\.t\.w|vat|tva|mwst)\b/
const NOT_VAT = /korting|discount|actie|voordeel|bespaard|kassakorting/

type Role = 'net' | 'vat' | 'gross'

interface Header {
  /** Bedragkolommen in volgorde. */
  roles: Role[]
  /** Midden van de kolomkop per rol, als de kop losse cellen heeft. */
  centers: Partial<Record<Role, number>>
}

function headerRole(text: string): Role | 'rate' | null {
  const value = plain(text)
  if (/excl|netto|grondslag|basis|zonder|bedrag ex/.test(value)) return 'net'
  if (/incl|bruto|met btw/.test(value)) return 'gross'
  if (/^(totaal|total)$/.test(value.trim())) return 'gross'
  if (VAT_WORD.test(value) || /^bedrag btw$/.test(value)) return 'vat'
  if (/%|tarief|perc/.test(value)) return 'rate'
  return null
}

/** Kopregel van een btw-tabel: minstens twee van excl, btw, incl, zonder bedragen. */
function parseHeader(row: Row): Header | null {
  if (rowAmounts(row).length > 0) return null
  const words = row.lower.match(/excl\.?|netto|grondslag|basis|zonder btw|incl\.?|bruto|met btw|b\.t\.w|btw|vat|totaal|total|tarief|%/g) ?? []
  const roles = words.map(headerRole).filter((role): role is Role | 'rate' => role !== null)
  // Twee keer "btw": de eerste is de kop boven het tarief.
  const vatCount = roles.filter((role) => role === 'vat').length
  if (vatCount > 1) roles.splice(roles.indexOf('vat'), 1, 'rate')
  const amountRoles = roles.filter((role): role is Role => role !== 'rate')
  const distinct = new Set(amountRoles)
  if (distinct.size < 2 || !(distinct.has('vat') || roles.includes('rate'))) return null

  const centers: Partial<Record<Role, number>> = {}
  if (row.cells.length > 1) {
    const cellRoles = row.cells.map((cell) => headerRole(cell.text))
    const firstVat = cellRoles.indexOf('vat')
    if (cellRoles.filter((role) => role === 'vat').length > 1) cellRoles[firstVat] = 'rate'
    row.cells.forEach((cell, i) => {
      const role = cellRoles[i]
      if (role && role !== 'rate' && centers[role] === undefined) centers[role] = cell.center
    })
  }
  return { roles: [...amountRoles.filter((role, i) => amountRoles.indexOf(role) === i)], centers }
}

function rateOf(row: Row): Field<number> {
  const match = RATE_RE.exec(row.text)
  if (match) return field(Number(match[1]), 'found')
  if (/\bhoog\b/.test(row.lower)) return field(21, 'uncertain')
  if (/\blaag\b/.test(row.lower)) return field(9, 'uncertain')
  return missing()
}

/** Tarief uit btw / excl., als dat dicht bij een bekend tarief ligt. */
function deriveRate(net: number, vat: number): number | null {
  if (net <= 0 || vat < 0) return null
  for (const rate of KNOWN_RATES) {
    if (Math.abs(vatCents(net, rate) - vat) <= Math.max(2, Math.round(net / 200))) return rate
  }
  return null
}

/** Klopt de btw bij dit tarief? Ruimte voor afronden per artikel. */
export function vatFits(net: number, vat: number, rate: number): boolean {
  return Math.abs(vatCents(net, rate) - vat) <= Math.max(2, Math.round(Math.abs(vatCents(net, rate)) / 200))
}

interface RawVatLine {
  rate: Field<number>
  net: number | null
  vat: number | null
  gross: number | null
  /** Volgorde onzeker of gerepareerd. */
  doubtful: boolean
}

function byHeader(row: Row, amounts: Amount[], header: Header): RawVatLine {
  const values: Partial<Record<Role, number>> = {}
  let doubtful = amounts.some((amount) => amount.repaired)
  const centers = Object.entries(header.centers) as [Role, number][]
  if (amounts.length === header.roles.length) {
    header.roles.forEach((role, i) => (values[role] = amounts[i].cents))
  } else if (centers.length >= 2) {
    // Minder bedragen dan kolommen (OCR miste er een): op de dichtstbijzijnde kolom.
    for (const amount of amounts) {
      const [role] = centers.reduce((best, current) => (Math.abs(current[1] - amount.center) < Math.abs(best[1] - amount.center) ? current : best))
      if (values[role] === undefined) values[role] = amount.cents
      else doubtful = true
    }
  } else {
    header.roles.slice(0, amounts.length).forEach((role, i) => (values[role] = amounts[i].cents))
    doubtful = true
  }
  let rate = rateOf(row)
  // Onder de kop "BTW": een los getal vooraan is het tarief, ook zonder % (OCR mist dat teken vaak).
  if (rate.value === null && /^\d{1,2}$/.test(row.cells[0]?.text ?? '') && (KNOWN_RATES as readonly number[]).includes(Number(row.cells[0].text))) {
    rate = field(Number(row.cells[0].text), 'uncertain')
  }
  return { rate, net: values.net ?? null, vat: values.vat ?? null, gross: values.gross ?? null, doubtful }
}

function withoutHeader(row: Row, amounts: Amount[]): RawVatLine | null {
  const rate = rateOf(row)
  const c = amounts.map((amount) => amount.cents)
  const repaired = amounts.some((amount) => amount.repaired)
  if (c.length >= 3) {
    const [a, b, g] = c.slice(-3)
    if (a + b === g) return { rate, net: a, vat: b, gross: g, doubtful: repaired }
    if (a + g === b) return { rate, net: a, vat: g, gross: b, doubtful: repaired }
    if (b + g === a) return { rate, net: b, vat: g, gross: a, doubtful: repaired }
    return { rate, net: a, vat: b, gross: g, doubtful: true }
  }
  if (c.length === 2) {
    const [a, b] = c
    if (rate.value !== null) {
      if (vatFits(a, b, rate.value)) return { rate, net: a, vat: b, gross: null, doubtful: repaired }
      if (vatFits(b, a, rate.value)) return { rate, net: b, vat: a, gross: null, doubtful: repaired }
      if (vatFits(a - b, b, rate.value)) return { rate, net: null, vat: b, gross: a, doubtful: repaired }
      if (vatFits(b - a, a, rate.value)) return { rate, net: null, vat: a, gross: b, doubtful: repaired }
    }
    return VAT_WORD.test(row.lower) ? { rate, net: a, vat: b, gross: null, doubtful: true } : null
  }
  if (c.length === 1 && rate.value !== null && VAT_WORD.test(row.lower)) {
    // "BTW 21% 2,10" is het btw-bedrag; "21% over 10,00" is de grondslag.
    return /\bover\b/.test(row.lower) ? { rate, net: c[0], vat: null, gross: null, doubtful: repaired } : { rate, net: null, vat: c[0], gross: null, doubtful: repaired }
  }
  return null
}

function finishVatLine(raw: RawVatLine, rowConfidence: number | null): DraftVatLine {
  const low = rowConfidence !== null && rowConfidence < LOW_CONFIDENCE
  const read: FieldState = raw.doubtful || low ? 'uncertain' : 'found'
  let net: Field<number> = raw.net !== null ? field(raw.net, read) : missing()
  let vat: Field<number> = raw.vat !== null ? field(raw.vat, read) : missing()
  if (net.value === null && raw.gross !== null && vat.value !== null) net = field(raw.gross - vat.value, 'derived')
  if (vat.value === null && raw.gross !== null && net.value !== null) vat = field(raw.gross - net.value, 'derived')
  if (net.value !== null && vat.value !== null && raw.gross !== null && net.value + vat.value !== raw.gross) {
    if (net.state === 'found') net = field(net.value, 'uncertain')
    if (vat.state === 'found') vat = field(vat.value, 'uncertain')
  }

  let rate = raw.rate
  if (rate.value === null && net.value !== null && vat.value !== null) {
    const derived = deriveRate(net.value, vat.value)
    if (derived !== null) rate = field(derived, 'derived')
  } else if (rate.value !== null && rate.state === 'found' && low) {
    rate = field(rate.value, 'uncertain')
  }
  // Btw past niet bij het tarief: allebei nakijken.
  if (rate.value !== null && net.value !== null && vat.value !== null && !vatFits(net.value, vat.value, rate.value)) {
    if (vat.state === 'found') vat = field(vat.value, 'uncertain')
    if (rate.state === 'found') rate = field(rate.value, 'uncertain')
  }
  return { rate, net, vat }
}

function vatLines(rows: Row[]): DraftVatLine[] {
  const lines: DraftVatLine[] = []
  const seen = new Set<string>()
  let header: Header | null = null

  for (const row of rows) {
    const parsedHeader = parseHeader(row)
    if (parsedHeader) {
      header = parsedHeader
      continue
    }
    const amounts = rowAmounts(row)
    if (amounts.length === 0 || NOT_VAT.test(row.lower)) {
      header = null
      continue
    }
    if (TOTAL.test(row.lower) || TOTAL_STRONG.test(row.lower) || (PAYMENT.test(row.lower) && !VAT_WORD.test(row.lower))) {
      // Totaalregel onder de btw-tabel: einde van de tabel.
      header = null
      continue
    }
    const hasRate = RATE_RE.test(row.text) || (VAT_WORD.test(row.lower) && /\b(hoog|laag)\b/.test(row.lower))
    let raw: RawVatLine | null = null
    // Onder een kop: elke rij met bedragen en zonder echte woorden (OCR-ruis als "lê,ea" mag).
    if (header && (hasRate || !/[a-z]{4,}/.test(row.lower))) raw = byHeader(row, amounts, header)
    else if (hasRate) raw = withoutHeader(row, amounts)
    if (!raw) continue

    const line = finishVatLine(raw, row.confidence)
    const key = `${line.rate.value}|${line.net.value}|${line.vat.value}`
    if (seen.has(key)) continue
    seen.add(key)
    lines.push(line)
  }
  return lines
}

/* -------------------------------------------------------------------------
 * Datum, documentnummer, leverancier
 * ---------------------------------------------------------------------- */

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mrt: 3, maa: 3, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dec: 12,
}

function isoDate(year: number, month: number, day: number): string | null {
  const full = year < 100 ? 2000 + year : year
  if (month < 1 || month > 12 || day < 1 || day > 31 || full < 2000 || full > 2099) return null
  const date = new Date(Date.UTC(full, month - 1, day))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${full}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Alle datums in een tekst (dd-mm-jjjj, dd/mm/jj, jjjj-mm-dd, 23 dec 2026). */
export function datesIn(text: string): string[] {
  const found: string[] = []
  for (const m of text.matchAll(/(?<![\d])(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?![\d])/g)) {
    const date = isoDate(Number(m[3]), Number(m[2]), Number(m[1]))
    if (date) found.push(date)
  }
  for (const m of text.matchAll(/(?<![\d])(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?![\d])/g)) {
    const date = isoDate(Number(m[1]), Number(m[2]), Number(m[3]))
    if (date) found.push(date)
  }
  for (const m of plain(text).matchAll(/(?<![\d])(\d{1,2})\s?(jan|feb|mrt|maa|mar|apr|mei|may|jun|jul|aug|sep|okt|oct|nov|dec)[a-z]*\.?\s?(\d{4}|\d{2})(?![\d])/g)) {
    const date = isoDate(Number(m[3]), MONTHS[m[2]], Number(m[1]))
    if (date) found.push(date)
  }
  return found
}

const NOT_RECEIPT_DATE = /geldig|houdbaar|tht|vervalt|verval|exp|retour tot|ruilen tot|garantie/

function addYears(date: string, years: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return `${y + years}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function receiptDate(rows: Row[], today: string, notes: string[]): Field<string> {
  const candidates: { date: string; keyword: boolean; row: Row }[] = []
  for (const row of rows) {
    if (NOT_RECEIPT_DATE.test(row.lower)) continue
    for (const date of datesIn(row.text)) candidates.push({ date, keyword: /\b(datum|date|dat\.)\b/.test(row.lower), row })
  }
  if (candidates.length === 0) return missing()
  const chosen = candidates.find((c) => c.keyword) ?? candidates[0]
  const distinct = new Set(candidates.map((c) => c.date))
  let state: FieldState = distinct.size > 1 && !chosen.keyword ? 'uncertain' : 'found'
  if (chosen.row.confidence !== null && chosen.row.confidence < LOW_CONFIDENCE) state = 'uncertain'
  if (today && chosen.date > today) {
    state = 'uncertain'
    notes.push('De gelezen datum ligt na vandaag.')
  } else if (today && chosen.date < addYears(today, -5)) {
    state = 'uncertain'
    notes.push('De gelezen datum is ouder dan vijf jaar.')
  }
  return field(chosen.date, state)
}

const DOCUMENT_RE =
  /\b(?:bon\s?(?:nr|nummer|no)\.?|bonnummer|factuur\s?(?:nr|nummer|no)\.?|factuurnummer|ticket\s?(?:nr|nummer)?\.?|transactie(?:\s?(?:nr|nummer|id))?\.?|trans\.?\s?nr\.?|receipt\s?(?:no|nr)\.?|kassabon\s?(?:nr|nummer)\.?|volgnr\.?|volgnummer|nota\s?nr\.?|invoice\s?(?:no|nr|number)\.?)\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9\-/.]{1,40})/i

function documentNumber(rows: Row[]): Field<string> {
  for (const row of rows) {
    const match = DOCUMENT_RE.exec(row.text.replace(/\s{2,}/g, ' '))
    if (!match) continue
    const value = match[1].replace(/[.:]+$/, '')
    if (!/\d/.test(value) || datesIn(value).length > 0) continue
    const low = row.confidence !== null && row.confidence < LOW_CONFIDENCE
    return field(value.slice(0, 64), low ? 'uncertain' : 'found')
  }
  return missing()
}

const NOT_SUPPLIER =
  /\b\d{4}\s?[a-z]{2}\b|(straat|str\.|weg|laan|plein|kade|gracht|dijk|singel|markt|steeg|hof|boulevard)\s*\d|\btel\b|telefoon|\+31|\b0\d{1,3}[- ]?\d{6,8}\b|kvk|k\.v\.k|btw|vat|iban|www\.|https?:|@|\.nl\b|\.com\b|welkom|kassabon|\bbon\b|kopie|duplicaat|receipt|factuur|invoice|datum|openingstijden|filiaal/

function supplier(rows: Row[]): Field<string> {
  for (const row of rows.slice(0, 8)) {
    const letters = (row.text.match(/\p{L}/gu) ?? []).length
    const digits = (row.text.match(/\d/g) ?? []).length
    if (letters < 3 || digits > letters || NOT_SUPPLIER.test(row.lower) || rowAmounts(row).length > 0 || datesIn(row.text).length > 0) continue
    const value = row.text.replace(/\s{2,}/g, ' ').replace(/[\s:;,*#-]+$/, '').trim()
    if (value) return field(value.slice(0, 190), 'uncertain')
  }
  return missing()
}

/* -------------------------------------------------------------------------
 * Samen
 * ---------------------------------------------------------------------- */

const CREDIT_RE = /\b(credit|creditnota|creditbon|creditfactuur|retourbon|terugbetaling|refund)\b/

export function parseReceipt(lines: OcrLine[], options: { today: string }): ReceiptDraft {
  const rows = buildRows(lines)
  const notes: string[] = []

  const candidate = totalCandidate(rows)
  let total: Field<number> = missing()
  if (candidate) {
    const low = candidate.row.confidence !== null && candidate.row.confidence < LOW_CONFIDENCE
    total = field(candidate.amount.cents, candidate.priority >= 2 && !low && !candidate.amount.repaired ? 'found' : 'uncertain')
  }

  let vat = vatLines(rows)
  const complete = vat.length > 0 && vat.every((line) => line.net.value !== null && line.vat.value !== null)
  if (complete) {
    const sum = vat.reduce((acc, line) => acc + (line.net.value ?? 0) + (line.vat.value ?? 0), 0)
    if (total.value === null) {
      total = field(sum, 'derived')
    } else if (sum !== total.value) {
      notes.push('Het totaal is niet gelijk aan de som van de btw-regels. Kijk de bedragen na.')
      if (total.state === 'found') total = field(total.value, 'uncertain')
      vat = vat.map((line) => ({
        rate: line.rate,
        net: line.net.state === 'found' ? field(line.net.value as number, 'uncertain') : line.net,
        vat: line.vat.state === 'found' ? field(line.vat.value as number, 'uncertain') : line.vat,
      }))
    }
  }
  if (vat.length === 0 && total.value !== null) notes.push('Er zijn geen btw-regels gevonden. Vul het tarief en de bedragen zelf in.')

  const date = receiptDate(rows, options.today, notes)
  const credit = (total.value !== null && total.value < 0) || rows.some((row) => CREDIT_RE.test(row.lower))
  const readable = rows.length > 0 && (total.value !== null || vat.length > 0 || date.value !== null)

  return {
    supplier: supplier(rows),
    date,
    documentNumber: documentNumber(rows),
    total,
    vatLines: vat,
    credit,
    readable,
    notes,
    text: rows.map((row) => row.text),
  }
}
