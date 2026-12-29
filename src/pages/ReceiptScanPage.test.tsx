import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { costItem, costsApi, costWeek, type CostItem, type CostsOverview, type ReceiptSaved } from '../api/costs'
import { ApiError } from '../api/http'
import { costsChangedElsewhere } from '../lib/costsStore'
import { readDocument, sha256Hex, type DocumentPage } from '../lib/documentText'
import { formatCents } from '../lib/format'
import { parseReceipt, type ReceiptDraft } from '../lib/receiptParse'
import { canScanDocument, scanDocument, ScanError } from '../native/documentScan'
import { OcrError } from '../native/textRecognition'
import { getPlatform } from '../platform'
import { ReceiptScanPage } from './ReceiptScanPage'

vi.mock('../api/costs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/costs')>()),
  costsApi: { list: vi.fn(), createReceipt: vi.fn(), confirm: vi.fn(), reopen: vi.fn() },
}))
vi.mock('../auth/authContext', async () => {
  const { me } = await import('../test/helpers')
  return { useAuth: () => ({ user: me }) }
})
vi.mock('../native/openExternal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../native/openExternal')>()),
  openExternal: vi.fn(),
}))
vi.mock('../platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform')>()),
  getPlatform: vi.fn(() => 'web'),
}))
vi.mock('../native/documentScan', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../native/documentScan')>()),
  canScanDocument: vi.fn(async () => false),
  scanDocument: vi.fn(),
}))
vi.mock('../lib/documentText', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/documentText')>()),
  readDocument: vi.fn(),
}))
vi.mock('../lib/receiptParse', async (importOriginal) => {
  const original = await importOriginal<typeof import('../lib/receiptParse')>()
  return { ...original, parseReceipt: vi.fn(original.parseReceipt) }
})
vi.mock('../lib/costsStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/costsStore')>()),
  costsChangedElsewhere: vi.fn(),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(costsApi)
const WEEK = '2026-W52'
const TODAY = '2026-12-29'
const BYTES = new Uint8Array([1, 2, 3, 4])

function overview(extra: Partial<CostsOverview> = {}): CostsOverview {
  return { items: [], pending_count: 0, total: 0, page: 1, per_page: 50, pages: 1, weeks: [], can_write: true, today: TODAY, ...extra }
}

function draft(overrides: Partial<ReceiptDraft> = {}): ReceiptDraft {
  return {
    supplier: { value: 'Groothandel De Hoek', state: 'uncertain' },
    date: { value: '2026-12-23', state: 'found' },
    documentNumber: { value: null, state: 'missing' },
    total: { value: 3819, state: 'found' },
    vatLines: [
      { rate: { value: 9, state: 'found' }, net: { value: 2000, state: 'found' }, vat: { value: 180, state: 'found' } },
      { rate: { value: 21, state: 'found' }, net: { value: 1355, state: 'derived' }, vat: { value: 284, state: 'found' } },
    ],
    credit: false,
    readable: true,
    notes: ['De gelezen datum is ouder dan vijf jaar.'],
    text: ['GROOTHANDEL DE HOEK', 'Totaal 38,19'],
    ...overrides,
  }
}

function receipt(extra: Record<string, unknown> = {}): CostItem {
  return costItem({
    id: 41,
    category: 'inkoopkosten',
    status: 'pending',
    source: 'receipt',
    supplier: 'Groothandel De Hoek',
    cost_date: '2026-12-23',
    week_key: WEEK,
    net_cents: 3355,
    vat_cents: 464,
    gross_cents: 3819,
    can_edit: true,
    can_delete: true,
    ...extra,
  })
}

function week(cents: number) {
  return costWeek({ week_key: WEEK, categories: { inkoopkosten: { leading: 'items', week_cents: cents } } })
}

function created(extra: Partial<ReceiptSaved> = {}, item: Record<string, unknown> = {}): ReceiptSaved {
  return { created: true, item: receipt(item), week: week(3355), warnings: [], ...extra }
}

const page = (overrides: Partial<DocumentPage> = {}): DocumentPage => ({
  image: new Blob([BYTES], { type: 'image/png' }),
  result: { engine: 'mlkit', lines: [{ text: 'x', confidence: 1, box: { x: 0, y: 0, width: 1, height: 0.1 } }] },
  error: null,
  ...overrides,
})

let container: HTMLDivElement
let root: Root

const text = () => (document.body.textContent ?? '').replace(/\s+/g, ' ')
const euro = (cents: number) => formatCents(cents).replace(/\s+/g, ' ')

async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })
}

async function mount() {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/kosten/bon']}>
        <ReceiptScanPage />
      </MemoryRouter>,
    )
  })
  await flush()
}

function findButton(label: string): HTMLButtonElement | undefined {
  return Array.from(document.body.querySelectorAll('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === label)
}

function button(label: string): HTMLButtonElement {
  const found = findButton(label)
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${text()}`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

const field = (name: string) => container.querySelector<HTMLInputElement & HTMLSelectElement>(`[name="${name}"]`)!

async function type(el: HTMLInputElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

async function choose(file: File) {
  const input = field('receipt-file')
  await act(async () => {
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
}

const photo = () => new File([BYTES], 'bon.png', { type: 'image/png' })

/** App op Android met scanner: de scan geeft een JPEG en de parser het concept. */
async function scanned(value: ReceiptDraft = draft()) {
  vi.mocked(getPlatform).mockReturnValue('capacitor-android')
  vi.mocked(canScanDocument).mockResolvedValue(true)
  vi.mocked(scanDocument).mockResolvedValue([new Blob([BYTES], { type: 'image/jpeg' })])
  vi.mocked(readDocument).mockResolvedValue([page()])
  vi.mocked(parseReceipt).mockReturnValue(value)
  await mount()
  await click(button('Bon scannen'))
}

async function readyToSave() {
  await type(field('category'), 'inkoopkosten')
  await click(field('checked'))
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.list.mockResolvedValue(overview())
  vi.mocked(getPlatform).mockReturnValue('web')
  vi.mocked(canScanDocument).mockReset().mockResolvedValue(false)
  vi.mocked(scanDocument).mockReset()
  vi.mocked(readDocument).mockReset()
  vi.mocked(parseReceipt).mockClear()
  vi.mocked(costsChangedElsewhere).mockClear()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('ReceiptScanPage: laden en kiezen', () => {
  it('zonder can_write: alleen de melding met de knop naar de website', async () => {
    api.list.mockResolvedValue(overview({ can_write: false }))
    await mount()
    expect(text()).toContain('Bonnen toevoegen kan met een abonnement met volledige financiële invoer.')
    expect(findButton('Bekijk abonnementen op de website')).toBeDefined()
    expect(findButton('Bestand kiezen')).toBeUndefined()
  })

  it('zonder can_write op Android: vaste melding, geen knop', async () => {
    vi.mocked(getPlatform).mockReturnValue('capacitor-android')
    api.list.mockResolvedValue(overview({ can_write: false }))
    await mount()
    expect(text()).toContain('Dit zit niet in je huidige abonnement, wel in een groter abonnement.')
    expect(findButton('Bekijk abonnementen op de website')).toBeUndefined()
  })

  it('laden mislukt: melding en opnieuw proberen', async () => {
    api.list.mockRejectedValueOnce(new ApiError(500, 'http_500', 'Serverfout.')).mockResolvedValueOnce(overview())
    await mount()
    expect(text()).toContain('Serverfout.')
    await click(button('Opnieuw proberen'))
    expect(findButton('Bestand kiezen')).toBeDefined()
  })

  it('browser: geen scanknop, wel de melding; een foto wordt niet uitgelezen en het formulier is leeg', async () => {
    vi.mocked(readDocument).mockResolvedValue([page({ result: null, error: new OcrError('ocr_unavailable') })])
    await mount()
    expect(findButton('Bon scannen')).toBeUndefined()
    expect(text()).toContain('In de browser wordt een foto niet uitgelezen')
    expect(field('receipt-file').accept).toContain('application/pdf')

    await choose(photo())

    expect(vi.mocked(readDocument).mock.calls[0][1]).toEqual({ maxPages: 1 })
    expect(text()).toContain('Deze bon is niet uitgelezen: dat kan alleen in de app. Vul de gegevens zelf in.')
    expect(field('date').value).toBe('')
    expect(field('total').value).toBe('')
    expect(container.querySelectorAll('.receipt-line')).toHaveLength(1)
    expect(container.querySelector('.receipt-mark')).toBeNull()
    expect(container.querySelector('.receipt-preview img')?.getAttribute('src')).toMatch(/^data:image\/png;base64,/)
  })

  it('een verkeerd bestand: melding, niet lezen', async () => {
    await mount()
    await choose(new File(['x'], 'bon.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
    expect(text()).toContain('Kies een foto (JPG, PNG, HEIC) of een PDF.')
    expect(readDocument).not.toHaveBeenCalled()
  })

  it('scannen mislukt: melding; annuleren doet niets', async () => {
    vi.mocked(getPlatform).mockReturnValue('capacitor-android')
    vi.mocked(canScanDocument).mockResolvedValue(true)
    vi.mocked(scanDocument).mockRejectedValueOnce(new ScanError('scan_failed')).mockResolvedValueOnce(null)
    await mount()
    await click(button('Bon scannen'))
    expect(text()).toContain('Het scannen is mislukt.')
    await click(button('Bon scannen'))
    expect(readDocument).not.toHaveBeenCalled()
    expect(vi.mocked(scanDocument).mock.calls[0][0]).toEqual({ maxPages: 1 })
  })
})

describe('ReceiptScanPage: controleren', () => {
  it('vult de gelezen velden in met labels; kostensoort blijft leeg; notes en herkende tekst staan erbij', async () => {
    await scanned()
    expect(field('category').value).toBe('')
    expect(field('date').value).toBe('2026-12-23')
    expect(field('supplier').value).toBe('Groothandel De Hoek')
    expect(field('total').value).toBe('38,19')
    expect(field('rate-1').value).toBe('21')
    expect(field('net-1').value).toBe('13,55')

    const label = (name: string) => field(name).closest('.field')?.querySelector('.receipt-mark')?.textContent
    expect(label('supplier')).toBe('Onzeker')
    expect(label('date')).toBe('Gevonden')
    expect(label('documentNumber')).toBe('Niet gevonden')
    expect(label('net-1')).toBe('Berekend')
    expect(field('supplier').classList.contains('receipt-uncertain')).toBe(true)
    expect(field('documentNumber').classList.contains('receipt-missing')).toBe(true)
    expect(text()).toContain('De gelezen datum is ouder dan vijf jaar.')
    expect(text()).toContain('Herkende tekst')
    expect(text()).toContain(`Telt mee${euro(3355)} excl. btw`)

    // Na aanpassen verdwijnt het label.
    await type(field('supplier'), 'Sligro')
    expect(label('supplier')).toBeUndefined()
  })

  it('btw-regels toevoegen en verwijderen; "Telt mee" rekent mee', async () => {
    await scanned()
    await click(button('Btw-regel toevoegen'))
    expect(container.querySelectorAll('.receipt-line')).toHaveLength(3)
    await type(field('net-2'), '10,00')
    expect(text()).toContain(`${euro(4355)} excl. btw`)
    await click(container.querySelector<HTMLButtonElement>('[aria-label="Btw-regel 1 verwijderen"]')!)
    expect(container.querySelectorAll('.receipt-line')).toHaveLength(2)
    expect(text()).toContain(`${euro(2355)} excl. btw`)
  })

  it('niet leesbaar: melding, leeg formulier en Opnieuw', async () => {
    await scanned(draft({ readable: false }))
    expect(text()).toContain('Op deze bon kon niets bruikbaars worden gelezen.')
    expect(field('total').value).toBe('')
    await click(button('Opnieuw'))
    expect(findButton('Bon scannen')).toBeDefined()
  })

  it('fout bij herkennen (bijv. Windows zonder taalpakket): melding en zelf invullen', async () => {
    vi.mocked(getPlatform).mockReturnValue('tauri')
    vi.mocked(readDocument).mockResolvedValue([page({ result: null, error: new OcrError('ocr_unavailable', 'Er is geen OCR-taalpakket geïnstalleerd.') })])
    await mount()
    expect(text()).not.toContain('In de browser')
    await choose(photo())
    expect(text()).toContain('Er is geen OCR-taalpakket geïnstalleerd. Vul de gegevens zelf in, of probeer het opnieuw.')
    expect(field('date').value).toBe('')
  })

  it('creditbon: melding en opslaan uit', async () => {
    await scanned(draft({ credit: true, total: { value: -3819, state: 'found' } }))
    expect(text()).toContain('Dit lijkt een creditbon of retour.')
    expect(button('Opslaan en bevestigen').disabled).toBe(true)
    expect(button('Bewaren in Te bevestigen').disabled).toBe(true)
  })

  it('preview die niet laadt (bijv. HEIC): melding', async () => {
    await scanned()
    await act(async () => {
      container.querySelector('.receipt-preview img')!.dispatchEvent(new Event('error'))
    })
    expect(text()).toContain('Van dit bestand kan geen voorbeeld worden getoond.')
  })
})

describe('ReceiptScanPage: opslaan', () => {
  it('zonder vinkje of kostensoort niet opslaan', async () => {
    await scanned()
    await click(button('Bewaren in Te bevestigen'))
    expect(api.createReceipt).not.toHaveBeenCalled()
    expect(text()).toContain('Kies een kostensoort.')
    expect(text()).toContain('Vink aan dat je de gegevens hebt gecontroleerd.')
  })

  it('bewaren in Te bevestigen: de body met hash en regels, daarna het klaar-scherm', async () => {
    api.createReceipt.mockResolvedValue(created({ warnings: [{ code: 'contract_overlap', contract_id: 5, contract_name: 'Inkoop', message: 'Dit telt mogelijk al mee via een contract.' }] }))
    await scanned()
    await readyToSave()
    await click(button('Bewaren in Te bevestigen'))

    const [input] = api.createReceipt.mock.calls[0]
    expect(input).toEqual({
      category: 'inkoopkosten',
      cost_date: '2026-12-23',
      net_cents: 3355,
      vat_cents: 464,
      supplier: 'Groothandel De Hoek',
      document_number: '',
      description: '',
      receipt_hash: await sha256Hex(BYTES.buffer),
      vat_lines: [
        { rate: 9, net_cents: 2000, vat_cents: 180 },
        { rate: 21, net_cents: 1355, vat_cents: 284 },
      ],
    })
    expect(api.confirm).not.toHaveBeenCalled()
    expect(text()).toContain('Groothandel De Hoek staat bij Te bevestigen.')
    expect(text()).toContain('Dit telt mogelijk al mee via een contract.')
    expect(container.querySelector('a[href="/contracten/5"]')).not.toBeNull()
    expect(container.querySelector(`a[href="/kosten?week=${WEEK}&status=pending"]`)?.textContent).toBe('Naar Kosten')
    expect(costsChangedElsewhere).toHaveBeenCalledWith(7)

    await click(button('Nog een bon'))
    expect(findButton('Bon scannen')).toBeDefined()
  })

  it('opslaan en bevestigen: handmatig weekbedrag vraagt toevoegen of vervangen', async () => {
    api.createReceipt.mockResolvedValue(created())
    api.confirm
      .mockRejectedValueOnce(
        new ApiError(409, 'hw_costs_manual_leading', 'Handmatig', {
          details: { week_key: WEEK, category: 'inkoopkosten', existing: { amount_cents: 5000 }, items: { confirmed_cents: 0, count: 0 }, result: { add_cents: 8355, replace_cents: 3355 } },
        }),
      )
      .mockResolvedValueOnce({ item: receipt({ status: 'confirmed', counts: true }), week: week(8355), warnings: [] })
    await scanned()
    await readyToSave()
    await click(button('Opslaan en bevestigen'))

    await click(button(`Toevoegen, wordt ${euro(8355)}`))
    expect(api.confirm.mock.calls[1]).toEqual([41, { resolve: 'add' }])
    expect(text()).toContain(`Groothandel De Hoek is bevestigd. Inkoopkosten in week 52 (2026): ${euro(8355)}.`)
    expect(container.querySelector(`a[href="/kosten?week=${WEEK}&status=confirmed"]`)).not.toBeNull()
  })

  it('hw_costs_busy bij bevestigen: alleen het bevestigen opnieuw, nooit opnieuw aanmaken', async () => {
    api.createReceipt.mockResolvedValue(created())
    api.confirm.mockRejectedValueOnce(new ApiError(409, 'hw_costs_busy', 'Bezet')).mockResolvedValueOnce({ item: receipt({ status: 'confirmed', counts: false }), week: week(0), warnings: [] })
    await scanned()
    await readyToSave()
    await click(button('Opslaan en bevestigen'))

    expect(text()).toContain('Deze week wordt net bijgewerkt')
    await click(button('Opnieuw proberen'))
    expect(api.createReceipt).toHaveBeenCalledTimes(1)
    expect(api.confirm).toHaveBeenCalledTimes(2)
    expect(text()).toContain('is bevestigd, maar telt niet mee')
  })

  it('geen antwoord: alles blijft staan; opnieuw proberen met dezelfde hash zet het werk voort', async () => {
    api.createReceipt.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding')).mockResolvedValueOnce(created({ created: false }))
    api.confirm.mockResolvedValue({ item: receipt({ status: 'confirmed', counts: true }), week: week(3355), warnings: [] })
    await scanned()
    await readyToSave()
    await type(field('supplier'), 'Sligro')
    await click(button('Opslaan en bevestigen'))

    expect(text()).toContain('Er kwam geen antwoord van de server. Je gegevens staan er nog.')
    expect(field('supplier').value).toBe('Sligro')
    expect(field('checked').checked).toBe(true)

    await click(button('Opnieuw proberen'))
    expect(api.createReceipt.mock.calls[1][0].receipt_hash).toBe(api.createReceipt.mock.calls[0][0].receipt_hash)
    expect(api.confirm).toHaveBeenCalledTimes(1)
    expect(text()).toContain('is bevestigd.')
  })

  it('time-out na 30 seconden telt als geen antwoord', async () => {
    api.createReceipt.mockImplementation((_input, signal) => new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))))
    await scanned()
    await readyToSave()
    vi.useFakeTimers()
    await act(async () => {
      button('Bewaren in Te bevestigen').click()
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })
    vi.useRealTimers()
    await flush()
    expect(text()).toContain('Er kwam geen antwoord van de server.')
    expect(findButton('Opnieuw proberen')).toBeDefined()
  })

  it('created false: melding per status; bij geweigerd heropenen', async () => {
    api.createReceipt.mockResolvedValue(created({ created: false }, { status: 'rejected' }))
    api.reopen.mockResolvedValue({ item: receipt(), week: week(0), warnings: [] })
    await scanned()
    await readyToSave()
    await click(button('Opslaan en bevestigen'))

    expect(api.confirm).not.toHaveBeenCalled()
    expect(text()).toContain('Deze bon was al opgeslagen en is geweigerd.')
    await click(button('Heropenen'))
    expect(api.reopen).toHaveBeenCalledWith(41)
    expect(text()).toContain('Groothandel De Hoek staat weer bij Te bevestigen.')
    expect(costsChangedElsewhere).toHaveBeenCalledTimes(2)
  })

  it('created false bij een bevestigde bon: melding, niet opnieuw bevestigen', async () => {
    api.createReceipt.mockResolvedValue(created({ created: false }, { status: 'confirmed' }))
    await scanned()
    await readyToSave()
    await click(button('Opslaan en bevestigen'))
    expect(api.confirm).not.toHaveBeenCalled()
    expect(text()).toContain('Deze bon was al opgeslagen en is bevestigd.')
  })

  it('veldfouten van de server bij het juiste veld; 403 en 429 met hun melding', async () => {
    api.createReceipt
      .mockRejectedValueOnce(new ApiError(400, 'rest_invalid_param', 'Ongeldige invoer.', { fields: { cost_date: 'De datum is te oud.', vat_lines: 'De regels kloppen niet.' } }))
      .mockRejectedValueOnce(new ApiError(403, 'hw_costs_feature_required', 'Upgrade je abonnement.'))
      .mockRejectedValueOnce(new ApiError(429, 'hw_api_rate_limited', 'Te veel verzoeken.'))
    vi.mocked(getPlatform).mockReturnValue('capacitor-ios')
    vi.mocked(readDocument).mockResolvedValue([page()])
    vi.mocked(parseReceipt).mockReturnValue(draft())
    await mount()
    await choose(photo())
    await readyToSave()

    await click(button('Bewaren in Te bevestigen'))
    expect(field('date').closest('.field')?.textContent).toContain('De datum is te oud.')
    expect(container.querySelector('.receipt-lines')?.textContent).toContain('De regels kloppen niet.')

    await click(button('Bewaren in Te bevestigen'))
    expect(text()).toContain('Dit zit niet in je huidige abonnement, wel in een groter abonnement.')
    expect(findButton('Bekijk abonnementen op de website')).toBeUndefined()

    await click(button('Bewaren in Te bevestigen'))
    expect(text()).toContain('Wacht een minuut en probeer het opnieuw.')
  })
})
