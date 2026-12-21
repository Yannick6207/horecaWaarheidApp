import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BASE, auth, body, fakeStorage, json, mockFetch, url } from '../test/helpers'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { deleteAccount, getDeletePreview, normalizeKvk, register, validateRegistration, type RegisterFormValues } from './account'
import { isApiError } from './http'
import { isSiteUrl } from '../native/openExternal'

vi.mock('../auth/secureStorage', async () => {
  const { fakeStorage } = await import('../test/helpers')
  return { getSecureStorage: () => fakeStorage.adapter }
})

const valid: RegisterFormValues = {
  kvk_nummer: '1234 56.78',
  contactpersoon: 'Sam',
  email: 'sam@voorbeeld.nl',
  telefoon: '',
  plaats: '',
  password: 'Sterk-wachtwoord1',
  password_confirm: 'Sterk-wachtwoord1',
}

beforeEach(() => {
  clearAccessToken()
  fakeStorage.reset('hwr_old')
})

afterEach(() => vi.unstubAllGlobals())

describe('validateRegistration', () => {
  it('accepteert geldige invoer (KvK met spaties en punten)', () => {
    expect(validateRegistration(valid, true)).toEqual({})
    expect(normalizeKvk('1234-56.78 ')).toBe('12345678')
  })

  it('geeft per veld een melding', () => {
    const errors = validateRegistration(
      { ...valid, kvk_nummer: '123', email: 'x', password: 'kort', password_confirm: 'anders', contactpersoon: ' ' },
      false,
    )
    expect(Object.keys(errors).sort()).toEqual(
      ['accepted_terms', 'contactpersoon', 'email', 'kvk_nummer', 'password', 'password_confirm'].sort(),
    )
  })
})

describe('register', () => {
  it('POST /auth/register zonder token, zonder password_confirm', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(201, { status: 'verification_pending', message: 'Check je mail.' }))

    const result = await register({ ...valid, kvk_nummer: '12345678', accepted_terms: true })

    expect(result.status).toBe('verification_pending')
    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/auth/register`)
    expect(auth(call)).toBeUndefined()
    expect(body(call)).toMatchObject({ kvk_nummer: '12345678', accepted_terms: true, device_name: 'Webbrowser' })
    expect(body(call)).not.toHaveProperty('password_confirm')
  })

  it('400 met data.fields wordt ApiError.fields', async () => {
    mockFetch().mockResolvedValueOnce(
      json(400, {
        code: 'hw_register_invalid',
        message: 'Controleer de gemarkeerde velden.',
        data: { status: 400, fields: { email: 'Er bestaat al een account met dit e-mailadres.', x: 5 } },
      }),
    )
    const error = await register({ ...valid, accepted_terms: true }).catch((e) => e)
    expect(isApiError(error) && error.fields).toEqual({ email: 'Er bestaat al een account met dit e-mailadres.' })
  })
})

describe('deleteAccount', () => {
  it('POST /account/delete met Bearer, wachtwoord en e-mail', async () => {
    setAccessToken('hwa_x', 900)
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { status: 'deleted' }))

    await deleteAccount({ password: 'geheim', confirmEmail: 'sam@voorbeeld.nl' })

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/account/delete`)
    expect(call[1]?.method).toBe('POST')
    expect(auth(call)).toBe('Bearer hwa_x')
    expect(body(call)).toEqual({ password: 'geheim', confirm_email: 'sam@voorbeeld.nl' })
  })

  it('403 fout wachtwoord: ApiError, sessie blijft bestaan', async () => {
    setAccessToken('hwa_x', 900)
    mockFetch().mockResolvedValueOnce(
      json(403, { code: 'hw_account_delete_invalid_password', message: 'Onjuist wachtwoord.', data: { status: 403 } }),
    )
    const error = await deleteAccount({ password: 'fout', confirmEmail: 'sam@voorbeeld.nl' }).catch((e) => e)
    expect(isApiError(error) && error.status).toBe(403)
    expect(fakeStorage.value).toBe('hwr_old')
  })

  it('2FA: 400 met challenge_token, daarna opnieuw met challenge_token en code', async () => {
    setAccessToken('hwa_x', 900)
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(400, {
        code: 'hw_account_delete_2fa_required',
        message: 'Code gemaild.',
        data: { status: 400, challenge_token: 'chal_123', expires_in: 600, delivery: 'email' },
      }),
    )
    fetchMock.mockResolvedValueOnce(json(200, { status: 'deleted' }))

    const error = await deleteAccount({ password: 'geheim', confirmEmail: 'sam@voorbeeld.nl' }).catch((e) => e)
    expect(isApiError(error) && error.code).toBe('hw_account_delete_2fa_required')
    expect(isApiError(error) && error.challengeToken).toBe('chal_123')
    expect(fetchMock).toHaveBeenCalledTimes(1) // 400: geen refresh, geen tweede mail

    await deleteAccount({ password: 'geheim', confirmEmail: 'sam@voorbeeld.nl', challengeToken: 'chal_123', code: '123456' })
    expect(body(fetchMock.mock.calls[1])).toEqual({
      password: 'geheim',
      confirm_email: 'sam@voorbeeld.nl',
      challenge_token: 'chal_123',
      code: '123456',
    })
  })

  it('2FA-fout met restart_two_factor', async () => {
    setAccessToken('hwa_x', 900)
    mockFetch().mockResolvedValueOnce(
      json(400, { code: 'hw_2fa_expired', message: 'Verlopen.', data: { status: 400, restart_two_factor: true } }),
    )
    const error = await deleteAccount({ password: 'geheim', confirmEmail: 'sam@voorbeeld.nl', challengeToken: 'c', code: '1' }).catch(
      (e) => e,
    )
    expect(isApiError(error) && error.restartTwoFactor).toBe(true)
  })

  it('409 minimumtermijn: deleteBlock met einddatum en termijn', async () => {
    setAccessToken('hwa_x', 900)
    mockFetch().mockResolvedValueOnce(
      json(409, {
        code: 'hw_account_delete_minimum_term_active',
        message: 'Minimumtermijn tot 30 september 2027.',
        data: {
          status: 409,
          can_delete: false,
          blocked_reason: 'minimum_term_active',
          blocked_until: '2027-09-30',
          minimum_term: { ends_at: '2027-09-30', remaining_payments: 9, amount_cents: 4900, currency: 'EUR', next_payment_at: '2027-01-01', cancellation_requested: false },
        },
      }),
    )
    const error = await deleteAccount({ password: 'geheim', confirmEmail: 'sam@voorbeeld.nl' }).catch((e) => e)
    expect(isApiError(error) && error.status).toBe(409)
    expect(isApiError(error) && error.deleteBlock).toEqual({
      reason: 'minimum_term_active',
      until: '2027-09-30',
      minimumTerm: { ends_at: '2027-09-30', remaining_payments: 9, amount_cents: 4900, currency: 'EUR', next_payment_at: '2027-01-01', cancellation_requested: false },
    })
    expect(fakeStorage.value).toBe('hwr_old')
  })
})

describe('getDeletePreview', () => {
  it('GET /account/delete-preview met Bearer', async () => {
    setAccessToken('hwa_x', 900)
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(200, {
        can_delete: false,
        blocked_reason: 'minimum_term_active',
        blocked_until: '2027-09-30',
        two_factor_required: true,
        minimum_term: { ends_at: '2027-09-30', remaining_payments: 9, amount_cents: 4900, currency: 'EUR', next_payment_at: null, cancellation_requested: true },
      }),
    )

    const preview = await getDeletePreview()

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/account/delete-preview`)
    expect(auth(call)).toBe('Bearer hwa_x')
    expect(preview).toMatchObject({ can_delete: false, blocked_reason: 'minimum_term_active', blocked_until: '2027-09-30', two_factor_required: true })
    expect(preview.minimum_term?.cancellation_requested).toBe(true)
  })

  it('oudere server zonder blokkadevelden: verwijderen mag, geen termijn', async () => {
    setAccessToken('hwa_x', 900)
    mockFetch().mockResolvedValueOnce(json(200, { can_delete: true, blocked_reason: null, two_factor_required: false }))
    expect(await getDeletePreview()).toEqual({
      can_delete: true,
      blocked_reason: null,
      blocked_until: null,
      two_factor_required: false,
      minimum_term: null,
    })
  })
})

describe('openExternal', () => {
  it('alleen URLs van de eigen website', () => {
    expect(isSiteUrl('https://horecawaarheid.nl/privacybeleid/')).toBe(true)
    expect(isSiteUrl('https://horecawaarheid.nl.evil.example/')).toBe(false)
    expect(isSiteUrl('https://evil.example/https://horecawaarheid.nl/')).toBe(false)
  })
})
