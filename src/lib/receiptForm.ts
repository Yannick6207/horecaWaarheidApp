/**
 * Het controleformulier van een bon: van de uitgelezen gegevens
 * (receiptParse) naar tekstvelden, en na controle naar ReceiptInput voor
 * POST /costs/receipts.
 *
 * Elk veld houdt een markering: wat de parser ervan vond (found, uncertain,
 * derived, missing), of edited zodra de gebruiker het aanpast. Zonder scan
 * (zelf invullen) is de markering null: dan is er niets om na te kijken.
 *
 * Er wordt niets verzonnen: de kostensoort blijft leeg en de datum wordt
 * alleen ingevuld als hij gelezen is, nooit met vandaag.
 */
import { isCostCategory, type CostCategory, type CostVatLine, type ReceiptInput } from '../api/costs'
import { fiveYearsBefore, isoWeekKey } from './costs'
import { centsToInput, parseEuroCents } from './money'
import { vatFits, type FieldState, type ReceiptDraft } from './receiptParse'

export type FieldMark = FieldState | 'edited' | null

export interface ReceiptFormLine {
  /** Vaste sleutel voor React, ook na verwijderen van een regel. */
  key: number
  rate: string
  net: string
  vat: string
  marks: { rate: FieldMark; net: FieldMark; vat: FieldMark }
}

export interface ReceiptForm {
  category: CostCategory | ''
  /** YYYY-MM-DD of leeg. */
  date: string
  supplier: string
  documentNumber: string
  description: string
  /** Totaal incl. btw, zoals op de bon. */
  total: string
  lines: ReceiptFormLine[]
  marks: { date: FieldMark; supplier: FieldMark; documentNumber: FieldMark; total: FieldMark }
}

export type ReceiptTextField = 'date' | 'supplier' | 'documentNumber' | 'total'
export type ReceiptLineField = 'rate' | 'net' | 'vat'

/** Zoveel btw-regels neemt de server aan. */
export const MAX_RECEIPT_LINES = 10

export const RECEIPT_LIMITS = { supplier: 190, documentNumber: 64, description: 500 } as const

export const CREDIT_MESSAGE = 'Een creditbon of retour kun je nog niet als kostenpost opslaan. Het totaal excl. btw moet hoger zijn dan 0.'

let nextKey = 1
const lineKey = (): number => nextKey++

export function emptyLine(mark: FieldMark = null): ReceiptFormLine {
  return { key: lineKey(), rate: '', net: '', vat: '', marks: { rate: mark, net: mark, vat: mark } }
}

const text = (value: string | null): string => value ?? ''
const amount = (value: number | null): string => (value === null ? '' : centsToInput(value))

/** Formulier uit de uitgelezen bon; null = zelf invullen (één lege btw-regel, geen markeringen). */
export function formFromDraft(draft: ReceiptDraft | null): ReceiptForm {
  if (!draft) {
    return {
      category: '',
      date: '',
      supplier: '',
      documentNumber: '',
      description: '',
      total: '',
      lines: [emptyLine()],
      marks: { date: null, supplier: null, documentNumber: null, total: null },
    }
  }
  const lines = draft.vatLines.map((line) => ({
    key: lineKey(),
    rate: line.rate.value === null ? '' : String(line.rate.value),
    net: amount(line.net.value),
    vat: amount(line.vat.value),
    marks: { rate: line.rate.state, net: line.net.state, vat: line.vat.state },
  }))
  return {
    category: '',
    date: draft.date.value !== null && draft.date.state !== 'missing' ? draft.date.value : '',
    supplier: text(draft.supplier.value),
    documentNumber: text(draft.documentNumber.value),
    description: '',
    total: amount(draft.total.value),
    lines: lines.length ? lines : [emptyLine('missing')],
    marks: { date: draft.date.state, supplier: draft.supplier.state, documentNumber: draft.documentNumber.state, total: draft.total.state },
  }
}

/** Een veld aanpassen: de markering wordt edited (zonder scan blijft hij null). */
export function setField(form: ReceiptForm, field: ReceiptTextField | 'category' | 'description', value: string): ReceiptForm {
  if (field === 'category') return { ...form, category: isCostCategory(value) ? value : '' }
  if (field === 'description') return { ...form, description: value }
  return { ...form, [field]: value, marks: { ...form.marks, [field]: form.marks[field] === null ? null : 'edited' } }
}

export function setLineField(form: ReceiptForm, key: number, field: ReceiptLineField, value: string): ReceiptForm {
  return {
    ...form,
    lines: form.lines.map((line) =>
      line.key === key ? { ...line, [field]: value, marks: { ...line.marks, [field]: line.marks[field] === null ? null : 'edited' } } : line,
    ),
  }
}

export function addLine(form: ReceiptForm): ReceiptForm {
  if (form.lines.length >= MAX_RECEIPT_LINES) return form
  return { ...form, lines: [...form.lines, emptyLine()] }
}

export function removeLine(form: ReceiptForm, key: number): ReceiptForm {
  const lines = form.lines.filter((line) => line.key !== key)
  return { ...form, lines: lines.length ? lines : [emptyLine()] }
}

/** Tarief in hele procenten (0 tot 100), met of zonder %. */
export function parseRate(input: string): number | null {
  const match = /^(\d{1,3})\s?%?$/.exec(input.trim())
  if (!match) return null
  const rate = Number(match[1])
  return rate <= 100 ? rate : null
}

const isBlank = (line: ReceiptFormLine): boolean => !line.rate.trim() && !line.net.trim() && !line.vat.trim()

/** Som excl. btw van de ingevulde regels, voor "Telt mee"; null als een bedrag niet te lezen is. */
export function linesNetCents(form: ReceiptForm): number | null {
  let sum = 0
  let any = false
  for (const line of form.lines) {
    if (!line.net.trim()) continue
    const parsed = parseEuroCents(line.net)
    if (!parsed.ok) return null
    sum += parsed.cents
    any = true
  }
  return any ? sum : null
}

const length = (value: string): number => [...value.trim()].length

export type ReceiptValidation =
  | { ok: true; input: Omit<ReceiptInput, 'receipt_hash'>; warnings: string[] }
  | { ok: false; errors: Record<string, string>; warnings: string[] }

/** Foutsleutel van een veld in een btw-regel: "line.3.net". */
export const lineErrorKey = (key: number, field: ReceiptLineField): string => `line.${key}.${field}`

/**
 * Controleert het formulier. Fouten staan onder de veldnamen van het
 * formulier (category, date, total, lines, line.{key}.{rate|net|vat},
 * supplier, documentNumber, description). Waarschuwingen blokkeren niet.
 */
export function validateReceipt(form: ReceiptForm, today: string): ReceiptValidation {
  const errors: Record<string, string> = {}
  const warnings: string[] = []

  if (!isCostCategory(form.category)) errors.category = 'Kies een kostensoort.'

  const minDate = fiveYearsBefore(today)
  if (!form.date) errors.date = 'Vul de datum van de bon in.'
  else if (!isoWeekKey(form.date)) errors.date = 'Vul een geldige datum in.'
  else if (today && form.date > today) errors.date = 'De datum mag niet later zijn dan vandaag.'
  else if (minDate && form.date < minDate) errors.date = 'De datum mag niet meer dan vijf jaar geleden zijn.'

  const filled = form.lines.filter((line) => !isBlank(line))
  const lines: CostVatLine[] = []
  if (filled.length === 0) errors.lines = 'Vul minstens één btw-regel in.'
  else if (filled.length > MAX_RECEIPT_LINES) errors.lines = `Maximaal ${MAX_RECEIPT_LINES} btw-regels.`

  for (const line of filled) {
    const rate = parseRate(line.rate)
    if (!line.rate.trim()) errors[lineErrorKey(line.key, 'rate')] = 'Vul het tarief in.'
    else if (rate === null) errors[lineErrorKey(line.key, 'rate')] = 'Vul een tarief van 0 tot 100 in, zonder decimalen.'

    const net = parseEuroCents(line.net)
    if (!net.ok) errors[lineErrorKey(line.key, 'net')] = line.net.trim() ? net.error : 'Vul het bedrag excl. btw in.'

    const vat = parseEuroCents(line.vat)
    if (!vat.ok) errors[lineErrorKey(line.key, 'vat')] = line.vat.trim() ? vat.error : 'Vul de btw in (0 mag).'

    if (rate !== null && net.ok && vat.ok) {
      lines.push({ rate, net_cents: net.cents, vat_cents: vat.cents })
      if (!vatFits(net.cents, vat.cents, rate)) warnings.push(`De btw bij ${rate}% past niet bij het bedrag excl. btw. Kijk de bedragen na.`)
    }
  }

  const complete = filled.length > 0 && lines.length === filled.length
  const netCents = lines.reduce((sum, line) => sum + line.net_cents, 0)
  const vatCents = lines.reduce((sum, line) => sum + line.vat_cents, 0)
  if (complete && !errors.lines) {
    if (netCents <= 0) errors.lines = CREDIT_MESSAGE
    else if (vatCents < 0) errors.lines = 'De btw mag samen niet negatief zijn.'
  }

  const total = parseEuroCents(form.total)
  if (!total.ok) errors.total = form.total.trim() ? total.error : 'Vul het totaal incl. btw van de bon in.'
  else if (complete && !errors.lines && total.cents !== netCents + vatCents) {
    errors.total = 'Het totaal is niet gelijk aan excl. btw plus btw. Kijk de bedragen na.'
  }

  if (length(form.supplier) > RECEIPT_LIMITS.supplier) errors.supplier = `Leverancier mag maximaal ${RECEIPT_LIMITS.supplier} tekens zijn.`
  if (length(form.documentNumber) > RECEIPT_LIMITS.documentNumber) errors.documentNumber = `Documentnummer mag maximaal ${RECEIPT_LIMITS.documentNumber} tekens zijn.`
  if (length(form.description) > RECEIPT_LIMITS.description) errors.description = `Omschrijving mag maximaal ${RECEIPT_LIMITS.description} tekens zijn.`

  if (Object.keys(errors).length > 0) return { ok: false, errors, warnings }
  return {
    ok: true,
    warnings,
    input: {
      category: form.category as CostCategory,
      cost_date: form.date,
      net_cents: netCents,
      vat_cents: vatCents,
      supplier: form.supplier.trim(),
      document_number: form.documentNumber.trim(),
      description: form.description.trim(),
      vat_lines: lines,
    },
  }
}

/** Velden van de API (error.fields) bij het juiste formulierveld. */
const SERVER_FIELD: Record<string, string> = {
  cost_date: 'date',
  net_cents: 'lines',
  vat_cents: 'lines',
  vat_lines: 'lines',
  gross_cents: 'total',
  document_number: 'documentNumber',
}

export function receiptFieldErrors(fields: Record<string, string> | undefined): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, message] of Object.entries(fields ?? {})) {
    const target = SERVER_FIELD[key] ?? key
    result[target] = result[target] ? `${result[target]} ${message}` : message
  }
  return result
}
