import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReportRow } from '../api/reports'
import { chartTicks } from '../lib/chartTicks'
import { ReportChart } from './ReportChart'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const row = (key: string, omzet: number, nettowinst: number): ReportRow => ({
  key,
  label: key,
  short_label: key,
  has_data: true,
  omzet,
  kosten: omzet - nettowinst,
  nettowinst,
  winstmarge: null,
  personeelskosten: null,
  inkoopkosten: null,
  status: 'Gezond',
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('chartTicks', () => {
  it('ronde stappen vanaf 0', () => {
    expect(chartTicks([7000, 1400, 6000, 800])).toEqual([0, 2000, 4000, 6000, 8000])
  })

  it('met verlies is 0 een van de lijnen', () => {
    const ticks = chartTicks([7000, -700, 5000])
    expect(ticks).toContain(0)
    expect(ticks[0]).toBeLessThanOrEqual(-700)
    expect(ticks).toEqual([-2000, 0, 2000, 4000, 6000, 8000])
  })

  it('alles nul geeft toch een as', () => {
    expect(chartTicks([0, 0])).toEqual([0, 250])
  })
})

describe('ReportChart', () => {
  it('tekent op de gemeten breedte', async () => {
    let callback!: ResizeObserverCallback
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          callback = cb
        }
        observe() {}
        disconnect() {}
      },
    )
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () => root.render(<ReportChart rows={[row('b', 7000, 1400), row('a', 6000, 800)]} />))
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 640 220')

    await act(async () => callback([{ contentRect: { width: 340 } } as ResizeObserverEntry], {} as ResizeObserver))
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 340 220')
    act(() => root.unmount())
  })
})
