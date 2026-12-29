/**
 * Tekst uit een gekozen of gescand document halen, op het toestel. Gedeeld
 * door bonnen (stap 3) en contracten (stap 4b).
 *
 * - Afbeelding (foto, scan): tekstherkenning via src/native/textRecognition.ts.
 * - PDF met tekstlaag (bijv. een bon uit de mail): de tekst met de kaders uit
 *   pdf.js, zonder tekstherkenning. Zonder (bruikbare) tekstlaag: de pagina
 *   als afbeelding tekenen en die herkennen.
 *
 * Elke pagina heeft ook een afbeelding (voor de preview naast het formulier en
 * later voor een doorzoekbare PDF). Alles blijft in het geheugen.
 */
import { getPlatform, type Platform } from '../platform'
import { MAX_OCR_SIDE, OcrError, recognizeText, toOcrError, type OcrLine, type OcrResult } from '../native/textRecognition'
import { readBlob } from '../native/hwScanner'
import { loadPdfjs } from './pdfRender'

/** Wat de bestandskiezer toont. HEIC: iPhone-foto's. */
export const DOCUMENT_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.pdf'

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024

export interface DocumentPage {
  /** De pagina als afbeelding, of null als die niet te maken was. */
  image: Blob | null
  /** Herkende tekst, of null bij een fout. */
  result: OcrResult | null
  error: OcrError | null
}

export function isPdf(file: Blob & { name?: string }): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name ?? '')
}

function isImage(file: Blob & { name?: string }): boolean {
  return file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name ?? '')
}

/** Foutmelding bij een bestand dat we niet lezen, anders null. */
export function documentFileError(file: Blob & { name?: string }): string | null {
  if (file.size === 0) return 'Dit bestand is leeg.'
  if (file.size > MAX_DOCUMENT_BYTES) return 'Dit bestand is groter dan 20 MB.'
  if (!isPdf(file) && !isImage(file)) return 'Kies een foto (JPG, PNG, HEIC) of een PDF.'
  return null
}

/** Een tekstlaag met minder dan dit telt als "geen tekstlaag" (bijv. alleen een logo-tekst). */
const MIN_TEXT_LINES = 3

export function usableTextLayer(lines: OcrLine[]): boolean {
  return lines.length >= MIN_TEXT_LINES && lines.some((line) => /\d/.test(line.text))
}

export interface PdfPage {
  image: Blob | null
  textLines: OcrLine[]
}

/** Leest maximaal maxPages pagina's: tekstlaag met kaders (linksboven, 0..1) en een afbeelding. */
export async function readPdfPages(data: ArrayBuffer, maxPages: number): Promise<PdfPage[]> {
  const pdfjs = await loadPdfjs()
  // pdf.js neemt de buffer over; een kopie houdt het origineel bruikbaar.
  const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) })
  const doc = await task.promise
  try {
    const pages: PdfPage[] = []
    for (let number = 1; number <= Math.min(doc.numPages, maxPages); number++) {
      const page = await doc.getPage(number)
      const viewport = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      const textLines: OcrLine[] = []
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue
        const tx = pdfjs.Util.transform(viewport.transform, item.transform) as number[]
        const height = Math.hypot(tx[2], tx[3]) || item.height
        textLines.push({
          text: item.str.trim(),
          confidence: 1,
          box: {
            x: Math.min(1, Math.max(0, tx[4] / viewport.width)),
            y: Math.min(1, Math.max(0, (tx[5] - height) / viewport.height)),
            width: Math.min(1, Math.max(0, item.width / viewport.width)),
            height: Math.min(1, Math.max(0, height / viewport.height)),
          },
        })
      }

      let image: Blob | null = null
      if (typeof document !== 'undefined') {
        const scale = Math.min(3, MAX_OCR_SIDE / Math.max(viewport.width, viewport.height))
        const scaled = page.getViewport({ scale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(scaled.width)
        canvas.height = Math.floor(scaled.height)
        if (canvas.getContext('2d')) {
          await page.render({ canvas, viewport: scaled }).promise
          image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
        }
      }
      page.cleanup()
      pages.push({ image, textLines })
    }
    return pages
  } finally {
    void task.destroy()
  }
}

type Recognize = (image: Blob, platform?: Platform) => Promise<OcrResult>

async function recognizePage(image: Blob, platform: Platform, recognize: Recognize): Promise<DocumentPage> {
  try {
    return { image, result: await recognize(image, platform), error: null }
  } catch (error) {
    return { image, result: null, error: toOcrError(error) }
  }
}

/**
 * Leest een bestand of een scan. Gooit niet bij een herkenningsfout: die staat
 * per pagina in `error`, zodat de gebruiker alles zelf kan invullen.
 */
export async function readDocument(
  source: Blob | Blob[],
  options: { maxPages: number; platform?: Platform; recognize?: Recognize; readPdf?: typeof readPdfPages },
): Promise<DocumentPage[]> {
  const platform = options.platform ?? getPlatform()
  const recognize = options.recognize ?? recognizeText
  const readPdf = options.readPdf ?? readPdfPages
  const files = (Array.isArray(source) ? source : [source]).slice(0, options.maxPages)
  const pages: DocumentPage[] = []

  for (const file of files) {
    if (!isPdf(file)) {
      pages.push(await recognizePage(file, platform, recognize))
      continue
    }
    let pdfPages: PdfPage[]
    try {
      pdfPages = await readPdf(await readBlob(file), options.maxPages - pages.length)
    } catch {
      pages.push({ image: null, result: null, error: new OcrError('image_unreadable', 'Deze PDF kon niet worden geopend.') })
      continue
    }
    for (const page of pdfPages) {
      if (usableTextLayer(page.textLines)) {
        pages.push({ image: page.image, result: { engine: 'pdf-text', lines: page.textLines }, error: null })
      } else if (page.image) {
        pages.push(await recognizePage(page.image, platform, recognize))
      } else {
        pages.push({ image: null, result: null, error: new OcrError('image_unreadable', 'Deze PDF kon niet worden gelezen.') })
      }
    }
  }
  return pages.slice(0, options.maxPages)
}

/**
 * sha256 in hex van de bytes. crypto.subtle waar het kan; anders (bijv. een
 * WebView die het schema niet als veilig ziet) een eigen implementatie.
 */
export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined
  if (subtle) {
    try {
      return toHex(new Uint8Array(await subtle.digest('SHA-256', data)))
    } catch {
      // val terug op de eigen implementatie
    }
  }
  return toHex(sha256(new Uint8Array(data)))
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
  0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

/** SHA-256 volgens FIPS 180-4. */
export function sha256(message: Uint8Array): Uint8Array {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19])
  const bitLength = message.length * 8
  const padded = new Uint8Array(Math.ceil((message.length + 9) / 64) * 64)
  padded.set(message)
  padded[message.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000))
  view.setUint32(padded.length - 4, bitLength >>> 0)

  const w = new Uint32Array(64)
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0
      hh = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    h[0] += a
    h[1] += b
    h[2] += c
    h[3] += d
    h[4] += e
    h[5] += f
    h[6] += g
    h[7] += hh
  }
  const out = new Uint8Array(32)
  const outView = new DataView(out.buffer)
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i])
  return out
}
