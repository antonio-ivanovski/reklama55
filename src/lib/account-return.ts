import type { Locale } from './domain'

const RETURN_ORIGIN = 'https://reklama55.invalid'

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

/**
 * Validates a same-origin app return path for the account sign-in redirect.
 * Only localized app routes are accepted; protocol-relative, external,
 * credentialed, control-character and backslash variants are rejected.
 */
export function safeAccountReturnPath(raw: unknown, locale?: Locale): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (!value || value.length > 2048) return null
  if (!value.startsWith('/') || value.startsWith('//')) return null
  if (hasControlCharacters(value) || value.includes('\\')) return null

  let url: URL
  try {
    url = new URL(value, RETURN_ORIGIN)
  } catch {
    return null
  }
  if (url.origin !== RETURN_ORIGIN || url.username || url.password) return null
  if (!/^\/(?:mk|en)(?:\/|$)/.test(url.pathname)) return null
  if (locale && url.pathname !== `/${locale}` && !url.pathname.startsWith(`/${locale}/`)) {
    return null
  }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/_serverFn')) return null
  return `${url.pathname}${url.search}${url.hash}`
}

/** Builds the account sign-in URL, carrying a validated return path when present. */
export function accountSignInHref(locale: Locale, returnTo?: string | null): string {
  const safe = safeAccountReturnPath(returnTo, locale)
  if (!safe) return `/${locale}/account`
  const params = new URLSearchParams({ returnTo: safe })
  return `/${locale}/account?${params.toString()}`
}
