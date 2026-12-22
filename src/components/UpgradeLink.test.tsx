import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sitePage } from '../config'
import { openExternal } from '../native/openExternal'
import { getPlatform } from '../platform'
import { UpgradeLink } from './UpgradeLink'

vi.mock('../native/openExternal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../native/openExternal')>()),
  openExternal: vi.fn(),
}))
vi.mock('../platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform')>()),
  getPlatform: vi.fn(() => 'web'),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

async function mount(element: React.ReactNode) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(element)
  })
}

beforeEach(() => {
  vi.mocked(openExternal).mockReset()
  vi.mocked(getPlatform).mockReturnValue('web')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('UpgradeLink', () => {
  it.each(['web', 'tauri'] as const)('%s: knop naar de abonnementenpagina; een vreemde URL wordt de vaste pagina', async (platform) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    await mount(<UpgradeLink url="https://example.com/kopen" />)

    const button = container.querySelector('button')!
    expect(button.textContent).toBe('Bekijk abonnementen op de website')
    await act(async () => button.click())
    expect(openExternal).toHaveBeenCalledWith(sitePage('abonnementen'))
  })

  it('gebruikt een URL van de eigen website en een eigen label', async () => {
    await mount(<UpgradeLink label="Bekijk abonnementen" url={sitePage('abonnementen') + '?plan=plus'} />)

    await act(async () => container.querySelector('button')!.click())
    expect(openExternal).toHaveBeenCalledWith(sitePage('abonnementen') + '?plan=plus')
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: niets (besluit open vraag 2)', async (platform) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    await mount(<UpgradeLink />)

    expect(container.innerHTML).toBe('')
  })
})
