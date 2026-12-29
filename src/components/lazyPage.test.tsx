import { act, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { lazyPage } from './lazyPage'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

async function render(Page: ReturnType<typeof lazyPage>) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => root.render(<Page />))
}

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('lazyPage', () => {
  it('toont eerst de laadtekst en daarna het scherm', async () => {
    let resolve!: (module: { Screen: ComponentType }) => void
    const Page = lazyPage(() => new Promise<{ Screen: ComponentType }>((r) => (resolve = r)), (m) => m.Screen, 'Kosten laden…')
    await render(Page)
    expect(container.textContent).toContain('Kosten laden…')
    await act(async () => resolve({ Screen: () => <p>Het scherm</p> }))
    expect(container.textContent).toContain('Het scherm')
  })

  it('mislukt laden: melding met opnieuw laden', async () => {
    const Page = lazyPage(() => Promise.reject(new Error('chunk 404')), () => () => null, 'Kosten laden…')
    await render(Page)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(container.textContent).toContain('Dit scherm kon niet geladen worden.')
    expect(container.querySelector('button')?.textContent).toBe('Opnieuw laden')
  })
})
