import { describe, expect, it, vi } from 'vitest'
import { documentFileError, readDocument, sha256, sha256Hex, usableTextLayer, type PdfPage } from './documentText'
import { OcrError, type OcrLine } from '../native/textRecognition'

vi.mock('../platform', () => ({ getPlatform: () => 'tauri' }))

const box = { x: 0, y: 0, width: 1, height: 0.02 }
const lines = (...texts: string[]): OcrLine[] => texts.map((text) => ({ text, confidence: 1, box }))

const photo = new File(['jpg'], 'bon.jpg', { type: 'image/jpeg' })
const pdf = new File(['%PDF'], 'bon.pdf', { type: 'application/pdf' })

describe('documentFileError', () => {
  it('foto’s en PDF tot 20 MB', () => {
    expect(documentFileError(photo)).toBeNull()
    expect(documentFileError(pdf)).toBeNull()
    expect(documentFileError(new File(['x'], 'IMG_1.HEIC'))).toBeNull()
    expect(documentFileError(new File([], 'leeg.jpg', { type: 'image/jpeg' }))).toBe('Dit bestand is leeg.')
    expect(documentFileError(new File(['x'], 'bon.docx'))).toBe('Kies een foto (JPG, PNG, HEIC) of een PDF.')
    const big = { size: 21 * 1024 * 1024, type: 'image/jpeg', name: 'groot.jpg' } as unknown as File
    expect(documentFileError(big)).toBe('Dit bestand is groter dan 20 MB.')
  })
})

describe('readDocument', () => {
  it('foto: tekstherkenning', async () => {
    const recognize = vi.fn().mockResolvedValue({ engine: 'windows-ocr', lines: lines('Totaal 1,00') })
    const pages = await readDocument(photo, { maxPages: 1, recognize })
    expect(recognize).toHaveBeenCalledWith(photo, 'tauri')
    expect(pages).toEqual([{ image: photo, result: { engine: 'windows-ocr', lines: lines('Totaal 1,00') }, error: null }])
  })

  it('foto die niet te lezen is: fout per pagina, geen exception', async () => {
    const recognize = vi.fn().mockRejectedValue('ocr_unavailable')
    const [page] = await readDocument(photo, { maxPages: 1, recognize })
    expect(page.result).toBeNull()
    expect(page.error).toBeInstanceOf(OcrError)
    expect(page.error?.code).toBe('ocr_unavailable')
  })

  it('PDF met tekstlaag: geen tekstherkenning nodig', async () => {
    const image = new Blob(['render'])
    const readPdf = vi.fn().mockResolvedValue([{ image, textLines: lines('Sligro', 'Totaal 12,50', 'Btw 21% 2,17') }] satisfies PdfPage[])
    const recognize = vi.fn()
    const [page] = await readDocument(pdf, { maxPages: 1, recognize, readPdf })
    expect(recognize).not.toHaveBeenCalled()
    expect(page.result?.engine).toBe('pdf-text')
    expect(page.image).toBe(image)
  })

  it('PDF zonder tekstlaag (gescand): de pagina als afbeelding herkennen', async () => {
    const image = new Blob(['render'])
    const readPdf = vi.fn().mockResolvedValue([{ image, textLines: lines('Logo') }] satisfies PdfPage[])
    const recognize = vi.fn().mockResolvedValue({ engine: 'mlkit', lines: lines('Totaal 3,00') })
    const [page] = await readDocument(pdf, { maxPages: 1, recognize, readPdf })
    expect(recognize).toHaveBeenCalledWith(image, 'tauri')
    expect(page.result?.engine).toBe('mlkit')
  })

  it('kapotte PDF: melding, geen exception', async () => {
    const readPdf = vi.fn().mockRejectedValue(new Error('Invalid PDF'))
    const [page] = await readDocument(pdf, { maxPages: 1, readPdf, recognize: vi.fn() })
    expect(page.error?.code).toBe('image_unreadable')
    expect(page.error?.message).toBe('Deze PDF kon niet worden geopend.')
  })

  it('meerdere scans: hoogstens maxPages', async () => {
    const recognize = vi.fn().mockResolvedValue({ engine: 'mlkit', lines: [] })
    const pages = await readDocument([photo, photo, photo], { maxPages: 2, recognize })
    expect(pages).toHaveLength(2)
  })

  it('tekstlaag telt alleen met genoeg regels en een cijfer', () => {
    expect(usableTextLayer(lines('a', 'b', 'c'))).toBe(false)
    expect(usableTextLayer(lines('a', 'b'))).toBe(false)
    expect(usableTextLayer(lines('a', 'b', '1'))).toBe(true)
  })
})

describe('sha256', () => {
  it('eigen implementatie volgens de testvectoren', () => {
    const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    expect(hex(sha256(new Uint8Array()))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(hex(sha256(new TextEncoder().encode('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(hex(sha256(new TextEncoder().encode('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')))).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    )
    expect(hex(sha256(new Uint8Array(1000).fill(0x61)))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3')
  })

  it('sha256Hex geeft hetzelfde als crypto.subtle', async () => {
    const data = new TextEncoder().encode('bon').buffer as ArrayBuffer
    expect(await sha256Hex(data)).toBe(Array.from(sha256(new Uint8Array(data)), (b) => b.toString(16).padStart(2, '0')).join(''))
  })
})
