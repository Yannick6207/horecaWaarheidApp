import { describe, expect, it } from 'vitest'

/**
 * Bewaakt de regel: alleen src/auth/secureStorage.ts mag een storage-API aanraken.
 * Tests zijn uitgezonderd (die controleren juist dat er niets in storage staat).
 */
const sources = import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

const STORAGE_API =
  /\b(localStorage|sessionStorage|indexedDB|IDBFactory|document\.cookie|cookieStore|caches\.open|window\.name)\b|@capacitor\/preferences/

const ALLOWED = new Set(['./secureStorage.ts'])

describe('storage-API alleen in secureStorage.ts', () => {
  const files = Object.entries(sources).filter(
    ([path]) => !ALLOWED.has(path) && !/\.test\.tsx?$/.test(path) && !path.includes('/test/'),
  )

  it('vindt de bronbestanden', () => {
    expect(files.length).toBeGreaterThan(10)
  })

  it.each(files.map(([path, code]) => [path, code]))('%s gebruikt geen storage-API', (_path, code) => {
    // Commentaarregels tellen niet mee.
    const withoutComments = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    expect(withoutComments).not.toMatch(STORAGE_API)
  })
})
