import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { posApi, type PosConnection, type PosOauthSession, type PosOauthStatus, type PosProvidersOverview } from '../api/pos'
import { openExternal } from '../native/openExternal'
import { PosConnectionPage } from './PosConnectionPage'
import { PosPage } from './PosPage'

vi.mock('../api/pos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/pos')>()),
  posApi: {
    providers: vi.fn(),
    connections: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    test: vi.fn(),
    importRevenue: vi.fn(),
    revenue: vi.fn(),
    oauthStart: vi.fn(),
    oauthStatus: vi.fn(),
  },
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
    provider: 'test_oauth',
    provider_label: 'Testkassa (inloggen)',
    provider_available: true,
    auth: 'oauth',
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
  providers: [{ id: 'test_oauth', label: 'Testkassa (inloggen)', auth: 'oauth', fields: [], icon: null }],
}

const START_URL = 'https://dev.horecawaarheid.nl/?hw_pos_oauth=start&session=' + 'a'.repeat(32)
const session = (): PosOauthSession => ({ session_id: 'a'.repeat(32), start_url: START_URL, expires_at: new Date(Date.now() + 600_000).toISOString(), poll_interval: 2 })
const status = (extra: Partial<PosOauthStatus>): PosOauthStatus => ({ status: 'pending', error: null, connection: null, test: null, expires_at: null, ...extra })

let container: HTMLDivElement
let root: Root

const text = () => (container.textContent ?? '').replace(/\s/g, ' ')

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function mount(path: string) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/kassa" element={<PosPage />} />
          <Route path="/kassa/:id" element={<PosConnectionPage />} />
        </Routes>
      </MemoryRouter>,
    )
  })
  await flush()
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label)
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

/** De tegel van een kassasysteem op /kassa. */
function tile(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll<HTMLButtonElement>('button.pos-provider')).find((b) => b.querySelector('strong')?.textContent === label)
  if (!found) throw new Error(`Kassasysteem "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

/** Terug in de app: de app kijkt meteen naar de stand (zonder op de timer te wachten). */
async function returnToApp() {
  await act(async () => {
    window.dispatchEvent(new Event('focus'))
  })
  await flush()
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.providers.mockResolvedValue(providers)
  api.revenue.mockResolvedValue({ connection_id: 7, from: '2026-12-10', to: '2026-12-23', days: [] })
  vi.mocked(openExternal).mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('Kassa koppelen door in te loggen', () => {
  it('/kassa toont de kassasystemen als tegels, zonder formulier; terug naar Financiële invoer', async () => {
    api.providers.mockResolvedValue({
      can_use: true,
      providers: [...providers.providers, { id: 'andere', label: 'Andere kassa', auth: 'oauth', fields: [], icon: null }],
    })
    api.connections.mockResolvedValue({ can_use: true, max_connections: 10, connections: [] })
    await mount('/kassa')
    expect(container.querySelector('a.back-link')?.getAttribute('href')).toBe('/invoer')
    expect(text()).toContain('Kies je kassasysteem')
    expect(Array.from(container.querySelectorAll('.pos-provider strong')).map((el) => el.textContent)).toEqual(['Testkassa (inloggen)', 'Andere kassa'])
    expect(tile('Andere kassa').textContent).toContain('Inloggen bij Andere kassa')
    expect(container.querySelector('form')).toBeNull()
    expect(container.querySelector('select')).toBeNull()
  })

  it('tegel met logo als de kassa een icoon heeft; anders, of als het niet laadt, de beginletter', async () => {
    const svg = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')
    api.providers.mockResolvedValue({
      can_use: true,
      providers: [
        { id: 'met_logo', label: 'Met logo', auth: 'oauth', fields: [], icon: svg },
        { id: 'zonder', label: 'zonder logo', auth: 'oauth', fields: [], icon: null },
      ],
    })
    api.connections.mockResolvedValue({ can_use: true, max_connections: 10, connections: [] })
    await mount('/kassa')
    const logo = tile('Met logo').querySelector('img')!
    expect(logo.getAttribute('src')).toBe(svg)
    expect(logo.getAttribute('alt')).toBe('') // de naam staat ernaast
    expect(tile('zonder logo').querySelector('img')).toBeNull()
    expect(tile('zonder logo').querySelector('.pos-provider-icon')?.textContent).toBe('Z')

    await act(async () => {
      logo.dispatchEvent(new Event('error'))
    })
    expect(tile('Met logo').querySelector('img')).toBeNull()
    expect(tile('Met logo').querySelector('.pos-provider-icon')?.textContent).toBe('M')
  })

  it('klik op een kassasysteem: opent meteen de inlogpagina, wacht, en opent na het koppelen de koppeling', async () => {
    api.connections.mockResolvedValue({ can_use: true, max_connections: 10, connections: [] })
    api.oauthStart.mockResolvedValueOnce(session())
    api.oauthStatus.mockResolvedValueOnce(status({ status: 'pending' }))
    await mount('/kassa')
    await click(tile('Testkassa (inloggen)'))

    expect(api.oauthStart).toHaveBeenCalledWith({ provider: 'test_oauth', label: '' }, expect.anything())
    expect(openExternal).toHaveBeenCalledWith(START_URL)
    expect(text()).toContain('Wachten tot je bent ingelogd bij Testkassa (inloggen)')
    expect(container.querySelector('button.pos-provider')).toBeNull() // tijdens het wachten geen tegels
    expect(api.create).not.toHaveBeenCalled()

    // Nog niet klaar: blijft wachten.
    await returnToApp()
    expect(api.oauthStatus).toHaveBeenCalledWith('a'.repeat(32), expect.anything())
    expect(text()).toContain('Wachten tot je bent ingelogd')

    // Gekoppeld: naar de koppeling, met de melding.
    const created = connection(7)
    api.oauthStatus.mockResolvedValueOnce(status({ status: 'connected', connection: created, test: { ok: true, error: null } }))
    api.connections.mockResolvedValue({ can_use: true, max_connections: 10, connections: [created] })
    await returnToApp()
    await flush()
    expect(container.querySelector('h1')?.textContent).toBe('Kassa 7')
    expect(text()).toContain('Kassa 7 is gekoppeld en de verbinding werkt.')
    expect(button('Opnieuw inloggen')).toBeDefined()
  })

  it('weigeren bij de kassa: melding, en de kassasystemen staan er weer', async () => {
    api.connections.mockResolvedValue({ can_use: true, max_connections: 10, connections: [] })
    api.oauthStart.mockResolvedValueOnce(session())
    api.oauthStatus.mockResolvedValueOnce(status({ status: 'denied', error: { code: 'hw_pos_oauth_denied', message: 'Je hebt bij de kassa geen toestemming gegeven.' } }))
    await mount('/kassa')
    await click(tile('Testkassa (inloggen)'))
    await returnToApp()
    expect(container.querySelector('.alert-error')?.textContent).toBe('Je hebt bij de kassa geen toestemming gegeven.')
    expect(tile('Testkassa (inloggen)').disabled).toBe(false)
  })

  it('ging de inlogpagina niet open, dan een knop om hem te openen; annuleren stopt het wachten', async () => {
    api.connections.mockResolvedValue({ can_use: true, max_connections: 10, connections: [] })
    api.oauthStart.mockResolvedValueOnce(session())
    vi.mocked(openExternal).mockRejectedValueOnce(new Error('pop-up geblokkeerd'))
    await mount('/kassa')
    await click(tile('Testkassa (inloggen)'))
    expect(text()).toContain('De inlogpagina ging niet vanzelf open')
    await click(button('Inlogpagina openen'))
    expect(openExternal).toHaveBeenCalledTimes(2)

    await click(button('Annuleren'))
    await returnToApp()
    expect(api.oauthStatus).not.toHaveBeenCalled()
    expect(text()).not.toContain('Wachten tot je bent ingelogd')
    expect(tile('Testkassa (inloggen)')).toBeDefined()
  })

  it('te vaak gestart (429): de melding van de server', async () => {
    api.connections.mockResolvedValue({ can_use: true, max_connections: 10, connections: [] })
    api.oauthStart.mockRejectedValueOnce(new ApiError(429, 'hw_api_rate_limited', 'Je hebt het inloggen bij de kassa te vaak gestart.', { retryAfter: 300 }))
    await mount('/kassa')
    await click(tile('Testkassa (inloggen)'))
    expect(container.querySelector('.alert-error')?.textContent).toBe('Je hebt het inloggen bij de kassa te vaak gestart.')
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('tijdens het starten staan de tegels uit; bij het maximum ook', async () => {
    api.connections.mockResolvedValue({ can_use: true, max_connections: 10, connections: [] })
    let resolve!: (s: PosOauthSession) => void
    api.oauthStart.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount('/kassa')
    await click(tile('Testkassa (inloggen)'))
    expect(tile('Testkassa (inloggen)').disabled).toBe(true)
    expect(tile('Testkassa (inloggen)').textContent).toContain('Inlogpagina openen…')
    await act(async () => resolve(session()))
    await flush()
    act(() => root.unmount())
    container.remove()

    api.connections.mockResolvedValue({ can_use: true, max_connections: 1, connections: [connection(7)] })
    await mount('/kassa')
    expect(tile('Testkassa (inloggen)').disabled).toBe(true)
    expect(text()).toContain('Je hebt het maximum van 1 koppelingen bereikt.')
  })

  it('opnieuw inloggen bij een koppeling die daarom vraagt', async () => {
    const broken = connection(7, {
      status: 'error',
      status_label: 'Fout bij laatste poging',
      last_error: { code: 'hw_pos_reauthorization_required', message: 'Log opnieuw in bij de kassa om de koppeling te herstellen.' },
    })
    api.connections.mockResolvedValue({ can_use: true, max_connections: 10, connections: [broken] })
    api.oauthStart.mockResolvedValueOnce(session())
    api.oauthStatus.mockResolvedValueOnce(status({ status: 'connected', connection: connection(7), test: { ok: true, error: null } }))
    await mount('/kassa/7')

    const again = button('Opnieuw inloggen')
    expect(again.classList.contains('button-primary')).toBe(true)
    expect(text()).toContain('Log opnieuw in bij Testkassa (inloggen)')
    // Geen inloggegevens om te wijzigen bij een kassa met inloggen.
    await click(button('Bewerken'))
    expect(text()).not.toContain('Inloggegevens wijzigen')
    expect(container.querySelector('#pos-edit-location')).toBeNull()
    await click(button('Annuleren'))

    await click(button('Opnieuw inloggen'))
    expect(api.oauthStart).toHaveBeenCalledWith({ connection_id: 7 }, expect.anything())
    await returnToApp()

    expect(text()).toContain('Je bent opnieuw ingelogd bij Kassa 7 en de verbinding werkt.')
    expect(container.querySelector('.badge')?.textContent).toBe('Actief')
    expect(button('Opnieuw inloggen').classList.contains('button-primary')).toBe(false)
  })
})
