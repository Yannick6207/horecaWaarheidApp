import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { reportsApi, type ReportRow, type ReportsOverview } from '../api/reports'
import { ReportsPage } from './ReportsPage'

vi.mock('../api/reports', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/reports')>()),
  reportsApi: { overview: vi.fn() },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(reportsApi)

const periods: ReportsOverview['periods'] = [
  { key: 'week', label: 'Week', anchors: [{ key: '2026-W50', label: 'Week 50 2026' }, { key: '2026-W51', label: 'Week 51 2026' }] },
  { key: 'month', label: 'Maand', anchors: [{ key: '2026-11', label: 'November 2026' }, { key: '2026-12', label: 'December 2026' }] },
  { key: 'quarter', label: 'Kwartaal', anchors: [{ key: '2026-Q4', label: 'Kwartaal 4 2026' }] },
  { key: 'year', label: 'Jaar', anchors: [{ key: '2026', label: '2026' }] },
]

const row = (key: string, label: string, omzet: number, nettowinst: number, winstmarge: number | null, status: string, hasData = true): ReportRow => ({
  key,
  label,
  short_label: label.slice(0, 3),
  has_data: hasData,
  omzet,
  kosten: omzet - nettowinst,
  nettowinst,
  winstmarge,
  personeelskosten: null,
  inkoopkosten: null,
  status,
})

const month: ReportsOverview = {
  period: 'month',
  anchor: '2026-12',
  periods,
  context: { report: 'Maandrapport', table: 'Maandoverzicht', chart: 'maanden', compare: 'vorige maand' },
  has_data: true,
  currency: 'EUR',
  comparison: { label: 'november 2026', has_previous_data: true },
  kpis: [
    { key: 'revenue', label: 'Totale omzet', value: 7000, format: 'money', trend: { value: 16.7, label: '+16,7%', tone: 'positive' } },
    { key: 'profit', label: 'Nettowinst', value: 1400, format: 'money', trend: { value: 75, label: '+75,0%', tone: 'positive' } },
    { key: 'margin', label: 'Winstmarge', value: 20, format: 'percent', trend: { value: 6.7, label: '+6,7%', tone: 'positive' } },
    { key: 'growth', label: 'Groei t.o.v. november 2026', value: 16.7, format: 'signed_percent', trend: { value: 16.7, label: '+16,7%', tone: 'positive' } },
  ],
  rows: [
    row('2026-12', 'december 2026', 7000, 1400, 20, 'Sterk'),
    row('2026-11', 'november 2026', 6000, 800, 13.3, 'Gezond'),
    row('2026-10', 'oktober 2026', 5000, 700, 14, 'Gezond'),
    row('2026-09', 'september 2026', 0, 0, null, 'Risico', false),
  ],
  insights: [
    { key: 'trend', tone: 'green', label: 'positief signaal', title: 'Omzet stijgt met +16,7%', text: 'Laatste periode: € 7.000.', details: 'Vergeleken met de vorige periode.', confidence: 92 },
    { key: 'cost', tone: 'orange', label: 'risico', title: 'Kosten lopen op', text: 'Kostenmutatie t.o.v. vorige periode: +7,7%.', details: 'Kosten stijgen.', confidence: 78 },
  ],
  generated_at: '2026-12-22T12:49:46+01:00',
  generated_at_label: '22 december 2026 12:49',
}

const emptyMonth: ReportsOverview = {
  ...month,
  has_data: false,
  comparison: { label: 'eerdere periode met invoer', has_previous_data: false },
  rows: [row('2026-12', 'december 2026', 0, 0, null, 'Geen data', false)],
}

let container: HTMLDivElement
let root: Root

/** Doel van de knop Exporteren: toont de meegegeven router-state. */
function ExportTarget() {
  return <p data-testid="export-state">{JSON.stringify(useLocation().state ?? null)}</p>
}

const norm = (value: string | null | undefined) => (value ?? '').replace(/\s/g, ' ')
const text = () => norm(container.textContent)

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function mount() {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/rapporten']}>
        <Routes>
          <Route path="/rapporten" element={<ReportsPage />} />
          <Route path="/invoer" element={<p>Invoerscherm</p>} />
          <Route path="/rapporten/export" element={<ExportTarget />} />
        </Routes>
      </MemoryRouter>,
    )
  })
  await flush()
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label || b.textContent?.includes(label))
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
}

beforeEach(() => {
  api.overview.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('ReportsPage', () => {
  it('Exporteren geeft de gekozen periode van het rapport mee', async () => {
    api.overview.mockResolvedValue(month)
    await mount()

    await choose(container.querySelector('select')!, '2026-11')
    const link = Array.from(container.querySelectorAll('a')).find((a) => a.textContent === 'Exporteren')!
    await click(link)

    expect(JSON.parse(container.querySelector('[data-testid="export-state"]')!.textContent!)).toEqual({ period: 'month', anchor: '2026-11', label: 'November 2026' })
  })

  it('laadstatus, daarna KPI\'s, grafiek, analyse en tabel', async () => {
    let resolve!: (value: ReportsOverview) => void
    api.overview.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()

    expect(api.overview).toHaveBeenCalledWith('month', null, expect.any(AbortSignal))
    expect(text()).toContain('Rapport laden…')

    await act(async () => resolve(month))
    await flush()

    expect(text()).not.toContain('Rapport laden…')
    const kpis = container.querySelectorAll('.report-kpis .figure')
    expect(kpis).toHaveLength(4)
    expect(norm(kpis[0].textContent)).toContain('Totale omzet€ 7.000,00')
    expect(kpis[0].querySelector('.badge.tone-green')?.textContent).toBe('+16,7% t.o.v. november 2026')
    expect(norm(kpis[2].textContent)).toContain('20,0%')
    expect(norm(kpis[3].textContent)).toContain('+16,7%')

    // Grafiek: twee lijnen van oud naar nieuw, met legenda en de nieuwste periode in de uitlezing.
    const svg = container.querySelector('.report-chart svg')!
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.querySelectorAll('polyline')).toHaveLength(2)
    expect(svg.querySelectorAll('circle')).toHaveLength(8)
    const xLabels = Array.from(svg.querySelectorAll('text')).map((t) => t.textContent)
    expect(xLabels.slice(-4)).toEqual(['sep', 'okt', 'nov', 'dec'])
    expect(container.querySelector('.chart-legend')?.textContent).toBe('OmzetNettowinst')
    expect(norm(container.querySelector('.chart-readout')?.textContent)).toContain('december 2026€ 7.000,00 omzet€ 1.400,00 nettowinst')

    expect(text()).toContain('Kosten lopen op')
    expect(container.querySelectorAll('.report-insight')).toHaveLength(2)
    expect(container.querySelector('.report-insight.tone-orange summary')?.textContent).toBe('Toelichting')

    expect(text()).toContain('Maandoverzicht')
    const bodyRows = container.querySelectorAll('.report-table tbody tr')
    expect(bodyRows).toHaveLength(4)
    expect(norm(bodyRows[0].textContent)).toBe('december 2026€ 7.000,00€ 1.400,0020,0%Sterk')
    // Een periode zonder invoer krijgt geen status Risico in de app.
    expect(norm(bodyRows[3].textContent)).toBe('september 2026€ 0,00€ 0,00–Geen invoer')
    expect(text()).toContain('Laatst bijgewerkt: 22 december 2026 12:49')
  })

  it('pijltjestoetsen kiezen een periode in de grafiek', async () => {
    api.overview.mockResolvedValueOnce(month)
    await mount()

    const svg = container.querySelector<SVGSVGElement>('.report-chart svg')!
    await act(async () => {
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    })
    expect(norm(container.querySelector('.chart-readout')?.textContent)).toContain('november 2026€ 6.000,00 omzet€ 800,00 nettowinst')
    expect(svg.querySelector('.chart-crosshair')).not.toBeNull()
  })

  it('periode en keuze: nieuwste eerst, een keuze laadt die periode, een andere periode begint bij de nieuwste', async () => {
    api.overview
      .mockResolvedValueOnce(month)
      .mockResolvedValueOnce({ ...month, anchor: '2026-11', rows: month.rows.slice(1) })
      .mockResolvedValueOnce({ ...month, period: 'week', anchor: '2026-W51', context: { ...month.context, table: 'Weekoverzicht' } })
    await mount()

    const select = container.querySelector<HTMLSelectElement>('select')!
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['December 2026', 'November 2026'])
    expect(select.value).toBe('2026-12')

    await choose(select, '2026-11')
    expect(api.overview).toHaveBeenLastCalledWith('month', '2026-11', expect.any(AbortSignal))
    expect(container.querySelector('select')!.value).toBe('2026-11')
    expect(norm(container.querySelector('.report-table tbody tr')?.textContent)).toContain('november 2026')

    await click(button('Week'))
    expect(api.overview).toHaveBeenLastCalledWith('week', null, expect.any(AbortSignal))
    expect(button('Week').getAttribute('aria-checked')).toBe('true')
    expect(container.querySelector('label.field span')?.textContent).toBe('Week kiezen')
    expect(container.querySelector('select')!.value).toBe('2026-W51')
    expect(text()).toContain('Weekoverzicht')
  })

  it('een trage oude keuze overschrijft de nieuwe niet', async () => {
    let resolveOld!: (value: ReportsOverview) => void
    api.overview.mockReturnValueOnce(new Promise((r) => (resolveOld = r))).mockResolvedValueOnce({ ...month, period: 'year', anchor: '2026', context: { ...month.context, table: 'Jaaroverzicht' } })
    await mount()

    await click(button('Jaar'))
    await act(async () => resolveOld({ ...month, context: { ...month.context, table: 'Oud antwoord' } }))
    await flush()

    expect(text()).toContain('Jaaroverzicht')
    expect(text()).not.toContain('Oud antwoord')
  })

  it('lege status zonder cijfers, met de periodekeuze en een link naar de invoer', async () => {
    api.overview.mockResolvedValueOnce(emptyMonth)
    await mount()

    expect(text()).toContain('Geen cijfers in deze periode')
    expect(container.querySelector('.report-chart')).toBeNull()
    expect(container.querySelector('select')).not.toBeNull()
    await click(container.querySelector<HTMLAnchorElement>('a[href="/invoer"]')!)
    expect(text()).toContain('Invoerscherm')
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.overview.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(month)
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    await click(button('Opnieuw proberen'))
    expect(api.overview).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelectorAll('.report-kpis .figure')).toHaveLength(4)
  })

  it('na een 401 niets tonen (AuthContext stuurt naar /login)', async () => {
    api.overview.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelector('.report-kpis')).toBeNull()
    expect(text()).not.toContain('Opnieuw proberen')
    expect(text()).not.toContain('Geen cijfers in deze periode')
  })
})
