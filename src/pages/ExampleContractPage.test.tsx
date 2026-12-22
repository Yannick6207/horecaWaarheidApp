import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contractsApi, type ContractAnalysis, type ExampleContractDetail } from '../api/contracts'
import { ApiError } from '../api/http'
import { ExampleContractPage } from './ExampleContractPage'

vi.mock('../api/contracts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/contracts')>()),
  contractsApi: { example: vi.fn() },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(contractsApi)

const analysis: ContractAnalysis = {
  status: 'completed',
  error: '',
  score: 34,
  risk: 'Hoog',
  risk_key: 'hoog',
  summary: 'Arbeidsovereenkomst met een ruim concurrentiebeding.',
  confidence: 85,
  clauses_reviewed: 9,
  analyzed_at: '2026-12-22T09:00:00+00:00',
  analyzed_at_requires_reanalysis: false,
  points: [{ title: 'Concurrentiebeding', description: 'Twee jaar, heel Nederland.', priority: 'high', priority_label: 'Hoge prioriteit' }],
  positive_points: [],
  hidden_risks: [],
  advice_items: [],
  missing_parts: [],
  main_risks: [],
  improvement_advice: [],
  checklist_control: [],
}

function example(key: 'goed' | 'slecht'): ExampleContractDetail {
  return key === 'goed'
    ? {
        example: { key: 'goed', title: 'Goede arbeidsovereenkomst', label: 'Evenwichtig', description: 'Een contract met duidelijke afspraken.', tone: 'green' },
        analysis: { ...analysis, score: 88, risk: 'Laag', risk_key: 'laag', summary: 'Heldere afspraken over loon en uren.' },
      }
    : {
        example: { key: 'slecht', title: 'Risicovolle arbeidsovereenkomst', label: 'Verborgen risico’s', description: 'Een contract met valkuilen.', tone: 'red' },
        analysis,
      }
}

let container: HTMLDivElement
let root: Root

const text = () => (container.textContent ?? '').replace(/\s/g, ' ')

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function mount(path = '/contracten/voorbeelden/goed') {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/contracten/voorbeelden/:key" element={<ExampleContractPage />} />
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
  api.example.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('ExampleContractPage', () => {
  it('laadstatus, daarna titel, label, beschrijving en een link naar het document', async () => {
    let resolve!: (value: ExampleContractDetail) => void
    api.example.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()

    expect(api.example).toHaveBeenCalledWith('goed', expect.any(AbortSignal))
    expect(text()).toContain('Voorbeeld laden…')

    await act(async () => resolve(example('goed')))
    await flush()

    expect(text()).not.toContain('Voorbeeld laden…')
    expect(container.querySelector('h1')?.textContent).toBe('Goede arbeidsovereenkomst')
    expect(container.querySelector('.badge.tone-green')?.textContent).toBe('Evenwichtig')
    expect(text()).toContain('Een contract met duidelijke afspraken.')
    expect(text()).toContain('Het telt niet mee voor je analyselimiet.')
    expect(container.querySelector('a[href="/contracten/voorbeelden/goed/document"]')?.textContent).toContain('Document bekijken')
  })

  it('de analyse is zichtbaar, met het rode label bij het risicovolle voorbeeld', async () => {
    api.example.mockResolvedValueOnce(example('slecht'))
    await mount('/contracten/voorbeelden/slecht')

    expect(container.querySelector('.badge.tone-red')?.textContent).toBe('Verborgen risico’s')
    expect(container.querySelector('.score')?.textContent).toBe('34')
    expect(text()).toContain('Arbeidsovereenkomst met een ruim concurrentiebeding.')
    expect(text()).toContain('Concurrentiebeding')
    expect(container.querySelector('a[href="/contracten/voorbeelden/slecht/document"]')).not.toBeNull()
  })

  it('404: voorbeeld niet gevonden, zonder knop', async () => {
    api.example.mockRejectedValueOnce(new ApiError(404, 'hw_example_contract_not_found', 'Voorbeeldcontract niet gevonden.'))
    await mount('/contracten/voorbeelden/onbekend')
    expect(text()).toContain('Voorbeeld niet gevonden')
    expect(container.querySelector('button')).toBeNull()
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.example.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(example('goed'))
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    await click(button('Opnieuw proberen'))
    expect(api.example).toHaveBeenCalledTimes(2)
    expect(container.querySelector('h1')?.textContent).toBe('Goede arbeidsovereenkomst')
  })

  it('na een 401 niets tonen (AuthContext stuurt naar /login)', async () => {
    api.example.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelector('button')).toBeNull()
    expect(container.querySelector('h1')).toBeNull()
  })
})
