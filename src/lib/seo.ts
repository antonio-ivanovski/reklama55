import type { AdDetail, CurrencyCode, Locale, SearchResult } from './domain'
import { t } from './i18n'
import {
  FILTER_KEY_PATTERN,
  FILTER_VALUE_PATTERN,
  buildSearchQueryString,
  type SearchUrlState,
} from './search-params'
import { stripHtml, toExcerpt } from './text'

const FALLBACK_SITE_URL = 'https://reklama55.antonioivanovski.workers.dev'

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
 * Public site origin. Overridable at build time with `VITE_SITE_URL`
 * (trailing slashes are stripped); falls back to the production Worker URL.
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
 * Canonical search state: drops the presentation-only `view` param, keeps
 * filters/sort/query and keeps `page` only when it is not the first page.
 */
export function normalizeCanonicalSearch(state: SearchUrlState): SearchUrlState {
  const next: SearchUrlState = {}
  if (state.q) next.q = state.q
  if (state.cat) next.cat = state.cat
  if (state.city) next.city = state.city
  if (state.priceFrom) next.priceFrom = state.priceFrom
  if (state.priceTo) next.priceTo = state.priceTo
  if (state.sort === 'price_asc') next.sort = 'price_asc'
  if (state.page && state.page > 1) next.page = state.page
  for (const [key, value] of Object.entries(state)) {
    if (!isFilterKey(key)) continue
    if (typeof value !== 'string' || !FILTER_VALUE_PATTERN.test(value)) continue
    next[key] = value
  }
  return next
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
  result: Pick<SearchResult, 'items'>,
  options: SearchItemListOptions = {},
): JsonLdNode {
  const requested = options.limit ?? 10
  const limit = Number.isFinite(requested) ? Math.max(0, Math.min(Math.trunc(requested), 50)) : 10
  const items = result.items.slice(0, limit)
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
