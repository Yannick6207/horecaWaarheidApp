import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adviceApi, type AdviceOverview } from '../api/advice'
import { ApiError } from '../api/http'
import { AdvicePage } from './AdvicePage'

vi.mock('../api/advice', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/advice')>()),
  adviceApi: { overview: vi.fn() },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(adviceApi)

const periods: AdviceOverview['periods'] = [
  { key: 'latest', label: 'Nieuwste invoer' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Maand' },
]

const empty: AdviceOverview = {
  period: 'latest',
  periods,
  period_label: 'Geen financiele invoer',
  has_data: false,
  entry_count: 0,
  currency: 'EUR',
  figures: null,
  percentages: null,
  summary: { score: null, score_note: 'Vul een financiele periode in', focus: 'Eerste analyse maken', positive_count: 0, warning_count: 0 },
  advices: [],
  priorities: [],
}

const week: AdviceOverview = {
  ...empty,
  period: 'week',
  period_label: 'Week 11 2025 (2 invoeren)',
  has_data: true,
  entry_count: 2,
  figures: { omzet: 1000, inkoopkosten: 400, personeelskosten: 300, huurkosten: 200, overige_kosten: 0, totale_kosten: 900, brutowinst: 600, nettowinst: 100 },
  percentages: { winstmarge: 10, inkoopkosten: 40, personeelskosten: 30, huurkosten: 20 },
  summary: { score: 66, score_note: 'Let op afwijkingen', focus: 'Huurlast', positive_count: 2, warning_count: 1 },
  advices: [
    {
      tone: 'red',
      category: 'warning',
      title: 'Inkoopkosten verlagen',
      text: 'Je inkoopkosten zijn relatief hoog.',
      badge: 'Hoge impact',
      metric: 'Inkoop: 40,0% van omzet',
      action: 'Vergelijk leveranciers.',
      reasons: ['Inkoopkosten: 40,0% van de omzet.', 'Aanbevolen actie: Vergelijk leveranciers.'],
    },
    {
      tone: 'green',
      category: 'positive',
      title: 'Personeelskosten gezond',
      text: 'Je personeelskosten passen bij je omzet.',
      badge: 'Goed',
      metric: 'Personeel: 30,0% van omzet',
      action: '',
      reasons: [],
    },
  ],
  priorities: [
    { label: 'Hoog', tone: 'red', title: 'Inkoopkosten verlagen', text: 'Vergelijk leveranciers.' },
    { label: 'Laag', tone: 'green', title: 'Personeelskosten gezond', text: 'Blijf bezetting afstemmen.' },
  ],
}

let container: HTMLDivElement
let root: Root

const text = () => (container.textContent ?? '').replace(/\s/g, ' ')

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
      <MemoryRouter initialEntries={['/adviezen']}>
        <Routes>
          <Route path="/adviezen" element={<AdvicePage />} />
          <Route path="/invoer" element={<p>Invoerscherm</p>} />
        </Routes>
      </MemoryRouter>,
    )
  })
  await flush()
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(label))
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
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

describe('AdvicePage', () => {
  it('laadstatus, daarna samenvatting, kaarten, prioriteiten en cijfers', async () => {
    let resolve!: (value: AdviceOverview) => void
    api.overview.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()

    expect(api.overview).toHaveBeenCalledWith('latest', expect.any(AbortSignal))
    expect(text()).toContain('Adviezen laden…')

    await act(async () => resolve(week))
    await flush()

    expect(text()).not.toContain('Adviezen laden…')
    expect(text()).toContain('Week 11 2025 (2 invoeren)')
    expect(container.querySelector('.score')?.textContent).toBe('66')
    expect(text()).toContain('Let op afwijkingen')
    expect(text()).toContain('Grootste aandachtspunt: Huurlast')
    expect(text()).toContain('1 waarschuwing · 2 positieve signalen')

    const cards = container.querySelectorAll('li.advice')
    expect(cards).toHaveLength(2)
    expect(cards[0].querySelector('.badge.tone-red')?.textContent).toBe('Hoge impact')
    expect(cards[0].textContent).toContain('Inkoop: 40,0% van omzet')
    expect(cards[0].querySelector('details summary')?.textContent).toBe('Waarom krijg ik dit advies?')
    expect(cards[0].querySelectorAll('details li')).toHaveLength(2)
    expect(cards[1].querySelector('.badge.tone-green')?.textContent).toBe('Goed')
    expect(cards[1].querySelector('details')).toBeNull()

    expect(text()).toContain('PrioriteitenInkoopkosten verlagenVergelijk leveranciers.Hoog')
    expect(text()).toContain('Omzet (excl. btw)€ 1.000,00')
    expect(text()).toContain('Nettowinst€ 100,00')
    expect(text()).toContain('Winstmarge10,0%')
  })

  it('een andere periode kiezen laadt die periode', async () => {
    api.overview.mockResolvedValueOnce({ ...week, period: 'latest', period_label: 'Invoer 12 maart' }).mockResolvedValueOnce(week)
    await mount()
    expect(button('Nieuwste invoer').getAttribute('aria-checked')).toBe('true')

    await click(button('Week'))
    expect(api.overview).toHaveBeenLastCalledWith('week', expect.any(AbortSignal))
    expect(button('Week').getAttribute('aria-checked')).toBe('true')
    expect(button('Nieuwste invoer').getAttribute('aria-checked')).toBe('false')
    expect(text()).toContain('Week 11 2025 (2 invoeren)')
  })

  it('een trage oude periode overschrijft de nieuwe niet', async () => {
    let resolveOld!: (value: AdviceOverview) => void
    api.overview.mockReturnValueOnce(new Promise((r) => (resolveOld = r))).mockResolvedValueOnce({ ...week, period: 'month', period_label: 'maart 2025 (3 invoeren)' })
    await mount()

    await click(button('Maand'))
    await act(async () => resolveOld({ ...week, period_label: 'Oud antwoord' }))
    await flush()

    expect(text()).toContain('maart 2025 (3 invoeren)')
    expect(text()).not.toContain('Oud antwoord')
  })

  it('lege status zonder invoer, met een link naar de invoer', async () => {
    api.overview.mockResolvedValueOnce(empty)
    await mount()

    expect(text()).toContain('Nog geen adviezen')
    expect(container.querySelector('li.advice')).toBeNull()
    expect(container.querySelector('.score')).toBeNull()
    await click(container.querySelector<HTMLAnchorElement>('a[href="/invoer"]')!)
    expect(text()).toContain('Invoerscherm')
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.overview.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(week)
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    await click(button('Opnieuw proberen'))
    expect(api.overview).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelector('.score')?.textContent).toBe('66')
  })

  it('na een 401 niets tonen (AuthContext stuurt naar /login)', async () => {
    api.overview.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelector('li.advice')).toBeNull()
    expect(text()).not.toContain('Opnieuw proberen')
    expect(text()).not.toContain('Nog geen adviezen')
  })
})
