import { BROWSE_CATEGORY_SLUGS, type CategoryTone } from './catalog'
import type { AdSummary, Locale, SearchPageResult } from './domain'
import { formatNumber } from './format'
import { localeTag, t } from './i18n'
import { activeListingsPhrase, resultCountPhrase } from './page-copy'
import { cardListings, type PageSummary, type SummaryAd } from './page-summary'
import { FILTER_KEY_PATTERN, buildSearchQueryString, type SearchUrlState } from './search-params'
import {
  SITE_URL,
  absoluteUrl,
  breadcrumbJsonLd,
  normalizeCanonicalSearch,
  searchItemListJsonLd,
  visibleSearchAds,
  type BreadcrumbItem,
  type JsonLdNode,
} from './seo'

/**
 * Curated browse registry for `/{locale}/browse` and `/{locale}/browse/{slug}`.
 *
 * Category ids and titles mirror the live Reklama5 taxonomy (verified against
 * `GetCategories`): 24 cars, 158 houses/villas, 159 apartments, 559 mobile
 * phones, 581 desktop computers, 582 laptops and 63 tyres. City ids and names
 * mirror `GetCities`; the eight curated cities keep the city/category matrix
 * bounded to 32 useful landing pages. Nothing here calls upstream at import or
 * render time.
 */

export interface BrowseCategorySeed {
  id: number
  slug: string
  mk: string
  en: string
  /** Curated top-level category hub this subcategory belongs to. */
  parentHubId: number
  parentHubSlug: string
  tone: CategoryTone
  /** Whether this category gets a dedicated landing page in every curated city. */
  cityGuide: boolean
  focusMk: string
  focusEn: string
}

export interface BrowseCitySeed {
  id: number
  slug: string
  mk: string
  en: string
  tone: CategoryTone
}

export interface BrowseLandingBase {
  slug: string
  state: SearchUrlState
}

export interface BrowseCategoryLanding extends BrowseLandingBase {
  kind: 'category'
  category: BrowseCategorySeed
  city: null
}

export interface BrowseCityLanding extends BrowseLandingBase {
  kind: 'city'
  category: null
  city: BrowseCitySeed
}

export interface BrowseCityCategoryLanding extends BrowseLandingBase {
  kind: 'city-category'
  category: BrowseCategorySeed
  city: BrowseCitySeed
}

export type BrowseLanding = BrowseCategoryLanding | BrowseCityLanding | BrowseCityCategoryLanding

/** Live-verified Reklama5 subcategories used for browse landings. */
export const BROWSE_CATEGORIES: readonly BrowseCategorySeed[] = [
  {
    id: 24,
    slug: BROWSE_CATEGORY_SLUGS[24],
    mk: 'Автомобили',
    en: 'Cars',
    parentHubId: 1,
    parentHubSlug: 'vozila',
    tone: 'butter',
    cityGuide: true,
    focusMk:
      'Спореди марка, модел, гориво, менувач, километража и година, па провери цени и локации пред да контактираш продавач.',
    focusEn:
      'Compare brand, model, fuel, transmission, mileage and year, then check prices and locations before you contact a seller.',
  },
  {
    id: 158,
    slug: BROWSE_CATEGORY_SLUGS[158],
    mk: 'Куќи / Вили',
    en: 'Houses & villas',
    parentHubId: 157,
    parentHubSlug: 'nedviznini',
    tone: 'sky',
    cityGuide: false,
    focusMk:
      'Прегледај куќи и вили по тип на дом, состојба, изградена површина, број на соби, опрема и греење.',
    focusEn:
      'Browse houses and villas by home type, condition, built area, rooms, furnishing and heating.',
  },
  {
    id: 159,
    slug: BROWSE_CATEGORY_SLUGS[159],
    mk: 'Станови',
    en: 'Apartments',
    parentHubId: 157,
    parentHubSlug: 'nedviznini',
    tone: 'sky',
    cityGuide: true,
    focusMk: 'Спореди станови по тип, состојба, површина, број на соби, спрат, опрема и греење.',
    focusEn: 'Compare apartments by type, condition, area, rooms, floor, furnishing and heating.',
  },
  {
    id: 559,
    slug: BROWSE_CATEGORY_SLUGS[559],
    mk: 'Мобилни телефони',
    en: 'Mobile phones',
    parentHubId: 558,
    parentHubSlug: 'telefoni',
    tone: 'mint',
    cityGuide: true,
    focusMk: 'Спореди марка, внатрешна меморија, RAM, големина на екран, боја и цена.',
    focusEn: 'Compare brand, storage, RAM, screen size, colour and price.',
  },
  {
    id: 581,
    slug: BROWSE_CATEGORY_SLUGS[581],
    mk: 'Десктоп компјутери',
    en: 'Desktop computers',
    parentHubId: 580,
    parentHubSlug: 'kompjuteri',
    tone: 'peach',
    cityGuide: false,
    focusMk: 'Прегледај десктоп конфигурации по процесор, RAM, тип на диск, капацитет и цена.',
    focusEn: 'Browse desktop setups by processor, RAM, drive type, capacity and price.',
  },
  {
    id: 582,
    slug: BROWSE_CATEGORY_SLUGS[582],
    mk: 'Лаптоп компјутери',
    en: 'Laptops',
    parentHubId: 580,
    parentHubSlug: 'kompjuteri',
    tone: 'peach',
    cityGuide: true,
    focusMk:
      'Спореди лаптопи по производител, процесор, RAM, капацитет на диск, големина на екран и цена.',
    focusEn:
      'Compare laptops by manufacturer, processor, RAM, drive capacity, screen size and price.',
  },
  {
    id: 63,
    slug: BROWSE_CATEGORY_SLUGS[63],
    mk: 'Гуми',
    en: 'Tyres',
    parentHubId: 1,
    parentHubSlug: 'vozila',
    tone: 'butter',
    cityGuide: false,
    focusMk: 'Пронајди гуми по тип, ширина, висина и дијаметар.',
    focusEn: 'Find tyres by type, width, height and rim diameter.',
  },
]

/** Live-verified Reklama5 root cities used for browse landings. */
export const BROWSE_CITIES: readonly BrowseCitySeed[] = [
  { id: 1, slug: 'skopje', mk: 'Скопје', en: 'Skopje', tone: 'sky' },
  { id: 2, slug: 'bitola', mk: 'Битола', en: 'Bitola', tone: 'butter' },
  { id: 3, slug: 'kumanovo', mk: 'Куманово', en: 'Kumanovo', tone: 'mint' },
  { id: 4, slug: 'prilep', mk: 'Прилеп', en: 'Prilep', tone: 'peach' },
  { id: 5, slug: 'tetovo', mk: 'Тетово', en: 'Tetovo', tone: 'lilac' },
  { id: 6, slug: 'veles', mk: 'Велес', en: 'Veles', tone: 'sky' },
  { id: 7, slug: 'stip', mk: 'Штип', en: 'Shtip', tone: 'butter' },
  { id: 8, slug: 'ohrid', mk: 'Охрид', en: 'Ohrid', tone: 'mint' },
]

/** The four categories highlighted in every curated city. */
export const BROWSE_CITY_GUIDE_CATEGORIES: readonly BrowseCategorySeed[] = BROWSE_CATEGORIES.filter(
  (category) => category.cityGuide,
)

export const BROWSE_MAX_LISTINGS = 12

/**
 * Minimum number of active listings for a browse landing to be indexable.
 * Empty and sparse pages stay available but are `noindex, follow`, avoiding
 * thin landing pages while still linking visitors to broader places.
 */
export const BROWSE_MIN_INDEXABLE_LISTINGS = 3

function cityCategorySlug(city: BrowseCitySeed, category: BrowseCategorySeed): string {
  return `${city.slug}-${category.slug}`
}

function categoryLanding(category: BrowseCategorySeed): BrowseCategoryLanding {
  return {
    slug: category.slug,
    kind: 'category',
    category,
    city: null,
    state: { cat: category.id },
  }
}

function cityLanding(city: BrowseCitySeed): BrowseCityLanding {
  return {
    slug: city.slug,
    kind: 'city',
    category: null,
    city,
    state: { city: city.id },
  }
}

function cityCategoryLanding(
  city: BrowseCitySeed,
  category: BrowseCategorySeed,
): BrowseCityCategoryLanding {
  return {
    slug: cityCategorySlug(city, category),
    kind: 'city-category',
    category,
    city,
    state: { cat: category.id, city: city.id },
  }
}

const CATEGORY_LANDINGS = BROWSE_CATEGORIES.map(categoryLanding)
const CITY_LANDINGS = BROWSE_CITIES.map(cityLanding)

/** Every curated city + featured-category landing, grouped in city order. */
export const BROWSE_CITY_GUIDE_LANDINGS: readonly BrowseCityCategoryLanding[] =
  BROWSE_CITIES.flatMap((city) =>
    BROWSE_CITY_GUIDE_CATEGORIES.map((category) => cityCategoryLanding(city, category)),
  )

/** Every curated browse landing, excluding the `/browse` index itself. */
export const BROWSE_LANDINGS: readonly BrowseLanding[] = [
  ...CATEGORY_LANDINGS,
  ...CITY_LANDINGS,
  ...BROWSE_CITY_GUIDE_LANDINGS,
]

const CATEGORY_BY_ID = new Map(BROWSE_CATEGORIES.map((category) => [category.id, category]))
const CITY_BY_ID = new Map(BROWSE_CITIES.map((city) => [city.id, city]))
const LANDING_BY_SLUG = new Map(BROWSE_LANDINGS.map((landing) => [landing.slug, landing]))

/** Canonical path for the browse index in one locale. */
export function browseIndexPath(locale: Locale): string {
  return `/${locale}/browse`
}

/** Canonical path for one browse landing in one locale. */
export function browseLandingPath(locale: Locale, slug: string): string {
  return `/${locale}/browse/${slug}`
}

/** Resolves a URL slug (case-insensitive, trimmed) to a curated landing. */
export function resolveBrowseLanding(slug: string | null | undefined): BrowseLanding | null {
  if (!slug) return null
  return LANDING_BY_SLUG.get(slug.trim().toLowerCase()) ?? null
}

/** Curated city + category landings belonging to a city, in registry order. */
export function browseCityGuideLandings(city: BrowseCitySeed): BrowseCityCategoryLanding[] {
  return BROWSE_CITY_GUIDE_LANDINGS.filter((landing) => landing.city.id === city.id)
}

/** Curated city + category landings belonging to a category, in city order. */
export function browseCategoryCityGuideLandings(
  category: BrowseCategorySeed,
): BrowseCityCategoryLanding[] {
  return BROWSE_CITY_GUIDE_LANDINGS.filter((landing) => landing.category.id === category.id)
}

function isCleanBrowseState(state: SearchUrlState): boolean {
  if (state.q && state.q.trim()) return false
  if (state.priceFrom || state.priceTo) return false
  if (state.sort && state.sort !== 'newest') return false
  for (const [key, value] of Object.entries(state)) {
    if (
      key === 'q' ||
      key === 'cat' ||
      key === 'city' ||
      key === 'priceFrom' ||
      key === 'priceTo' ||
      key === 'sort' ||
      key === 'view'
    ) {
      continue
    }
    if (FILTER_KEY_PATTERN.test(key)) {
      if (value !== undefined && value !== '') return false
      continue
    }
    if (value !== undefined && value !== null && value !== '') return false
  }
  return true
}

/**
 * Returns the browse landing slug for an EXACT clean curated search state:
 * category only (`cat`), city only (`city`), or a supported city + category
 * pair. Presentation-only `view` and default `newest` sort are ignored; any
 * query, price bound, property filter, non-default sort or unsupported
 * category/city returns null so the search page keeps handling it.
 */
export function browseLandingSlug(state: SearchUrlState = {}): string | null {
  if (!isCleanBrowseState(state)) return null
  const canonical = normalizeCanonicalSearch(state)
  const keys = Object.keys(canonical).toSorted()
  if (keys.length === 1 && keys[0] === 'cat') {
    if (typeof canonical.cat !== 'number') return null
    return CATEGORY_BY_ID.get(canonical.cat)?.slug ?? null
  }
  if (keys.length === 1 && keys[0] === 'city') {
    if (typeof canonical.city !== 'number') return null
    return CITY_BY_ID.get(canonical.city)?.slug ?? null
  }
  if (keys.length === 2 && keys[0] === 'cat' && keys[1] === 'city') {
    if (typeof canonical.cat !== 'number' || typeof canonical.city !== 'number') return null
    const category = CATEGORY_BY_ID.get(canonical.cat)
    const city = CITY_BY_ID.get(canonical.city)
    if (!category || !city || !category.cityGuide) return null
    return cityCategorySlug(city, category)
  }
  return null
}

/**
 * Search state for a landing's "open in search" action. The explicit
 * `price_asc` sort keeps the state non-clean so the search route's browse
 * redirect cannot send the visitor back to the page they just left.
 */
export function browseSearchState(landing: BrowseLanding): SearchUrlState {
  return { ...landing.state, sort: 'price_asc' }
}

/** Locale-relative search URL for a landing's "open in search" action. */
export function browseSearchPath(locale: Locale, landing: BrowseLanding): string {
  return `/${locale}/search${buildSearchQueryString(browseSearchState(landing))}`
}

/**
 * Bilingual sitemap pairs for `/browse` and every curated landing page, in
 * directory order (index, categories, cities, city + category guides).
 */
export function browseSitemapPairs(): Array<{ mk: string; en: string }> {
  const pairs: Array<{ mk: string; en: string }> = [
    { mk: browseIndexPath('mk'), en: browseIndexPath('en') },
  ]
  for (const landing of BROWSE_LANDINGS) {
    pairs.push({
      mk: browseLandingPath('mk', landing.slug),
      en: browseLandingPath('en', landing.slug),
    })
  }
  return pairs
}

/** Whether a landing has enough live inventory to be indexed. */
export function isIndexableBrowseLanding(total?: number | null): boolean {
  return (
    typeof total === 'number' && Number.isFinite(total) && total >= BROWSE_MIN_INDEXABLE_LISTINGS
  )
}

function positiveTotal(total?: number | null): number | null {
  return typeof total === 'number' && Number.isFinite(total) && total > 0 ? total : null
}

function isZeroTotal(total?: number | null): boolean {
  return typeof total === 'number' && Number.isFinite(total) && total === 0
}

export function browseIndexHeading(locale: Locale): string {
  return locale === 'mk'
    ? 'Разгледај огласи по град и категорија'
    : 'Browse listings by city and category'
}

export function browseIndexTitle(locale: Locale): string {
  return `${browseIndexHeading(locale)} | reklama55`
}

export function browseIndexDescription(locale: Locale): string {
  if (locale === 'mk') {
    return 'Куриран именик на reklama55 со страници за автомобили, куќи и вили, станови, мобилни телефони, компјутери и гуми низ Македонија, плус градски водичи за избрани категории. Секоја страница прикажува активни огласи од Reklama5 со цени и локации.'
  }
  return 'A curated directory on reklama55 with pages for cars, houses and villas, apartments, mobile phones, computers and tyres across North Macedonia, plus city guides for selected categories. Every page shows active Reklama5 listings with prices and locations.'
}

export function browseIndexIntro(locale: Locale): string {
  if (locale === 'mk') {
    return 'Овој именик собира курирани страници што водат директно до активни огласи за точно одредена категорија, град или комбинација од двете. Секоја страница ги прикажува најновите огласи од Reklama5 со цени, локации и кратки спецификации — без измислени бројки и без платени места.'
  }
  return 'This directory gathers curated pages that lead straight to active listings for an exact category, city or a combination of both. Each page shows the latest Reklama5 listings with prices, locations and short specs — with no invented counts and no paid placements.'
}

export function browseIndexAbout(locale: Locale): string {
  if (locale === 'mk') {
    return 'reklama55 е независен, некомерцијален експеримент: податоците доаѓаат од Reklama5, а промотивните огласи се означени одделно од органските. Именикот ги поврзува курираните страници за градови и категории со постоечките категориски и бренд водичи и ценовните водичи. За официјални огласи, сметка и платени услуги користи ја официјалната страница на Reklama5.'
  }
  return 'reklama55 is an independent, non-commercial experiment: data comes from Reklama5, and promoted listings are labelled separately from organic ones. This directory connects curated city and category pages with the existing category hubs, brand hubs and price guides. For authoritative listings, account management and paid services, use the official Reklama5 site.'
}

export function browseLandingKindLabel(locale: Locale, landing: BrowseLanding): string {
  if (locale === 'mk') {
    if (landing.kind === 'category') return 'Категорија'
    if (landing.kind === 'city') return 'Град'
    return 'Град и категорија'
  }
  if (landing.kind === 'category') return 'Category'
  if (landing.kind === 'city') return 'City'
  return 'City & category'
}

export function browseCategoryHeading(locale: Locale, category: BrowseCategorySeed): string {
  const label = locale === 'mk' ? category.mk : category.en
  return locale === 'mk' ? `${label} низ Македонија` : `${label} across North Macedonia`
}

export function browseCityHeading(locale: Locale, city: BrowseCitySeed): string {
  const label = locale === 'mk' ? city.mk : city.en
  return locale === 'mk' ? `Огласи во ${label}` : `Listings in ${label}`
}

/** Visible page heading, e.g. „Автомобили во Скопје“ / “Cars in Skopje”. */
export function browseLandingHeading(locale: Locale, landing: BrowseLanding): string {
  if (landing.kind === 'category') return browseCategoryHeading(locale, landing.category)
  if (landing.kind === 'city') return browseCityHeading(locale, landing.city)
  const label = locale === 'mk' ? landing.category.mk : landing.category.en
  const city = locale === 'mk' ? landing.city.mk : landing.city.en
  return locale === 'mk' ? `${label} во ${city}` : `${label} in ${city}`
}

export function browseLandingTitle(
  locale: Locale,
  landing: BrowseLanding,
  total?: number | null,
): string {
  const count =
    typeof total === 'number' && Number.isFinite(total)
      ? `${formatNumber(total, locale)} ${t(locale, total === 1 ? 'search.result' : 'search.results')}`
      : ''
  const heading = browseLandingHeading(locale, landing)
  return `${heading}${count ? ` — ${count}` : ''} | reklama55`
}

export function browseLandingDescription(
  locale: Locale,
  landing: BrowseLanding,
  total?: number | null,
): string {
  const count = positiveTotal(total)
  const heading = browseLandingHeading(locale, landing)
  if (locale === 'mk') {
    if (landing.kind === 'city') {
      return count
        ? `Огласи во ${landing.city.mk}: ${activeListingsPhrase(locale, count)} на reklama55 од сите категории, со цени и локации.`
        : `Огласи во ${landing.city.mk} на reklama55: активни понуди од сите категории, со цени и локации.`
    }
    const label = landing.category.mk
    const focus = landing.category.focusMk
    if (landing.kind === 'category') {
      return count
        ? `${label}: ${activeListingsPhrase(locale, count)} на reklama55. ${focus}`
        : `${label} на reklama55: прегледај активни огласи со цени и локации. ${focus}`
    }
    return count
      ? `${heading}: ${activeListingsPhrase(locale, count)} на reklama55. ${focus}`
      : `${heading} на reklama55: прегледај активни огласи со цени и локации. ${focus}`
  }
  if (landing.kind === 'city') {
    return count
      ? `Listings in ${landing.city.en}: ${activeListingsPhrase(locale, count)} on reklama55 across all categories, with prices and locations.`
      : `Listings in ${landing.city.en} on reklama55: active offers across all categories, with prices and locations.`
  }
  const label = landing.category.en
  const focus = landing.category.focusEn
  if (landing.kind === 'category') {
    return count
      ? `${label}: ${activeListingsPhrase(locale, count)} on reklama55. ${focus}`
      : `${label} on reklama55: browse active listings with prices and locations. ${focus}`
  }
  return count
    ? `${heading}: ${activeListingsPhrase(locale, count)} on reklama55. ${focus}`
    : `${heading} on reklama55: browse active listings with prices and locations. ${focus}`
}

/** Longer page intro under the landing heading. */
export function browseLandingIntro(
  locale: Locale,
  landing: BrowseLanding,
  total?: number | null,
): string {
  const count = positiveTotal(total)
  if (isZeroTotal(total)) {
    return locale === 'mk'
      ? 'Моментално нема активни огласи за оваа комбинација. Пробај поширока локација или категорија, или отвори ги поврзаните водичи подолу.'
      : 'There are no active listings for this combination right now. Try a broader location or category, or open the related guides below.'
  }
  if (locale === 'mk') {
    if (landing.kind === 'city') {
      const lead = count
        ? `Во ${landing.city.mk} има ${activeListingsPhrase(locale, count)} од сите категории, поврзани преку Reklama5.`
        : `Прегледај активни огласи во ${landing.city.mk} од сите категории, поврзани преку Reklama5.`
      return `${lead} Прегледај ги најновите понуди или отвори некој од градските водичи подолу за да го стесниш изборот.`
    }
    const label = landing.category.mk
    const focus = landing.category.focusMk
    const lead = count
      ? landing.kind === 'category'
        ? `Во категоријата ${label} има ${activeListingsPhrase(locale, count)} низ Македонија, поврзани преку Reklama5.`
        : `Во ${landing.city.mk} има ${activeListingsPhrase(locale, count)} во категоријата ${label}, поврзани преку Reklama5.`
      : landing.kind === 'category'
        ? `Прегледај активни огласи во категоријата ${label} низ Македонија, поврзани преку Reklama5.`
        : `Прегледај активни огласи за ${label} во ${landing.city.mk}, поврзани преку Reklama5.`
    return `${lead} ${focus} Отвори ги филтрите за да стесниш по цена, локација или карактеристики.`
  }
  if (landing.kind === 'city') {
    const lead = count
      ? `${landing.city.en} currently has ${activeListingsPhrase(locale, count)} across all categories, connected through Reklama5.`
      : `Browse active listings in ${landing.city.en} across all categories, connected through Reklama5.`
    return `${lead} Explore the latest offers or open one of the city guides below to narrow things down.`
  }
  const label = landing.category.en
  const focus = landing.category.focusEn
  const lead = count
    ? landing.kind === 'category'
      ? `The ${label} category has ${activeListingsPhrase(locale, count)} across North Macedonia, connected through Reklama5.`
      : `${landing.city.en} has ${activeListingsPhrase(locale, count)} in the ${label} category, connected through Reklama5.`
    : landing.kind === 'category'
      ? `Browse active ${label} listings across North Macedonia, connected through Reklama5.`
      : `Browse active ${label} listings in ${landing.city.en}, connected through Reklama5.`
  return `${lead} ${focus} Open the filters to narrow things down by price, location or specs.`
}

/** About copy below the listing grid. */
export function browseLandingAbout(locale: Locale, landing: BrowseLanding): string {
  const mk = locale === 'mk'
  if (landing.kind === 'city') {
    return mk
      ? `Оваа страница ги прикажува најновите активни огласи во ${landing.city.mk} од сите категории достапни преку Reklama5. reklama55 е независен, некомерцијален експеримент: податоците доаѓаат од Reklama5, а промотивните огласи се означени одделно од органските. За да го стесниш изборот, отвори ги филтрите во пребарувањето или разгледај ги градските водичи за избрани категории.`
      : `This page gathers the latest active listings in ${landing.city.en} across all categories available through Reklama5. reklama55 is an independent, non-commercial experiment: data comes from Reklama5, and promoted listings are labelled separately from organic ones. To narrow things down, open the filters in search or browse the city guides for featured categories.`
  }
  const label = mk ? landing.category.mk : landing.category.en
  if (landing.kind === 'category') {
    return mk
      ? `Оваа страница ги прикажува најновите активни огласи во категоријата ${label} низ Македонија достапни преку Reklama5. reklama55 е независен, некомерцијален експеримент: податоците доаѓаат од Reklama5, а промотивните огласи се означени одделно од органските. За да го стесниш изборот, отвори ги филтрите во пребарувањето или разгледај ги градските водичи.`
      : `This page gathers the latest active ${label} listings across North Macedonia available through Reklama5. reklama55 is an independent, non-commercial experiment: data comes from Reklama5, and promoted listings are labelled separately from organic ones. To narrow things down, open the filters in search or explore the city guides.`
  }
  return mk
    ? `Оваа страница ги прикажува најновите активни огласи за ${label} во ${landing.city.mk} достапни преку Reklama5. reklama55 е независен, некомерцијален експеримент: податоците доаѓаат од Reklama5, а промотивните огласи се означени одделно од органските. За да го стесниш изборот, отвори ги филтрите во пребарувањето или разгледај ги градот и категоријата.`
    : `This page gathers the latest active ${label} listings in ${landing.city.en} available through Reklama5. reklama55 is an independent, non-commercial experiment: data comes from Reklama5, and promoted listings are labelled separately from organic ones. To narrow things down, open the filters in search, or browse the city and the category on their own.`
}

export interface BrowseSummaryInput {
  total?: number | null
  ads?: readonly SummaryAd[]
}

/** Page-specific copy and card model for a browse landing with live data. */
export function buildBrowseSummary(
  locale: Locale,
  landing: BrowseLanding,
  input: BrowseSummaryInput = {},
): PageSummary {
  const mk = locale === 'mk'
  const heading = browseLandingHeading(locale, landing)
  const total = typeof input.total === 'number' && Number.isFinite(input.total) ? input.total : null
  const countPhrase = total !== null ? resultCountPhrase(locale, total) : ''
  const shareTitle = `${heading}${countPhrase ? ` — ${countPhrase}` : ''}`
  const categoryLabel = landing.category ? (mk ? landing.category.mk : landing.category.en) : ''
  const cityLabel = landing.city ? (mk ? landing.city.mk : landing.city.en) : ''
  const chips: string[] = []
  if (categoryLabel) chips.push(`${t(locale, 'search.category')}: ${categoryLabel}`)
  else chips.push(`${t(locale, 'search.category')}: ${t(locale, 'search.allCategories')}`)
  if (cityLabel) chips.push(`${t(locale, 'search.city')}: ${cityLabel}`)
  else chips.push(`${t(locale, 'search.city')}: ${t(locale, 'search.allCities')}`)

  return {
    title: browseLandingTitle(locale, landing, total),
    shareTitle,
    description: browseLandingDescription(locale, landing, total),
    imageAlt: `${shareTitle} · reklama55`,
    card: {
      kind: 'search',
      locale,
      eyebrow: browseLandingKindLabel(locale, landing),
      title: heading,
      tone: landing.category?.tone ?? landing.city?.tone ?? 'sky',
      count:
        total !== null
          ? {
              value: formatNumber(total, locale),
              label: t(locale, total === 1 ? 'search.result' : 'search.results'),
            }
          : null,
      chips,
      listings: cardListings(locale, input.ads ?? [], 3),
      emptyTitle: mk
        ? 'Нема активни огласи тука во моментов.'
        : 'No active listings here right now.',
      emptyBody: mk
        ? 'Пробај поширока локација или категорија, или отвори ги сите огласи.'
        : 'Try a broader location or category, or open all listings.',
    },
  }
}

/** Deduped, promoted-first visible listings shown and described by a landing. */
export function browseLandingVisibleItems(
  result: Pick<SearchPageResult, 'timeline'>,
  limit = BROWSE_MAX_LISTINGS,
): AdSummary[] {
  return visibleSearchAds(result, limit)
}

export function browseIndexBreadcrumbItems(locale: Locale): BreadcrumbItem[] {
  return [
    { name: t(locale, 'nav.home'), path: `/${locale}` },
    { name: t(locale, 'category.browse'), path: browseIndexPath(locale) },
  ]
}

export function browseLandingBreadcrumbItems(
  locale: Locale,
  landing: BrowseLanding,
): BreadcrumbItem[] {
  const items: BreadcrumbItem[] = [
    { name: t(locale, 'nav.home'), path: `/${locale}` },
    { name: t(locale, 'category.browse'), path: browseIndexPath(locale) },
  ]
  if (landing.kind === 'category') {
    items.push({
      name: locale === 'mk' ? landing.category.mk : landing.category.en,
      path: browseLandingPath(locale, landing.slug),
    })
  } else if (landing.kind === 'city') {
    items.push({
      name: locale === 'mk' ? landing.city.mk : landing.city.en,
      path: browseLandingPath(locale, landing.slug),
    })
  } else {
    items.push({
      name: locale === 'mk' ? landing.city.mk : landing.city.en,
      path: browseLandingPath(locale, landing.city.slug),
    })
    items.push({
      name: browseLandingHeading(locale, landing),
      path: browseLandingPath(locale, landing.slug),
    })
  }
  return items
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
 * Structured data for the browse index: breadcrumb plus a CollectionPage
 * whose mainEntity lists every curated landing URL (no live counts).
 */
export function browseIndexJsonLd(locale: Locale): JsonLdNode[] {
  const url = absoluteUrl(browseIndexPath(locale))
  const collection: JsonLdNode = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${url}#collection`,
    name: browseIndexHeading(locale),
    description: browseIndexDescription(locale),
    url,
    inLanguage: localeTag(locale),
    isPartOf: WEBSITE_NODE,
    mainEntity: withoutContext({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      numberOfItems: BROWSE_LANDINGS.length,
      itemListElement: BROWSE_LANDINGS.map((landing, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: absoluteUrl(browseLandingPath(locale, landing.slug)),
        name: browseLandingHeading(locale, landing),
      })),
    }),
  }
  return [breadcrumbJsonLd(browseIndexBreadcrumbItems(locale)), collection]
}

/**
 * Structured data for a browse landing: breadcrumb plus a CollectionPage
 * whose mainEntity is the truthful list of visible listings when present.
 */
export function browseLandingJsonLd(
  locale: Locale,
  landing: BrowseLanding,
  visibleItems: readonly AdSummary[],
): JsonLdNode[] {
  const url = absoluteUrl(browseLandingPath(locale, landing.slug))
  const collection: JsonLdNode = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${url}#collection`,
    name: browseLandingHeading(locale, landing),
    description: browseLandingDescription(locale, landing),
    url,
    inLanguage: localeTag(locale),
    isPartOf: WEBSITE_NODE,
    ...(visibleItems.length > 0
      ? {
          mainEntity: withoutContext(searchItemListJsonLd(locale, { items: [...visibleItems] })),
        }
      : {}),
  }
  return [breadcrumbJsonLd(browseLandingBreadcrumbItems(locale, landing)), collection]
}
