import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contractsApi, type ContractUploadResult } from '../api/contracts'
import { ApiError } from '../api/http'
import { openExternal } from '../native/openExternal'
import { getPlatform } from '../platform'
import { ContractUploadPage } from './ContractUploadPage'

vi.mock('../api/contracts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/contracts')>()),
  contractsApi: { uploadWithRecovery: vi.fn() },
}))
vi.mock('../native/openExternal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../native/openExternal')>()),
  openExternal: vi.fn(),
}))
vi.mock('../platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform')>()),
  getPlatform: vi.fn(() => 'web'),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(contractsApi)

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
      <MemoryRouter initialEntries={['/contracten/nieuw']}>
        <Routes>
          <Route path="/contracten/nieuw" element={<ContractUploadPage />} />
          <Route path="/contracten/:id" element={<p>Detail van contract</p>} />
        </Routes>
      </MemoryRouter>,
    )
  })
}

const fileInput = () => container.querySelector<HTMLInputElement>('input[type="file"]')!
const submitButton = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!

async function choose(file: File) {
  const input = fileInput()
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

async function type(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function select(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(el, value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

async function submit() {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}

const fieldError = () => container.querySelector('.field-error')?.textContent ?? ''
const pdf = () => new File(['%PDF-1.4'], 'huur.pdf', { type: 'application/pdf' })

const result: ContractUploadResult = {
  contract_id: 42,
  status: 'processing',
  error: '',
  analyzed_at: null,
  contract: {
    id: 42,
    name: 'Huur pand',
    type: 'Huur',
    status: 'Actief',
    status_key: 'actief',
    risk: '',
    risk_key: '',
    end_date: null,
    days_until_end: null,
    score: null,
    analysis_status: 'processing',
    created_at: '2026-12-21T10:00:00+00:00',
  },
}

beforeEach(() => {
  api.uploadWithRecovery.mockReset()
  vi.mocked(openExternal).mockReset().mockResolvedValue(undefined)
  vi.mocked(getPlatform).mockReturnValue('web')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('ContractUploadPage', () => {
  it('formulier met bestand, naam en type; uitleg over scans zonder tekst', async () => {
    await mount()
    expect(fileInput().accept).toContain('.pdf')
    expect(fileInput().accept).toContain('.docx')
    expect(fileInput().accept).toContain('.txt')
    const options = Array.from(container.querySelectorAll('option')).map((o) => o.value)
    expect(options).toEqual(['Onbekend', 'Huur', 'Energie', 'Inkoop', 'Personeel', 'Onderhoud', 'Overig'])
    expect(text()).toContain('maximaal 10 MB')
    expect(text()).toContain('scan of foto zonder tekst')
  })

  it('zonder bestand: veldfout en geen request', async () => {
    await mount()
    await submit()
    expect(fieldError()).toBe('Upload een PDF, DOCX of TXT bestand.')
    expect(api.uploadWithRecovery).not.toHaveBeenCalled()
  })

  it('een verkeerd bestandstype wordt meteen gemeld en niet verstuurd', async () => {
    await mount()
    await choose(new File(['x'], 'scan.jpg', { type: 'image/jpeg' }))
    expect(fieldError()).toBe('Alleen PDF, DOCX en TXT bestanden zijn toegestaan.')
    expect(fileInput().getAttribute('aria-invalid')).toBe('true')
    await submit()
    expect(api.uploadWithRecovery).not.toHaveBeenCalled()
  })

  it('uploaden met naam en type, daarna naar het detailscherm (dat de analyse volgt)', async () => {
    let resolve!: (v: ContractUploadResult) => void
    api.uploadWithRecovery.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()
    const file = pdf()
    await choose(file)
    await type(container.querySelector<HTMLInputElement>('input[type="text"]')!, 'Huur pand')
    await select(container.querySelector('select')!, 'Huur')
    await submit()

    expect(api.uploadWithRecovery).toHaveBeenCalledWith({ file, name: 'Huur pand', type: 'Huur' })
    expect(submitButton().disabled).toBe(true)
    expect(submitButton().textContent).toBe('Bezig met uploaden…')
    expect(fileInput().disabled).toBe(true)

    await act(async () => resolve(result))
    await flush()
    expect(text()).toContain('Detail van contract')
  })

  it('veldfout van de server staat bij het bestand', async () => {
    api.uploadWithRecovery.mockRejectedValueOnce(
      new ApiError(400, 'hw_contract_invalid', 'Alleen PDF, DOCX en TXT bestanden zijn toegestaan.', {
        fields: { contract_bestand: 'Alleen PDF, DOCX en TXT bestanden zijn toegestaan.' },
      }),
    )
    await mount()
    await choose(pdf())
    await submit()
    expect(fieldError()).toBe('Alleen PDF, DOCX en TXT bestanden zijn toegestaan.')
    expect(submitButton().disabled).toBe(false)
  })

  it.each([
    ['hw_contract_analysis_limit', 'Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.'],
    ['hw_contract_storage_limit', 'Je opslaglimiet voor contractanalyses is bereikt.'],
  ])('limiet %s: melding met een link naar de abonnementen', async (code, message) => {
    api.uploadWithRecovery.mockRejectedValueOnce(new ApiError(403, code, message))
    await mount()
    await choose(pdf())
    await submit()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(message)
    const upgrade = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Bekijk abonnementen'))!
    await act(async () => upgrade.click())
    expect(openExternal).toHaveBeenCalledWith('https://horecawaarheid.nl/abonnementen/')
  })

  it.each([
    ['capacitor-ios', 'hw_contract_analysis_limit', 'Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.', 'Je analyselimiet voor deze maand is bereikt. Met een groter abonnement kun je meer contracten analyseren.'],
    ['capacitor-android', 'hw_contract_analysis_limit', 'Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.', 'Je analyselimiet voor deze maand is bereikt. Met een groter abonnement kun je meer contracten analyseren.'],
    ['capacitor-ios', 'hw_contract_storage_limit', 'Je opslaglimiet voor contractanalyses is bereikt.', 'Je opslaglimiet voor contractanalyses is bereikt. Met een groter abonnement kun je meer analyses bewaren.'],
  ] as const)('%s, %s: melding over een groter abonnement, zonder knop (open vraag 16d)', async (platform, code, message, neutral) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    api.uploadWithRecovery.mockRejectedValueOnce(new ApiError(403, code, message))
    await mount()
    await choose(pdf())
    await submit()
    const alert = container.querySelector('[role="alert"]')!
    expect(alert.textContent).toBe(neutral)
    expect(alert.querySelector('button')).toBeNull()
  })

  it('te veel uploads (429): melding zonder upgrade-link', async () => {
    api.uploadWithRecovery.mockRejectedValueOnce(new ApiError(429, 'hw_api_rate_limited', 'Te veel contractuploads. Probeer het later opnieuw.'))
    await mount()
    await choose(pdf())
    await submit()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Te veel contractuploads')
    expect(text()).not.toContain('Bekijk abonnementen')
  })

  it('na een 401 niets tonen (AuthContext stuurt naar /login)', async () => {
    api.uploadWithRecovery.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()
    await choose(pdf())
    await submit()
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })
})
