import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MorePage } from '../pages/MorePage'
import { AppLayout } from './AppLayout'
import { isMorePath, MORE_ITEMS } from './navigation'
import { resetPosAvailability } from './usePosAvailable'
import { resetCostsStore, setCostsPendingCount } from '../lib/costsStore'

const auth = vi.hoisted(() => ({ user: null as unknown }))
const pos = vi.hoisted(() => ({ providers: vi.fn() }))

const costs = vi.hoisted(() => ({ list: vi.fn() }))

vi.mock('../api/pos', () => ({ posApi: { providers: pos.providers } }))
vi.mock('../api/costs', () => ({ costsApi: { list: costs.list } }))

const TEST_PROVIDER = { id: 'test', label: 'Testkassa', fields: [] }

vi.mock('../auth/authContext', async () => {
  const { me } = await import('../test/helpers')
  auth.user = me
  return { useAuth: () => ({ user: auth.user, logout: vi.fn() }) }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

async function mount(path: string) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/meer" element={<MorePage />} />
            <Route path="*" element={<p>Scherm</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
  })
}

const navItem = (label: string) => Array.from(container.querySelectorAll('.layout-nav li')).find((li) => li.textContent === label)!

beforeEach(() => {
  resetPosAvailability()
  resetCostsStore()
  costs.list.mockReset()
  costs.list.mockResolvedValue({ pending_count: 0 })
  pos.providers.mockReset()
  pos.providers.mockResolvedValue({ can_use: true, providers: [TEST_PROVIDER] })
})

afterEach(async () => {
  act(() => root.unmount())
  container.remove()
  auth.user = (await import('../test/helpers')).me
})

const asRole = async (role: 'admin' | 'staff') => {
  const { me } = await import('../test/helpers')
  auth.user = { ...me, role, permissions: { support: true, support_customers: true, notes: role === 'admin' } }
}

describe('navigatie', () => {
  it('onderbalk op de telefoon: Dashboard, Invoer, Contracten, Assistent en Meer; de rest alleen in de zijbalk', async () => {
    await mount('/dashboard')

    const items = Array.from(container.querySelectorAll('.layout-nav li'))
    const narrow = items.filter((li) => !li.classList.contains('nav-item-wide')).map((li) => li.textContent)
    const wide = items.filter((li) => !li.classList.contains('nav-item-narrow')).map((li) => li.textContent)
    expect(narrow).toEqual(['Dashboard', 'Invoer', 'Contracten', 'Assistent', 'Meer'])
    expect(wide).toEqual(['Dashboard', 'Invoer', 'Contracten', 'Kosten', 'Adviezen', 'Rapporten', 'Bedrijfsprofiel', 'Instellingen', 'Abonnement', 'Assistent'])
  })

  it('"Meer" staat aan op de schermen eronder, niet op het dashboard', async () => {
    await mount('/instellingen')
    expect(navItem('Meer').querySelector('a')?.classList.contains('active')).toBe(true)
    expect(navItem('Meer').querySelector('a')?.getAttribute('aria-current')).toBe('page')
    expect(navItem('Instellingen').querySelector('a')?.classList.contains('active')).toBe(true)
    expect(navItem('Dashboard').querySelector('a')?.classList.contains('active')).toBe(false)

    expect(isMorePath('/rapporten/export')).toBe(true)
    expect(isMorePath('/meer')).toBe(true)
    expect(isMorePath('/abonnement/opzeggen')).toBe(true)
    expect(isMorePath('/dashboard')).toBe(false)
    expect(isMorePath('/instellingenx')).toBe(false)
  })

  it('het scherm Meer linkt naar kosten, adviezen, rapporten, profiel, instellingen en abonnement', async () => {
    await mount('/meer')

    const links = Array.from(container.querySelectorAll('.more-list a'))
    expect(links.map((a) => a.getAttribute('href'))).toEqual(MORE_ITEMS.map((item) => item.to))
    expect(links.map((a) => a.querySelector('strong')?.textContent)).toEqual(['Kosten', 'Adviezen', 'Rapporten', 'Bedrijfsprofiel', 'Instellingen', 'Abonnement'])
    expect(navItem('Meer').querySelector('a')?.classList.contains('active')).toBe(true)
  })

  it('Kosten toont het aantal te bevestigen posten in de zijbalk, op "Meer" en op het scherm Meer', async () => {
    costs.list.mockResolvedValue({ pending_count: 3 })
    await mount('/meer')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })

    expect(costs.list).toHaveBeenCalledTimes(1) // één keer per gebruiker, ook al tonen twee plekken het aantal
    expect(costs.list).toHaveBeenCalledWith({ status: 'pending' })
    const kosten = Array.from(container.querySelectorAll('.layout-nav li')).find((li) => li.querySelector('a')?.getAttribute('href') === '/kosten')!
    expect(kosten.querySelector('.nav-count')?.textContent).toBe('3 (3 te bevestigen)')
    const meer = Array.from(container.querySelectorAll('.layout-nav li')).find((li) => li.querySelector('a')?.getAttribute('href') === '/meer')!
    expect(meer.querySelector('.nav-count [aria-hidden]')?.textContent).toBe('3')
    expect(container.querySelector('.more-list a[href="/kosten"] .nav-count')).not.toBeNull()

    // Na een wijziging op het scherm Kosten volgt het aantal mee.
    await act(async () => setCostsPendingCount((await import('../test/helpers')).me.id, 0))
    expect(container.querySelector('.nav-count')).toBeNull()
  })

  it('medewerker: Support op de plek van de assistent, geen Notities', async () => {
    await asRole('staff')
    await mount('/meer')

    const items = Array.from(container.querySelectorAll('.layout-nav li'))
    expect(items.filter((li) => !li.classList.contains('nav-item-wide')).map((li) => li.textContent)).toEqual(['Dashboard', 'Invoer', 'Contracten', 'Support', 'Meer'])
    expect(navItem('Support').querySelector('a')?.getAttribute('href')).toBe('/support')
    expect(Array.from(container.querySelectorAll('.more-list strong')).map((el) => el.textContent)).not.toContain('Notities')
  })

  it('beheerder: Support en Notities onder Meer', async () => {
    await asRole('admin')
    await mount('/meer')

    expect(navItem('Support')).toBeDefined()
    expect(Array.from(container.querySelectorAll('.more-list a')).map((a) => a.getAttribute('href'))).toContain('/notities')
    expect(isMorePath('/notities')).toBe(true)
  })

  it('Kassakoppeling staat niet in het menu (ook niet als er een kassa is): hij zit achter de knop op Invoer', async () => {
    await mount('/meer')
    const labels = Array.from(container.querySelectorAll('.layout-nav li')).map((li) => li.textContent)
    expect(labels).not.toContain('Kassakoppeling')
    expect(Array.from(container.querySelectorAll('.more-list a')).map((a) => a.getAttribute('href'))).not.toContain('/kassa')
    expect(pos.providers).not.toHaveBeenCalled() // het menu vraagt de kassa's niet meer op
  })

  it('/kassa valt onder Invoer: Invoer licht op, Meer niet', async () => {
    await mount('/kassa/3')
    expect(navItem('Invoer').querySelector('a')?.classList.contains('active')).toBe(true)
    expect(navItem('Meer').querySelector('a')?.classList.contains('active')).toBe(false)
    expect(isMorePath('/kassa')).toBe(false)
    act(() => root.unmount())
    container.remove()

    await mount('/kassax')
    expect(navItem('Invoer').querySelector('a')?.classList.contains('active')).toBe(false)
  })
})
