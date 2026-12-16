import { resolveBrandHub, type BrandHubSeed } from './brand-hubs'
import { curatedCategoryTitle, getCuratedCategoryBySlug } from './catalog'
import type { AdSummary, Locale } from './domain'
import { t } from './i18n'
import type { ComparableCriterion, PriceStats } from './price-context'
import type { SearchUrlState } from './search-params'
import {
  SITE_URL,
  absoluteUrl,
  breadcrumbJsonLd,
  searchItemListJsonLd,
  type BreadcrumbItem,
  type JsonLdNode,
} from './seo'

/**
 * Curated static registry of car-model price guides served at
 * `/{locale}/prices/{slug}`. Every guide reuses a live-verified car brand hub
 * value (`BRAND_HUBS`, category 24, brand control `f31`, model control `f32`);
 * model option ids are never hardcoded and are resolved at runtime from the
 * live filter schema under that brand using `modelLabels` aliases.
 */
export interface PriceGuideSeed {
  /** Unique URL slug under `/{locale}/prices/<slug>`. */
  slug: string
  brandName: string
  modelName: string
  categoryId: 24
  categoryHubSlug: string
  brandHubSlug: string
  brandFilterKey: 'f31'
  brandValue: string
  modelControlKey: 'f32'
  /** Alias labels tried in order against live model options parented to the brand. */
  modelLabels: readonly string[]
  /** Optional localized display aliases (e.g. local spelling). */
  displayAliases?: Partial<Record<Locale, readonly string[]>>
  /** Optional localized short description override for the guides index card. */
  description?: Partial<Record<Locale, string>>
}

interface PriceGuideDefinition {
  slug: string
  brandHubSlug: string
  modelName: string
  modelLabels: readonly string[]
  displayAliases?: Partial<Record<Locale, readonly string[]>>
  description?: Partial<Record<Locale, string>>
}

const CAR_CATEGORY_ID = 24 as const
const CAR_BRAND_FILTER_KEY = 'f31' as const
const CAR_MODEL_CONTROL_KEY = 'f32' as const

function carBrandHub(slug: string): BrandHubSeed {
  const hub = resolveBrandHub(slug)
  if (!hub) throw new Error(`Price guide references unknown brand hub: ${slug}`)
  if (
    hub.categoryId !== CAR_CATEGORY_ID ||
    hub.filterKey !== CAR_BRAND_FILTER_KEY ||
    hub.modelControlKey !== CAR_MODEL_CONTROL_KEY
  ) {
    throw new Error(`Price guide brand hub is not a verified car seed: ${slug}`)
  }
  return hub
}

function buildSeed(definition: PriceGuideDefinition): PriceGuideSeed {
  const hub = carBrandHub(definition.brandHubSlug)
  return {
    slug: definition.slug,
    brandName: hub.displayName,
    modelName: definition.modelName,
    categoryId: CAR_CATEGORY_ID,
    categoryHubSlug: hub.categoryHubSlug,
    brandHubSlug: hub.slug,
    brandFilterKey: CAR_BRAND_FILTER_KEY,
    brandValue: hub.value,
    modelControlKey: CAR_MODEL_CONTROL_KEY,
    modelLabels: definition.modelLabels,
    ...(definition.displayAliases ? { displayAliases: definition.displayAliases } : {}),
    ...(definition.description ? { description: definition.description } : {}),
  }
}

const DEFINITIONS: readonly PriceGuideDefinition[] = [
  {
    slug: 'bmw-118',
    brandHubSlug: 'bmw',
    modelName: '118',
    modelLabels: ['118'],
  },
  {
    slug: 'vw-golf',
    brandHubSlug: 'volkswagen',
    modelName: 'Golf',
    modelLabels: ['Golf', 'Golf 7', 'Golf 6', 'Golf 5', 'Golf 4'],
  },
  {
    slug: 'audi-a4',
    brandHubSlug: 'audi',
    modelName: 'A4',
    modelLabels: ['A4'],
  },
  {
    slug: 'renault-clio',
    brandHubSlug: 'renault',
    modelName: 'Clio',
    modelLabels: ['Clio', 'Clio 5', 'Clio 4', 'Clio 3', 'Clio 2'],
  },
  {
    slug: 'skoda-octavia',
    brandHubSlug: 'skoda',
    modelName: 'Octavia',
    modelLabels: ['Octavia', 'Octavia 4', 'Octavia 3', 'Octavia 2', 'Octavia 1'],
  },
  {
    slug: 'opel-astra',
    brandHubSlug: 'opel',
    modelName: 'Astra',
    modelLabels: ['Astra', 'Astra K', 'Astra J', 'Astra H', 'Astra G'],
  },
]

export const PRICE_GUIDES: readonly PriceGuideSeed[] = DEFINITIONS.map(buildSeed)

/** Static bounded year bands used with the schema year range control. */
export interface PriceGuideYearBand {
  key: string
  from: number
  to: number
  label: string
  labelEn: string
}

export const PRICE_GUIDE_YEAR_BANDS: readonly PriceGuideYearBand[] = [
  { key: '2021-2026', from: 2021, to: 2026, label: '2021–2026', labelEn: '2021–2026' },
  { key: '2016-2020', from: 2016, to: 2020, label: '2016–2020', labelEn: '2016–2020' },
  { key: '2011-2015', from: 2011, to: 2015, label: '2011–2015', labelEn: '2011–2015' },
  { key: '2006-2010', from: 2006, to: 2010, label: '2006–2010', labelEn: '2006–2010' },
]

export const PRICE_GUIDE_MAX_YEAR_BANDS = 4

export type PriceGuideUnavailableReason =
  | 'unknown-guide'
  | 'model-unavailable'
  | 'upstream-unavailable'

export interface PriceGuideUnavailableData {
  available: false
  reason: PriceGuideUnavailableReason
}

export interface PriceGuideYearBandData {
  key: string
  label: string
  labelEn: string
  from: number
  to: number
  stats: PriceStats
}

export interface PriceGuideAvailableData {
  available: true
  seed: PriceGuideSeed
  filters: Record<string, string>
  criteria: ComparableCriterion[]
  stats: PriceStats | null
  yearBands: PriceGuideYearBandData[]
  activeListings: AdSummary[]
  activeListingsUnavailable: boolean
  sourceTotal: number
  searchState: SearchUrlState
  searchQuery: string
}

export type PriceGuideData = PriceGuideUnavailableData | PriceGuideAvailableData

const BY_SLUG = new Map(PRICE_GUIDES.map((seed) => [seed.slug, seed]))

/** Resolves a URL slug (case-insensitive, trimmed) to a curated price guide. */
export function resolvePriceGuide(slug: string | null | undefined): PriceGuideSeed | null {
  if (!slug) return null
  return BY_SLUG.get(slug.trim().toLowerCase()) ?? null
}

/** Canonical path for one price guide in a locale. */
export function priceGuidePath(locale: Locale, slug: string): string {
  return `/${locale}/prices/${slug}`
}

/** Canonical path for the price guides index in a locale. */
export function priceGuideIndexPath(locale: Locale): string {
  return `/${locale}/prices`
}

export interface PriceGuidePair {
  slug: string
  mk: string
  en: string
}

/**
 * Locale pairs for hreflang/sitemap entries: the `/prices` index pair first,
 * then one pair per curated guide.
 */
export function listPriceGuidePairs(): PriceGuidePair[] {
  return [
    { slug: 'index', mk: priceGuideIndexPath('mk'), en: priceGuideIndexPath('en') },
    ...PRICE_GUIDES.map((seed) => ({
      slug: seed.slug,
      mk: priceGuidePath('mk', seed.slug),
      en: priceGuidePath('en', seed.slug),
    })),
  ]
}

/** Normalized, diacritic- and punctuation-insensitive matching text. */
export function foldPriceGuideText(value: string): string {
  return value
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLocaleLowerCase('mk-MK')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function brandMatchNames(seed: PriceGuideSeed): Set<string> {
  const hub = resolveBrandHub(seed.brandHubSlug)
  const names = [
    seed.brandName,
    ...(hub ? [hub.displayName, hub.brandLabel, hub.value, ...hub.aliases] : []),
  ]
  return new Set(names.map(foldPriceGuideText).filter(Boolean))
}

function modelMatchNames(seed: PriceGuideSeed): Set<string> {
  const names = [
    seed.modelName,
    ...seed.modelLabels,
    ...(seed.displayAliases?.mk ?? []),
    ...(seed.displayAliases?.en ?? []),
  ]
  return new Set(names.map(foldPriceGuideText).filter(Boolean))
}

const BRAND_MATCH_BY_SLUG = new Map(
  PRICE_GUIDES.map((seed) => [seed.slug, brandMatchNames(seed)] as const),
)
const MODEL_MATCH_BY_SLUG = new Map(
  PRICE_GUIDES.map((seed) => [seed.slug, modelMatchNames(seed)] as const),
)

export interface PriceGuideComparableRef {
  brand?: string | null
  model?: string | null
}

/**
 * Finds the curated guide matching an ad's normalized comparable fields.
 * Requires both a confident brand match (brand hub label/display name/aliases)
 * and a confident model alias match; ambiguous or partial matches return null.
 */
export function findPriceGuideForComparable(
  comparable: PriceGuideComparableRef,
): PriceGuideSeed | null {
  const brand = comparable.brand ? foldPriceGuideText(comparable.brand) : ''
  const model = comparable.model ? foldPriceGuideText(comparable.model) : ''
  if (!brand || !model) return null
  const matches = PRICE_GUIDES.filter(
    (seed) =>
      BRAND_MATCH_BY_SLUG.get(seed.slug)?.has(brand) === true &&
      MODEL_MATCH_BY_SLUG.get(seed.slug)?.has(model) === true,
  )
  return matches.length === 1 ? (matches[0] ?? null) : null
}

function guideCategoryName(seed: PriceGuideSeed, locale: Locale): string {
  const category = getCuratedCategoryBySlug(seed.categoryHubSlug)
  return category ? curatedCategoryTitle(category, locale) : seed.categoryHubSlug
}

/** Visible page heading, e.g. „Цени за BMW 118 по години“. */
export function priceGuideHeading(locale: Locale, seed: PriceGuideSeed): string {
  return locale === 'mk'
    ? `Цени за ${seed.brandName} ${seed.modelName} по години`
    : `${seed.brandName} ${seed.modelName} prices by year`
}

export function priceGuideTitle(locale: Locale, seed: PriceGuideSeed): string {
  return `${priceGuideHeading(locale, seed)} | reklama55`
}

export function priceGuideDescription(locale: Locale, seed: PriceGuideSeed): string {
  const label = `${seed.brandName} ${seed.modelName}`
  if (locale === 'mk') {
    return `Проценет ценовен опсег за ${label} по годишни групи врз основа на слични активни огласи на reklama55, со големина на примерок и линкови до филтрирани резултати. Не е официјална проценка на вредноста.`
  }
  return `Estimated price range for the ${label} by year band based on comparable active listings on reklama55, with sample sizes and links to filtered results. Not an official valuation.`
}

export function priceGuideSummary(locale: Locale, seed: PriceGuideSeed): string {
  const override = seed.description?.[locale]
  if (override) return override
  const label = `${seed.brandName} ${seed.modelName}`
  return locale === 'mk'
    ? `Проценети цени по години од слични активни огласи за ${label}.`
    : `Estimated prices by year from comparable active listings for the ${label}.`
}

export function priceGuideIndexHeading(locale: Locale): string {
  return locale === 'mk' ? 'Цени за автомобили по модел и години' : 'Car prices by model and year'
}

export function priceGuideIndexTitle(locale: Locale): string {
  return `${priceGuideIndexHeading(locale)} | reklama55`
}

export function priceGuideIndexDescription(locale: Locale): string {
  if (locale === 'mk') {
    return 'Прегледај проценети ценовни опсези за популарни автомобилски модели по годишни групи, врз основа на слични активни огласи на reklama55. Статистички проценки, не официјална проценка на вредноста.'
  }
  return 'Browse estimated price ranges for popular car models by year band, based on comparable active listings on reklama55. Statistical estimates, not an official valuation.'
}

export function priceGuideYearBandLabel(band: PriceGuideYearBand, locale: Locale): string {
  return locale === 'mk' ? band.label : band.labelEn
}

export function priceGuideIndexBreadcrumbItems(locale: Locale): BreadcrumbItem[] {
  return [
    { name: t(locale, 'nav.home'), path: `/${locale}` },
    { name: priceGuideIndexHeading(locale), path: priceGuideIndexPath(locale) },
  ]
}

export function priceGuideBreadcrumbItems(locale: Locale, seed: PriceGuideSeed): BreadcrumbItem[] {
  return [
    { name: t(locale, 'nav.home'), path: `/${locale}` },
    { name: t(locale, 'nav.search'), path: `/${locale}/search` },
    {
      name: guideCategoryName(seed, locale),
      path: `/${locale}/c/${seed.categoryHubSlug}`,
    },
    { name: seed.brandName, path: `/${locale}/b/${seed.brandHubSlug}` },
    {
      name: `${seed.brandName} ${seed.modelName}`,
      path: priceGuidePath(locale, seed.slug),
    },
  ]
}

/** Category label used for breadcrumb/hero copy. */
export function priceGuideCategoryTitle(seed: PriceGuideSeed, locale: Locale): string {
  return guideCategoryName(seed, locale)
}

function withoutContext(node: JsonLdNode): JsonLdNode {
  const clone: JsonLdNode = { ...node }
  delete clone['@context']
  return clone
}

const WEBSITE_NODE = {
  '@type': 'WebSite',
  '@id': `${SITE_URL}/#website`,
  name: 'reklama55',
  url: SITE_URL,
}

/**
 * Structured data for the static guides index: breadcrumb plus CollectionPage
 * whose mainEntity lists the curated guide pages only (no live counts).
 */
export function priceGuideIndexJsonLd(locale: Locale): JsonLdNode[] {
  const url = absoluteUrl(priceGuideIndexPath(locale))
  const collection: JsonLdNode = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${url}#collection`,
    name: priceGuideIndexHeading(locale),
    description: priceGuideIndexDescription(locale),
    url,
    inLanguage: locale === 'mk' ? 'mk-MK' : 'en-GB',
    isPartOf: WEBSITE_NODE,
    mainEntity: {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      numberOfItems: PRICE_GUIDES.length,
      itemListElement: PRICE_GUIDES.map((seed, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: absoluteUrl(priceGuidePath(locale, seed.slug)),
        name: priceGuideHeading(locale, seed),
      })),
    },
  }
  return [breadcrumbJsonLd(priceGuideIndexBreadcrumbItems(locale)), collection]
}

/**
 * Structured data for one guide: breadcrumb plus CollectionPage whose
 * mainEntity is the truthful list of visible active listings when present.
 * Price statistics are estimates and are deliberately not emitted as Offer,
 * Product or aggregate valuation markup.
 */
export function priceGuideJsonLd(
  locale: Locale,
  seed: PriceGuideSeed,
  activeListings: readonly AdSummary[],
): JsonLdNode[] {
  const url = absoluteUrl(priceGuidePath(locale, seed.slug))
  const collection: JsonLdNode = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${url}#collection`,
    name: priceGuideHeading(locale, seed),
    description: priceGuideDescription(locale, seed),
    url,
    inLanguage: locale === 'mk' ? 'mk-MK' : 'en-GB',
    isPartOf: WEBSITE_NODE,
    ...(activeListings.length > 0
      ? {
          mainEntity: withoutContext(searchItemListJsonLd(locale, { items: [...activeListings] })),
        }
      : {}),
  }
  return [breadcrumbJsonLd(priceGuideBreadcrumbItems(locale, seed)), collection]
}
