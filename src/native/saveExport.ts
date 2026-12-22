/**
 * Een exportbestand opslaan of delen, per platform:
 * - iOS/Android: als base64 in Directory.Cache schrijven (@capacitor/filesystem),
 *   het deelmenu openen (@capacitor/share) en het cachebestand daarna verwijderen.
 *   Android deelt via de FileProvider met cache-path (res/xml/file_paths.xml).
 * - Tauri: het eigen command save_export (src-tauri/src/save_export.rs) opent het
 *   opslaan-venster van het systeem en schrijft het bestand. De frontend heeft
 *   geen bestandssysteemrecht; de bytes gaan als ruwe body mee.
 * - Browser (dev): Blob + <a download>.
 *
 * Geen storage-API: het bestand staat alleen kort in de cache van de app.
 */
import { getPlatform, type Platform } from '../platform'

/** saved: opgeslagen of gedownload; shared: deelmenu afgerond; cancelled: de gebruiker brak af. */
export type SaveExportResult = 'saved' | 'shared' | 'cancelled'

/** Map in de cache voor exports; wordt na het delen geleegd. */
export const EXPORT_CACHE_DIR = 'exports'

/** Alleen een bestandsnaam: geen mappen, stuurtekens of tekens die Windows weigert. */
export function safeFilename(name: string, fallback = 'horecawaarheid-export'): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').replace(/^\.+/, '').trim().slice(0, 120)
  return cleaned || fallback
}

/** ArrayBuffer naar base64, in blokken (een grote PDF past niet in één String.fromCharCode). */
export function toBase64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

/** De gebruiker sloot het deelmenu zonder te kiezen (iOS en Android geven dan een fout). */
function isShareCancelled(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /cancel/i.test(message)
}

async function shareOnDevice(filename: string, data: ArrayBuffer): Promise<SaveExportResult> {
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])
  const path = `${EXPORT_CACHE_DIR}/${filename}`

  const { uri } = await Filesystem.writeFile({ path, data: toBase64(data), directory: Directory.Cache, recursive: true })
  try {
    await Share.share({ title: filename, files: [uri], dialogTitle: 'Export delen' })
    return 'shared'
  } catch (error) {
    if (isShareCancelled(error)) return 'cancelled'
    throw error
  } finally {
    await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => undefined)
  }
}

async function saveOnDesktop(filename: string, data: ArrayBuffer): Promise<SaveExportResult> {
  const { invoke } = await import('@tauri-apps/api/core')
  // De naam in een header (alleen ASCII toegestaan), de bytes als ruwe body.
  const saved = await invoke<boolean>('save_export', new Uint8Array(data), {
    headers: { 'X-Export-Filename': encodeURIComponent(filename) },
  })
  return saved ? 'saved' : 'cancelled'
}

function downloadInBrowser(filename: string, data: ArrayBuffer, contentType: string): SaveExportResult {
  const url = URL.createObjectURL(new Blob([data], { type: contentType || 'application/octet-stream' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Even wachten: sommige browsers lezen de URL pas na de klik.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'saved'
}

export async function saveExport(
  file: { filename: string; data: ArrayBuffer; contentType: string },
  platform: Platform = getPlatform(),
): Promise<SaveExportResult> {
  const filename = safeFilename(file.filename)
  if (platform === 'capacitor-ios' || platform === 'capacitor-android') return shareOnDevice(filename, file.data)
  if (platform === 'tauri') return saveOnDesktop(filename, file.data)
  return downloadInBrowser(filename, file.data, file.contentType)
}
