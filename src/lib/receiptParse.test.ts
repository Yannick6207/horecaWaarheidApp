import { describe, expect, it } from 'vitest'
import type { OcrLine } from '../native/textRecognition'
import { buildRows, datesIn, parseAmount, parseReceipt } from './receiptParse'

const TODAY = '2026-12-29'

/** Een regel op hoogte y, vanaf x, breedte naar het aantal tekens. */
const at = (text: string, x: number, y: number, confidence: number | null = null): OcrLine => ({
  text,
  confidence,
  box: { x, y, width: Math.min(1 - x, text.length * 0.022), height: 0.03 },
})

/** Volledige regels onder elkaar (zoals ML Kit en Vision ze vaak geven). */
const stack = (texts: string[], confidence: number | null = 0.95): OcrLine[] => texts.map((text, i) => at(text, 0.05, 0.03 + i * 0.045, confidence))

/** Echte uitvoer van Windows.Media.Ocr op een voorbeeldbon: kolommen als losse regels, "9%" weggevallen, "10,00" verkeerd gelezen. */
const WINDOWS_SAMPLE: OcrLine[] = [
  at('GROOTHANDEL DE ZWAAN B.V.', 0.052, 0.038),
  at('Kade 12, 1011 AB Amsterdam', 0.054, 0.084),
  at('KvK 12345678', 0.054, 0.131),
  at('Bonnr:', 0.054, 0.177),
  at('2026-48213', 0.219, 0.177),
  at('Datum:', 0.053, 0.223),
  at('23-12-2026', 0.219, 0.223),
  at('14:32', 0.477, 0.223),
  at('Koffiebonen lkg', 0.054, 0.314),
  at('18,95', 0.548, 0.315),
  at('Melk 6x1L', 0.052, 0.361),
  at('7,14', 0.593, 0.362),
  at('Schoonmaakmiddel', 0.053, 0.406),
  at('12,10', 0.571, 0.408),
  at('TOTAAL', 0.053, 0.5),
  at('38,19', 0.571, 0.5),
  at('BTW', 0.054, 0.592),
  at('Excl.', 0.196, 0.592),
  at('BTW', 0.407, 0.592),
  at('Incl.', 0.571, 0.592),
  at('23,92', 0.196, 0.638),
  at('2,15', 0.407, 0.638),
  at('26,07', 0.571, 0.638),
  at('21', 0.054, 0.685),
  at('lê,ea', 0.196, 0.685),
  at('2,10', 0.407, 0.685),
  at('12,10', 0.571, 0.685),
  at('PIN', 0.054, 0.777),
  at('38,19', 0.571, 0.777),
]

describe('parseAmount', () => {
  it.each([
    ['12,50', 1250],
    ['€ 12,50', 1250],
    ['1.234,56', 123456],
    ['12.50', 1250],
    ['-2,50', -250],
    ['2,50-', -250],
    ['0,99', 99],
    ['1O,00', 1000],
  ])('%s -> %i', (text, cents) => {
    expect(parseAmount(text)).toBe(cents)
  })

  it.each(['9,00%', '21 %', '23-12-2026', '14:32', '1.234', '12,5', 'abc', '12,505'])('%s is geen bedrag', (text) => {
    expect(parseAmount(text)).toBeNull()
  })
})

describe('datesIn', () => {
  it('Nederlandse notaties', () => {
    expect(datesIn('Datum 23-12-2026 14:32')).toEqual(['2026-12-23'])
    expect(datesIn('23/12/26')).toEqual(['2026-12-23'])
    expect(datesIn('23.12.2026')).toEqual(['2026-12-23'])
    expect(datesIn('2026-12-23')).toEqual(['2026-12-23'])
    expect(datesIn('23 dec. 2026')).toEqual(['2026-12-23'])
    expect(datesIn('5 maart 2026')).toEqual(['2026-03-05'])
  })

  it('geen ongeldige datums of bonnummers', () => {
    expect(datesIn('31-02-2026')).toEqual([])
    expect(datesIn('Bonnr 2026-48213')).toEqual([])
    expect(datesIn('13-13-2026')).toEqual([])
  })
})

describe('buildRows', () => {
  it('voegt kolommen op dezelfde hoogte samen, van links naar rechts', () => {
    const rows = buildRows([at('38,19', 0.571, 0.5), at('TOTAAL', 0.053, 0.502), at('Bon', 0.05, 0.1)])
    expect(rows.map((row) => row.text)).toEqual(['Bon', 'TOTAAL  38,19'])
  })
})

describe('parseReceipt: Windows-voorbeeld met losse kolommen', () => {
  const draft = parseReceipt(WINDOWS_SAMPLE, { today: TODAY })

  it('leverancier (altijd onzeker), datum en bonnummer', () => {
    expect(draft.supplier).toEqual({ value: 'GROOTHANDEL DE ZWAAN B.V.', state: 'uncertain' })
    expect(draft.date).toEqual({ value: '2026-12-23', state: 'found' })
    expect(draft.documentNumber).toEqual({ value: '2026-48213', state: 'found' })
  })

  it('btw-tabel via de kolomkoppen: ontbrekend tarief afgeleid, verkeerd gelezen bedrag berekend', () => {
    expect(draft.vatLines).toHaveLength(2)
    const [low, high] = draft.vatLines
    expect(low.rate).toEqual({ value: 9, state: 'derived' })
    expect(low.net.value).toBe(2392)
    expect(low.vat.value).toBe(215)
    expect(high.rate).toEqual({ value: 21, state: 'uncertain' })
    expect(high.net).toEqual({ value: 1000, state: 'derived' })
    expect(high.vat.value).toBe(210)
  })

  it('totaal klopt niet met de btw-regels (38,19 tegen 38,17): onzeker met uitleg', () => {
    expect(draft.total).toEqual({ value: 3819, state: 'uncertain' })
    expect(draft.notes).toContain('Het totaal is niet gelijk aan de som van de btw-regels. Kijk de bedragen na.')
    expect(draft.vatLines[0].net.state).toBe('uncertain')
    expect(draft.credit).toBe(false)
    expect(draft.readable).toBe(true)
  })
})

describe('parseReceipt: volledige regels', () => {
  const lines = stack([
    'Sligro Food Group Nederland B.V.',
    'Amsterdam-West',
    'Tel 020-1234567',
    'Factuurnr: F2026-00981',
    'Datum: 28-12-2026',
    'Frituurolie 10L        24,95',
    'Servetten              12,40',
    'Totaal te betalen      37,35',
    'BTW 9%   22,89   2,06   24,95',
    'BTW 21%  10,25   2,15   12,40',
    'Pinnen                 37,35',
  ])

  it('alles consistent: gevonden', () => {
    const draft = parseReceipt(lines, { today: TODAY })
    expect(draft.supplier.value).toBe('Sligro Food Group Nederland B.V.')
    expect(draft.documentNumber).toEqual({ value: 'F2026-00981', state: 'found' })
    expect(draft.date).toEqual({ value: '2026-12-28', state: 'found' })
    expect(draft.total).toEqual({ value: 3735, state: 'found' })
    expect(draft.vatLines.map((line) => [line.rate.value, line.net.value, line.vat.value, line.net.state])).toEqual([
      [9, 2289, 206, 'found'],
      [21, 1025, 215, 'found'],
    ])
    expect(draft.notes).toEqual([])
  })

  it('lage zekerheid van de engine maakt waarden onzeker', () => {
    const draft = parseReceipt(stack(['Bakkerij Jansen', 'Totaal 7,50', 'BTW 9% 6,88 0,62 7,50', 'Datum 28-12-2026'], 0.3), { today: TODAY })
    expect(draft.total.state).toBe('uncertain')
    expect(draft.vatLines[0].net.state).toBe('uncertain')
    expect(draft.vatLines[0].rate.state).toBe('uncertain')
    expect(draft.date.state).toBe('uncertain')
  })
})

describe('parseReceipt: btw-varianten', () => {
  it('twee bedragen met tarief: excl. en btw', () => {
    const [line] = parseReceipt(stack(['Totaal 12,10', '21% 10,00 2,10']), { today: TODAY }).vatLines
    expect(line).toEqual({ rate: { value: 21, state: 'found' }, net: { value: 1000, state: 'found' }, vat: { value: 210, state: 'found' } })
  })

  it('incl. en btw: excl. wordt berekend', () => {
    const [line] = parseReceipt(stack(['Totaal 12,10', 'BTW 21% 12,10 2,10']), { today: TODAY }).vatLines
    expect(line.net).toEqual({ value: 1000, state: 'derived' })
    expect(line.vat.value).toBe(210)
  })

  it('alleen het btw-bedrag: excl. blijft leeg', () => {
    const draft = parseReceipt(stack(['Totaal 12,10', 'BTW 21% 2,10']), { today: TODAY })
    expect(draft.vatLines[0].vat).toEqual({ value: 210, state: 'found' })
    expect(draft.vatLines[0].net).toEqual({ value: null, state: 'missing' })
  })

  it('btw hoog/laag zonder percentage: tarief onzeker', () => {
    const draft = parseReceipt(stack(['Totaal 10,90', 'BTW laag 10,00 0,90 10,90']), { today: TODAY })
    expect(draft.vatLines[0].rate).toEqual({ value: 9, state: 'uncertain' })
  })

  it('korting met een percentage is geen btw-regel', () => {
    expect(parseReceipt(stack(['10% korting -1,00', 'Totaal 9,00']), { today: TODAY }).vatLines).toEqual([])
  })

  it('btw past niet bij het tarief: nakijken', () => {
    const [line] = parseReceipt(stack(['Totaal 13,00', 'BTW 21% 10,00 3,00 13,00']), { today: TODAY }).vatLines
    expect(line.vat.state).toBe('uncertain')
    expect(line.rate.state).toBe('uncertain')
  })

  it('geen btw-regels: leeg, met uitleg, en niets aangenomen', () => {
    const draft = parseReceipt(stack(['Marktkraam Piet', 'Totaal 15,00']), { today: TODAY })
    expect(draft.vatLines).toEqual([])
    expect(draft.total).toEqual({ value: 1500, state: 'found' })
    expect(draft.notes).toContain('Er zijn geen btw-regels gevonden. Vul het tarief en de bedragen zelf in.')
  })

  it('geen totaal maar wel complete btw-regels: totaal berekend', () => {
    const draft = parseReceipt(stack(['BTW 9% 10,00 0,90 10,90']), { today: TODAY })
    expect(draft.total).toEqual({ value: 1090, state: 'derived' })
  })
})

describe('parseReceipt: totaal', () => {
  it('subtotaal en totaal btw tellen niet als totaal', () => {
    const draft = parseReceipt(stack(['Subtotaal 20,00', 'Totaal btw 1,80', 'TOTAAL 21,80']), { today: TODAY })
    expect(draft.total.value).toBe(2180)
  })

  it('alleen een betaalregel: onzeker', () => {
    const draft = parseReceipt(stack(['Snackbar', 'PIN 8,40']), { today: TODAY })
    expect(draft.total).toEqual({ value: 840, state: 'uncertain' })
  })

  it('wisselgeld is geen totaal', () => {
    const draft = parseReceipt(stack(['Contant terug 1,60']), { today: TODAY })
    expect(draft.total.value).toBeNull()
  })

  it('bedrag op de regel onder "Totaal"', () => {
    const draft = parseReceipt(stack(['Totaal', '19,95']), { today: TODAY })
    expect(draft.total.value).toBe(1995)
  })
})

describe('parseReceipt: datum', () => {
  it('meerdere datums zonder "datum": onzeker', () => {
    const draft = parseReceipt(stack(['27-12-2026', 'Levering 20-12-2026', 'Totaal 1,00']), { today: TODAY })
    expect(draft.date).toEqual({ value: '2026-12-27', state: 'uncertain' })
  })

  it('houdbaarheids- en ruildatums tellen niet mee', () => {
    const draft = parseReceipt(stack(['Ruilen tot 27-01-2027', 'Totaal 1,00', '28-12-2026']), { today: TODAY })
    expect(draft.date).toEqual({ value: '2026-12-28', state: 'found' })
  })

  it('datum na vandaag of ouder dan vijf jaar: onzeker met uitleg', () => {
    const future = parseReceipt(stack(['Datum 02-01-2027', 'Totaal 1,00']), { today: TODAY })
    expect(future.date).toEqual({ value: '2027-01-02', state: 'uncertain' })
    expect(future.notes).toContain('De gelezen datum ligt na vandaag.')
    const old = parseReceipt(stack(['Datum 01-01-2020', 'Totaal 1,00']), { today: TODAY })
    expect(old.date.state).toBe('uncertain')
    expect(old.notes).toContain('De gelezen datum is ouder dan vijf jaar.')
  })

  it('geen datum: leeg, niet vandaag', () => {
    expect(parseReceipt(stack(['Totaal 1,00']), { today: TODAY }).date).toEqual({ value: null, state: 'missing' })
  })
})

describe('parseReceipt: leverancier en documentnummer', () => {
  it('slaat adres, telefoon, KvK en welkomstregels over', () => {
    const draft = parseReceipt(stack(['Welkom bij', 'Hoofdstraat 4', '1234 AB Utrecht', 'Tel. 030-1234567', 'Hanos Utrecht', 'Totaal 1,00']), { today: TODAY })
    expect(draft.supplier).toEqual({ value: 'Hanos Utrecht', state: 'uncertain' })
  })

  it('documentnummer: alleen met trefwoord en een cijfer', () => {
    expect(parseReceipt(stack(['Bon nr. 4471', 'Totaal 1,00']), { today: TODAY }).documentNumber.value).toBe('4471')
    expect(parseReceipt(stack(['Transactie: 88213', 'Totaal 1,00']), { today: TODAY }).documentNumber.value).toBe('88213')
    expect(parseReceipt(stack(['Kassa 3', 'Totaal 1,00']), { today: TODAY }).documentNumber.value).toBeNull()
  })
})

describe('parseReceipt: creditbon en onleesbaar', () => {
  it('negatief totaal of het woord credit: creditbon', () => {
    expect(parseReceipt(stack(['Retour', 'TOTAAL 12,50-']), { today: TODAY })).toMatchObject({ credit: true, total: { value: -1250 } })
    expect(parseReceipt(stack(['CREDITNOTA', 'Totaal 12,50']), { today: TODAY }).credit).toBe(true)
    expect(parseReceipt(stack(['Betaald met creditcard', 'Totaal 12,50']), { today: TODAY }).credit).toBe(false)
  })

  it('statiegeld retour op een gewone bon is geen creditbon', () => {
    expect(parseReceipt(stack(['Retour emballage -0,25', 'Totaal 9,75']), { today: TODAY }).credit).toBe(false)
  })

  it('niets bruikbaars: niet leesbaar, alles leeg', () => {
    const draft = parseReceipt(stack(['~~ ## ~~', 'xqzt']), { today: TODAY })
    expect(draft.readable).toBe(false)
    expect(draft.total.state).toBe('missing')
    expect(parseReceipt([], { today: TODAY })).toMatchObject({ readable: false, text: [] })
  })
})
