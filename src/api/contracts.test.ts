import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, expired, fakeStorage, json, mockFetch, tokenPair, url } from '../test/helpers'
import { contractFileError, contractsApi } from './contracts'
import { ApiError } from './http'

vi.mock('../auth/secureStorage', async () => {
  const { fakeStorage } = await import('../test/helpers')
  return { getSecureStorage: () => fakeStorage.adapter }
})

beforeEach(() => {
  clearAccessToken()
  setAccessToken('hwa_old', 900)
  fakeStorage.reset('hwr_old')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('contracten-API', () => {
  it('GET /contracts met Bearer-token, zonder cookies, en altijd lijsten', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { can_reanalyse: true }))

    const res = await contractsApi.list()

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/contracts`)
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(call[1]?.credentials).toBe('omit')
    expect(res).toEqual({ contracts: [], expiry_alerts: [], can_reanalyse: true, limit_notice: '', subscription: null })
  })

  it('detail, status, opnieuw analyseren en verwijderen op de juiste routes', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(async () => json(200, {}))

    await contractsApi.detail(12)
    await contractsApi.status(12)
    await contractsApi.reanalyse(12)
    await contractsApi.remove(12)

    const calls = fetchMock.mock.calls.map((c) => [c[1]?.method ?? 'GET', url(c)])
    expect(calls).toEqual([
      ['GET', `${BASE}/contracts/12`],
      ['GET', `${BASE}/contracts/12/status`],
      ['POST', `${BASE}/contracts/12/reanalyse`],
      ['POST', `${BASE}/contracts/12/delete`],
    ])
  })

  it('404 en de analyselimiet worden een ApiError met code', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(404, { code: 'hw_contract_not_found', message: 'Contract niet gevonden.', data: { status: 404 } }))
      .mockResolvedValueOnce(json(403, { code: 'hw_contract_analysis_limit', message: 'Je analyselimiet is bereikt.', data: { status: 403 } }))

    const notFound = await contractsApi.detail(1).catch((e: unknown) => e)
    const limit = await contractsApi.reanalyse(1).catch((e: unknown) => e)

    expect(notFound).toBeInstanceOf(ApiError)
    expect((notFound as ApiError).status).toBe(404)
    expect((limit as ApiError).code).toBe('hw_contract_analysis_limit')
  })

  const uploaded = { contract_id: 42, status: 'processing', error: '', analyzed_at: null, contract: { id: 42 } }
  const pdf = () => new File(['%PDF-1.4'], 'huur.pdf', { type: 'application/pdf' })

  it('POST /contracts als multipart: FormData zonder eigen Content-Type, met Bearer-token', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(202, uploaded))

    const res = await contractsApi.upload({ file: pdf(), name: '  Huur pand ', type: 'Huur' }, 'token-1')

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/contracts`)
    expect(call[1]?.method).toBe('POST')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect((call[1]?.headers as Record<string, string>)['Content-Type']).toBeUndefined()
    const form = call[1]?.body as FormData
    expect(form).toBeInstanceOf(FormData)
    expect((form.get('contract_bestand') as File).name).toBe('huur.pdf')
    expect(form.get('contract_naam')).toBe('Huur pand')
    expect(form.get('contract_type')).toBe('Huur')
    expect(form.get('upload_token')).toBe('token-1')
    expect(res.contract_id).toBe(42)
  })

  it('zonder naam geen contract_naam (de server neemt de bestandsnaam)', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(202, uploaded))
    await contractsApi.upload({ file: pdf(), name: '   ' }, 'token-1')
    expect((fetchMock.mock.calls[0][1]?.body as FormData).has('contract_naam')).toBe(false)
  })

  it('upload na 401: één refresh en dezelfde FormData opnieuw', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(401, expired))
      .mockResolvedValueOnce(json(200, tokenPair(1)))
      .mockResolvedValueOnce(json(202, uploaded))

    await contractsApi.upload({ file: pdf() }, 'token-1')

    const [first, refresh, retry] = fetchMock.mock.calls
    expect(url(refresh)).toBe(`${BASE}/auth/refresh`)
    expect(auth(retry)).toBe('Bearer hwa_new1')
    expect(retry[1]?.body).toBe(first[1]?.body)
    expect((retry[1]?.headers as Record<string, string>)['Content-Type']).toBeUndefined()
  })

  it('veldfout van de server komt in fields.contract_bestand', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(400, { code: 'hw_contract_invalid', message: 'Alleen PDF, DOCX en TXT bestanden zijn toegestaan.', data: { status: 400, fields: { contract_bestand: 'Alleen PDF, DOCX en TXT bestanden zijn toegestaan.' } } }),
    )
    const err = (await contractsApi.uploadWithRecovery({ file: pdf() }).catch((e: unknown) => e)) as ApiError
    expect(err.fields?.contract_bestand).toContain('Alleen PDF')
    // Een 4xx betekent: niet aangemaakt. Dus niet terugzoeken.
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('netwerkfout bij uploaden: terugzoeken met hetzelfde upload_token tot het contract er is', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(json(404, { code: 'hw_contract_not_found', message: 'Upload kon niet worden teruggevonden.', data: { status: 404 } }))
      .mockResolvedValueOnce(json(200, { ...uploaded, status: 'completed' }))

    const res = await contractsApi.uploadWithRecovery({ file: pdf() }, { delayMs: 0 })

    expect(res).toMatchObject({ contract_id: 42, status: 'completed' })
    const token = (fetchMock.mock.calls[0][1]?.body as FormData).get('upload_token')
    expect(token).toMatch(/^[a-z0-9-]{16,}$/)
    const recoverCalls = fetchMock.mock.calls.slice(1)
    expect(recoverCalls).toHaveLength(2)
    for (const call of recoverCalls) {
      expect(url(call)).toBe(`${BASE}/contracts/recover?upload_token=${token}`)
      expect(call[1]?.method).toBe('GET')
    }
  })

  it('niet terug te vinden: na de pogingen de oorspronkelijke fout', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(504, { code: 'http_504', message: 'Gateway time-out' }))
      .mockImplementation(async () => json(404, { code: 'hw_contract_not_found', message: 'Upload kon niet worden teruggevonden.', data: { status: 404 } }))

    const err = (await contractsApi.uploadWithRecovery({ file: pdf() }, { attempts: 3, delayMs: 0 }).catch((e: unknown) => e)) as ApiError

    expect(err.status).toBe(504)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('elke upload krijgt een eigen upload_token', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(async () => json(202, uploaded))
    await contractsApi.uploadWithRecovery({ file: pdf() })
    await contractsApi.uploadWithRecovery({ file: pdf() })
    const tokens = fetchMock.mock.calls.map((c) => (c[1]?.body as FormData).get('upload_token'))
    expect(tokens[0]).not.toBe(tokens[1])
  })

  it('controle vooraf met de teksten van de server', () => {
    expect(contractFileError(null)).toBe('Upload een PDF, DOCX of TXT bestand.')
    expect(contractFileError({ name: 'scan.jpg', size: 100 })).toBe('Alleen PDF, DOCX en TXT bestanden zijn toegestaan.')
    expect(contractFileError({ name: 'zonder-extensie', size: 100 })).toBe('Alleen PDF, DOCX en TXT bestanden zijn toegestaan.')
    expect(contractFileError({ name: 'Groot.PDF', size: 10 * 1024 * 1024 + 1 })).toBe('Upload een bestand van maximaal 10 MB.')
    expect(contractFileError({ name: 'leeg.txt', size: 0 })).toBe('Upload een bestand van maximaal 10 MB.')
    expect(contractFileError({ name: 'contract.docx', size: 10 * 1024 * 1024 })).toBeNull()
  })

  it('preview: GET /contracts/{id}/preview geeft de bytes, met Bearer-token', async () => {
    const fetchMock = mockFetch()
    const bytes = new TextEncoder().encode('%PDF-1.4 test')
    fetchMock.mockResolvedValueOnce(new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/pdf' } }))

    const data = await contractsApi.preview(12)

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/contracts/12/preview`)
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(call[1]?.credentials).toBe('omit')
    expect(new TextDecoder().decode(data)).toBe('%PDF-1.4 test')
  })

  it('preview: een fout (422 voor een TXT) blijft JSON en wordt een ApiError', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(422, { code: 'hw_contract_preview_unavailable', message: 'Voor dit bestandstype is geen preview beschikbaar.', data: { status: 422 } }),
    )
    const err = (await contractsApi.preview(12).catch((e: unknown) => e)) as ApiError
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(422)
    expect(err.code).toBe('hw_contract_preview_unavailable')
  })

  it('preview na 401: één refresh en dan de bytes', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(401, expired))
      .mockResolvedValueOnce(json(200, tokenPair(1)))
      .mockResolvedValueOnce(new Response(new TextEncoder().encode('%PDF'), { status: 200 }))

    const data = await contractsApi.preview(12)

    expect(url(fetchMock.mock.calls[1])).toBe(`${BASE}/auth/refresh`)
    expect(auth(fetchMock.mock.calls[2])).toBe('Bearer hwa_new1')
    expect(new TextDecoder().decode(data)).toBe('%PDF')
  })

  it('voorbeelden: lijst (altijd een array), detail en PDF op de juiste routes', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(200, {}))
      .mockResolvedValueOnce(json(200, { example: { key: 'goed' }, analysis: {} }))
      .mockResolvedValueOnce(new Response(new TextEncoder().encode('%PDF'), { status: 200 }))

    expect(await contractsApi.examples()).toEqual([])
    await contractsApi.example('goed')
    await contractsApi.examplePreview('goed')

    expect(fetchMock.mock.calls.map((c) => url(c))).toEqual([
      `${BASE}/contracts/examples`,
      `${BASE}/contracts/examples/goed`,
      `${BASE}/contracts/examples/goed/preview`,
    ])
  })
})

