import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { posApi, type PosOauthStatus } from '../api/pos'
import { openExternal } from '../native/openExternal'
import { usePosOauth } from './usePosOauth'

vi.mock('../api/pos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/pos')>()),
  posApi: { oauthStart: vi.fn(), oauthStatus: vi.fn() },
}))
vi.mock('../native/openExternal', () => ({ openExternal: vi.fn() }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(posApi)
const pending: PosOauthStatus = { status: 'pending', error: null, connection: null, test: null, expires_at: null }

let root: Root
let container: HTMLDivElement
let hook: ReturnType<typeof usePosOauth>
const onDone = vi.fn()
const onError = vi.fn()

function Probe() {
  hook = usePosOauth({ onDone, onError })
  return <p>{hook.flow.kind}</p>
}

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(async () => {
  vi.useFakeTimers()
  onDone.mockReset()
  onError.mockReset()
  api.oauthStart.mockReset().mockResolvedValue({ session_id: 's1', start_url: 'https://horecawaarheid.nl/?hw_pos_oauth=start', expires_at: new Date(Date.now() + 60_000).toISOString(), poll_interval: 2 })
  api.oauthStatus.mockReset().mockResolvedValue(pending)
  vi.mocked(openExternal).mockReset().mockResolvedValue(undefined)
  container = document.createElement('div')
  root = createRoot(container)
  await act(async () => root.render(<Probe />))
})

afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
})

describe('usePosOauth', () => {
  it('vraagt elke poll_interval de stand op tot die klaar is', async () => {
    await act(async () => {
      await hook.start({ provider: 'test_oauth', label: '' })
    })
    expect(container.textContent).toBe('waiting')
    expect(api.oauthStatus).not.toHaveBeenCalled()

    await tick(2000)
    expect(api.oauthStatus).toHaveBeenCalledTimes(1)
    await tick(2000)
    expect(api.oauthStatus).toHaveBeenCalledTimes(2)

    api.oauthStatus.mockResolvedValueOnce({ ...pending, status: 'failed', error: { code: 'hw_pos_oauth_failed', message: 'Mislukt.' } })
    await tick(2000)
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }))
    expect(container.textContent).toBe('idle')

    await tick(10_000)
    expect(api.oauthStatus).toHaveBeenCalledTimes(3)
  })

  it('een netwerkfout tijdens het wachten: gewoon verder; na het verlopen: expired', async () => {
    await act(async () => {
      await hook.start({ provider: 'test_oauth', label: '' })
    })
    api.oauthStatus.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding.'))
    await tick(2000)
    expect(onError).not.toHaveBeenCalled()
    expect(container.textContent).toBe('waiting')

    // 60 s sessie + 15 s speling.
    await tick(80_000)
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'expired' }))
    expect(container.textContent).toBe('idle')
  })

  it('een sessie die niet meer bestaat (404) stopt met een fout', async () => {
    await act(async () => {
      await hook.start({ connection_id: 7 })
    })
    api.oauthStatus.mockRejectedValueOnce(new ApiError(404, 'hw_pos_oauth_session_not_found', 'Deze inlogsessie bestaat niet (meer).'))
    await tick(2000)
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ status: 404 }))
    expect(container.textContent).toBe('idle')
    await tick(10_000)
    expect(api.oauthStatus).toHaveBeenCalledTimes(1)
  })

  it('stopt als het scherm sluit', async () => {
    await act(async () => {
      await hook.start({ provider: 'test_oauth', label: '' })
    })
    act(() => root.unmount())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(api.oauthStatus).not.toHaveBeenCalled()
    // afterEach unmount mag geen fout geven.
    root = createRoot(document.createElement('div'))
  })
})
