/**
 * Basis-URL van de API, uit VITE_API_BASE_URL (zie .env.development,
 * .env.devapi en .env.production). Geen hardcoded hosts in de code.
 *
 * - Relatief (/wp-json/...): alleen in de browser of tijdens `vite dev`
 *   (de Vite-proxy stuurt het door). In een gebouwde app bestaat er geen proxy.
 * - Absoluut: alleen https.
 */
import { isNativeApp, type Platform } from './platform'

export function resolveApiBaseUrl(raw: string | undefined, platform: Platform, isDevServer: boolean): string {
  const value = (raw ?? '').trim().replace(/\/+$/, '')
  if (!value) {
    throw new Error('VITE_API_BASE_URL ontbreekt. Zie .env.example.')
  }

  if (value.startsWith('/')) {
    if (isNativeApp(platform) && !isDevServer) {
      throw new Error('VITE_API_BASE_URL moet in een app-build een volledige https-URL zijn (bouw met --mode devapi of production).')
    }
    return value
  }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('VITE_API_BASE_URL is geen geldige URL.')
  }
  if (url.protocol !== 'https:') {
    throw new Error('VITE_API_BASE_URL moet https gebruiken.')
  }
  return value
}

/** Website-URL uit VITE_SITE_URL: altijd https, zonder slash aan het eind. */
export function resolveSiteUrl(raw: string | undefined): string {
  const value = (raw ?? '').trim().replace(/\/+$/, '')
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('VITE_SITE_URL ontbreekt of is geen geldige URL. Zie .env.production.')
  }
  if (url.protocol !== 'https:') throw new Error('VITE_SITE_URL moet https gebruiken.')
  return value
}

export const SITE_URL = resolveSiteUrl(import.meta.env.VITE_SITE_URL)

/** Pagina op de website, bijv. sitePage('privacybeleid'). */
export function sitePage(slug: string): string {
  return `${SITE_URL}/${slug}/`
}
