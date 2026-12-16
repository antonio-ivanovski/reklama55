import type { AdDetail, AdSummary, CurrencyCode, Locale } from './domain'
import { t } from './i18n'
import {
  FILTER_KEY_PATTERN,
  FILTER_VALUE_PATTERN,
  buildSearchQueryString,
  type SearchUrlState,
} from './search-params'
import { stripHtml, toExcerpt } from './text'

const FALLBACK_SITE_URL = 'https://reklama55.example'

function configuredSiteUrl(): string {
  try {
    const raw: unknown = import.meta.env.VITE_SITE_URL
    if (typeof raw === 'string') {
      const trimmed = raw.trim().replace(/\/+$/, '')
      if (/^https?:\/\/[^\s]+$/i.test(trimmed)) return trimmed
    }
  } catch {
    // `import.meta.env` is only present in Vite/Bun runtimes.
  }
  return FALLBACK_SITE_URL
}

/**
 * Public site origin. Set `VITE_SITE_URL` at build time for a real deployment
 * (trailing slashes are stripped); otherwise a reserved `.example` placeholder is used.
 */
export const SITE_URL = configuredSiteUrl()

export type JsonLdNode = Record<string, unknown>

export interface BreadcrumbItem {
  name: string
  path: string
}

export interface AlternateUrls {
  mk: string
  en: string
}

export interface SeoLink {
  rel: string
  href: string
  hrefLang?: string
}

export interface SearchItemListOptions {
  limit?: number
}

export interface VisibleSearchSource {
  items?: readonly AdSummary[]
  promoted?: readonly AdSummary[]
  organic?: readonly AdSummary[]
  timeline?: readonly import('./domain').SearchTimelineEntry[]
}

/** Deduplicates listings by ad id while preserving first-seen order. */
export function dedupeAdsById<T extends { id: number }>(ads: readonly T[]): T[] {
  const seen = new Set<number>()
  const unique: T[] = []
  for (const ad of ads) {
    if (seen.has(ad.id)) continue
    seen.add(ad.id)
    unique.push(ad)
  }
  return unique
}

/**
 * Visible listing order shared by search rows, hub grids and JSON-LD:
 * promoted ads first, then organic ads, with duplicate ids removed (upstream
 * can repeat a promoted ad inside organic results). Any remaining raw items
 * are appended last without duplicating ids.
 */
export function visibleSearchAds(result: VisibleSearchSource, limit?: number): AdSummary[] {
  const promoted = result.promoted ?? []
  const organic = result.organic ?? []
  const timelineAds =
    result.timeline && result.timeline.length > 0
      ? [
          ...result.timeline.flatMap((entry) =>
            entry.kind === 'ad' && entry.ad.badges.promoted ? [entry.ad] : [],
          ),
          ...result.timeline.flatMap((entry) =>
            entry.kind === 'ad' && !entry.ad.badges.promoted ? [entry.ad] : [],
          ),
        ]
      : []
  const source =
    promoted.length > 0 || organic.length > 0
      ? [...promoted, ...organic, ...(result.items ?? [])]
      : timelineAds.length > 0
        ? timelineAds
        : (result.items ?? [])
  const unique = dedupeAdsById(source)
  if (limit === undefined) return unique
  const capped = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : unique.length
  return unique.slice(0, capped)
}

/** Deduped promoted/organic split matching the rendered search page order. */
export function splitVisibleSearchAds(result: {
  promoted: readonly AdSummary[]
  organic: readonly AdSummary[]
}): {
  promoted: AdSummary[]
  organic: AdSummary[]
} {
  const seen = new Set<number>()
  const promoted: AdSummary[] = []
  for (const ad of result.promoted) {
    if (seen.has(ad.id)) continue
    seen.add(ad.id)
    promoted.push(ad)
  }
  const organic: AdSummary[] = []
  for (const ad of result.organic) {
    if (seen.has(ad.id)) continue
    seen.add(ad.id)
    organic.push(ad)
  }
  return { promoted, organic }
}

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  if (!path || path === '/') return SITE_URL
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${SITE_URL}${normalized}`
}

function normalizeSuffix(path: string): string {
  if (!path || path === '/') return ''
  return path.startsWith('/') ? path : `/${path}`
}

/** Same page path on both locales, used for hreflang alternates. */
export function localizedAlternateUrls(pathSuffix = ''): AlternateUrls {
  const suffix = normalizeSuffix(pathSuffix)
  return {
    mk: absoluteUrl(`/mk${suffix}`),
    en: absoluteUrl(`/en${suffix}`),
  }
}

export function ogLocale(locale: Locale): string {
  return locale === 'mk' ? 'mk_MK' : 'en_GB'
}

export function canonicalLinks(canonical: string, alternates: AlternateUrls): SeoLink[] {
  return [
    { rel: 'canonical', href: canonical },
    { rel: 'alternate', hrefLang: 'mk', href: alternates.mk },
    { rel: 'alternate', hrefLang: 'en', href: alternates.en },
    { rel: 'alternate', hrefLang: 'x-default', href: alternates.mk },
  ]
}

const JSON_LD_ESCAPES: Record<string, string> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
}

/**
 * JSON.stringify plus escaping of HTML-sensitive characters and JS line
 * separators, so untrusted titles/descriptions cannot break out of a
 * `<script type="application/ld+json">` element. Output stays valid JSON.
 */
export function serializeJsonLd(data: unknown): string {
  const json = JSON.stringify(data) ?? '{}'
  return json.replace(/[<>&\u2028\u2029]/g, (char) => JSON_LD_ESCAPES[char] ?? char)
}

function isFilterKey(key: string): key is `f${string}` {
  return FILTER_KEY_PATTERN.test(key)
}

/**
 * Canonical search state: drops the presentation-only `view` and `sort`
 * params, keeps query/filters.
 */
export function normalizeCanonicalSearch(state: SearchUrlState): SearchUrlState {
  const next: SearchUrlState = {}
  if (state.q) next.q = state.q
  if (state.cat) next.cat = state.cat
  if (state.city) next.city = state.city
  if (state.priceFrom) next.priceFrom = state.priceFrom
  if (state.priceTo) next.priceTo = state.priceTo
  for (const [key, value] of Object.entries(state)) {
    if (!isFilterKey(key)) continue
    if (typeof value !== 'string' || !FILTER_VALUE_PATTERN.test(value)) continue
    next[key] = value
  }
  return next
}

/**
 * Search landings are indexable only when they are clean discovery states:
 * no keyword query, price bounds, property filters, non-default sort, or
 * combined category + city. The presentation-only `view` param is ignored.
 */
export function isIndexableSearchState(state: SearchUrlState = {}): boolean {
  if (state.q && state.q.trim()) return false
  if (state.priceFrom || state.priceTo) return false
  if (state.sort && state.sort !== 'newest') return false
  if (state.cat && state.city) return false
  for (const [key, value] of Object.entries(state)) {
    if (!isFilterKey(key)) continue
    if (typeof value === 'string' && value.length > 0) return false
  }
  return true
}

export function searchPageUrl(locale: Locale, state: SearchUrlState = {}): string {
  const query = buildSearchQueryString(normalizeCanonicalSearch(state))
  return absoluteUrl(`/${locale}/search${query}`)
}

export function searchAlternateUrls(state: SearchUrlState = {}): AlternateUrls {
  return {
    mk: searchPageUrl('mk', state),
    en: searchPageUrl('en', state),
  }
}

export function breadcrumbJsonLd(items: BreadcrumbItem[]): JsonLdNode {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  }
}

export function websiteJsonLd(locale: Locale): JsonLdNode {
  const home = absoluteUrl(`/${locale}`)
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${SITE_URL}/#website`,
    url: home,
    name: 'reklama55',
    inLanguage: locale === 'mk' ? 'mk-MK' : 'en-GB',
    publisher: {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: 'reklama55',
      url: SITE_URL,
      logo: `${SITE_URL}/icons/icon-512.png`,
    },
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${home}/search?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  }
}

export function searchItemListJsonLd(
  locale: Locale,
  result: VisibleSearchSource,
  options: SearchItemListOptions = {},
): JsonLdNode {
  const requested = options.limit ?? 10
  const limit = Number.isFinite(requested) ? Math.max(0, Math.min(Math.trunc(requested), 50)) : 10
  const items = visibleSearchAds(result, limit)
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: items.length,
    itemListElement: items.map((ad, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      url: absoluteUrl(`/${locale}/ad/${ad.id}`),
      name: ad.title,
    })),
  }
}

function schemaCurrency(currency: CurrencyCode): string | null {
  if (currency === 'EUR' || currency === 'MKD' || currency === 'USD') return currency
  return null
}

export function adJsonLd(locale: Locale, ad: AdDetail): JsonLdNode {
  const url = absoluteUrl(`/${locale}/ad/${ad.id}`)
  const description = toExcerpt(stripHtml(ad.description), 300) ?? ad.title
  const images = ad.images
    .map((image) => image.big)
    .filter((image) => /^https?:\/\//i.test(image))
    .slice(0, 6)
  const category = (ad.categoryName ?? ad.categoryText ?? '').trim()
  const node: JsonLdNode = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${url}#product`,
    name: ad.title,
    description,
    sku: String(ad.id),
    url,
  }
  if (images.length > 0) node.image = images
  if (category) node.category = category
  const currency = schemaCurrency(ad.price.currency)
  if (ad.price.kind === 'fixed' && ad.price.amount !== null && currency) {
    const offer: JsonLdNode = {
      '@type': 'Offer',
      '@id': `${url}#offer`,
      price: ad.price.amount,
      priceCurrency: currency,
      availability: 'https://schema.org/InStock',
      url,
    }
    const seller = ad.seller
    const sellerName = seller?.name.trim()
    if (seller && sellerName) {
      offer.seller = {
        '@type': seller.isCompany ? 'Organization' : 'Person',
        name: sellerName,
      }
    }
    node.offers = offer
  }
  return node
}

export function adBreadcrumbJsonLd(locale: Locale, ad: AdDetail): JsonLdNode {
  const items: BreadcrumbItem[] = [
    { name: t(locale, 'nav.home'), path: `/${locale}` },
    { name: t(locale, 'nav.search'), path: `/${locale}/search` },
  ]
  const categoryName = (ad.categoryName ?? ad.categoryText ?? '').trim()
  if (categoryName) {
    items.push({
      name: categoryName,
      path: ad.categoryId ? `/${locale}/search?cat=${ad.categoryId}` : `/${locale}/search`,
    })
  }
  items.push({ name: ad.title, path: `/${locale}/ad/${ad.id}` })
  return breadcrumbJsonLd(items)
}
