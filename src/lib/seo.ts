import {
  extractAdBrandModel,
  extractAdSpecAttributes,
  resolvePropertyAccommodationType,
  type AdSpecAttributes,
} from './ad-spec-attributes'
import { browseCategorySlug, getCuratedCategory } from './catalog'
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

/**
 * A search landing is indexable only when the state is clean and the page has
 * live results; empty or invalid category searches stay noindex/follow.
 */
export function isIndexableSearchLanding(
  state: SearchUrlState = {},
  total?: number | null,
): boolean {
  return (
    isIndexableSearchState(state) &&
    typeof total === 'number' &&
    Number.isFinite(total) &&
    total > 0
  )
}

/** Public landing path for a category id: curated hub when one exists, else search. */
export function categoryLandingPath(locale: Locale, categoryId: number): string {
  const curated = getCuratedCategory(categoryId)
  if (curated) return `/${locale}/c/${curated.slug}`
  const slug = browseCategorySlug(categoryId)
  return slug ? `/${locale}/browse/${slug}` : `/${locale}/search?cat=${categoryId}`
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

// Upstream taxonomy roots for goods. Unknown branches, jobs (no structured
// employer data), travel and events fall back to a plain listing page.
const PRODUCT_ROOTS = new Set([
  1, 189, 396, 558, 580, 637, 753, 776, 856, 919, 959, 987, 1019, 1032, 1063, 1193, 1207, 1235,
])

function listingType(ad: AdDetail, rootId: number | undefined) {
  if (
    rootId === undefined ||
    /^(?:1|buy|wanted|купувам|купува|барам)$/iu.test(ad.adType?.trim() ?? '')
  )
    return 'WebPage'
  if (rootId === 157) return 'RealEstateListing'
  if (rootId === 1255) return 'Service'
  // Instrument rental, kindergartens, business contacts and vehicle buyout.
  if ([758, 865, 1233, 10150].includes(ad.categoryId ?? 0)) return 'WebPage'
  return PRODUCT_ROOTS.has(rootId) ? 'Product' : 'WebPage'
}

function listingBrand(ad: AdDetail): string | undefined {
  return extractAdBrandModel(ad.specs).brand
}

function quantitativeValue(value: number, unitCode: string): JsonLdNode {
  return { '@type': 'QuantitativeValue', value, unitCode }
}

function productSpecFields(attributes: AdSpecAttributes, isCar: boolean): JsonLdNode {
  return {
    ...(attributes.model ? { model: attributes.model } : {}),
    ...(attributes.color ? { color: attributes.color } : {}),
    ...(!isCar && attributes.material ? { material: attributes.material } : {}),
    ...(attributes.weightKg !== undefined
      ? { weight: quantitativeValue(attributes.weightKg, 'KGM') }
      : {}),
    ...(!isCar && attributes.extraProductProperties.length > 0
      ? {
          additionalProperty: attributes.extraProductProperties.map((property) => ({
            '@type': 'PropertyValue',
            name: property.name,
            value: property.value,
          })),
        }
      : {}),
  }
}

function carSpecFields(attributes: AdSpecAttributes): JsonLdNode {
  const engine: JsonLdNode = {
    '@type': 'EngineSpecification',
    ...(attributes.engineDisplacement
      ? {
          engineDisplacement: quantitativeValue(
            attributes.engineDisplacement.value,
            attributes.engineDisplacement.unitCode,
          ),
        }
      : {}),
    ...(attributes.enginePower
      ? {
          enginePower: quantitativeValue(
            attributes.enginePower.value,
            attributes.enginePower.unitCode,
          ),
        }
      : {}),
  }
  const hasEngine = Object.keys(engine).length > 1
  return {
    ...(attributes.year !== undefined ? { vehicleModelDate: String(attributes.year) } : {}),
    ...(attributes.mileageKm !== undefined
      ? { mileageFromOdometer: quantitativeValue(attributes.mileageKm, 'KMT') }
      : {}),
    ...(attributes.bodyType ? { bodyType: attributes.bodyType } : {}),
    ...(attributes.fuelType ? { fuelType: attributes.fuelType } : {}),
    ...(attributes.transmission ? { vehicleTransmission: attributes.transmission } : {}),
    ...(attributes.driveWheelConfiguration
      ? { driveWheelConfiguration: attributes.driveWheelConfiguration }
      : {}),
    ...(attributes.doors !== undefined ? { numberOfDoors: attributes.doors } : {}),
    ...(attributes.seats !== undefined ? { seatingCapacity: attributes.seats } : {}),
    ...(attributes.emissionStandard ? { meetsEmissionStandard: attributes.emissionStandard } : {}),
    ...(hasEngine ? { vehicleEngine: engine } : {}),
  }
}

function realEstateSpecFields(ad: AdDetail, attributes: AdSpecAttributes): JsonLdNode {
  const fields: JsonLdNode = {}
  if (ad.publishedAt && !Number.isNaN(Date.parse(ad.publishedAt))) {
    fields.datePosted = ad.publishedAt
  }
  const accommodationType = resolvePropertyAccommodationType(ad.categoryId, attributes)
  if (!accommodationType) return fields
  const about: JsonLdNode = { '@type': accommodationType }
  if (attributes.areaSqm !== undefined) {
    about.floorSize = quantitativeValue(attributes.areaSqm, 'MTK')
  }
  if (attributes.rooms !== undefined) about.numberOfRooms = attributes.rooms
  if (attributes.bathrooms !== undefined) {
    about.numberOfBathroomsTotal = attributes.bathrooms
  }
  if (attributes.floorLevel) about.floorLevel = attributes.floorLevel
  if (attributes.year !== undefined) about.yearBuilt = attributes.year
  const cityName = ad.cityName?.trim()
  if (cityName) {
    about.address = { '@type': 'PostalAddress', addressLocality: cityName }
  }
  if (Object.keys(about).length > 1) fields.about = about
  return fields
}

/**
 * Listing node for an ad page. `Product` needs a photo and a fixed price; Google
 * rejects products without an image, so other goods stay a plain `WebPage`.
 * Reliable spec-backed fields are added only when present in the listing;
 * offers are never fabricated and real-estate listings never emit an Offer.
 */
export function adJsonLd(locale: Locale, ad: AdDetail, rootId: number | undefined): JsonLdNode {
  const url = absoluteUrl(`/${locale}/ad/${ad.id}`)
  const description = toExcerpt(stripHtml(ad.description), 300) ?? ad.title
  const images = ad.images
    .map((image) => image.big)
    .filter((image) => /^https?:\/\//i.test(image))
    .slice(0, 6)
  const type = listingType(ad, rootId)
  const common = {
    '@context': 'https://schema.org',
    name: ad.title,
    description,
    url,
    ...(images.length ? { image: images } : {}),
  }
  const attributes = extractAdSpecAttributes(ad)
  if (type === 'RealEstateListing') {
    return {
      ...common,
      '@type': 'RealEstateListing',
      '@id': `${url}#listing`,
      ...realEstateSpecFields(ad, attributes),
    }
  }
  const currency = schemaCurrency(ad.price.currency)
  const { amount, kind } = ad.price
  if (
    type !== 'Product' ||
    kind !== 'fixed' ||
    amount === null ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !currency ||
    images.length === 0
  ) {
    return { ...common, '@type': type === 'Product' ? 'WebPage' : type, '@id': `${url}#listing` }
  }
  const brand = listingBrand(ad)
  const seller = ad.seller
  const sellerName = seller?.name.trim()
  const isCar = ad.categoryId === 24
  return {
    ...common,
    '@type': isCar ? ['Product', 'Car'] : 'Product',
    '@id': `${url}#product`,
    ...(brand ? { brand: { '@type': 'Brand', name: brand } } : {}),
    ...productSpecFields(attributes, isCar),
    ...(isCar ? carSpecFields(attributes) : {}),
    offers: {
      '@type': 'Offer',
      '@id': `${url}#offer`,
      price: amount,
      priceCurrency: currency,
      // Removed ads 404 before rendering, so a rendered listing is still offered.
      availability: 'https://schema.org/InStock',
      url,
      ...(seller && sellerName
        ? { seller: { '@type': seller.isCompany ? 'Organization' : 'Person', name: sellerName } }
        : {}),
    },
  }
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
      path: ad.categoryId ? categoryLandingPath(locale, ad.categoryId) : `/${locale}/search`,
    })
  }
  items.push({ name: ad.title, path: `/${locale}/ad/${ad.id}` })
  return breadcrumbJsonLd(items)
}
