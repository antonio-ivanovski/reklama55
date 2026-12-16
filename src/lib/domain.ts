export const LOCALES = ['mk', 'en'] as const

export type Locale = (typeof LOCALES)[number]

export type CurrencyCode = 'EUR' | 'MKD' | 'USD' | 'UNKNOWN'

export type PriceKind = 'fixed' | 'negotiable' | 'unknown'

export interface Price {
  kind: PriceKind
  amount: number | null
  currency: CurrencyCode
  previousAmount: number | null
}

export interface AdBadges {
  promoted: boolean
  highlighted: boolean
  company: boolean
  isNew: boolean
  urgent: boolean
}

export interface AdImageSet {
  small: string
  big: string
}

export interface AdSummary {
  id: number
  title: string
  price: Price
  imageUrl: string | null
  imageCount: number
  /** Up to 12 normalized image sets; low-res first, full-res loaded lazily. */
  images: AdImageSet[]
  cityId: number | null
  cityName: string | null
  categoryId: number | null
  categoryName: string | null
  publishedAt: string | null
  dateLabel: string | null
  specs: string[]
  badges: AdBadges
}

export interface AdSpec {
  propertyId: number | null
  label: string
  value: string
}

export interface RowEnrichment {
  descriptionExcerpt: string | null
  specs: AdSpec[]
}

export interface Seller {
  id: number | null
  name: string
  city: string | null
  municipality: string | null
  phone: string | null
  email: string | null
  website: string | null
  isVerified: boolean
  isPremium: boolean
  isCompany: boolean
  logoUrl: string | null
}

export interface AdDetail extends Omit<AdSummary, 'specs' | 'images'> {
  description: string
  specs: AdSpec[]
  /** All normalized image sets; low-res first, full-res loaded lazily. */
  images: AdImageSet[]
  latitude: number | null
  longitude: number | null
  locationText: string | null
  categoryText: string | null
  seller: Seller | null
  originalUrl: string
  videoUrl: string | null
  adType: string | null
}

export interface Category {
  id: number
  parentId: number | null
  title: string
  rank: number
  level: number
  hasChildren: boolean
}

export interface City {
  id: number
  parentId: number | null
  name: string
  latitude: number | null
  longitude: number | null
  hasChildren: boolean
}

export interface Taxonomy {
  categories: Category[]
  cities: City[]
}

/**
 * Search result page payload without the flat `items` copy. Page/SSR payloads
 * send the same split lists once (`promoted` + `organic`); full REST/MCP
 * responses keep `items` in {@link SearchResult}.
 */
export interface SearchPageResult {
  total: number
  totalPages: number
  page: number
  pageSize: number
  promoted: AdSummary[]
  organic: AdSummary[]
}

export interface SearchResult extends SearchPageResult {
  items: AdSummary[]
}

export type SearchSort = 'newest' | 'price_asc'

export type SearchView = 'rows' | 'grid'

export interface SearchParams {
  q: string
  categoryId: number | null
  cityId: number | null
  priceFrom: number | null
  priceTo: number | null
  sort: SearchSort
  page: number
  filters: Record<string, string>
}

export interface HomeData {
  totalAds: number | null
  featured: AdSummary[]
  latest: AdSummary[]
}
