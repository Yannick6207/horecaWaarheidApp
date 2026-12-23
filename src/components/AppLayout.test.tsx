import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MorePage } from '../pages/MorePage'
import { AppLayout } from './AppLayout'
import { isMorePath, MORE_ITEMS } from './navigation'
import { resetPosAvailability } from './usePosAvailable'

const auth = vi.hoisted(() => ({ user: null as unknown }))
const pos = vi.hoisted(() => ({ providers: vi.fn() }))

vi.mock('../api/pos', () => ({ posApi: { providers: pos.providers } }))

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
    expect(wide).toEqual(['Dashboard', 'Invoer', 'Contracten', 'Adviezen', 'Rapporten', 'Bedrijfsprofiel', 'Kassakoppeling', 'Instellingen', 'Abonnement', 'Assistent'])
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

  it('het scherm Meer linkt naar adviezen, rapporten, profiel, kassakoppeling, instellingen en abonnement', async () => {
    await mount('/meer')

    const links = Array.from(container.querySelectorAll('.more-list a'))
    expect(links.map((a) => a.getAttribute('href'))).toEqual(MORE_ITEMS.map((item) => item.to))
    expect(links.map((a) => a.querySelector('strong')?.textContent)).toEqual(['Adviezen', 'Rapporten', 'Bedrijfsprofiel', 'Kassakoppeling', 'Instellingen', 'Abonnement'])
    expect(navItem('Meer').querySelector('a')?.classList.contains('active')).toBe(true)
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

  it('Kassakoppeling ontbreekt in zijbalk en Meer zolang er geen kassa te koppelen is', async () => {
    pos.providers.mockResolvedValue({ can_use: true, providers: [] })
    await mount('/meer')

    const labels = Array.from(container.querySelectorAll('.layout-nav li')).map((li) => li.textContent)
    expect(labels).not.toContain('Kassakoppeling')
    expect(labels).toContain('Abonnement')
    expect(Array.from(container.querySelectorAll('.more-list a')).map((a) => a.getAttribute('href'))).toEqual(['/adviezen', '/rapporten', '/profiel', '/instellingen', '/abonnement'])
    // Navigatie en Meer delen één verzoek.
    expect(pos.providers).toHaveBeenCalledTimes(1)
  })

  it('Kassakoppeling ontbreekt als het ophalen van de kassa\'s mislukt, en wordt later opnieuw geprobeerd', async () => {
    pos.providers.mockRejectedValueOnce(new Error('netwerk'))
    await mount('/meer')
    expect(Array.from(container.querySelectorAll('.more-list strong')).map((el) => el.textContent)).not.toContain('Kassakoppeling')

    act(() => root.unmount())
    container.remove()
    await mount('/meer')
    expect(Array.from(container.querySelectorAll('.more-list strong')).map((el) => el.textContent)).toContain('Kassakoppeling')
    expect(pos.providers).toHaveBeenCalledTimes(2)
  })

  it('/kassa valt onder Meer, ook als het item verborgen is', () => {
    expect(isMorePath('/kassa')).toBe(true)
    expect(isMorePath('/kassa/3')).toBe(true)
  })
})
