import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MorePage } from '../pages/MorePage'
import { AppLayout } from './AppLayout'
import { isMorePath, MORE_ITEMS } from './navigation'

vi.mock('../auth/authContext', async () => {
  const { me } = await import('../test/helpers')
  return { useAuth: () => ({ user: me, logout: vi.fn() }) }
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

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('navigatie', () => {
  it('onderbalk op de telefoon: Dashboard, Invoer, Contracten, Assistent en Meer; de rest alleen in de zijbalk', async () => {
    await mount('/dashboard')

    const items = Array.from(container.querySelectorAll('.layout-nav li'))
    const narrow = items.filter((li) => !li.classList.contains('nav-item-wide')).map((li) => li.textContent)
    const wide = items.filter((li) => !li.classList.contains('nav-item-narrow')).map((li) => li.textContent)
    expect(narrow).toEqual(['Dashboard', 'Invoer', 'Contracten', 'Assistent', 'Meer'])
    expect(wide).toEqual(['Dashboard', 'Invoer', 'Contracten', 'Adviezen', 'Rapporten', 'Bedrijfsprofiel', 'Instellingen', 'Abonnement', 'Assistent'])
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

  it('het scherm Meer linkt naar adviezen, rapporten, profiel, instellingen en abonnement', async () => {
    await mount('/meer')

    const links = Array.from(container.querySelectorAll('.more-list a'))
    expect(links.map((a) => a.getAttribute('href'))).toEqual(MORE_ITEMS.map((item) => item.to))
    expect(links.map((a) => a.querySelector('strong')?.textContent)).toEqual(['Adviezen', 'Rapporten', 'Bedrijfsprofiel', 'Instellingen', 'Abonnement'])
    expect(navItem('Meer').querySelector('a')?.classList.contains('active')).toBe(true)
  })
})
