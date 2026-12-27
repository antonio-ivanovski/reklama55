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

function isLocalDevelopmentHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.localhost')
  )
}

function withoutTrailingSlashes(pathname: string): string {
  if (pathname.length <= 1) return pathname
  return pathname.replace(/\/+$/, '') || '/'
}

/**
 * Canonical 301 target for production requests that arrive over plain HTTP or
 * with a duplicate trailing slash. Local dev origins stay untouched.
 */
export function canonicalRedirectLocation(url: URL): string | null {
  if (isLocalDevelopmentHost(url.hostname)) return null
  const needsHttps = url.protocol === 'http:'
  const normalizedPath = withoutTrailingSlashes(url.pathname)
  const needsPath = normalizedPath !== url.pathname
  if (!needsHttps && !needsPath) return null
  const target = new URL(url.href)
  if (needsHttps) target.protocol = 'https:'
  if (needsPath) target.pathname = normalizedPath
  return target.href
}
