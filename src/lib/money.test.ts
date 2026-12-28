import { describe, expect, it } from 'vitest'
import { centsToInput, parseEuroCents, vatCents } from './money'

const cents = (input: string) => {
  const parsed = parseEuroCents(input)
  return parsed.ok ? parsed.cents : null
}

describe('parseEuroCents', () => {
  it.each([
    ['12,50', 1250],
    ['12,5', 1250],
    ['12', 1200],
    ['0,01', 1],
    ['1.234,56', 123456],
    ['1.234.567,89', 123456789],
    ['1.234.567', 123456700],
    ['12.50', 1250],
    ['12.5', 1250],
    ['€ 12,50', 1250],
    ['12,50 €', 1250],
    ['  7,05  ', 705],
    ['\u00a0€\u00a019,99', 1999],
    ['-3,25', -325],
    ['007,10', 710],
  ])('%s -> %i centen', (input, expected) => {
    expect(cents(input)).toBe(expected)
  })

  it('rekent zonder float-fouten', () => {
    // Met floats: 1.005 * 100 = 100.49999…, 0.29 * 100 = 28.999…, 4.35 * 100 = 434.999…
    expect(cents('1,005')).toBeNull()
    expect(cents('0,29')).toBe(29)
    expect(cents('4,35')).toBe(435)
    expect(cents('1.150,10')).toBe(115010)
    expect(cents('999.999.999.999,99')).toBe(99999999999999)
  })

  it.each([
    '',
    '   ',
    '12,345',
    '1,234.56',
    '1.23.45',
    '12,',
    ',50',
    '1 234,56',
    'twaalf',
    '12,50,10',
    '12.5.0',
    '1.2345,00',
    '12a',
    '--5',
    '1e3',
    '0x10',
  ])('weigert %j', (input) => {
    expect(parseEuroCents(input).ok).toBe(false)
  })

  it('weigert 1.234 zonder komma, want dat kan 1234 of 1,234 zijn', () => {
    const parsed = parseEuroCents('1.234')
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.error).toContain('1234 of 1,234')
    expect(cents('1.234,00')).toBe(123400)
  })

  it('weigert te grote bedragen', () => {
    expect(parseEuroCents('1234567890123,00')).toEqual({ ok: false, error: 'Dit bedrag is te groot.' })
  })
})

describe('centsToInput', () => {
  it('geeft invoertekst zonder duizendtallen', () => {
    expect(centsToInput(123456)).toBe('1234,56')
    expect(centsToInput(5)).toBe('0,05')
    expect(centsToInput(0)).toBe('0,00')
    expect(centsToInput(-50)).toBe('-0,50')
  })

  it('heen en terug geeft hetzelfde bedrag', () => {
    for (const value of [1, 99, 100, 1250, 123456, 99999999]) expect(cents(centsToInput(value))).toBe(value)
  })
})

describe('vatCents', () => {
  it('rekent 0%, 9% en 21% in hele centen, half naar boven', () => {
    expect(vatCents(10000, 21)).toBe(2100)
    expect(vatCents(10000, 9)).toBe(900)
    expect(vatCents(10000, 0)).toBe(0)
    expect(vatCents(1050, 9)).toBe(95) // 94,5 -> 95
    expect(vatCents(1, 21)).toBe(0) // 0,21 -> 0
    expect(vatCents(3, 21)).toBe(1) // 0,63 -> 1
    expect(vatCents(123456, 21)).toBe(25926) // 25925,76
  })
})
