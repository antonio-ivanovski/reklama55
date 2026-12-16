import type { BrandHubSeed } from '#/lib/brand-hubs'
import { resolveBrandHub } from '#/lib/brand-hubs'
import { resolveCategoryHub, type CuratedCategory } from '#/lib/category-hubs'
import type { Locale } from '#/lib/domain'
import { LOCALES } from '#/lib/domain'
import {
  OG_STATIC_KINDS,
  buildOgSearchQuery,
  ogCardPath,
  parseOgCompareQuery,
  parseOgSearchQuery,
  type OgStaticKind,
} from '#/lib/og-card'
import type { SearchUrlState } from '#/lib/search-params'

export { OG_STATIC_KINDS, type OgStaticKind }

export type OgRoute =
  | { type: 'page'; locale: Locale; page: OgStaticKind }
  | { type: 'search'; locale: Locale; state: SearchUrlState; query: string }
  | { type: 'compare'; locale: Locale; ids: number[]; query: string }
  | { type: 'category'; locale: Locale; slug: string; category: CuratedCategory }
  | { type: 'brand'; locale: Locale; slug: string; brand: BrandHubSeed }
  | { type: 'ad'; locale: Locale; adId: number }
  | { type: 'seller'; locale: Locale; sellerId: number }

export const OG_STATIC_CACHE_CONTROL =
  'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'
export const OG_DYNAMIC_CACHE_CONTROL =
  'public, max-age=300, s-maxage=900, stale-while-revalidate=86400'
export const OG_AD_CACHE_CONTROL =
  'public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400'
export const OG_FALLBACK_CACHE_CONTROL = 'public, max-age=300'
export const OG_ERROR_CACHE_CONTROL = 'no-store'

const LOCALE_SET = new Set<string>(LOCALES)
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const AD_ID_PATTERN = /^[1-9][0-9]{0,9}$/
const MAX_SLUG_LENGTH = 64
const MAX_AD_ID = 2_147_483_647

function isLocale(value: string): value is Locale {
  return LOCALE_SET.has(value)
}

function isStaticKind(value: string): value is OgStaticKind {
  return OG_STATIC_KINDS.some((kind) => kind === value)
}

function parsePngStem(file: string): string | null {
  if (!file.endsWith('.png')) return null
  const stem = file.slice(0, -4)
  return stem.length > 0 ? stem : null
}

function parseSlug(stem: string): string | null {
  if (stem.length > MAX_SLUG_LENGTH) return null
  return SLUG_PATTERN.test(stem) ? stem : null
}

function parseAdId(stem: string): number | null {
  if (!AD_ID_PATTERN.test(stem)) return null
  const id = Number(stem)
  if (!Number.isSafeInteger(id) || id <= 0 || id > MAX_AD_ID) return null
  return id
}

/**
 * Strictly parses the public OG image URL contract:
 * - `/og/{locale}/{kind}.png` (search becomes a stateful route below)
 * - `/og/{locale}/search.png?{normalized search state}`
 * - `/og/{locale}/compare.png?ids={1,2}`
 * - `/og/{locale}/c/{slug}.png`
 * - `/og/{locale}/b/{slug}.png`
 * - `/og/{locale}/ad/{id}.png`
 * - `/og/{locale}/seller/{id}.png`
 *
 * Unknown slugs or malformed/unsupported query params are rejected here so
 * callers never invoke upstream for an invalid card.
 */
export function parseOgRoute(pathname: string, rawSearch = ''): OgRoute | null {
  if (!pathname.startsWith('/og/')) return null
  if (pathname.includes('?') || pathname.includes('#') || pathname.includes('%')) return null
  const query = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch
  if (query.includes('#')) return null

  const rest = pathname.slice('/og/'.length)
  if (!rest || rest.endsWith('/')) return null
  const segments = rest.split('/')
  if (segments.some((segment) => segment.length === 0)) return null

  if (segments.length === 2) {
    const [localeSegment, file] = segments
    if (!localeSegment || !file || !isLocale(localeSegment)) return null
    const kind = parsePngStem(file)
    if (!kind || !isStaticKind(kind)) return null

    if (kind === 'search') {
      const state = parseOgSearchQuery(query)
      if (!state) return null
      const canonicalQuery = buildOgSearchQuery(state).replace(/^\?/, '')
      return { type: 'search', locale: localeSegment, state, query: canonicalQuery }
    }

    if (kind === 'compare') {
      if (!query) return { type: 'page', locale: localeSegment, page: kind }
      const ids = parseOgCompareQuery(query)
      if (!ids || ids.length === 0) return null
      return {
        type: 'compare',
        locale: localeSegment,
        ids,
        query: `ids=${ids.join(',')}`,
      }
    }

    if (query) return null
    return { type: 'page', locale: localeSegment, page: kind }
  }

  if (segments.length === 3) {
    const [localeSegment, marker, file] = segments
    if (!localeSegment || !marker || !file || !isLocale(localeSegment)) return null
    if (query) return null
    const stem = parsePngStem(file)
    if (!stem) return null

    if (marker === 'c') {
      const slug = parseSlug(stem)
      if (!slug) return null
      const category = resolveCategoryHub(slug)
      if (!category || category.slug !== slug) return null
      return { type: 'category', locale: localeSegment, slug, category }
    }

    if (marker === 'b') {
      const slug = parseSlug(stem)
      if (!slug) return null
      const brand = resolveBrandHub(slug)
      if (!brand || brand.slug !== slug) return null
      return { type: 'brand', locale: localeSegment, slug, brand }
    }

    if (marker === 'ad') {
      const adId = parseAdId(stem)
      if (adId === null) return null
      return { type: 'ad', locale: localeSegment, adId }
    }

    if (marker === 'seller') {
      const sellerId = parseAdId(stem)
      if (sellerId === null) return null
      return { type: 'seller', locale: localeSegment, sellerId }
    }
  }

  return null
}

export function isOgPath(pathname: string): boolean {
  return pathname === '/og' || pathname.startsWith('/og/')
}

/** Canonical path for a parsed card route (internal cache/logging use only). */
export function ogRoutePath(route: OgRoute): string {
  switch (route.type) {
    case 'page':
      return ogCardPath(route.locale, { kind: route.page })
    case 'search':
      return ogCardPath(route.locale, { kind: 'search', state: route.state })
    case 'compare':
      return ogCardPath(route.locale, { kind: 'compare', ids: route.ids })
    case 'category':
      return ogCardPath(route.locale, { kind: 'category', slug: route.slug })
    case 'brand':
      return ogCardPath(route.locale, { kind: 'brand', slug: route.slug })
    case 'ad':
      return ogCardPath(route.locale, { kind: 'ad', id: route.adId })
    case 'seller':
      return ogCardPath(route.locale, { kind: 'seller', id: route.sellerId })
  }
}

/** Internal Cache API key; never used as canonical or social metadata. */
export function ogCacheKey(route: OgRoute): string {
  return `https://cache.reklama55.internal/og-v3${ogRoutePath(route)}`
}

export function cacheControlForRoute(route: OgRoute): string {
  switch (route.type) {
    case 'ad':
      return OG_AD_CACHE_CONTROL
    case 'search':
    case 'compare':
    case 'category':
    case 'brand':
    case 'seller':
      return OG_DYNAMIC_CACHE_CONTROL
    case 'page':
      return route.page === 'home' ? OG_DYNAMIC_CACHE_CONTROL : OG_STATIC_CACHE_CONTROL
  }
}
