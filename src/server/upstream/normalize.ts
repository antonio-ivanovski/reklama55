import { URL } from 'node:url'

import type {
  AdBadges,
  AdDetail,
  AdImageSet,
  AdSpec,
  AdSummary,
  Category,
  City,
  CurrencyCode,
  Price,
  Seller,
} from '#/lib/domain'
import { parseNumericAmount } from '#/lib/money'
import { splitSpecs, stripHtml, toPlainLine } from '#/lib/text'

import type {
  RawAdDetailRow,
  RawAdRow,
  RawCategoriesResponse,
  RawCitiesResponse,
  RawSellerRow,
} from './raw'

const ALLOWED_IMAGE_HOSTS = ['reklama5.mk', 'r5.mk']
const ALLOWED_VIDEO_HOSTS = [
  'reklama5.mk',
  'r5.mk',
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'vimeo.com',
]

function isAllowedHost(hostname: string, allowedHosts: readonly string[]): boolean {
  const host = hostname.toLowerCase()
  return allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))
}

export function normalizeCurrency(raw: string | null | undefined): CurrencyCode {
  const value = (raw ?? '').trim().toLowerCase()
  if (!value) return 'UNKNOWN'
  if (
    value === '€' ||
    value === 'eur' ||
    value === 'euro' ||
    value === 'евра' ||
    value === 'евро'
  ) {
    return 'EUR'
  }
  if (
    value === 'ден' ||
    value === 'ден.' ||
    value === 'мкд' ||
    value === 'мкд.' ||
    value === 'mkd' ||
    value === 'den' ||
    value === 'denari'
  ) {
    return 'MKD'
  }
  if (value === '$' || value === 'usd' || value === 'dollar' || value === 'долар') return 'USD'
  return 'UNKNOWN'
}

export const parseAmount = parseNumericAmount

export function parsePrice(
  priceRaw: string | null | undefined,
  currencyRaw: string | null | undefined,
  previousRaw?: string | null,
): Price {
  const currency = normalizeCurrency(currencyRaw)
  const raw = (priceRaw ?? '').trim()
  if (!raw) return { kind: 'unknown', amount: null, currency, previousAmount: null }
  if (/(договор|dogovor|negotiable|по\s*договор)/i.test(raw)) {
    return { kind: 'negotiable', amount: null, currency, previousAmount: null }
  }
  const amount = parseAmount(raw)
  if (amount === null) return { kind: 'unknown', amount: null, currency, previousAmount: null }
  const previousAmount = parseAmount(previousRaw)
  return {
    kind: 'fixed',
    amount,
    currency,
    previousAmount: previousAmount !== null && previousAmount > amount ? previousAmount : null,
  }
}

function lastSundayUtc(year: number, monthIndex: number): number {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0))
  const day = lastDay.getUTCDate() - lastDay.getUTCDay()
  return day
}

/** Europe/Skopje is UTC+1, or UTC+2 between the last Sundays of March and October. */
function skopjeOffsetHours(
  year: number,
  monthIndex: number,
  day: number,
  hour: number,
  minute: number,
): number {
  const dstStart = Date.UTC(year, 2, lastSundayUtc(year, 2), 1, 0, 0) + 3_600_000
  const dstEnd = Date.UTC(year, 9, lastSundayUtc(year, 9), 1, 0, 0) + 3_600_000
  const wallAsUtc = Date.UTC(year, monthIndex, day, hour, minute, 0)
  return wallAsUtc >= dstStart && wallAsUtc < dstEnd ? 2 : 1
}

function fromSkopjeWallClock(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0,
  ms = 0,
): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null
  }
  const offset = skopjeOffsetHours(year, month - 1, day, hour, minute)
  const utc = Date.UTC(year, month - 1, day, hour - offset, minute, second, ms)
  if (!Number.isFinite(utc)) return null
  return new Date(utc).toISOString()
}

/**
 * Upstream timestamps come without an offset (e.g. `2026-12-14T15:39:03.177`) or as
 * `dd.mm.yyyy, HH:mm`. Treat them as Europe/Skopje wall time and store ISO UTC.
 */
export function parseAdDate(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim()
  if (!value) return null

  const localIso = value.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?$/,
  )
  if (localIso) {
    const [, y = '', mo = '', d = '', h = '', mi = '', s = '0', frac = '0'] = localIso
    const ms = Number(frac.padEnd(3, '0').slice(0, 3))
    return fromSkopjeWallClock(
      Number(y),
      Number(mo),
      Number(d),
      Number(h),
      Number(mi),
      Number(s),
      ms,
    )
  }

  const dmY = value.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4}),?\s+(\d{1,2}):(\d{2})/)
  if (dmY) {
    const [, d = '', mo = '', y = '', h = '', mi = ''] = dmY
    return fromSkopjeWallClock(Number(y), Number(mo), Number(d), Number(h), Number(mi))
  }

  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString()
}

function isAllowedImageHost(hostname: string): boolean {
  return isAllowedHost(hostname, ALLOWED_IMAGE_HOSTS)
}

export function sanitizeImageUrl(
  raw: string | null | undefined,
  size?: 'small' | 'medium' | 'big',
): string | null {
  const value = (raw ?? '').trim()
  if (!value) return null
  let candidate = value
  if (candidate.startsWith('//')) candidate = `https:${candidate}`
  else if (candidate.startsWith('/')) candidate = `https://reklama5.mk${candidate}`
  else if (candidate.startsWith('http://'))
    candidate = `https://${candidate.slice('http://'.length)}`
  if (!candidate.startsWith('https://')) return null
  try {
    const url = new URL(candidate)
    if (!isAllowedImageHost(url.hostname)) return null
    if (size) {
      url.pathname = url.pathname.replace(
        /\/photos\/(?:big|medium|small|thumbs)\//,
        `/photos/${size}/`,
      )
    }
    // Upstream occasionally returns a photo folder URL with no file name (e.g. `/photos/small/`).
    // Reject it instead of rendering a broken <img> request.
    if (!/[^/]+$/.test(url.pathname)) return null
    return url.toString()
  } catch {
    return null
  }
}

/**
 * Allows only https video URLs on allowlisted hosts (Reklama5 and common video
 * platforms). Upgrades http:// and protocol-relative URLs; rejects credentials.
 */
export function sanitizeVideoUrl(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim()
  if (!value || /\s/.test(value)) return null
  let candidate = value
  if (candidate.startsWith('//')) candidate = `https:${candidate}`
  else if (/^http:\/\//i.test(candidate)) candidate = `https://${candidate.slice('http://'.length)}`
  if (!/^https:\/\//i.test(candidate)) return null
  try {
    const url = new URL(candidate)
    if (url.protocol !== 'https:') return null
    if (url.username || url.password) return null
    if (!isAllowedHost(url.hostname, ALLOWED_VIDEO_HOSTS)) return null
    return url.toString()
  } catch {
    return null
  }
}

/**
 * Normalizes a seller website to an https URL. Accepts http/https only, upgrades
 * http://, and rejects credentials, whitespace, and invalid URLs.
 */
export function sanitizeWebsiteUrl(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim()
  if (!value || /\s/.test(value)) return null
  let candidate = value
  if (/^http:\/\//i.test(candidate)) candidate = `https://${candidate.slice('http://'.length)}`
  if (!/^https:\/\//i.test(candidate)) return null
  try {
    const url = new URL(candidate)
    if (url.protocol !== 'https:') return null
    if (url.username || url.password) return null
    if (!url.hostname) return null
    return url.toString()
  } catch {
    return null
  }
}

export const MAX_ROW_IMAGES = 12

/** Builds low/full-res variants of one upstream photo URL (allowlisted host only). */
export function buildImageSet(raw: string | null | undefined): AdImageSet | null {
  const big = sanitizeImageUrl(raw, 'big')
  if (!big) return null
  const small = sanitizeImageUrl(big, 'small')
  if (!small) return null
  return { small, big }
}

export function buildImageSets(raw: string[], limit: number | null = MAX_ROW_IMAGES): AdImageSet[] {
  const sets: AdImageSet[] = []
  const seen = new Set<string>()
  for (const image of raw) {
    const set = buildImageSet(image)
    if (!set || seen.has(set.big)) continue
    seen.add(set.big)
    sets.push(set)
    if (limit !== null && sets.length >= limit) break
  }
  return sets
}

export function buildBadges(raw: RawAdRow): AdBadges {
  return {
    promoted: raw.isTopAd || raw.showAsTopAd || raw.showAsPremiumAd,
    highlighted: raw.isHighLight,
    company: raw.isCompany,
    isNew: raw.isNew,
    urgent: raw.isUrgent,
  }
}

export interface NormalizeLookup {
  cityNameById?: Record<string, string>
  categoryTitleById?: Record<string, string>
}

export function cityDisplayName(
  cityId: number | null,
  lookup: NormalizeLookup | undefined,
): string | null {
  if (cityId == null) return null
  return lookup?.cityNameById?.[String(cityId)] ?? null
}

export function normalizeAdRow(raw: RawAdRow, lookup?: NormalizeLookup): AdSummary | null {
  if (raw.id == null) return null
  const rawImages = raw.images.length > 0 ? raw.images : raw.mainImage ? [raw.mainImage] : []
  const images = buildImageSets(rawImages)
  const imageUrl = sanitizeImageUrl(images[0]?.big ?? raw.mainImage, 'medium')
  return {
    id: raw.id,
    title: toPlainLine(raw.title) || '—',
    price: parsePrice(raw.price, raw.currency, raw.priceWithoutDiscount),
    imageUrl,
    imageCount: Math.max(images.length, raw.multipleImages ? 1 : 0),
    images,
    cityId: raw.cityId,
    cityName: cityDisplayName(raw.cityId, lookup),
    categoryId: raw.categoryId,
    categoryName:
      raw.categoryId != null ? (lookup?.categoryTitleById?.[String(raw.categoryId)] ?? null) : null,
    publishedAt: parseAdDate(raw.createdDate),
    dateLabel: raw.date ? toPlainLine(raw.date) : null,
    specs: splitSpecs(raw.subTitle),
    badges: buildBadges(raw),
  }
}

export function normalizeCategories(raw: RawCategoriesResponse): Category[] {
  return raw.values
    .flatMap((row) => {
      if (row.id == null || row.id === 0) return []
      return [
        {
          id: row.id,
          parentId: row.parentId,
          title: toPlainLine(row.title) || '—',
          rank: row.rank ?? 0,
          level: row.level ?? 1,
          hasChildren: row.hasChilds,
        },
      ]
    })
    .toSorted((a, b) => a.rank - b.rank || a.title.localeCompare(b.title, 'mk'))
}

export function normalizeCities(raw: RawCitiesResponse): City[] {
  return raw.values
    .flatMap((row) => {
      if (row.id == null) return []
      return [
        {
          id: row.id,
          parentId: row.parentId,
          name: toPlainLine(row.name) || '—',
          latitude: row.latitude,
          longitude: row.longitude,
          hasChildren: row.hasChilds,
        },
      ]
    })
    .toSorted((a, b) => a.name.localeCompare(b.name, 'mk'))
}

export function buildCityDisplayMap(cities: City[]): Record<string, string> {
  const byId = new Map(cities.map((city) => [city.id, city]))
  const display: Record<string, string> = {}
  for (const city of cities) {
    const parent = city.parentId != null ? byId.get(city.parentId) : undefined
    display[String(city.id)] =
      parent && parent.name !== city.name ? `${parent.name} · ${city.name}` : city.name
  }
  return display
}

export function normalizeSeller(raw: RawSellerRow | undefined): Seller | null {
  if (!raw) return null
  const name = toPlainLine(raw.userName)
  if (!name && raw.userId == null) return null
  const website = sanitizeWebsiteUrl(raw.website)
  const logoCandidate =
    raw.userLogo && !/profilepic\.jpg/i.test(raw.userLogo)
      ? raw.userLogo.replace(/^~/, 'https://reklama5.mk')
      : null
  return {
    id: raw.userId,
    name: name || '—',
    city: raw.city ? toPlainLine(raw.city) : null,
    municipality: raw.opstina ? toPlainLine(raw.opstina) : null,
    phone: raw.phone ? raw.phone.trim() : null,
    email: raw.email ? raw.email.trim() : null,
    website,
    isVerified: raw.isVerified,
    isPremium: raw.isPremium,
    isCompany: raw.isCompany,
    logoUrl: sanitizeImageUrl(logoCandidate, 'small'),
  }
}

function normalizeSpecs(raw: RawAdDetailRow['adProperties']): AdSpec[] {
  return raw.flatMap((property) => {
    const label = toPlainLine(property.title)
    const rawValue = toPlainLine(property.value)
    const value = toPlainLine(property.valueDesc) || rawValue
    if (!label || !value) return []
    const valueId = rawValue && rawValue !== value ? rawValue : undefined
    return [
      {
        propertyId: property.propertyId,
        label,
        value,
        ...(valueId ? { valueId } : {}),
      },
    ]
  })
}

export function normalizeAdDetail(raw: RawAdDetailRow, rawSeller?: RawSellerRow): AdDetail | null {
  if (raw.adId == null) return null
  const rawImages = raw.largeImageList.length > 0 ? raw.largeImageList : raw.smallImageList
  const images = buildImageSets(rawImages, null)
  const imageUrl = sanitizeImageUrl(raw.mainImage, 'big') ?? images[0]?.big ?? null
  const specs = normalizeSpecs(raw.adProperties)
  const locationText = raw.fullCityText
    ? toPlainLine(raw.fullCityText).replace(/\s*>\s*/g, ' › ')
    : null
  return {
    id: raw.adId,
    title: toPlainLine(raw.title) || '—',
    price: parsePrice(raw.price, raw.currencyType, raw.priceWithoutDiscount),
    imageUrl,
    imageCount: images.length,
    cityId: raw.cityId,
    cityName: locationText,
    categoryId: null,
    categoryName: raw.fullCategoryName
      ? toPlainLine(raw.fullCategoryName).replace(/\s*\/\s*/g, ' / ')
      : null,
    publishedAt: parseAdDate(raw.createdDate),
    dateLabel: null,
    badges: {
      promoted: false,
      highlighted: false,
      company: rawSeller?.isCompany === true,
      isNew: raw.isNewAd || raw.isNewProduct,
      urgent: false,
    },
    description: stripHtml(raw.description),
    specs,
    images,
    latitude: raw.latitude,
    longitude: raw.longitude,
    locationText,
    categoryText: raw.fullCategoryName ? toPlainLine(raw.fullCategoryName) : null,
    seller: normalizeSeller(rawSeller),
    originalUrl: `https://reklama5.mk/AdDetails?ad=${raw.adId}`,
    videoUrl: sanitizeVideoUrl(raw.videoUrl),
    adType: raw.adType ? toPlainLine(raw.adType) : null,
  }
}
