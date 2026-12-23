import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { posApi, type PosConnection, type PosConnectionsOverview, type PosProvidersOverview } from '../api/pos'
import { openExternal } from '../native/openExternal'
import { getPlatform } from '../platform'
import { PosPage } from './PosPage'

vi.mock('../api/pos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/pos')>()),
  posApi: { providers: vi.fn(), connections: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), test: vi.fn(), importRevenue: vi.fn(), revenue: vi.fn() },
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

const api = vi.mocked(posApi)

function connection(id: number, extra: Partial<PosConnection> = {}): PosConnection {
  return {
    id,
    provider: 'test',
    provider_label: 'Testkassa',
    provider_available: true,
    auth: 'fields',
    label: `Kassa ${id}`,
    external_location_id: '',
    status: 'active',
    status_label: 'Actief',
    last_error: null,
    last_attempt_at: '2026-12-23T05:00:00+00:00',
    last_success_at: '2026-12-23T05:00:00+00:00',
    created_at: '2026-12-22T10:00:00+00:00',
    updated_at: '2026-12-23T05:00:00+00:00',
    ...extra,
  }
}

const providers: PosProvidersOverview = {
  can_use: true,
  providers: [
    {
      id: 'test',
      label: 'Testkassa',
      auth: 'fields',
      fields: [
        { key: 'api_key', label: 'API-sleutel', type: 'secret', required: true, options: [] },
        { key: 'scenario', label: 'Dagtype', type: 'select', required: false, options: ['normal', 'zero'] },
      ],
      icon: null,
    },
  ],
}

const overview = (extra: Partial<PosConnectionsOverview> = {}): PosConnectionsOverview => ({ can_use: true, max_connections: 10, connections: [connection(1)], ...extra })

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
      <MemoryRouter>
        <PosPage />
      </MemoryRouter>,
    )
  })
  await flush()
}

function button(label: string, scope: ParentNode = container): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll('button')).find((b) => b.textContent === label)
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

/** De tegel van een kassasysteem. */
function tile(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll<HTMLButtonElement>('button.pos-provider')).find((b) => b.querySelector('strong')?.textContent === label)
  if (!found) throw new Error(`Kassasysteem "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

const field = (name: string) => container.querySelector<HTMLInputElement & HTMLSelectElement>(`[name="${name}"]`)!

async function type(el: HTMLInputElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

async function submit() {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.providers.mockResolvedValue(providers)
  vi.mocked(openExternal).mockReset().mockResolvedValue(undefined)
  vi.mocked(getPlatform).mockReturnValue('web')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('PosPage', () => {
  it('toont de koppelingen met status, laatste ophaalmoment en fout', async () => {
    api.connections.mockResolvedValueOnce(
      overview({
        connections: [
          connection(1, { label: 'Bar' }),
          connection(2, { label: '', status: 'error', status_label: 'Fout bij laatste poging', last_success_at: null, last_error: { code: 'hw_pos_timeout', message: 'De kassa reageerde niet op tijd.' } }),
        ],
      }),
    )
    await mount()

    const items = container.querySelectorAll('.pos-connections > li')
    expect(items).toHaveLength(2)
    expect(items[0].textContent).toContain('Bar')
    expect(items[0].querySelector('.badge')?.classList.contains('tone-green')).toBe(true)
    expect(items[0].textContent).toContain('Laatst opgehaald')
    expect(items[1].textContent).toContain('Testkassa') // geen eigen naam: de naam van de kassa
    expect(items[1].querySelector('.badge')?.classList.contains('tone-red')).toBe(true)
    expect(items[1].textContent).toContain('Nog geen omzet opgehaald.')
    expect(items[1].textContent).toContain('De kassa reageerde niet op tijd.')
    expect(items[0].querySelector('a')?.getAttribute('href')).toBe('/kassa/1')
  })

  it('kassa koppelen: velden van de kassa, inloggegevens mee, melding na een geslaagde test', async () => {
    api.connections.mockResolvedValueOnce(overview({ connections: [] }))
    await mount()
    expect(text()).toContain('Je hebt nog geen kassa gekoppeld.')

    expect(tile('Testkassa').textContent).toContain('Koppelen met inloggegevens')
    await click(tile('Testkassa'))
    expect(tile('Testkassa').getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('h2 + form')?.previousElementSibling?.textContent).toBe('Testkassa koppelen')
    expect(field('api_key').type).toBe('password')
    expect(field('scenario').value).toBe('') // optionele keuzelijst begint leeg
    await type(container.querySelector<HTMLInputElement>('#pos-label')!, 'Bar')
    await type(field('api_key'), 'geheim')
    api.create.mockResolvedValueOnce({ connection: connection(7, { label: 'Bar' }), test: { ok: true, error: null } })
    await submit()

    expect(api.create).toHaveBeenCalledWith({ provider: 'test', label: 'Bar', external_location_id: '', credentials: { api_key: 'geheim', scenario: '' } }, expect.any(AbortSignal))
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Bar is gekoppeld en de verbinding werkt.')
    expect(container.querySelectorAll('.pos-connections > li')).toHaveLength(1)
    expect(container.querySelector('form')).toBeNull()
    expect(tile('Testkassa').getAttribute('aria-pressed')).toBe('false')
  })

  it('kassa koppelen: geweigerde sleutel geeft een waarschuwing; veldfouten staan bij het veld', async () => {
    api.connections.mockResolvedValueOnce(overview({ connections: [] }))
    await mount()
    await click(tile('Testkassa'))

    api.create.mockRejectedValueOnce(new ApiError(400, 'hw_pos_invalid_request', 'Controleer de gemarkeerde velden.', { fields: { 'credentials.api_key': 'Vul dit veld in.' } }))
    await submit()
    expect(field('api_key').getAttribute('aria-invalid')).toBe('true')
    expect(text()).toContain('Vul dit veld in.')

    await type(field('api_key'), 'invalid')
    expect(field('api_key').getAttribute('aria-invalid')).toBe('false')
    api.create.mockResolvedValueOnce({
      connection: connection(8, { status: 'error', last_error: { code: 'hw_pos_invalid_credentials', message: 'De kassa weigert de inloggegevens.' } }),
      test: { ok: false, error: { code: 'hw_pos_invalid_credentials', message: 'De kassa weigert de inloggegevens.' } },
    })
    await submit()
    expect(container.querySelector('.alert-warning')?.textContent).toContain('is opgeslagen, maar de verbinding werkt nog niet: De kassa weigert de inloggegevens.')
  })

  it('verbinding testen: resultaat, en 429 met de wachttijd', async () => {
    api.connections.mockResolvedValueOnce(overview())
    await mount()

    api.test.mockResolvedValueOnce({ ok: true, error: null, connection: connection(1) })
    await click(button('Verbinding testen'))
    expect(api.test).toHaveBeenCalledWith(1, expect.any(AbortSignal))
    expect(container.querySelector('[role="status"]')?.textContent).toBe('De verbinding met Kassa 1 werkt.')

    api.test.mockRejectedValueOnce(new ApiError(429, 'hw_api_rate_limited', 'Even geduld.', { retryAfter: 42 }))
    await click(button('Verbinding testen'))
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Dit kan eens per minuut per koppeling. Probeer het opnieuw over 42 seconden.')
  })

  it('uitschakelen en verwijderen na bevestiging', async () => {
    api.connections.mockResolvedValueOnce(overview())
    await mount()

    api.update.mockResolvedValueOnce({ connection: connection(1, { status: 'disabled', status_label: 'Uitgeschakeld' }), test: null })
    await click(button('Uitschakelen'))
    expect(api.update).toHaveBeenCalledWith(1, { status: 'disabled' }, expect.any(AbortSignal))
    expect(text()).toContain('Uitgeschakeld')
    expect(() => button('Verbinding testen')).toThrow() // uitgeschakeld: niet testen
    expect(button('Inschakelen')).toBeTruthy()

    await click(button('Verwijderen'))
    const dialog = container.querySelector('[role="alertdialog"]')!
    expect(dialog.textContent).toContain('Dagregistraties die al in je invoer staan, blijven staan.')
    await click(button('Koppeling behouden', dialog))
    expect(container.querySelector('[role="alertdialog"]')).toBeNull()
    expect(api.remove).not.toHaveBeenCalled()

    api.remove.mockResolvedValueOnce(undefined)
    await click(button('Verwijderen'))
    await click(button('Koppeling verwijderen', container.querySelector('[role="alertdialog"]')!))
    expect(api.remove).toHaveBeenCalledWith(1, expect.any(AbortSignal))
    expect(text()).toContain('Kassa 1 is verwijderd.')
    expect(text()).toContain('Je hebt nog geen kassa gekoppeld.')
  })

  it('zonder Plus of Pro: melding en abonnementsknop; koppelingen blijven zichtbaar en te verwijderen', async () => {
    api.connections.mockResolvedValueOnce(overview({ can_use: false }))
    await mount()

    expect(text()).toContain('Kassakoppelingen zitten in de pakketten Plus en Pro.')
    expect(() => button('Kassa koppelen')).toThrow()
    expect(() => button('Verbinding testen')).toThrow()
    expect(() => button('Uitschakelen')).toThrow()
    expect(button('Verwijderen')).toBeTruthy()
    await click(button('Bekijk abonnementen op de website'))
    expect(openExternal).toHaveBeenCalledWith('https://horecawaarheid.nl/abonnementen/')
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: zonder pakket geen abonnementsknop', async (platform) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    api.connections.mockResolvedValueOnce(overview({ can_use: false }))
    await mount()
    expect(text()).toContain('Kassakoppelingen zitten in de pakketten Plus en Pro.')
    expect(text()).not.toContain('Bekijk abonnementen')
  })

  it('geen kassa beschikbaar, en maximum bereikt', async () => {
    api.providers.mockResolvedValueOnce({ can_use: true, providers: [] })
    api.connections.mockResolvedValueOnce(overview({ connections: [] }))
    await mount()
    expect(text()).toContain("Er zijn op dit moment nog geen kassa's beschikbaar om te koppelen.")
    act(() => root.unmount())
    container.remove()

    api.connections.mockResolvedValueOnce(overview({ max_connections: 1 }))
    await mount()
    expect(tile('Testkassa').disabled).toBe(true)
    expect(text()).toContain('Je hebt het maximum van 1 koppelingen bereikt.')
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.connections.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.'))
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    api.connections.mockResolvedValueOnce(overview())
    await click(button('Opnieuw proberen'))
    expect(text()).toContain('Kassa 1')
  })
})
