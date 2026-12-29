/**
 * Documentscanner van het toestel, voor bonnen (stap 3) en contracten (stap 4b).
 *
 * - Android: ML Kit Document Scanner (vraagt Google Play-services)
 * - iOS: VisionKit (VNDocumentCameraViewController)
 * - Windows, macOS en browser: geen scanner; daar kiest de gebruiker een bestand.
 *
 * De pagina's komen als JPEG terug en staan alleen in het geheugen; de
 * tijdelijke bestanden van de scanner verwijdert de plugin direct.
 */
import { getPlatform, type Platform } from '../platform'
import { base64ToBlob, HwScanner } from './hwScanner'

export type ScanErrorCode = 'scanner_unavailable' | 'scan_failed'

export class ScanError extends Error {
  readonly code: ScanErrorCode
  constructor(code: ScanErrorCode) {
    super(code === 'scanner_unavailable' ? 'De scanner is op dit toestel niet beschikbaar.' : 'Het scannen is mislukt.')
    this.name = 'ScanError'
    this.code = code
  }
}

function isMobile(platform: Platform): boolean {
  return platform === 'capacitor-android' || platform === 'capacitor-ios'
}

/** Is er een documentscanner? Op Android zonder Play-services niet. */
export async function canScanDocument(platform: Platform = getPlatform()): Promise<boolean> {
  if (!isMobile(platform)) return false
  try {
    return (await HwScanner.isScannerAvailable()).available === true
  } catch {
    return false
  }
}

/**
 * Opent de scanner. Geeft de pagina's als JPEG-blobs, of null als de
 * gebruiker annuleert. Gooit ScanError.
 */
export async function scanDocument(options: { maxPages: number }, platform: Platform = getPlatform()): Promise<Blob[] | null> {
  if (!isMobile(platform)) throw new ScanError('scanner_unavailable')
  try {
    const result = await HwScanner.scanDocument({ maxPages: Math.max(1, Math.trunc(options.maxPages)) })
    if (result.cancelled) return null
    if (!Array.isArray(result.pages) || result.pages.length === 0) throw new ScanError('scan_failed')
    return result.pages.map((page) => base64ToBlob(page.data, page.mimeType || 'image/jpeg'))
  } catch (error) {
    if (error instanceof ScanError) throw error
    const code = error && typeof error === 'object' && 'code' in error ? (error as { code: unknown }).code : ''
    throw new ScanError(code === 'scanner_unavailable' ? 'scanner_unavailable' : 'scan_failed')
  }
}
