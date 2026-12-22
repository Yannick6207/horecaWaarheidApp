import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveExport, safeFilename, toBase64 } from './saveExport'

const fs = vi.hoisted(() => ({
  writeFile: vi.fn(),
  deleteFile: vi.fn(),
}))
const share = vi.hoisted(() => ({ share: vi.fn() }))
const tauri = vi.hoisted(() => ({ invoke: vi.fn() }))

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: fs,
}))
vi.mock('@capacitor/share', () => ({ Share: share }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: tauri.invoke }))

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer
const pdf = { filename: 'rapport.pdf', data: bytes('%PDF-1.4'), contentType: 'application/pdf' }

beforeEach(() => {
  fs.writeFile.mockReset().mockResolvedValue({ uri: 'file:///cache/exports/rapport.pdf' })
  fs.deleteFile.mockReset().mockResolvedValue(undefined)
  share.share.mockReset().mockResolvedValue({})
  tauri.invoke.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('safeFilename en toBase64', () => {
  it('houdt alleen een veilige bestandsnaam over', () => {
    expect(safeFilename('rapport.pdf')).toBe('rapport.pdf')
    expect(safeFilename('../../geheim.csv')).toBe('geheim.csv')
    expect(safeFilename('a:b*c?.xls')).toBe('abc.xls')
    expect(safeFilename('..')).toBe('horecawaarheid-export')
    expect(safeFilename('')).toBe('horecawaarheid-export')
  })

  it('base64 ook voor een bestand groter dan één blok', () => {
    expect(toBase64(bytes('%PDF-1.4'))).toBe(btoa('%PDF-1.4'))
    const big = new Uint8Array(100_000).fill(65)
    expect(toBase64(big.buffer)).toBe(btoa('A'.repeat(100_000)))
  })
})

describe('saveExport op iOS en Android', () => {
  it.each(['capacitor-android', 'capacitor-ios'] as const)('%s: schrijft in de cache, deelt het bestand en verwijdert het daarna', async (platform) => {
    const result = await saveExport(pdf, platform)

    expect(result).toBe('shared')
    expect(fs.writeFile).toHaveBeenCalledWith({ path: 'exports/rapport.pdf', data: btoa('%PDF-1.4'), directory: 'CACHE', recursive: true })
    expect(share.share).toHaveBeenCalledWith(expect.objectContaining({ files: ['file:///cache/exports/rapport.pdf'] }))
    expect(fs.deleteFile).toHaveBeenCalledWith({ path: 'exports/rapport.pdf', directory: 'CACHE' })
    expect(fs.deleteFile.mock.invocationCallOrder[0]).toBeGreaterThan(share.share.mock.invocationCallOrder[0])
  })

  it('deelmenu gesloten zonder keuze: cancelled, en het bestand is toch weg', async () => {
    share.share.mockRejectedValueOnce(new Error('Share canceled'))

    expect(await saveExport(pdf, 'capacitor-android')).toBe('cancelled')
    expect(fs.deleteFile).toHaveBeenCalled()
  })

  it('een andere fout bij delen komt door, en het bestand is toch weg', async () => {
    share.share.mockRejectedValueOnce(new Error('No app can handle this'))

    await expect(saveExport(pdf, 'capacitor-ios')).rejects.toThrow('No app can handle this')
    expect(fs.deleteFile).toHaveBeenCalled()
  })

  it('een onveilige naam van de server wordt een gewone bestandsnaam', async () => {
    await saveExport({ ...pdf, filename: '../../rapport.pdf' }, 'capacitor-android')
    expect(fs.writeFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'exports/rapport.pdf' }))
  })
})

describe('saveExport in Tauri', () => {
  it('roept save_export aan met de bytes als ruwe body en de naam in een header', async () => {
    tauri.invoke.mockResolvedValueOnce(true)

    const result = await saveExport({ ...pdf, filename: 'maand – rapport.pdf' }, 'tauri')

    expect(result).toBe('saved')
    const [command, payload, options] = tauri.invoke.mock.calls[0]
    expect(command).toBe('save_export')
    expect(payload).toBeInstanceOf(Uint8Array)
    expect(new TextDecoder().decode(payload as Uint8Array)).toBe('%PDF-1.4')
    expect(options).toEqual({ headers: { 'X-Export-Filename': encodeURIComponent('maand – rapport.pdf') } })
    expect(fs.writeFile).not.toHaveBeenCalled()
  })

  it('opslaan-venster geannuleerd: cancelled', async () => {
    tauri.invoke.mockResolvedValueOnce(false)
    expect(await saveExport(pdf, 'tauri')).toBe('cancelled')
  })
})

describe('saveExport in de browser', () => {
  // jsdom kent geen Blob-URL's.
  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
  afterEach(() => {
    URL.createObjectURL = original.create
    URL.revokeObjectURL = original.revoke
  })

  it('downloadt via een Blob-URL met de bestandsnaam', async () => {
    const createObjectURL = vi.fn(() => 'blob:export')
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    const result = await saveExport(pdf, 'web')

    expect(result).toBe('saved')
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob))
    const clicked = click.mock.contexts[0] as HTMLAnchorElement
    expect(clicked.download).toBe('rapport.pdf')
    expect(clicked.href).toBe('blob:export')
    expect(document.querySelector('a[download]')).toBeNull()
    expect(fs.writeFile).not.toHaveBeenCalled()
    expect(tauri.invoke).not.toHaveBeenCalled()
  })
})
