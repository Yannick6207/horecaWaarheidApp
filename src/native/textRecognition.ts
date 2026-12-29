/**
 * Tekstherkenning op het toestel, voor bonnen (stap 3) en contracten (stap 4b).
 * Er gaat niets naar een server en niets naar schijf.
 *
 * - Android: ML Kit Text Recognition (eigen plugin HwScanner)
 * - iOS: Vision (eigen plugin HwScanner)
 * - Windows: Windows.Media.Ocr, macOS: Vision (Tauri-command recognize_text,
 *   src-tauri/src/text_recognition.rs; bytes als ruwe body, net als save_export)
 * - Browser: niet beschikbaar (OcrError ocr_unavailable); de gebruiker vult zelf in.
 *
 * Elk platform geeft hetzelfde terug: regels met tekst, zekerheid (0..1, of
 * null als de engine die niet geeft, zoals Windows) en een kader genormaliseerd
 * op 0..1 met de oorsprong linksboven. De kaders zijn nodig om een doorzoekbare
 * PDF te maken (stap 4b) en om kolommen van een bon tot rijen samen te voegen.
 */
import { getPlatform, type Platform } from '../platform'
import { toBase64 } from './saveExport'
import { HwScanner, readBlob, type NativeOcrLine } from './hwScanner'

export interface OcrBox {
  x: number
  y: number
  width: number
  height: number
}

export interface OcrLine {
  text: string
  confidence: number | null
  box: OcrBox
}

export interface OcrResult {
  /** mlkit, apple-vision, windows-ocr of pdf-text (tekstlaag van een PDF). */
  engine: string
  lines: OcrLine[]
}

export type OcrErrorCode = 'ocr_unavailable' | 'invalid_image' | 'image_unreadable' | 'ocr_failed'

export class OcrError extends Error {
  readonly code: OcrErrorCode
  constructor(code: OcrErrorCode, message = OCR_MESSAGES[code]) {
    super(message)
    this.name = 'OcrError'
    this.code = code
  }
}

export const OCR_MESSAGES: Record<OcrErrorCode, string> = {
  ocr_unavailable: 'Tekst herkennen kan op dit apparaat niet.',
  invalid_image: 'Dit bestand is geen geldige afbeelding.',
  image_unreadable: 'Deze afbeelding kon niet worden geopend.',
  ocr_failed: 'Het herkennen van de tekst is mislukt.',
}

/** Grootste zijde die we naar de engine sturen; scherp genoeg voor een bon, klein genoeg voor de bridge. */
export const MAX_OCR_SIDE = 2400

const CODES: readonly OcrErrorCode[] = ['ocr_unavailable', 'invalid_image', 'image_unreadable', 'ocr_failed']

/** Herkent de foutcode van Capacitor (error.code) of Tauri (tekst). */
export function toOcrError(error: unknown): OcrError {
  if (error instanceof OcrError) return error
  const code = typeof error === 'string' ? error : error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : ''
  return new OcrError((CODES as readonly string[]).includes(code) ? (code as OcrErrorCode) : 'ocr_failed')
}

/** Kan dit platform tekst herkennen? (Op Windows kan een OCR-taalpakket alsnog ontbreken.) */
export function canRecognizeText(platform: Platform = getPlatform()): boolean {
  return platform !== 'web'
}

const clamp = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0)

/** Antwoord van een engine naar OcrLine[], zonder lege regels. */
export function normalizeLines(raw: unknown): OcrLine[] {
  if (!Array.isArray(raw)) return []
  return (raw as Partial<NativeOcrLine>[])
    .filter((line) => typeof line?.text === 'string' && line.text.trim() !== '')
    .map((line) => ({
      text: (line.text as string).trim(),
      confidence: typeof line.confidence === 'number' && Number.isFinite(line.confidence) ? Math.min(1, Math.max(0, line.confidence)) : null,
      box: { x: clamp(line.box?.x), y: clamp(line.box?.y), width: clamp(line.box?.width), height: clamp(line.box?.height) },
    }))
}

/**
 * Verkleint een grote foto tot MAX_OCR_SIDE (JPEG), met de EXIF-draaiing
 * toegepast. Lukt dat niet (bijv. HEIC in een WebView die dat niet kan
 * tonen), dan gaat het origineel mee: de engines lezen dat zelf.
 */
export async function prepareImage(image: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return image
  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(image, { imageOrientation: 'from-image' })
    const scale = MAX_OCR_SIDE / Math.max(bitmap.width, bitmap.height)
    if (scale >= 1) return image
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) return image
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const smaller = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    return smaller ?? image
  } catch {
    return image
  } finally {
    bitmap?.close()
  }
}

/** Herkent de tekst in één afbeelding. Gooit OcrError. */
export async function recognizeText(image: Blob, platform: Platform = getPlatform()): Promise<OcrResult> {
  if (!canRecognizeText(platform)) throw new OcrError('ocr_unavailable')
  if (image.size === 0) throw new OcrError('invalid_image')
  const prepared = await prepareImage(image)
  const bytes = await readBlob(prepared)

  try {
    if (platform === 'tauri') {
      const { invoke } = await import('@tauri-apps/api/core')
      const result = await invoke<{ engine: string; lines: unknown }>('recognize_text', new Uint8Array(bytes))
      return { engine: result.engine, lines: normalizeLines(result.lines) }
    }
    const result = await HwScanner.recognizeText({ data: toBase64(bytes) })
    return { engine: result.engine, lines: normalizeLines(result.lines) }
  } catch (error) {
    throw toOcrError(error)
  }
}
