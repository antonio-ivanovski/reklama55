import { categoryIconFor, type CategoryTone } from './catalog'
import { categoryOptionLabel } from './categories'
import type {
  AdDetail,
  AdSummary,
  HomeData,
  Locale,
  Price,
  SellerAdPreview,
  Taxonomy,
} from './domain'
import { describeActiveFilters, type FilterSchema } from './filters'
import { formatNumber, formatPrice } from './format'
import { t } from './i18n'
import {
  activeListingsPhrase,
  categoryLandingDescription,
  cleanSummaryText,
  resultCountPhrase,
} from './page-copy'
import { extractFilters, type SearchUrlState } from './search-params'
import { isIndexableSearchState } from './seo'
import { stripHtml, toExcerpt } from './text'

const PREVIEW_LIMIT = 3
const COMPARE_PREVIEW_LIMIT = 4
const MAX_FILTERS_IN_DESCRIPTION = 4
const FILTER_RAW_KEY_PATTERN = /^f\d{1,6}(?::|$)/

export interface SummaryAdSource {
  id: number
  title: string
  price: Price
  cityName: string | null
  badges: Pick<AdSummary['badges'], 'promoted'>
  categoryId?: number | null
}

export interface SummaryAd {
  id: number
  title: string
  price: Price
  cityName: string | null
  promoted: boolean
  categoryId?: number | null
}

export interface SummaryCardListing {
  id: number
  title: string
  priceText: string
  location: string
  promoted: boolean
}

export interface SummaryCardCount {
  value: string
  label: string
}

export type SummaryCardKind = 'search' | 'home' | 'category' | 'brand' | 'compare' | 'seller'

export interface SummaryCardModel {
  kind: SummaryCardKind
  locale: Locale
  eyebrow: string
  title: string
  tone: CategoryTone
  count: SummaryCardCount | null
  chips: string[]
  listings: SummaryCardListing[]
  emptyTitle: string
  emptyBody: string
}

export interface PageSummary {
  title: string
  shareTitle: string
  description: string
  imageAlt: string
  card: SummaryCardModel
}

export interface SearchSummaryInput {
  state: SearchUrlState
  taxonomy?: Taxonomy | null
  filterSchema?: FilterSchema | null
  total?: number | null
  ads?: readonly SummaryAd[]
}

interface SummaryLabels {
  eyebrow: string
  category: string
  location: string
  price: string
  keywords: string
  allCategories: string
  allNorthMacedonia: string
  sortPriceAsc: string
  promoted: string
  listing: string
  priceOnRequest: string
  noVisibleListings: string
  filtersCount: (count: number) => string
  moreFilters: (count: number) => string
  partialPriceFrom: (value: string) => string
  partialPriceTo: (value: string) => string
}

function labelsFor(locale: Locale): SummaryLabels {
  if (locale === 'mk') {
    return {
      eyebrow: 'Пребарување',
      category: 'Категорија',
      location: 'Локација',
      price: 'Цена',
      keywords: 'Клучни зборови',
      allCategories: 'Сите категории',
      allNorthMacedonia: 'Цела Македонија',
      sortPriceAsc: 'Подредено по цена (растечки)',
      promoted: 'Промотирано',
      listing: 'Оглас',
      priceOnRequest: 'Цена по барање',
      noVisibleListings: 'Нема прикажани огласи во прегледот.',
      filtersCount: (count) => `${count} ${count === 1 ? 'филтер' : 'филтри'}`,
      moreFilters: (count) => `уште ${count} филтри`,
      partialPriceFrom: (value) => `од €${value}`,
      partialPriceTo: (value) => `до €${value}`,
    }
  }
  return {
    eyebrow: 'Search',
    category: 'Category',
    location: 'Location',
    price: 'Price',
    keywords: 'Keyword',
    allCategories: 'All categories',
    allNorthMacedonia: 'All of North Macedonia',
    sortPriceAsc: 'Sorted by price (low to high)',
    promoted: 'Promoted',
    listing: 'Listing',
    priceOnRequest: 'Price on request',
    noVisibleListings: 'No visible listings in this preview.',
    filtersCount: (count) => `${count} ${count === 1 ? 'filter' : 'filters'}`,
    moreFilters: (count) => `${count} more ${count === 1 ? 'filter' : 'filters'}`,
    partialPriceFrom: (value) => `from €${value}`,
    partialPriceTo: (value) => `up to €${value}`,
  }
}

export function summaryCardLabels(locale: Locale): {
  promoted: string
  listing: string
  priceOnRequest: string
} {
  const copy = labelsFor(locale)
  return {
    promoted: copy.promoted,
    listing: copy.listing,
    priceOnRequest: copy.priceOnRequest,
  }
}

export function toSummaryAd(ad: SummaryAdSource): SummaryAd {
  return {
    id: ad.id,
    title: ad.title,
    price: ad.price,
    cityName: ad.cityName,
    promoted: Boolean(ad.badges.promoted),
    ...(ad.categoryId !== undefined ? { categoryId: ad.categoryId } : {}),
  }
}

/** Maps deduped source ads in their given order, capped for card previews. */
export function summaryAdsFrom(ads: readonly SummaryAdSource[], limit: number): SummaryAd[] {
  const seen = new Set<number>()
  const mapped: SummaryAd[] = []
  for (const ad of ads) {
    if (seen.has(ad.id)) continue
    seen.add(ad.id)
    mapped.push(toSummaryAd(ad))
    if (mapped.length >= limit) break
  }
  return mapped
}

export function toCardListing(locale: Locale, ad: SummaryAd): SummaryCardListing {
  const copy = labelsFor(locale)
  return {
    id: ad.id,
    title: cleanSummaryText(ad.title, 92) || copy.listing,
    priceText: cleanSummaryText(formatPrice(ad.price, locale), 32) || copy.priceOnRequest,
    location: cleanSummaryText(ad.cityName ?? '', 40),
    promoted: ad.promoted,
  }
}

export function cardListings(
  locale: Locale,
  ads: readonly SummaryAd[],
  limit: number,
): SummaryCardListing[] {
  return ads.slice(0, limit).map((ad) => toCardListing(locale, ad))
}

function quote(locale: Locale, value: string): string {
  return locale === 'mk' ? `„${value}“` : `“${value}”`
}

function resolveSearchContext(locale: Locale, input: SearchSummaryInput) {
  const query = input.state.q?.trim() ?? ''
  const category = input.state.cat
    ? input.taxonomy?.categories.find((item) => item.id === input.state.cat)
    : undefined
  const categoryLabel = category ? categoryOptionLabel(locale, category) : ''
  const city = input.state.city
    ? input.taxonomy?.cities.find((item) => item.id === input.state.city)
    : undefined
  const cityLabel = city?.name?.trim() ?? ''
  return { query, categoryLabel, cityLabel }
}

/** Page heading shared by the document title and search card. */
export function searchHeadingFor(
  locale: Locale,
  input: { query: string; categoryLabel: string; cityLabel: string },
): string {
  if (input.query) {
    return locale === 'mk' ? `Огласи за „${input.query}“` : `Listings for “${input.query}”`
  }
  if (input.categoryLabel && input.cityLabel) {
    return `${input.categoryLabel} · ${input.cityLabel}`
  }
  return input.categoryLabel || input.cityLabel || t(locale, 'search.title')
}

function priceRangeText(locale: Locale, state: SearchUrlState, labels: SummaryLabels): string {
  const from = state.priceFrom ? formatNumber(state.priceFrom, locale) : ''
  const to = state.priceTo ? formatNumber(state.priceTo, locale) : ''
  if (from && to) return `€${from}–€${to}`
  if (from) return labels.partialPriceFrom(from)
  if (to) return labels.partialPriceTo(to)
  return ''
}

function filterLabelsFor(
  locale: Locale,
  state: SearchUrlState,
  schema: FilterSchema | null | undefined,
): string[] {
  const rawCount = Object.keys(extractFilters(state)).length
  if (rawCount === 0) return []
  if (!schema) {
    return [labelsFor(locale).filtersCount(rawCount)]
  }
  const chips = describeActiveFilters(state, schema, locale)
    .map((chip) => cleanSummaryText(chip.label, 60))
    .filter((label) => label && !FILTER_RAW_KEY_PATTERN.test(label))
  return chips.length > 0 ? chips : [labelsFor(locale).filtersCount(rawCount)]
}

function limitFilterLabels(locale: Locale, labels: readonly string[]): string[] {
  if (labels.length <= MAX_FILTERS_IN_DESCRIPTION) return [...labels]
  const overflow = labels.length - MAX_FILTERS_IN_DESCRIPTION
  return [...labels.slice(0, MAX_FILTERS_IN_DESCRIPTION), labelsFor(locale).moreFilters(overflow)]
}

function appendPunctuation(text: string): string {
  return /[.!?…]$/u.test(text) ? text : `${text}.`
}

function searchTone(state: SearchUrlState, ads: readonly SummaryAd[]): CategoryTone {
  if (state.cat) return categoryIconFor(state.cat).tone
  const firstCategoryId = ads.find((ad) => ad.categoryId != null)?.categoryId
  if (firstCategoryId != null) return categoryIconFor(firstCategoryId).tone
  return 'sky'
}

export function buildSearchSummary(locale: Locale, input: SearchSummaryInput): PageSummary {
  const labels = labelsFor(locale)
  const { query, categoryLabel, cityLabel } = resolveSearchContext(locale, input)
  const state = input.state
  const total = typeof input.total === 'number' && Number.isFinite(input.total) ? input.total : null
  const heading = searchHeadingFor(locale, { query, categoryLabel, cityLabel })
  const countPhrase = total !== null ? resultCountPhrase(locale, total) : ''
  const title = `${heading}${countPhrase ? ` — ${countPhrase}` : ''} | reklama55`

  const details: string[] = []
  const chips: string[] = []
  if (query) details.push(`${labels.keywords}: ${quote(locale, query)}`)
  if (categoryLabel) {
    const text = `${labels.category}: ${categoryLabel}`
    chips.push(text)
    details.push(text)
  }
  if (cityLabel) {
    const text = `${labels.location}: ${cityLabel}`
    chips.push(text)
    details.push(text)
  }
  if (!query && !categoryLabel && !cityLabel) {
    const categoryText = `${labels.category}: ${labels.allCategories}`
    const locationText = `${labels.location}: ${labels.allNorthMacedonia}`
    chips.push(categoryText, locationText)
    details.push(categoryText, locationText)
  }
  const priceText = priceRangeText(locale, state, labels)
  if (priceText) {
    const text = `${labels.price}: ${priceText}`
    chips.push(text)
    details.push(text)
  }
  const filterLabels = filterLabelsFor(locale, state, input.filterSchema)
  chips.push(...filterLabels)
  details.push(...limitFilterLabels(locale, filterLabels))
  if (state.sort === 'price_asc') {
    chips.push(labels.sortPriceAsc)
    details.push(labels.sortPriceAsc)
  }

  let description: string
  if (isIndexableSearchState(state) && total !== null && total > 0) {
    if (!query && !cityLabel && categoryLabel) {
      description = categoryLandingDescription(locale, categoryLabel, total)
    } else if (!query && !categoryLabel && cityLabel) {
      description =
        locale === 'mk'
          ? `${activeListingsPhrase(locale, total)} во ${cityLabel} на reklama55: најнови понуди, цени и локации во сите категории.`
          : `${activeListingsPhrase(locale, total)} in ${cityLabel} on reklama55: the latest offers, prices and locations across all categories.`
    } else if (!query && !categoryLabel && !cityLabel) {
      description =
        locale === 'mk'
          ? `Пребарај ${activeListingsPhrase(locale, total)} низ Македонија на reklama55: возила, недвижности, техника и повеќе со цени и локации.`
          : `Browse ${activeListingsPhrase(locale, total)} across North Macedonia on reklama55: vehicles, property, tech and more with prices and locations.`
    } else {
      description = appendPunctuation(
        [...(total !== null ? [countPhrase] : []), ...details].join(' · '),
      )
    }
  } else {
    description = appendPunctuation(
      [...(total !== null ? [countPhrase] : []), ...details].join(' · '),
    )
  }

  const scope = [categoryLabel, cityLabel].filter(Boolean).join(' · ')
  const altLead = query
    ? locale === 'mk'
      ? `Резултати за „${query}“`
      : `Results for “${query}”`
    : heading
  const altWhere = query && scope ? (locale === 'mk' ? ` во ${scope}` : ` in ${scope}`) : ''
  const imageAlt = `${altLead}${altWhere}${countPhrase ? ` — ${countPhrase}` : ''} · reklama55`

  const ads = input.ads ?? []
  const listings = cardListings(locale, ads, PREVIEW_LIMIT)
  const countLabel = total === 1 ? t(locale, 'search.result') : t(locale, 'search.results')

  return {
    title,
    shareTitle: `${heading}${countPhrase ? ` — ${countPhrase}` : ''}`,
    description,
    imageAlt,
    card: {
      kind: 'search',
      locale,
      eyebrow: labels.eyebrow,
      title: heading,
      tone: searchTone(state, ads),
      count: total !== null ? { value: formatNumber(total, locale), label: countLabel } : null,
      chips,
      listings,
      emptyTitle: total === 0 ? t(locale, 'search.empty.title') : labels.noVisibleListings,
      emptyBody:
        total === 0
          ? t(locale, 'search.empty.body')
          : locale === 'mk'
            ? 'Прилагоди ги филтрите или отвори ја страницата за целосни резултати.'
            : 'Adjust the filters or open the page for the full results.',
    },
  }
}

const HOME_TITLE: Record<Locale, string> = {
  mk: 'reklama55 — огласи низ Македонија: возила, недвижности и техника',
  en: 'reklama55 — classifieds across North Macedonia: vehicles, property and tech',
}

export interface HomeSummaryInput {
  totalAds?: number | null
  ads?: readonly SummaryAd[]
}

export function buildHomeSummary(locale: Locale, input: HomeSummaryInput = {}): PageSummary {
  const mk = locale === 'mk'
  const total =
    typeof input.totalAds === 'number' && Number.isFinite(input.totalAds) ? input.totalAds : null
  const countPhrase = total !== null ? activeListingsPhrase(locale, total) : ''
  const description = countPhrase
    ? mk
      ? `${countPhrase} низ Македонија на reklama55 — возила, недвижности, техника и повеќе, со јасни цени, локации и спецификации.`
      : `${countPhrase} across North Macedonia on reklama55 — vehicles, property, tech and more with clear prices, locations and specs.`
    : mk
      ? 'Пребарај возила, недвижности, техника и други огласи низ Македонија на reklama55 — со јасни цени, локации и спецификации.'
      : 'Browse vehicles, property, tech and other listings across North Macedonia on reklama55 — with clear prices, locations and specs.'
  const ads = input.ads ?? []
  return {
    title: HOME_TITLE[locale],
    shareTitle: HOME_TITLE[locale],
    description,
    imageAlt: countPhrase
      ? `${countPhrase} — reklama55`
      : mk
        ? 'reklama55 — огласи низ Македонија'
        : 'reklama55 — classifieds across North Macedonia',
    card: {
      kind: 'home',
      locale,
      eyebrow: mk ? 'Огласи' : 'Classifieds',
      title: mk ? 'Огласи низ Македонија' : 'Classifieds across North Macedonia',
      tone: 'butter',
      count:
        total !== null
          ? {
              value: formatNumber(total, locale),
              label:
                total === 1
                  ? mk
                    ? 'активен оглас'
                    : 'active listing'
                  : mk
                    ? 'активни огласи'
                    : 'active listings',
            }
          : null,
      chips: mk ? ['Сите категории', 'Цела Македонија'] : ['All categories', 'North Macedonia'],
      listings: cardListings(locale, ads, PREVIEW_LIMIT),
      emptyTitle: mk ? 'Нема активни огласи во моментов.' : 'No active listings right now.',
      emptyBody: mk ? 'Пробај повторно за неколку минути.' : 'Try again in a few minutes.',
    },
  }
}

const COMPARE_COPY: Record<
  Locale,
  {
    title: string
    description: string
    imageAlt: string
    emptyTitle: string
    emptyBody: string
    chips: string[]
  }
> = {
  mk: {
    title: 'Спореди огласи — reklama55',
    description:
      'Спореди до четири огласи еден до друг: цена, локација, категорија и спецификации со јасно означени разлики.',
    imageAlt: 'Спореди огласи на reklama55',
    emptyTitle: 'Спореди пред да одлучиш',
    emptyBody: 'Избери до четири огласи за да ги споредиш цените, локациите и спецификациите.',
    chips: ['Цена', 'Локација', 'Категорија', 'Спецификации'],
  },
  en: {
    title: 'Compare listings — reklama55',
    description:
      'Compare up to four listings side by side: price, location, category and specs with differences clearly marked.',
    imageAlt: 'Compare listings on reklama55',
    emptyTitle: 'Compare before you decide',
    emptyBody: 'Pick up to four listings to compare prices, locations and specs side by side.',
    chips: ['Price', 'Location', 'Category', 'Specs'],
  },
}

export function buildCompareSummary(locale: Locale, ads: readonly SummaryAd[] = []): PageSummary {
  const copy = COMPARE_COPY[locale]
  const mk = locale === 'mk'
  if (ads.length === 0) {
    return {
      title: copy.title,
      shareTitle: copy.title.replace(/\s+[—-]\s+reklama55$/u, ''),
      description: copy.description,
      imageAlt: copy.imageAlt,
      card: {
        kind: 'compare',
        locale,
        eyebrow: mk ? 'Спореди' : 'Compare',
        title: copy.emptyTitle,
        tone: 'peach',
        count: null,
        chips: [],
        listings: [],
        emptyTitle: copy.emptyTitle,
        emptyBody: copy.emptyBody,
      },
    }
  }

  const shown = ads.slice(0, COMPARE_PREVIEW_LIMIT)
  const listingTitles = shown.map(
    (ad) => cleanSummaryText(ad.title, 42) || (mk ? 'Оглас' : 'Listing'),
  )
  const shareTitle = `${mk ? 'Спореди' : 'Compare'}: ${listingTitles.join(' · ')}`
  const itemSummaries = shown.map((ad) => {
    const title = cleanSummaryText(ad.title, 42) || (mk ? 'Оглас' : 'Listing')
    return `${title} — ${cleanSummaryText(formatPrice(ad.price, locale), 24) || labelsFor(locale).priceOnRequest}`
  })
  const description = mk
    ? `Споредба: ${itemSummaries.join(' · ')}. Цени, локации, категории и спецификации еден до друг.`
    : `Compare: ${itemSummaries.join(' · ')}. Prices, locations, categories and specs side by side.`
  return {
    title: `${shareTitle} | reklama55`,
    shareTitle,
    description,
    imageAlt: `${mk ? 'Споредба' : 'Compare'}: ${listingTitles.join(' · ')} · reklama55`,
    card: {
      kind: 'compare',
      locale,
      eyebrow: mk ? 'Спореди' : 'Compare',
      title: mk ? `Споредба на ${shown.length} огласи` : `${shown.length} listings side by side`,
      tone: 'peach',
      count: {
        value: formatNumber(shown.length, locale),
        label: shown.length === 1 ? (mk ? 'оглас' : 'listing') : mk ? 'огласи' : 'listings',
      },
      chips: copy.chips,
      listings: cardListings(locale, shown, COMPARE_PREVIEW_LIMIT),
      emptyTitle: copy.emptyTitle,
      emptyBody: copy.emptyBody,
    },
  }
}

export interface AdHeadCopy {
  title: string
  shareTitle: string
  description: string
  imageAlt: string
}

export function buildAdHeadCopy(
  locale: Locale,
  ad: Pick<AdDetail, 'title' | 'price' | 'locationText' | 'cityName' | 'description'>,
): AdHeadCopy {
  const listingTitle = cleanSummaryText(ad.title, 140) || t(locale, 'nav.search')
  const price = formatPrice(ad.price, locale)
  const location = cleanSummaryText(ad.locationText ?? ad.cityName ?? '', 60)
  const shareTitle = `${listingTitle} — ${price}`
  const title = `${shareTitle}${location ? ` · ${location}` : ''} | reklama55`
  const excerpt = toExcerpt(stripHtml(ad.description), 180)
  const description = [shareTitle, location, excerpt].filter(Boolean).join(' · ')
  return {
    title,
    shareTitle,
    description,
    imageAlt: `${shareTitle}${location ? ` · ${location}` : ''}`,
  }
}

export interface SellerSummarySource {
  name: string
  city: string | null
  isVerified: boolean
  isPremium: boolean
  isCompany: boolean
  totalAds: number
  ads: readonly SellerAdPreview[]
}

/** Public metadata and OG summary for a Premium seller profile page (no contacts). */
export function buildSellerProfileSummary(
  locale: Locale,
  seller: SellerSummarySource,
): PageSummary {
  const mk = locale === 'mk'
  const name = cleanSummaryText(seller.name, 80) || (mk ? 'Продавач' : 'Seller')
  const count = Math.max(0, Math.trunc(seller.totalAds || seller.ads.length))
  const countPhrase = mk
    ? count === 1
      ? '1 активен оглас'
      : `${formatNumber(count, locale)} активни огласи`
    : count === 1
      ? '1 active listing'
      : `${formatNumber(count, locale)} active listings`
  const city = cleanSummaryText(seller.city ?? '', 50)
  const shareTitle = [name, city].filter(Boolean).join(' · ')
  const title = `${shareTitle} — ${countPhrase} | reklama55`
  const description = mk
    ? `${shareTitle} — ${countPhrase} на reklama55. Прегледај ги сите активни огласи од продавачот.`
    : `${shareTitle} — ${countPhrase} on reklama55. Browse all active listings from this seller.`
  const imageAlt = `${shareTitle} — ${countPhrase} · reklama55`
  const chips = [
    ...(city ? [city] : []),
    ...(seller.isVerified ? [mk ? 'Верифициран' : 'Verified'] : []),
    ...(seller.isCompany ? [mk ? 'Компанија' : 'Company'] : []),
  ]
  const listings = seller.ads.slice(0, PREVIEW_LIMIT).map((ad) => ({
    id: ad.id,
    title: cleanSummaryText(ad.title, 92) || (mk ? 'Оглас' : 'Listing'),
    priceText:
      cleanSummaryText(formatPrice(ad.price, locale), 32) || labelsFor(locale).priceOnRequest,
    location: cleanSummaryText(ad.cityName ?? city, 40),
    promoted: false,
  }))
  return {
    title,
    shareTitle,
    description,
    imageAlt,
    card: {
      kind: 'seller',
      locale,
      eyebrow: mk ? 'Продавач' : 'Seller',
      title: name,
      tone: 'sky',
      count: {
        value: formatNumber(count, locale),
        label: mk ? (count === 1 ? 'оглас' : 'огласи') : count === 1 ? 'listing' : 'listings',
      },
      chips,
      listings,
      emptyTitle: mk ? 'Нема активни огласи во моментов.' : 'No active listings right now.',
      emptyBody: mk ? 'Пробај повторно за неколку минути.' : 'Try again in a few minutes.',
    },
  }
}

/** Keeps HomeData helpers nearby for server loaders without importing server modules. */
export function homeSummaryInputFrom(
  home: Pick<HomeData, 'totalAds' | 'featured' | 'latest'> | null | undefined,
): HomeSummaryInput {
  if (!home) return {}
  return {
    totalAds: home.totalAds,
    ads: summaryAdsFrom([...home.featured, ...home.latest], PREVIEW_LIMIT),
  }
}
