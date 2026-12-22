import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contractsApi } from '../api/contracts'
import { ApiError } from '../api/http'
import { renderPdf } from '../lib/pdfRender'
import { ContractDocumentPage } from './ContractDocumentPage'

vi.mock('../api/contracts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/contracts')>()),
  contractsApi: { preview: vi.fn(), examplePreview: vi.fn() },
}))
// jsdom heeft geen canvas: pdf.js wordt niet geladen.
vi.mock('../lib/pdfRender', () => ({ renderPdf: vi.fn() }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(contractsApi)
const render = vi.mocked(renderPdf)
const destroy = vi.fn()
const bytes = new ArrayBuffer(8)

let container: HTMLDivElement
let root: Root

const text = () => (container.textContent ?? '').replace(/\s/g, ' ')

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function mount(path = '/contracten/12/document') {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/contracten/:id/document" element={<ContractDocumentPage />} />
          <Route path="/contracten/voorbeelden/:key/document" element={<ContractDocumentPage />} />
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
  api.preview.mockReset()
  api.examplePreview.mockReset()
  destroy.mockReset()
  render.mockReset().mockResolvedValue({ pageCount: 3, destroy })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('ContractDocumentPage', () => {
  it('eigen contract: laadt de preview van de route en toont het aantal pagina’s', async () => {
    api.preview.mockResolvedValueOnce(bytes)
    await mount()

    expect(api.preview).toHaveBeenCalledWith(12, expect.any(AbortSignal))
    expect(api.examplePreview).not.toHaveBeenCalled()
    expect(render).toHaveBeenCalledWith(bytes, container.querySelector('.pdf-pages'), expect.any(Function))
    expect(container.querySelector('[role="status"]')?.textContent).toBe('3 pagina’s')
    expect(container.querySelector('a.back-link')?.getAttribute('href')).toBe('/contracten/12')
  })

  it('voorbeeld: laadt de voorbeeldpreview', async () => {
    api.examplePreview.mockResolvedValueOnce(bytes)
    render.mockResolvedValueOnce({ pageCount: 1, destroy })
    await mount('/contracten/voorbeelden/goed/document')

    expect(api.examplePreview).toHaveBeenCalledWith('goed', expect.any(AbortSignal))
    expect(api.preview).not.toHaveBeenCalled()
    expect(container.querySelector('[role="status"]')?.textContent).toBe('1 pagina')
    expect(container.querySelector('a.back-link')?.getAttribute('href')).toBe('/contracten/voorbeelden/goed')
  })

  it('laadstatus zolang de PDF onderweg is', async () => {
    api.preview.mockReturnValueOnce(new Promise(() => {}))
    await mount()
    expect(text()).toContain('Document laden…')
    expect(container.querySelector('.pdf-viewer')?.getAttribute('aria-busy')).toBe('true')
  })

  it('een ongeldig id toont "Contract niet gevonden" zonder request', async () => {
    await mount('/contracten/abc/document')
    expect(api.preview).not.toHaveBeenCalled()
    expect(render).not.toHaveBeenCalled()
    expect(text()).toContain('Contract niet gevonden')
  })

  it('422: melding zonder knop "Opnieuw proberen"', async () => {
    api.preview.mockRejectedValueOnce(new ApiError(422, 'hw_contract_preview_unavailable', 'Voor dit bestandstype is geen preview beschikbaar.'))
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('geen preview beschikbaar')
    expect(container.querySelector('button')).toBeNull()
    expect(render).not.toHaveBeenCalled()
  })

  it('404: melding zonder knop', async () => {
    api.preview.mockRejectedValueOnce(new ApiError(404, 'hw_contract_file_missing', 'Contractbestand niet gevonden.'))
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Contractbestand niet gevonden.')
    expect(container.querySelector('button')).toBeNull()
  })

  it('netwerkfout: melding met knop, en de knop laadt opnieuw', async () => {
    api.preview.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(bytes)
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    await click(button('Opnieuw proberen'))
    expect(api.preview).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelector('[role="status"]')?.textContent).toBe('3 pagina’s')
  })

  it('na een 401 niets tonen (AuthContext stuurt naar /login)', async () => {
    api.preview.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelector('[role="status"]')).toBeNull()
    expect(container.querySelector('button')).toBeNull()
    expect(render).not.toHaveBeenCalled()
  })

  it('mislukt renderPdf: "Het document kon niet worden weergegeven." met knop', async () => {
    api.preview.mockResolvedValueOnce(bytes)
    render.mockRejectedValueOnce(new Error('Invalid PDF structure'))
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Het document kon niet worden weergegeven.')
    expect(button('Opnieuw proberen')).toBeTruthy()
  })

  it('bij unmount wordt destroy aangeroepen', async () => {
    api.preview.mockResolvedValueOnce(bytes)
    await mount()
    expect(destroy).not.toHaveBeenCalled()

    act(() => root.unmount())
    expect(destroy).toHaveBeenCalledTimes(1)
  })
})
