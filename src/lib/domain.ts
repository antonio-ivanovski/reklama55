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
  /** Raw upstream property value/option id when distinct from the display value. */
  valueId?: string
}

export interface RowEnrichment {
  descriptionExcerpt: string | null
  specs: AdSpec[]
}

export interface SellerAdPreview {
  id: number
  title: string
  price: Price
  imageUrl: string | null
  cityName: string | null
  categoryName: string | null
  dateLabel: string | null
  isCompany: boolean
}

export interface Seller {
  id: number | null
  name: string
  city: string | null
  municipality: string | null
  address: string | null
  description: string | null
  slogan: string | null
  phone: string | null
  email: string | null
  website: string | null
  facebook: string | null
  youtube: string | null
  instagram: string | null
  tiktok: string | null
  isVerified: boolean
  isPremium: boolean
  isCompany: boolean
  logoUrl: string | null
  onViber: boolean
  onWhatsapp: boolean
  activeAdsCount: number
  latestAds: SellerAdPreview[]
}

export interface SellerCategory {
  id: number
  title: string
}

export interface SellerProfile {
  id: number
  name: string
  city: string | null
  municipality: string | null
  address: string | null
  description: string | null
  slogan: string | null
  phone: string | null
  email: string | null
  website: string | null
  facebook: string | null
  youtube: string | null
  instagram: string | null
  tiktok: string | null
  logoUrl: string | null
  coverUrl: string | null
  isVerified: boolean
  isPremium: boolean
  isCompany: boolean
  onViber: boolean
  onWhatsapp: boolean
  categories: SellerCategory[]
  totalAds: number
  ads: SellerAdPreview[]
}

export interface SellerProfilePageData {
  profile: Omit<SellerProfile, 'ads'>
  ads: SellerAdPreview[]
  totalAds: number
  nextOffset: number | null
  /** True only while the seller is opted into profile-level discovery. */
  indexable: boolean
}

export interface SellerAdsPageData {
  ads: SellerAdPreview[]
  nextOffset: number | null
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

export interface SearchHiddenSegment {
  kind: 'hidden'
  count: number
  cursor: string
}

export interface SearchTimelineAdEntry {
  kind: 'ad'
  ad: AdSummary
}

export type SearchTimelineEntry = SearchTimelineAdEntry | SearchHiddenSegment

/**
 * Bounded cursor stream payload for the search page: source-ordered timeline
 * entries (visible ads plus collapsed hidden invalid-price descriptors) and an
 * opaque next cursor. `total` is the unverified upstream source total.
 */
export interface SearchPageResult {
  timeline: SearchTimelineEntry[]
  nextCursor: string | null
  total: number
  windowCapped: boolean
}

/** Lean split result for category/brand hub grids (no flat items or paging). */
export interface SearchHubResult {
  total: number
  promoted: AdSummary[]
  organic: AdSummary[]
}

/**
 * Internal paginated source result kept for non-stream server callers such as
 * price-context comparison sampling; public search surfaces use cursor streams.
 */
export interface SearchResult extends SearchHubResult {
  items: AdSummary[]
  totalPages: number
  page: number
  pageSize: number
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
  filters: Record<string, string>
}

/** Internal paginated upstream request parameters (never part of public URL state). */
export type SearchSourceParams = SearchParams & { page?: number }

export interface HomeData {
  totalAds: number | null
  featured: AdSummary[]
  latest: AdSummary[]
}
