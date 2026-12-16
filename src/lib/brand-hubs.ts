import { categoryIconFor, curatedCategoryTitle, getCuratedCategoryBySlug } from './catalog'
import type { AdSummary, Locale, SearchHubResult } from './domain'
import type { FilterSchema } from './filters'
import { formatNumber } from './format'
import { localeTag, t } from './i18n'
import { activeListingsPhrase, resultCountPhrase } from './page-copy'
import { cardListings, type PageSummary, type SummaryAd } from './page-summary'
import type { SearchUrlState } from './search-params'
import {
  SITE_URL,
  absoluteUrl,
  breadcrumbJsonLd,
  searchItemListJsonLd,
  visibleSearchAds,
  type BreadcrumbItem,
  type JsonLdNode,
} from './seo'

/**
 * Curated brand hub registry. Every `value`/`brandLabel` pair was verified
 * against the live `GetSearchProperties?catId=` option lists; `filterKey` is
 * the upstream property control (`f<propertyId>`) for that category.
 */
export interface BrandHubSeed {
  /** Unique URL slug under `/{locale}/b/<slug>`. */
  slug: string
  displayName: string
  /** Upstream option label, used for BrandLogo matching (`brand-logos.ts`). */
  brandLabel: string
  categoryId: number
  /** Curated category hub slug (`/{locale}/c/<slug>`) this brand belongs to. */
  categoryHubSlug: string
  filterKey: `f${string}`
  value: string
  /** Dependent model control key when the category supports brand → model. */
  modelControlKey?: `f${string}`
  aliases: readonly string[]
}

export const BRAND_HUBS: readonly BrandHubSeed[] = [
  // Cars — category 24 (Автомобили), property f31
  {
    slug: 'bmw',
    displayName: 'BMW',
    brandLabel: 'BMW',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '84',
    modelControlKey: 'f32',
    aliases: ['bmw', 'bavaria'],
  },
  {
    slug: 'audi',
    displayName: 'Audi',
    brandLabel: 'Audi',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '81',
    modelControlKey: 'f32',
    aliases: ['audi'],
  },
  {
    slug: 'volkswagen',
    displayName: 'Volkswagen',
    brandLabel: 'VW Volkswagen',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '134',
    modelControlKey: 'f32',
    aliases: ['vw', 'volkswagen', 'folksvagen'],
  },
  {
    slug: 'mercedes-benz',
    displayName: 'Mercedes-Benz',
    brandLabel: 'Mercedes-Benz',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '113',
    modelControlKey: 'f32',
    aliases: ['mercedes', 'mercedes benz', 'mercedec'],
  },
  {
    slug: 'opel',
    displayName: 'Opel',
    brandLabel: 'Opel',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '118',
    modelControlKey: 'f32',
    aliases: ['opel'],
  },
  {
    slug: 'renault',
    displayName: 'Renault',
    brandLabel: 'Renault',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '123',
    modelControlKey: 'f32',
    aliases: ['renault', 'reno'],
  },
  {
    slug: 'ford',
    displayName: 'Ford',
    brandLabel: 'Ford',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '95',
    modelControlKey: 'f32',
    aliases: ['ford'],
  },
  {
    slug: 'toyota',
    displayName: 'Toyota',
    brandLabel: 'Toyota',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '133',
    modelControlKey: 'f32',
    aliases: ['toyota'],
  },
  {
    slug: 'hyundai',
    displayName: 'Hyundai',
    brandLabel: 'Hyundai',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '98',
    modelControlKey: 'f32',
    aliases: ['hyundai'],
  },
  {
    slug: 'kia',
    displayName: 'Kia',
    brandLabel: 'Kia',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '102',
    modelControlKey: 'f32',
    aliases: ['kia'],
  },
  {
    slug: 'skoda',
    displayName: 'Skoda',
    brandLabel: 'Skoda',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '128',
    modelControlKey: 'f32',
    aliases: ['skoda', 'shkoda'],
  },
  {
    slug: 'peugeot',
    displayName: 'Peugeot',
    brandLabel: 'Peugeot',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '119',
    modelControlKey: 'f32',
    aliases: ['peugeot', 'pezo'],
  },
  {
    slug: 'citroen',
    displayName: 'Citroen',
    brandLabel: 'Citroen',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '88',
    modelControlKey: 'f32',
    aliases: ['citroen'],
  },
  {
    slug: 'tesla',
    displayName: 'Tesla',
    brandLabel: 'Tesla',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '11267',
    modelControlKey: 'f32',
    aliases: ['tesla'],
  },
  {
    slug: 'dacia',
    displayName: 'Dacia',
    brandLabel: 'Dacija',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '89',
    modelControlKey: 'f32',
    aliases: ['dacia', 'dacija'],
  },
  {
    slug: 'fiat',
    displayName: 'Fiat',
    brandLabel: 'Fiat',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '94',
    modelControlKey: 'f32',
    aliases: ['fiat'],
  },
  {
    slug: 'seat',
    displayName: 'Seat',
    brandLabel: 'Seat',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '127',
    modelControlKey: 'f32',
    aliases: ['seat'],
  },
  {
    slug: 'volvo',
    displayName: 'Volvo',
    brandLabel: 'Volvo',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '135',
    modelControlKey: 'f32',
    aliases: ['volvo'],
  },
  {
    slug: 'porsche',
    displayName: 'Porsche',
    brandLabel: 'Porsche',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '121',
    modelControlKey: 'f32',
    aliases: ['porsche', 'porse'],
  },
  {
    slug: 'mazda',
    displayName: 'Mazda',
    brandLabel: 'Mazda',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '112',
    modelControlKey: 'f32',
    aliases: ['mazda'],
  },
  {
    slug: 'alfa-romeo',
    displayName: 'Alfa Romeo',
    brandLabel: 'Alfa Romeo',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '79',
    modelControlKey: 'f32',
    aliases: ['alfa', 'alfa romeo'],
  },
  {
    slug: 'land-rover',
    displayName: 'Land Rover',
    brandLabel: 'LandRover',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '106',
    modelControlKey: 'f32',
    aliases: ['land rover', 'landrover', 'range rover'],
  },
  {
    slug: 'jaguar',
    displayName: 'Jaguar',
    brandLabel: 'Jaguar',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '100',
    modelControlKey: 'f32',
    aliases: ['jaguar'],
  },
  {
    slug: 'mini',
    displayName: 'Mini',
    brandLabel: 'Mini',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '115',
    modelControlKey: 'f32',
    aliases: ['mini', 'mini cooper'],
  },
  {
    slug: 'nissan',
    displayName: 'Nissan',
    brandLabel: 'Nissan',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '117',
    modelControlKey: 'f32',
    aliases: ['nissan'],
  },
  {
    slug: 'mitsubishi',
    displayName: 'Mitsubishi',
    brandLabel: 'Mitsubishi',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '116',
    modelControlKey: 'f32',
    aliases: ['mitsubishi'],
  },
  {
    slug: 'suzuki',
    displayName: 'Suzuki',
    brandLabel: 'Suzuki',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '132',
    modelControlKey: 'f32',
    aliases: ['suzuki'],
  },
  {
    slug: 'honda',
    displayName: 'Honda',
    brandLabel: 'Honda',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '96',
    modelControlKey: 'f32',
    aliases: ['honda'],
  },
  {
    slug: 'jeep',
    displayName: 'Jeep',
    brandLabel: 'Jeep',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '101',
    modelControlKey: 'f32',
    aliases: ['jeep'],
  },
  {
    slug: 'cupra',
    displayName: 'Cupra',
    brandLabel: 'Cupra',
    categoryId: 24,
    categoryHubSlug: 'vozila',
    filterKey: 'f31',
    value: '11638',
    modelControlKey: 'f32',
    aliases: ['cupra'],
  },

  // Phones — category 559 (Мобилни телефони), property f39
  {
    slug: 'apple-iphone',
    displayName: 'Apple iPhone',
    brandLabel: 'Apple ( iPhone)',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '1817',
    aliases: ['iphone', 'apple', 'ajfon'],
  },
  {
    slug: 'samsung-phones',
    displayName: 'Samsung',
    brandLabel: 'Samsung',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '1859',
    aliases: ['samsung', 'galaxy'],
  },
  {
    slug: 'xiaomi',
    displayName: 'Xiaomi',
    brandLabel: 'Xiaomi',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '10651',
    aliases: ['xiaomi', 'redmi', 'poco', 'mi'],
  },
  {
    slug: 'huawei',
    displayName: 'Huawei',
    brandLabel: 'Huawei',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '1836',
    aliases: ['huawei'],
  },
  {
    slug: 'google-pixel',
    displayName: 'Google Pixel',
    brandLabel: 'Google',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '1832',
    aliases: ['google', 'pixel'],
  },
  {
    slug: 'honor',
    displayName: 'HONOR',
    brandLabel: 'HONOR',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '11637',
    aliases: ['honor'],
  },
  {
    slug: 'oppo',
    displayName: 'Oppo',
    brandLabel: 'Oppo',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '10644',
    aliases: ['oppo'],
  },
  {
    slug: 'motorola',
    displayName: 'Motorola',
    brandLabel: 'Motorola',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '1847',
    aliases: ['motorola', 'moto'],
  },
  {
    slug: 'nokia',
    displayName: 'Nokia',
    brandLabel: 'Nokia',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '1851',
    aliases: ['nokia'],
  },
  {
    slug: 'sony-phones',
    displayName: 'Sony',
    brandLabel: 'Sony',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '1865',
    aliases: ['sony', 'xperia'],
  },
  {
    slug: 'lg-phones',
    displayName: 'LG',
    brandLabel: 'LG',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '1842',
    aliases: ['lg'],
  },
  {
    slug: 'zte',
    displayName: 'ZTE',
    brandLabel: 'ZTE',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '1878',
    aliases: ['zte'],
  },
  {
    slug: 'alcatel',
    displayName: 'Alcatel',
    brandLabel: 'Alcatel',
    categoryId: 559,
    categoryHubSlug: 'telefoni',
    filterKey: 'f39',
    value: '1815',
    aliases: ['alcatel'],
  },

  // Laptops — category 582 (Лаптопи), property f172
  {
    slug: 'apple-macbook',
    displayName: 'Apple MacBook',
    brandLabel: 'Apple',
    categoryId: 582,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f172',
    value: '3079',
    aliases: ['apple', 'macbook', 'mac'],
  },
  {
    slug: 'lenovo-laptops',
    displayName: 'Lenovo',
    brandLabel: 'Lenovo',
    categoryId: 582,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f172',
    value: '3085',
    aliases: ['lenovo', 'thinkpad', 'ideapad'],
  },
  {
    slug: 'hp-laptops',
    displayName: 'HP',
    brandLabel: 'HP',
    categoryId: 582,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f172',
    value: '3084',
    aliases: ['hp', 'hewlett packard'],
  },
  {
    slug: 'dell',
    displayName: 'Dell',
    brandLabel: 'Dell',
    categoryId: 582,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f172',
    value: '3082',
    aliases: ['dell', 'inspiron', 'latitude'],
  },
  {
    slug: 'asus-laptops',
    displayName: 'ASUS',
    brandLabel: 'ASUS',
    categoryId: 582,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f172',
    value: '3081',
    aliases: ['asus', 'zenbook', 'rog'],
  },
  {
    slug: 'acer-laptops',
    displayName: 'Acer',
    brandLabel: 'Acer',
    categoryId: 582,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f172',
    value: '3080',
    aliases: ['acer', 'aspire'],
  },
  {
    slug: 'samsung-laptops',
    displayName: 'Samsung',
    brandLabel: 'Samsung',
    categoryId: 582,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f172',
    value: '3086',
    aliases: ['samsung'],
  },
  {
    slug: 'toshiba',
    displayName: 'Toshiba',
    brandLabel: 'Toshiba',
    categoryId: 582,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f172',
    value: '3088',
    aliases: ['toshiba', 'satellite'],
  },

  // Tablets — category 583 (Таблети), property f10004
  {
    slug: 'apple-ipad',
    displayName: 'Apple iPad',
    brandLabel: 'Apple',
    categoryId: 583,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f10004',
    value: '10696',
    aliases: ['apple', 'ipad'],
  },
  {
    slug: 'samsung-tablets',
    displayName: 'Samsung',
    brandLabel: 'Samsung',
    categoryId: 583,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f10004',
    value: '10722',
    aliases: ['samsung', 'galaxy tab'],
  },
  {
    slug: 'lenovo-tablets',
    displayName: 'Lenovo',
    brandLabel: 'Lenovo',
    categoryId: 583,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f10004',
    value: '10712',
    aliases: ['lenovo', 'tab'],
  },
  {
    slug: 'asus-tablets',
    displayName: 'Asus',
    brandLabel: 'Asus',
    categoryId: 583,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f10004',
    value: '10698',
    aliases: ['asus', 'zenpad'],
  },
  {
    slug: 'microsoft-surface',
    displayName: 'Microsoft Surface',
    brandLabel: 'Microsoft',
    categoryId: 583,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f10004',
    value: '10715',
    aliases: ['microsoft', 'surface'],
  },
  {
    slug: 'lg-tablets',
    displayName: 'LG',
    brandLabel: 'LG',
    categoryId: 583,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f10004',
    value: '10713',
    aliases: ['lg'],
  },
  {
    slug: 'sony-tablets',
    displayName: 'Sony',
    brandLabel: 'Sony',
    categoryId: 583,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f10004',
    value: '10724',
    aliases: ['sony', 'xperia'],
  },
  {
    slug: 'acer-tablets',
    displayName: 'Acer',
    brandLabel: 'Acer',
    categoryId: 583,
    categoryHubSlug: 'kompjuteri',
    filterKey: 'f10004',
    value: '10694',
    aliases: ['acer'],
  },

  // TVs — category 638 (Телевизори), property f183
  {
    slug: 'samsung-tv',
    displayName: 'Samsung',
    brandLabel: 'Samsung',
    categoryId: 638,
    categoryHubSlug: 'multimedia',
    filterKey: 'f183',
    value: '3264',
    aliases: ['samsung'],
  },
  {
    slug: 'lg-tv',
    displayName: 'LG',
    brandLabel: 'LG',
    categoryId: 638,
    categoryHubSlug: 'multimedia',
    filterKey: 'f183',
    value: '3256',
    aliases: ['lg'],
  },
  {
    slug: 'sony-tv',
    displayName: 'Sony',
    brandLabel: 'Sony',
    categoryId: 638,
    categoryHubSlug: 'multimedia',
    filterKey: 'f183',
    value: '3269',
    aliases: ['sony', 'bravia'],
  },
  {
    slug: 'panasonic',
    displayName: 'Panasonic',
    brandLabel: 'Panasonic',
    categoryId: 638,
    categoryHubSlug: 'multimedia',
    filterKey: 'f183',
    value: '3261',
    aliases: ['panasonic'],
  },
  {
    slug: 'philips',
    displayName: 'Philips',
    brandLabel: 'Philips',
    categoryId: 638,
    categoryHubSlug: 'multimedia',
    filterKey: 'f183',
    value: '3262',
    aliases: ['philips'],
  },
  {
    slug: 'sharp',
    displayName: 'Sharp',
    brandLabel: 'Sharp',
    categoryId: 638,
    categoryHubSlug: 'multimedia',
    filterKey: 'f183',
    value: '3268',
    aliases: ['sharp'],
  },
  {
    slug: 'toshiba-tv',
    displayName: 'Toshiba',
    brandLabel: 'Toshiba',
    categoryId: 638,
    categoryHubSlug: 'multimedia',
    filterKey: 'f183',
    value: '3271',
    aliases: ['toshiba'],
  },

  // Cameras — category 640 (Фото апарати), property f182
  {
    slug: 'canon',
    displayName: 'Canon',
    brandLabel: 'Canon',
    categoryId: 640,
    categoryHubSlug: 'multimedia',
    filterKey: 'f182',
    value: '3221',
    aliases: ['canon', 'eos'],
  },
  {
    slug: 'nikon',
    displayName: 'Nikon',
    brandLabel: 'Nikon',
    categoryId: 640,
    categoryHubSlug: 'multimedia',
    filterKey: 'f182',
    value: '3229',
    aliases: ['nikon'],
  },
  {
    slug: 'sony-cameras',
    displayName: 'Sony',
    brandLabel: 'Sony',
    categoryId: 640,
    categoryHubSlug: 'multimedia',
    filterKey: 'f182',
    value: '3235',
    aliases: ['sony', 'alpha'],
  },
  {
    slug: 'fujifilm',
    displayName: 'Fujifilm',
    brandLabel: 'Fujifilm',
    categoryId: 640,
    categoryHubSlug: 'multimedia',
    filterKey: 'f182',
    value: '3223',
    aliases: ['fujifilm', 'fuji'],
  },
  {
    slug: 'panasonic-cameras',
    displayName: 'Panasonic',
    brandLabel: 'Panasonic',
    categoryId: 640,
    categoryHubSlug: 'multimedia',
    filterKey: 'f182',
    value: '3231',
    aliases: ['panasonic', 'lumix'],
  },
  {
    slug: 'gopro',
    displayName: 'GoPro',
    brandLabel: 'GoPro',
    categoryId: 640,
    categoryHubSlug: 'multimedia',
    filterKey: 'f182',
    value: '11008',
    aliases: ['gopro', 'go pro'],
  },
  {
    slug: 'olympus',
    displayName: 'Olympus',
    brandLabel: 'Olympus',
    categoryId: 640,
    categoryHubSlug: 'multimedia',
    filterKey: 'f182',
    value: '3230',
    aliases: ['olympus'],
  },
  {
    slug: 'kodak',
    displayName: 'Kodak',
    brandLabel: 'Kodak',
    categoryId: 640,
    categoryHubSlug: 'multimedia',
    filterKey: 'f182',
    value: '3225',
    aliases: ['kodak'],
  },
]

const BY_SLUG = new Map(BRAND_HUBS.map((seed) => [seed.slug, seed]))

/** Resolves a URL slug (case-insensitive, trimmed) to a curated brand hub. */
export function resolveBrandHub(slug: string | null | undefined): BrandHubSeed | null {
  if (!slug) return null
  return BY_SLUG.get(slug.trim().toLowerCase()) ?? null
}

/** Canonical path for a curated brand hub in one locale. */
export function brandHubPath(locale: Locale, slug: string): string {
  return `/${locale}/b/${slug}`
}

/** Brand seeds belonging to one upstream category id, in registry order. */
export function brandHubsForCategory(categoryId: number): BrandHubSeed[] {
  return BRAND_HUBS.filter((seed) => seed.categoryId === categoryId)
}

/** Search URL state that filters listings to one brand hub. */
export function brandHubSearchState(seed: BrandHubSeed): SearchUrlState {
  const state: SearchUrlState = { cat: seed.categoryId }
  state[seed.filterKey] = seed.value
  return state
}

export const BRAND_HUB_MAX_LISTINGS = 12

/**
 * Deduped, promoted-first visible listings for a brand hub page. Used for both
 * the rendered grid and JSON-LD so structured data matches what is shown.
 */
export function brandHubVisibleItems(
  result: Pick<SearchHubResult, 'promoted' | 'organic'>,
  limit = BRAND_HUB_MAX_LISTINGS,
): AdSummary[] {
  return visibleSearchAds(result, limit)
}

/**
 * Guards against schema drift: the brand hub must only render when its seed
 * filter is still present in the active schema and survived URL sanitization.
 */
export function brandHubFilterApplied(
  seed: BrandHubSeed,
  state: SearchUrlState,
  schema: FilterSchema,
): boolean {
  if (state.cat !== seed.categoryId) return false
  if (state[seed.filterKey] !== seed.value) return false
  const control = schema.controls.find(
    (item) => item.kind === 'select' && item.key === seed.filterKey,
  )
  if (!control || control.kind !== 'select') return false
  return control.options.some((option) => option.value === seed.value)
}

export interface BrandHubPair {
  slug: string
  mk: string
  en: string
}

/** Locale pairs for hreflang/sitemap entries: one per curated brand hub. */
export function listBrandHubPairs(seeds: readonly BrandHubSeed[] = BRAND_HUBS): BrandHubPair[] {
  return seeds.map((seed) => ({
    slug: seed.slug,
    mk: brandHubPath('mk', seed.slug),
    en: brandHubPath('en', seed.slug),
  }))
}

function brandCategoryTitle(seed: BrandHubSeed, locale: Locale): string {
  const parent = getCuratedCategoryBySlug(seed.categoryHubSlug)
  return parent ? curatedCategoryTitle(parent, locale) : seed.categoryHubSlug
}

/** Curated category label this brand belongs to, for page copy and cards. */
export function brandHubCategoryTitle(seed: BrandHubSeed, locale: Locale): string {
  return brandCategoryTitle(seed, locale)
}

/** Visible page heading, e.g. „BMW огласи — Моторни возила“. */
export function brandHubHeading(locale: Locale, seed: BrandHubSeed): string {
  const categoryTitle = brandCategoryTitle(seed, locale)
  return locale === 'mk'
    ? `${seed.displayName} огласи — ${categoryTitle}`
    : `${seed.displayName} listings — ${categoryTitle}`
}

export function brandHubDescription(
  locale: Locale,
  seed: BrandHubSeed,
  total?: number | null,
): string {
  const categoryTitle = brandCategoryTitle(seed, locale)
  const hasCount = typeof total === 'number' && Number.isFinite(total)
  if (locale === 'mk') {
    const intro = hasCount
      ? `${activeListingsPhrase(locale, total)} за ${seed.displayName} во категоријата ${categoryTitle} на reklama55`
      : `Активни огласи за ${seed.displayName} во категоријата ${categoryTitle} на reklama55`
    return `${intro}: најнови понуди, цени и локации низ Македонија.`
  }
  const intro = hasCount
    ? `${activeListingsPhrase(locale, total)} for ${seed.displayName} in ${categoryTitle} on reklama55`
    : `Browse active ${seed.displayName} listings in ${categoryTitle} on reklama55`
  return `${intro}: the latest offers, prices and locations across North Macedonia.`
}

export interface BrandHubSummaryInput {
  total?: number | null
  ads?: readonly SummaryAd[]
}

/** Page-specific copy and card model for a brand hub with live data. */
export function buildBrandHubSummary(
  locale: Locale,
  seed: BrandHubSeed,
  input: BrandHubSummaryInput = {},
): PageSummary {
  const mk = locale === 'mk'
  const heading = brandHubHeading(locale, seed)
  const categoryTitle = brandCategoryTitle(seed, locale)
  const parent = getCuratedCategoryBySlug(seed.categoryHubSlug)
  const tone = parent?.tone ?? categoryIconFor(seed.categoryId).tone
  const total = typeof input.total === 'number' && Number.isFinite(input.total) ? input.total : null
  const countPhrase = total !== null ? resultCountPhrase(locale, total) : ''
  const shareTitle = `${heading}${countPhrase ? ` — ${countPhrase}` : ''}`
  return {
    title: brandHubTitle(locale, seed, total),
    shareTitle,
    description: brandHubDescription(locale, seed, total),
    imageAlt: `${shareTitle} · reklama55`,
    card: {
      kind: 'brand',
      locale,
      eyebrow: mk ? 'Бренд' : 'Brand',
      title: heading,
      tone,
      count:
        total !== null
          ? {
              value: formatNumber(total, locale),
              label: t(locale, total === 1 ? 'search.result' : 'search.results'),
            }
          : null,
      chips: [
        mk ? `Категорија: ${categoryTitle}` : `Category: ${categoryTitle}`,
        mk ? 'Локација: Цела Македонија' : 'Location: All of North Macedonia',
      ],
      listings: cardListings(locale, input.ads ?? [], 3),
      emptyTitle: mk ? 'Нема активни огласи за овој бренд.' : 'No active listings for this brand.',
      emptyBody: mk
        ? 'Пробај друга категорија или исчисти ги филтрите.'
        : 'Try another category or clear the filters.',
    },
  }
}

export function brandHubTitle(locale: Locale, seed: BrandHubSeed, total?: number | null): string {
  const heading = brandHubHeading(locale, seed)
  const count =
    typeof total === 'number' && Number.isFinite(total)
      ? `${formatNumber(total, locale)} ${t(locale, total === 1 ? 'search.result' : 'search.results')}`
      : ''
  return `${heading}${count ? ` — ${count}` : ''} | reklama55`
}

export function brandHubBreadcrumbItems(locale: Locale, seed: BrandHubSeed): BreadcrumbItem[] {
  return [
    { name: t(locale, 'nav.home'), path: `/${locale}` },
    { name: t(locale, 'nav.search'), path: `/${locale}/search` },
    {
      name: brandCategoryTitle(seed, locale),
      path: `/${locale}/c/${seed.categoryHubSlug}`,
    },
    { name: seed.displayName, path: brandHubPath(locale, seed.slug) },
  ]
}

function withoutContext(node: JsonLdNode): JsonLdNode {
  const clone: JsonLdNode = { ...node }
  delete clone['@context']
  return clone
}

/**
 * Structured data for a brand hub: a breadcrumb trail plus a CollectionPage
 * whose mainEntity is the truthful list of visible, deduplicated ads supplied
 * by the page (never the raw upstream ordering).
 */
export function brandHubJsonLd(
  locale: Locale,
  seed: BrandHubSeed,
  visibleItems: readonly AdSummary[],
): JsonLdNode[] {
  const url = absoluteUrl(brandHubPath(locale, seed.slug))
  const collection: JsonLdNode = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${url}#collection`,
    name: brandHubHeading(locale, seed),
    description: brandHubDescription(locale, seed),
    url,
    inLanguage: localeTag(locale),
    isPartOf: {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: 'reklama55',
      url: SITE_URL,
    },
    mainEntity: withoutContext(searchItemListJsonLd(locale, { items: [...visibleItems] })),
  }
  return [breadcrumbJsonLd(brandHubBreadcrumbItems(locale, seed)), collection]
}
