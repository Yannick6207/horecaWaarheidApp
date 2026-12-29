import { beforeEach, describe, expect, it, vi } from 'vitest'
import { canRecognizeText, normalizeLines, OcrError, recognizeText, toOcrError } from './textRecognition'
import { canScanDocument, scanDocument, ScanError } from './documentScan'
import { readBlob } from './hwScanner'

const scanner = vi.hoisted(() => ({ recognizeText: vi.fn(), scanDocument: vi.fn(), isScannerAvailable: vi.fn() }))
const tauri = vi.hoisted(() => ({ invoke: vi.fn() }))

vi.mock('@capacitor/core', () => ({ registerPlugin: () => scanner }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: tauri.invoke }))
vi.mock('../platform', () => ({ getPlatform: () => 'web' }))

const image = new Blob(['bon'], { type: 'image/jpeg' })
const line = { text: ' Totaal 12,50 ', confidence: 0.9, box: { x: 0.1, y: 0.5, width: 0.4, height: 0.02 } }

beforeEach(() => {
  scanner.recognizeText.mockReset()
  scanner.scanDocument.mockReset()
  scanner.isScannerAvailable.mockReset()
  tauri.invoke.mockReset()
})

describe('normalizeLines', () => {
  it('maakt van elk antwoord dezelfde regels: getrimd, zonder lege regels, kaders op 0..1', () => {
    expect(
      normalizeLines([line, { text: '  ', confidence: 1, box: line.box }, { text: 'x', confidence: null, box: { x: -1, y: 2, width: 0.5, height: Number.NaN } }, null]),
    ).toEqual([
      { text: 'Totaal 12,50', confidence: 0.9, box: line.box },
      { text: 'x', confidence: null, box: { x: 0, y: 1, width: 0.5, height: 0 } },
    ])
    expect(normalizeLines('geen lijst')).toEqual([])
  })
})

describe('recognizeText', () => {
  it('browser: niet beschikbaar, de gebruiker vult zelf in', async () => {
    expect(canRecognizeText('web')).toBe(false)
    await expect(recognizeText(image, 'web')).rejects.toMatchObject({ code: 'ocr_unavailable' })
    expect(scanner.recognizeText).not.toHaveBeenCalled()
  })

  it.each(['capacitor-android', 'capacitor-ios'] as const)('%s: via de plugin, als base64', async (platform) => {
    scanner.recognizeText.mockResolvedValue({ engine: 'mlkit', lines: [line] })
    const result = await recognizeText(image, platform)
    expect(scanner.recognizeText).toHaveBeenCalledWith({ data: btoa('bon') })
    expect(result).toEqual({ engine: 'mlkit', lines: [{ ...line, text: 'Totaal 12,50' }] })
  })

  it('Tauri: command recognize_text met de bytes als ruwe body', async () => {
    tauri.invoke.mockResolvedValue({ engine: 'windows-ocr', lines: [{ ...line, confidence: null }] })
    const result = await recognizeText(image, 'tauri')
    expect(tauri.invoke).toHaveBeenCalledWith('recognize_text', new Uint8Array(new TextEncoder().encode('bon')))
    expect(result.lines[0].confidence).toBeNull()
  })

  it('fouten worden vaste codes (Tauri: tekst, Capacitor: error.code)', async () => {
    tauri.invoke.mockRejectedValue('ocr_unavailable')
    await expect(recognizeText(image, 'tauri')).rejects.toMatchObject({ code: 'ocr_unavailable' })
    scanner.recognizeText.mockRejectedValue(Object.assign(new Error('x'), { code: 'image_unreadable' }))
    await expect(recognizeText(image, 'capacitor-ios')).rejects.toMatchObject({ code: 'image_unreadable' })
    expect(toOcrError(new Error('onbekend')).code).toBe('ocr_failed')
    expect(toOcrError(new OcrError('invalid_image')).message).toBe('Dit bestand is geen geldige afbeelding.')
  })

  it('leeg bestand: invalid_image zonder de engine te roepen', async () => {
    await expect(recognizeText(new Blob([]), 'tauri')).rejects.toMatchObject({ code: 'invalid_image' })
    expect(tauri.invoke).not.toHaveBeenCalled()
  })
})

describe('documentScan', () => {
  it('alleen op iOS en Android, en alleen als de scanner er is', async () => {
    expect(await canScanDocument('web')).toBe(false)
    expect(await canScanDocument('tauri')).toBe(false)
    scanner.isScannerAvailable.mockResolvedValueOnce({ available: false })
    expect(await canScanDocument('capacitor-android')).toBe(false)
    scanner.isScannerAvailable.mockResolvedValueOnce({ available: true })
    expect(await canScanDocument('capacitor-ios')).toBe(true)
    scanner.isScannerAvailable.mockRejectedValueOnce(new Error('geen plugin'))
    expect(await canScanDocument('capacitor-android')).toBe(false)
  })

  it('geeft de pagina’s als JPEG-blobs, null bij annuleren', async () => {
    scanner.scanDocument.mockResolvedValueOnce({ cancelled: false, pages: [{ data: btoa('p1'), mimeType: 'image/jpeg' }] })
    const pages = await scanDocument({ maxPages: 1 }, 'capacitor-android')
    expect(scanner.scanDocument).toHaveBeenCalledWith({ maxPages: 1 })
    expect(pages).toHaveLength(1)
    expect(new TextDecoder().decode(await readBlob(pages![0]))).toBe('p1')
    expect(pages![0].type).toBe('image/jpeg')

    scanner.scanDocument.mockResolvedValueOnce({ cancelled: true, pages: [] })
    expect(await scanDocument({ maxPages: 1 }, 'capacitor-ios')).toBeNull()
  })

  it('fouten: scanner_unavailable of scan_failed', async () => {
    await expect(scanDocument({ maxPages: 1 }, 'tauri')).rejects.toBeInstanceOf(ScanError)
    scanner.scanDocument.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'scanner_unavailable' }))
    await expect(scanDocument({ maxPages: 1 }, 'capacitor-android')).rejects.toMatchObject({ code: 'scanner_unavailable' })
    scanner.scanDocument.mockResolvedValueOnce({ cancelled: false, pages: [] })
    await expect(scanDocument({ maxPages: 1 }, 'capacitor-android')).rejects.toMatchObject({ code: 'scan_failed' })
  })
})
