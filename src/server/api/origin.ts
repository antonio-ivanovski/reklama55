import { SITE_URL } from './meta'

/**
 * Normalizes an http(s) origin (scheme + host + optional port). Invalid or
 * non-http(s) values fall back to the configured SITE_URL.
 */
export function normalizeSiteOrigin(origin?: string | null): string {
  if (!origin) return SITE_URL
  try {
    const url = new URL(origin)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return SITE_URL
    return url.origin
  } catch {
    return SITE_URL
  }
}

/**
 * Origin of the incoming request, used by self-hosted discovery documents
 * (`/sitemap.xml`, `/robots.txt`) so their URLs always share the sitemap host.
 */
export function requestOrigin(requestUrl: string): string {
  try {
    return normalizeSiteOrigin(new URL(requestUrl).origin)
  } catch {
    return SITE_URL
  }
}
