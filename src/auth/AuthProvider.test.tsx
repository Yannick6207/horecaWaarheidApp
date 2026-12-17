import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeStorage, json, me, mockFetch, tokenPair } from '../test/helpers'
import { clearAccessToken } from './accessToken'
import { useAuth } from './authContext'
import { AuthProvider } from './AuthProvider'

vi.mock('./secureStorage', async () => {
  const { fakeStorage } = await import('../test/helpers')
  return { getSecureStorage: () => fakeStorage.adapter }
})

// React 19: act() in tests toestaan.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let seen: ReturnType<typeof useAuth> | null = null
function Probe() {
  seen = useAuth()
  return null
}

let container: HTMLDivElement
let root: Root

async function mount() {
  container = document.createElement('div')
  root = createRoot(container)
  await act(async () => {
    root.render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    )
  })
  // restoreSession en /me laten afronden
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

beforeEach(() => {
  clearAccessToken()
  seen = null
})

afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

describe('AuthProvider bij het opstarten', () => {
  it('geen netwerk: status unreachable met melding, refresh token blijft staan', async () => {
    fakeStorage.reset('hwr_old')
    mockFetch().mockRejectedValue(new TypeError('Failed to fetch'))

    await mount()

    expect(seen?.status).toBe('unreachable')
    expect(seen?.startupError).toMatch(/Geen verbinding/)
    expect(fakeStorage.value).toBe('hwr_old')
  })

  it('opnieuw proberen met netwerk: ingelogd', async () => {
    fakeStorage.reset('hwr_old')
    const fetchMock = mockFetch()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await mount()
    expect(seen?.status).toBe('unreachable')

    fetchMock.mockResolvedValueOnce(json(200, tokenPair(1))).mockResolvedValueOnce(json(200, me))
    await act(async () => {
      seen!.retryRestore()
      await new Promise((r) => setTimeout(r, 0))
    })

    expect(seen?.status).toBe('authenticated')
    expect(fakeStorage.value).toBe('hwr_new1')
  })

  it('afgewezen refresh token: loginscherm, token gewist', async () => {
    fakeStorage.reset('hwr_old')
    mockFetch().mockResolvedValue(json(401, { code: 'hw_api_token_reused', message: 'x', data: { status: 401 } }))

    await mount()

    expect(seen?.status).toBe('unauthenticated')
    expect(fakeStorage.value).toBeNull()
  })

  it('geen refresh token: loginscherm zonder request', async () => {
    fakeStorage.reset(null)
    const fetchMock = mockFetch()

    await mount()

    expect(seen?.status).toBe('unauthenticated')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
