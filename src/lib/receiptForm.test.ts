import { describe, expect, it } from 'vitest'
import {
  addLine,
  CREDIT_MESSAGE,
  formFromDraft,
  lineErrorKey,
  linesNetCents,
  MAX_RECEIPT_LINES,
  parseRate,
  receiptFieldErrors,
  removeLine,
  setField,
  setLineField,
  validateReceipt,
  type ReceiptForm,
} from './receiptForm'
import type { ReceiptDraft } from './receiptParse'

const TODAY = '2026-12-29'

function draft(overrides: Partial<ReceiptDraft> = {}): ReceiptDraft {
  return {
    supplier: { value: 'Groothandel De Hoek', state: 'uncertain' },
    date: { value: '2026-12-23', state: 'found' },
    documentNumber: { value: 'B-1001', state: 'found' },
    total: { value: 3819, state: 'found' },
    vatLines: [
      { rate: { value: 9, state: 'found' }, net: { value: 2000, state: 'found' }, vat: { value: 180, state: 'found' } },
      { rate: { value: 21, state: 'derived' }, net: { value: 1355, state: 'derived' }, vat: { value: 284, state: 'uncertain' } },
    ],
    credit: false,
    readable: true,
    notes: [],
    text: [],
    ...overrides,
  }
}

function valid(): ReceiptForm {
  return setField(formFromDraft(draft()), 'category', 'inkoopkosten')
}

describe('formFromDraft', () => {
  it('neemt waarden en markeringen over; kostensoort en omschrijving blijven leeg', () => {
    const form = formFromDraft(draft())
    expect(form).toMatchObject({ category: '', date: '2026-12-23', supplier: 'Groothandel De Hoek', documentNumber: 'B-1001', description: '', total: '38,19' })
    expect(form.marks).toEqual({ date: 'found', supplier: 'uncertain', documentNumber: 'found', total: 'found' })
    expect(form.lines.map((l) => [l.rate, l.net, l.vat])).toEqual([
      ['9', '20,00', '1,80'],
      ['21', '13,55', '2,84'],
    ])
    expect(form.lines[1].marks).toEqual({ rate: 'derived', net: 'derived', vat: 'uncertain' })
    expect(new Set(form.lines.map((l) => l.key)).size).toBe(2)
  })

  it('vult de datum nooit met vandaag als hij niet gelezen is', () => {
    const form = formFromDraft(draft({ date: { value: null, state: 'missing' } }))
    expect(form.date).toBe('')
    expect(form.marks.date).toBe('missing')
  })

  it('zonder btw-regels: één lege regel met markering missing', () => {
    const form = formFromDraft(draft({ vatLines: [] }))
    expect(form.lines).toHaveLength(1)
    expect(form.lines[0]).toMatchObject({ rate: '', net: '', vat: '', marks: { rate: 'missing', net: 'missing', vat: 'missing' } })
  })

  it('null (zelf invullen): leeg formulier met één btw-regel, zonder markeringen', () => {
    const form = formFromDraft(null)
    expect(form).toMatchObject({ category: '', date: '', supplier: '', total: '' })
    expect(form.lines).toHaveLength(1)
    expect(form.marks).toEqual({ date: null, supplier: null, documentNumber: null, total: null })
    expect(form.lines[0].marks.net).toBeNull()
  })
})

describe('aanpassen', () => {
  it('een aangepast veld krijgt edited; zonder scan blijft het null', () => {
    const form = setField(formFromDraft(draft()), 'supplier', 'Sligro')
    expect(form.supplier).toBe('Sligro')
    expect(form.marks.supplier).toBe('edited')
    expect(form.marks.date).toBe('found')

    const line = form.lines[1]
    const edited = setLineField(form, line.key, 'vat', '2,85')
    expect(edited.lines[1]).toMatchObject({ vat: '2,85', marks: { rate: 'derived', net: 'derived', vat: 'edited' } })
    expect(edited.lines[0].marks.vat).toBe('found')

    expect(setField(formFromDraft(null), 'total', '10,00').marks.total).toBeNull()
  })

  it('kostensoort: alleen een bestaande soort', () => {
    expect(setField(formFromDraft(null), 'category', 'huurkosten').category).toBe('huurkosten')
    expect(setField(formFromDraft(null), 'category', 'iets').category).toBe('')
  })

  it('regels toevoegen (max. 10) en verwijderen (altijd minstens één)', () => {
    let form = formFromDraft(null)
    for (let i = 0; i < 15; i++) form = addLine(form)
    expect(form.lines).toHaveLength(MAX_RECEIPT_LINES)

    const one = formFromDraft(null)
    const removed = removeLine(one, one.lines[0].key)
    expect(removed.lines).toHaveLength(1)
    expect(removed.lines[0].key).not.toBe(one.lines[0].key)

    const two = formFromDraft(draft())
    expect(removeLine(two, two.lines[0].key).lines.map((l) => l.rate)).toEqual(['21'])
  })

  it('linesNetCents telt de ingevulde regels; null bij een onleesbaar bedrag', () => {
    expect(linesNetCents(formFromDraft(draft()))).toBe(3355)
    expect(linesNetCents(formFromDraft(null))).toBeNull()
    const form = formFromDraft(draft())
    expect(linesNetCents(setLineField(form, form.lines[0].key, 'net', 'abc'))).toBeNull()
  })

  it('parseRate: hele procenten 0 tot 100, met of zonder %', () => {
    expect(parseRate('21')).toBe(21)
    expect(parseRate(' 9 %')).toBe(9)
    expect(parseRate('0')).toBe(0)
    expect(parseRate('100%')).toBe(100)
    expect(parseRate('101')).toBeNull()
    expect(parseRate('5,5')).toBeNull()
    expect(parseRate('-9')).toBeNull()
    expect(parseRate('')).toBeNull()
  })
})

describe('validateReceipt', () => {
  it('geeft een ReceiptInput zonder hash met getrimde tekst en de regels', () => {
    const form = { ...valid(), supplier: '  Groothandel  ', description: ' Groente ' }
    const result = validateReceipt(form, TODAY)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.input).toEqual({
      category: 'inkoopkosten',
      cost_date: '2026-12-23',
      net_cents: 3355,
      vat_cents: 464,
      supplier: 'Groothandel',
      document_number: 'B-1001',
      description: 'Groente',
      vat_lines: [
        { rate: 9, net_cents: 2000, vat_cents: 180 },
        { rate: 21, net_cents: 1355, vat_cents: 284 },
      ],
    })
    expect(result.input).not.toHaveProperty('receipt_hash')
    expect(result.warnings).toEqual([])
  })

  it('kostensoort en datum zijn verplicht', () => {
    const result = validateReceipt({ ...formFromDraft(draft()), date: '' }, TODAY)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors.category).toBe('Kies een kostensoort.')
    expect(result.errors.date).toBe('Vul de datum van de bon in.')
  })

  it('datum tussen vandaag min 5 jaar en vandaag', () => {
    const errors = (date: string) => {
      const result = validateReceipt({ ...valid(), date }, TODAY)
      return result.ok ? null : result.errors.date
    }
    expect(errors('2026-12-30')).toBe('De datum mag niet later zijn dan vandaag.')
    expect(errors(TODAY)).toBeNull()
    expect(errors('2021-12-29')).toBeNull()
    expect(errors('2021-12-28')).toBe('De datum mag niet meer dan vijf jaar geleden zijn.')
    expect(errors('2026-02-30')).toBe('Vul een geldige datum in.')
  })

  it('minstens één btw-regel; lege regels tellen niet mee', () => {
    const base = valid()
    const empty: ReceiptForm = { ...base, lines: [{ ...base.lines[0], rate: '', net: '', vat: '' }] }
    const result = validateReceipt(empty, TODAY)
    expect(result.ok ? null : result.errors.lines).toBe('Vul minstens één btw-regel in.')

    const withBlank = addLine(base)
    expect(validateReceipt(withBlank, TODAY).ok).toBe(true)
  })

  it('fouten per veld van een regel: tarief, excl. en btw', () => {
    const base = valid()
    const [first, second] = base.lines
    let form = setLineField(base, first.key, 'rate', '150')
    form = setLineField(form, first.key, 'net', '1.234')
    form = setLineField(form, second.key, 'vat', '')
    form = setLineField(form, second.key, 'rate', '')
    const result = validateReceipt(form, TODAY)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[lineErrorKey(first.key, 'rate')]).toBe('Vul een tarief van 0 tot 100 in, zonder decimalen.')
    expect(result.errors[lineErrorKey(first.key, 'net')]).toMatch(/Bedoel je 1234 of 1,234/)
    expect(result.errors[lineErrorKey(second.key, 'vat')]).toBe('Vul de btw in (0 mag).')
    expect(result.errors[lineErrorKey(second.key, 'rate')]).toBe('Vul het tarief in.')
    // Onvolledige regels: geen somcontrole op het totaal.
    expect(result.errors.total).toBeUndefined()
  })

  it('excl. ≤ 0 geeft de melding over creditbonnen; btw samen niet negatief', () => {
    const base = valid()
    const credit: ReceiptForm = { ...base, total: '-10,90', lines: [{ ...base.lines[0], rate: '9', net: '-10,00', vat: '-0,90' }] }
    const result = validateReceipt(credit, TODAY)
    expect(result.ok ? null : result.errors.lines).toBe(CREDIT_MESSAGE)

    const negativeVat: ReceiptForm = { ...base, total: '9,50', lines: [{ ...base.lines[0], rate: '0', net: '10,00', vat: '-0,50' }] }
    const second = validateReceipt(negativeVat, TODAY)
    expect(second.ok ? null : second.errors.lines).toBe('De btw mag samen niet negatief zijn.')
  })

  it('een negatieve regel mag als het totaal positief is (statiegeld retour)', () => {
    const base = valid()
    const form: ReceiptForm = {
      ...base,
      total: '20,30',
      lines: [
        { ...base.lines[0], rate: '9', net: '20,00', vat: '1,80' },
        { ...base.lines[1], rate: '0', net: '-1,50', vat: '0,00' },
      ],
    }
    const result = validateReceipt(form, TODAY)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.input).toMatchObject({ net_cents: 1850, vat_cents: 180 })
  })

  it('totaal is verplicht en moet gelijk zijn aan excl. + btw', () => {
    const missing = validateReceipt({ ...valid(), total: '' }, TODAY)
    expect(missing.ok ? null : missing.errors.total).toBe('Vul het totaal incl. btw van de bon in.')

    const wrong = validateReceipt({ ...valid(), total: '38,20' }, TODAY)
    expect(wrong.ok ? null : wrong.errors.total).toBe('Het totaal is niet gelijk aan excl. btw plus btw. Kijk de bedragen na.')

    const unreadable = validateReceipt({ ...valid(), total: '38,1x' }, TODAY)
    expect(unreadable.ok ? null : unreadable.errors.total).toBe('Vul een bedrag in zoals 12,50 of 1.234,56.')
  })

  it('lengtes 190, 64 en 500 tekens (na trimmen)', () => {
    const ok = validateReceipt({ ...valid(), supplier: ` ${'a'.repeat(190)} `, documentNumber: 'b'.repeat(64), description: 'c'.repeat(500) }, TODAY)
    expect(ok.ok).toBe(true)
    const result = validateReceipt({ ...valid(), supplier: 'a'.repeat(191), documentNumber: 'b'.repeat(65), description: 'c'.repeat(501) }, TODAY)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors.supplier).toBe('Leverancier mag maximaal 190 tekens zijn.')
    expect(result.errors.documentNumber).toBe('Documentnummer mag maximaal 64 tekens zijn.')
    expect(result.errors.description).toBe('Omschrijving mag maximaal 500 tekens zijn.')
  })

  it('waarschuwt (zonder te blokkeren) als de btw niet bij het tarief past', () => {
    const base = valid()
    const form = setLineField(setField(base, 'total', '38,99'), base.lines[1].key, 'vat', '3,64')
    const result = validateReceipt(form, TODAY)
    expect(result.ok).toBe(true)
    expect(result.warnings).toEqual(['De btw bij 21% past niet bij het bedrag excl. btw. Kijk de bedragen na.'])

    // 1 cent afronding is geen waarschuwing.
    const rounded = setLineField(setField(base, 'total', '38,20'), base.lines[1].key, 'vat', '2,85')
    expect(validateReceipt(rounded, TODAY).warnings).toEqual([])
  })

  it('waarschuwingen komen ook mee als er fouten zijn', () => {
    const base = formFromDraft(draft())
    const form = setLineField(setField(base, 'total', '38,99'), base.lines[1].key, 'vat', '3,64')
    const result = validateReceipt(form, TODAY)
    expect(result.ok).toBe(false)
    expect(result.warnings).toHaveLength(1)
  })
})

describe('receiptFieldErrors', () => {
  it('zet servervelden bij het formulierveld; bedragen en regels samen bij lines', () => {
    expect(receiptFieldErrors({ cost_date: 'Te oud.', net_cents: 'Netto.', vat_lines: 'Regels.', gross_cents: 'Bruto.', document_number: 'Lang.', supplier: 'Lang.' })).toEqual({
      date: 'Te oud.',
      lines: 'Netto. Regels.',
      total: 'Bruto.',
      documentNumber: 'Lang.',
      supplier: 'Lang.',
    })
    expect(receiptFieldErrors(undefined)).toEqual({})
  })
})
