import { beforeEach, describe, expect, it, vi } from 'vitest'
import { posApi } from '../api/pos'
import { posAvailable, resetPosAvailability } from './usePosAvailable'

vi.mock('../api/pos', () => ({ posApi: { providers: vi.fn() } }))

const providers = vi.mocked(posApi.providers)

beforeEach(() => {
  resetPosAvailability()
  providers.mockReset()
})

describe('posAvailable', () => {
  it('één verzoek per gebruiker; true met minstens één kassa', async () => {
    providers.mockResolvedValue({ can_use: true, providers: [{ id: 'test_oauth', label: 'Testkassa (inloggen)', auth: 'oauth', fields: [], icon: null }] })
    expect(await posAvailable(1)).toBe(true)
    expect(await posAvailable(1)).toBe(true)
    expect(providers).toHaveBeenCalledTimes(1)
    providers.mockResolvedValue({ can_use: true, providers: [] })
    expect(await posAvailable(2)).toBe(false)
    expect(providers).toHaveBeenCalledTimes(2)
  })

  it('mislukt verzoek telt als niet beschikbaar en wordt de volgende keer opnieuw geprobeerd', async () => {
    providers.mockRejectedValueOnce(new Error('netwerk'))
    expect(await posAvailable(1)).toBe(false)
    providers.mockResolvedValueOnce({ can_use: true, providers: [{ id: 'test_oauth', label: 'Testkassa (inloggen)', auth: 'oauth', fields: [], icon: null }] })
    expect(await posAvailable(1)).toBe(true)
    expect(providers).toHaveBeenCalledTimes(2)
  })
})
