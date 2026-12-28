import { describe, expect, it } from 'vitest'
import { costTitle, fiveYearsBefore, isoWeekKey, mondayOfWeek, weekLabel } from './costs'

describe('isoWeekKey', () => {
  it('rekent de ISO-week zoals de server (o-\\WW)', () => {
    expect(isoWeekKey('2026-12-28')).toBe('2026-W53')
    expect(isoWeekKey('2027-01-02')).toBe('2026-W53')
    expect(isoWeekKey('2027-01-03')).toBe('2026-W53')
    expect(isoWeekKey('2027-01-04')).toBe('2027-W01')
    expect(isoWeekKey('2025-12-29')).toBe('2026-W01')
    expect(isoWeekKey('2026-03-15')).toBe('2026-W11')
  })

  it('geeft leeg bij een ongeldige datum', () => {
    expect(isoWeekKey('2026-02-30')).toBe('')
    expect(isoWeekKey('28-12-2026')).toBe('')
  })
})

describe('mondayOfWeek', () => {
  it('geeft de maandag van de week', () => {
    expect(mondayOfWeek('2026-W53')).toBe('2026-12-28')
    expect(mondayOfWeek('2026-W01')).toBe('2025-12-29')
    expect(isoWeekKey(mondayOfWeek('2026-W11'))).toBe('2026-W11')
  })
})

describe('labels', () => {
  it('weekLabel en costTitle', () => {
    expect(weekLabel('2026-W05')).toBe('week 5 (2026)')
    expect(costTitle({ supplier: ' ', description: 'Schoonmaak' })).toBe('Schoonmaak')
    expect(costTitle({ supplier: '', description: '' })).toBe('Zonder omschrijving')
  })

  it('fiveYearsBefore', () => {
    expect(fiveYearsBefore('2026-12-28')).toBe('2021-12-28')
    expect(fiveYearsBefore('2028-02-29')).toBe('2023-02-28')
  })
})
