import { canonicalSavedSearchQuery, parseSavedSearchQuery } from '#/lib/account-sync'
import { EUR_TO_MKD } from '#/lib/currency'
import type { AdDetail, AdSpec, AdSummary, PriceKind, SearchParams } from '#/lib/domain'
import type { AlertPayload, AlertType } from '#/lib/notifications'
import { searchStateToParams, type SearchUrlState } from '#/lib/search-params'
import { stripDecorativeSymbols, toPlainLine } from '#/lib/text'

export const NEW_LISTING_MAX_AGE_MS = 24 * 60 * 60 * 1000
export const NEW_LISTING_FUTURE_SKEW_MS = 10 * 60 * 1000

export interface ObservedPrice {
  kind: PriceKind
  amount: number | null
  currency: string
}

export interface ObservedAdState {
  adId: number
  title: string
  imageUrl: string | null
  price: ObservedPrice
  titleFp: string | null
  imageFp: string | null
  locationFp: string | null
  publishedAt: string | null
  city?: string | null
  category?: string | null
  specs?: string[]
}

export interface StoredObservation {
  ad_id: number
  price_kind: string
  price_amount: number | null
  price_currency: string
  title_fp: string | null
  image_fp: string | null
  location_fp: string | null
  published_at: string | null
  first_seen_at: number
  last_seen_at: number
}

export interface RepostFingerprint {
  adId?: number
  imageFp: string | null
  titleFp: string | null
  locationFp: string | null
}

export interface DetectedAlert {
  type: AlertType
  payload: AlertPayload
  previousSeenAt: number | null
}

export interface ParsedAlertSearchTarget {
  canonical: string
  params: SearchParams
  budget: number | null
}

function normalizeText(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

const URL_PATTERN = /(?:https?:\/\/|www\.|mailto:|\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\b|\/))/i
const EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i
const PHONE_PATTERN = /\+?\d[\d\s().-]{7,}\d/
const CONTACT_LABEL_PATTERN =
  /^(?:phone|tel|telefon|mobile|mob|email|e-?mail|e-?po[sš]ta|website|web|site|contact|контакт|телефон|мобилен|е-пошта|веб|сајт)(?:\b|:)/i

function isContactOrUrlText(text: string): boolean {
  return (
    CONTACT_LABEL_PATTERN.test(text) ||
    URL_PATTERN.test(text) ||
    EMAIL_PATTERN.test(text) ||
    PHONE_PATTERN.test(text)
  )
}

function compactContextText(raw: unknown, maxLength: number): string | null {
  if (typeof raw !== 'string') return null
  const plain = stripDecorativeSymbols(toPlainLine(raw)).replace(/\s+:/g, ':')
  if (!plain || isContactOrUrlText(plain)) return null
  const compact = plain.length > maxLength ? plain.slice(0, maxLength).trimEnd() : plain
  return compact || null
}

/** Keeps only compact, factual listing context; contact info, URLs and long freeform text are dropped. */
export function sanitizeAlertContext(input: {
  city?: string | null
  category?: string | null
  specs?: readonly string[] | null
}): Pick<AlertPayload, 'city' | 'category' | 'specs'> {
  const context: Pick<AlertPayload, 'city' | 'category' | 'specs'> = {}
  const city = compactContextText(input.city, 80)
  if (city) context.city = city
  const category = compactContextText(input.category, 100)
  if (category) context.category = category
  const specs: string[] = []
  const seen = new Set<string>()
  for (const rawSpec of input.specs ?? []) {
    if (specs.length >= 3) break
    const spec = compactContextText(rawSpec, 80)
    if (!spec) continue
    const key = spec.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    specs.push(spec)
  }
  if (specs.length > 0) context.specs = specs
  return context
}

function isAdSpec(value: unknown): value is AdSpec {
  return typeof value === 'object' && value !== null && 'value' in value && 'label' in value
}

function extractListingSpecs(ad: AdSummary | AdDetail): string[] {
  const rawSpecs: readonly unknown[] = Array.isArray(ad.specs) ? ad.specs : []
  const specs: string[] = []
  for (const item of rawSpecs) {
    if (typeof item === 'string') {
      if (item.trim()) specs.push(item)
      continue
    }
    if (!isAdSpec(item)) continue
    const label =
      typeof item.label === 'string' ? stripDecorativeSymbols(toPlainLine(item.label)).trim() : ''
    const value =
      typeof item.value === 'string' ? stripDecorativeSymbols(toPlainLine(item.value)).trim() : ''
    if (label && isContactOrUrlText(label)) continue
    const text = label && value ? `${label}: ${value}` : value || label
    if (text) specs.push(text)
  }
  return specs
}

export function normalizeAlertCurrency(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase()
}

export function titleFingerprint(title: string): string | null {
  const normalized = normalizeText(title).slice(0, 160)
  return normalized ? `t:${normalized}` : null
}

export function imageFingerprint(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim()
  if (!value) return null
  const candidate = value.startsWith('//') ? `https:${value}` : value
  try {
    const url = new URL(candidate)
    const pathname = url.pathname
      .replace(/\/photos\/(?:small|medium|big|thumbs)\//i, '/photos/x/')
      .toLowerCase()
    return `i:${url.hostname.toLowerCase()}${pathname}`
  } catch {
    const fallback = (value.split(/[?#]/)[0] ?? '')
      .replace(/\/photos\/(?:small|medium|big|thumbs)\//i, '/photos/x/')
      .toLowerCase()
      .trim()
    return fallback ? `i:${fallback}` : null
  }
}

export function locationFingerprint(input: {
  cityId?: number | null
  cityName?: string | null
  locationText?: string | null
}): string | null {
  if (typeof input.cityId === 'number' && Number.isInteger(input.cityId) && input.cityId > 0) {
    return `c:${input.cityId}`
  }
  const text = normalizeText(input.cityName ?? input.locationText ?? '').slice(0, 120)
  return text ? `l:${text}` : null
}

export function observedAdStateFromAd(ad: AdSummary | AdDetail): ObservedAdState {
  const imageUrl = ad.imageUrl ?? ad.images[0]?.big ?? ad.images[0]?.small ?? null
  const kind: PriceKind =
    ad.price.kind === 'fixed' || ad.price.kind === 'negotiable' ? ad.price.kind : 'unknown'
  const amount =
    kind === 'fixed' && typeof ad.price.amount === 'number' && Number.isFinite(ad.price.amount)
      ? ad.price.amount
      : null
  const locationText = 'locationText' in ad ? ad.locationText : null
  const context = sanitizeAlertContext({
    city: ad.cityName,
    category: ad.categoryName,
    specs: extractListingSpecs(ad),
  })
  return {
    adId: ad.id,
    title: ad.title.trim().slice(0, 240),
    imageUrl,
    price: {
      kind,
      amount,
      currency: normalizeAlertCurrency(ad.price.currency) || 'UNKNOWN',
    },
    titleFp: titleFingerprint(ad.title),
    imageFp: imageFingerprint(imageUrl),
    locationFp: locationFingerprint({
      cityId: ad.cityId,
      cityName: ad.cityName,
      locationText,
    }),
    publishedAt: ad.publishedAt,
    city: context.city ?? null,
    category: context.category ?? null,
    specs: context.specs ?? [],
  }
}

function equalNonNull(a: string | null, b: string | null): boolean {
  return a != null && b != null && a === b
}

/**
 * Conservative repost check: an identical image plus an identical title (or a
 * same image/title/location when location data exists on both sides), or an
 * image-less duplicate with both identical title and identical location.
 */
export function isLikelyRepost(candidate: RepostFingerprint, existing: RepostFingerprint): boolean {
  if (candidate.adId != null && existing.adId != null && candidate.adId === existing.adId) {
    return false
  }
  const imageMatch = equalNonNull(candidate.imageFp, existing.imageFp)
  const titleMatch = equalNonNull(candidate.titleFp, existing.titleFp)
  const locationMatch = equalNonNull(candidate.locationFp, existing.locationFp)
  const bothHaveImage = candidate.imageFp != null && existing.imageFp != null
  const neitherHasImage = candidate.imageFp == null && existing.imageFp == null
  const locationRequired = candidate.locationFp != null || existing.locationFp != null
  if (bothHaveImage) {
    return imageMatch && titleMatch && (!locationRequired || locationMatch)
  }
  if (neitherHasImage) {
    return titleMatch && locationMatch
  }
  return false
}

export function isFreshListing(
  publishedAt: string | null | undefined,
  now: number,
  notBefore: number | null = null,
): boolean {
  const value = (publishedAt ?? '').trim()
  if (!value) return false
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return false
  if (notBefore != null && Number.isFinite(notBefore) && parsed < notBefore) return false
  return parsed >= now - NEW_LISTING_MAX_AGE_MS && parsed <= now + NEW_LISTING_FUTURE_SKEW_MS
}

export function fixedAmount(price: Pick<ObservedPrice, 'kind' | 'amount'>): number | null {
  return price.kind === 'fixed' && typeof price.amount === 'number' && Number.isFinite(price.amount)
    ? price.amount
    : null
}

function sameKnownCurrency(a: string, b: string): boolean {
  return a !== 'UNKNOWN' && b !== 'UNKNOWN' && a === b
}

function buildPayload(input: {
  title: string
  imageUrl: string | null
  amount: number | null
  previous: number | null
  currency: string
  city?: string | null
  category?: string | null
  specs?: readonly string[] | null
}): AlertPayload {
  const payload: AlertPayload = {
    title: input.title.slice(0, 240),
    imageUrl: input.imageUrl,
    amount: input.amount,
    previous: input.previous,
    currency: input.currency || 'UNKNOWN',
  }
  return {
    ...payload,
    ...sanitizeAlertContext({
      city: input.city,
      category: input.category,
      specs: input.specs,
    }),
  }
}

function contextFor(state: ObservedAdState): Pick<ObservedAdState, 'city' | 'category' | 'specs'> {
  return { city: state.city, category: state.category, specs: state.specs }
}

export function detectAdChange(input: {
  previous: StoredObservation
  current: ObservedAdState
  mode: string
  threshold: number | null
  currency: string | null
}): DetectedAlert | null {
  const { previous, current, mode } = input
  const previousKind =
    previous.price_kind === 'fixed' || previous.price_kind === 'negotiable'
      ? previous.price_kind
      : 'unknown'
  const previousAmount =
    previousKind === 'fixed' &&
    typeof previous.price_amount === 'number' &&
    Number.isFinite(previous.price_amount)
      ? previous.price_amount
      : null
  const previousCurrency = normalizeAlertCurrency(previous.price_currency) || 'UNKNOWN'
  const currentCurrency = normalizeAlertCurrency(current.price.currency) || 'UNKNOWN'
  const currentAmount = fixedAmount(current.price)

  if (mode === 'added') {
    if (previousKind !== 'negotiable' || current.price.kind !== 'fixed' || currentAmount == null) {
      return null
    }
    return {
      type: 'added',
      payload: buildPayload({
        title: current.title,
        imageUrl: current.imageUrl,
        amount: currentAmount,
        previous: null,
        currency: currentCurrency,
        ...contextFor(current),
      }),
      previousSeenAt: previous.last_seen_at,
    }
  }

  if (
    previousKind !== 'fixed' ||
    previousAmount == null ||
    current.price.kind !== 'fixed' ||
    currentAmount == null ||
    !sameKnownCurrency(previousCurrency, currentCurrency)
  ) {
    return null
  }

  if (mode === 'drop') {
    if (currentAmount >= previousAmount) return null
    return {
      type: 'drop',
      payload: buildPayload({
        title: current.title,
        imageUrl: current.imageUrl,
        amount: currentAmount,
        previous: previousAmount,
        currency: currentCurrency,
        ...contextFor(current),
      }),
      previousSeenAt: previous.last_seen_at,
    }
  }

  if (mode === 'change') {
    if (currentAmount === previousAmount) return null
    return {
      type: currentAmount < previousAmount ? 'drop' : 'rise',
      payload: buildPayload({
        title: current.title,
        imageUrl: current.imageUrl,
        amount: currentAmount,
        previous: previousAmount,
        currency: currentCurrency,
        ...contextFor(current),
      }),
      previousSeenAt: previous.last_seen_at,
    }
  }

  if (mode === 'target') {
    const threshold =
      typeof input.threshold === 'number' && Number.isFinite(input.threshold)
        ? input.threshold
        : null
    if (threshold == null) return null
    const targetCurrency = normalizeAlertCurrency(input.currency)
    if (targetCurrency && targetCurrency !== 'UNKNOWN' && targetCurrency !== currentCurrency) {
      return null
    }
    if (!(previousAmount > threshold && currentAmount <= threshold)) return null
    return {
      type: 'target',
      payload: buildPayload({
        title: current.title,
        imageUrl: current.imageUrl,
        amount: currentAmount,
        previous: previousAmount,
        currency: currentCurrency,
        ...contextFor(current),
      }),
      previousSeenAt: previous.last_seen_at,
    }
  }

  return null
}

/**
 * Converts a search budget threshold into the listing's original currency.
 * Search criteria default to EUR; EUR/MKD use the existing fixed peg, while
 * other currency pairs are ignored unless both sides use the same explicit currency.
 */
export function budgetThresholdInListingCurrency(input: {
  budget: number | null
  criterionCurrency?: string | null
  listingCurrency?: string | null
}): number | null {
  const { budget } = input
  if (typeof budget !== 'number' || !Number.isFinite(budget) || budget <= 0) return null
  const listingCurrency = normalizeAlertCurrency(input.listingCurrency)
  if (!listingCurrency || listingCurrency === 'UNKNOWN') return null
  const explicitCurrency = normalizeAlertCurrency(input.criterionCurrency)
  const criterionCurrency =
    explicitCurrency && explicitCurrency !== 'UNKNOWN' ? explicitCurrency : 'EUR'
  if (listingCurrency === criterionCurrency) return budget
  if (criterionCurrency === 'EUR' && listingCurrency === 'MKD') return budget * EUR_TO_MKD
  if (criterionCurrency === 'MKD' && listingCurrency === 'EUR') return budget / EUR_TO_MKD
  return null
}

export function isAboveSearchBudget(input: {
  price: Pick<ObservedPrice, 'kind' | 'amount' | 'currency'>
  budget: number | null
  criterionCurrency?: string | null
}): boolean {
  const amount = fixedAmount(input.price)
  if (amount == null) return false
  const threshold = budgetThresholdInListingCurrency({
    budget: input.budget,
    criterionCurrency: input.criterionCurrency,
    listingCurrency: input.price.currency,
  })
  return threshold != null && amount > threshold
}

export function detectBudgetCrossing(input: {
  previous: StoredObservation
  current: ObservedAdState
  budget: number | null
  currency?: string | null
}): DetectedAlert | null {
  const { previous, current, budget } = input
  if (typeof budget !== 'number' || !Number.isFinite(budget) || budget <= 0) return null
  if (previous.price_kind !== 'fixed' || current.price.kind !== 'fixed') return null
  const previousAmount =
    typeof previous.price_amount === 'number' && Number.isFinite(previous.price_amount)
      ? previous.price_amount
      : null
  const currentAmount = fixedAmount(current.price)
  if (previousAmount == null || currentAmount == null) return null
  const previousCurrency = normalizeAlertCurrency(previous.price_currency) || 'UNKNOWN'
  const currentCurrency = normalizeAlertCurrency(current.price.currency) || 'UNKNOWN'
  if (!sameKnownCurrency(previousCurrency, currentCurrency)) return null
  const threshold = budgetThresholdInListingCurrency({
    budget,
    criterionCurrency: input.currency,
    listingCurrency: currentCurrency,
  })
  if (threshold == null) return null
  if (!(previousAmount > threshold && currentAmount <= threshold)) return null
  return {
    type: 'budget',
    payload: buildPayload({
      title: current.title,
      imageUrl: current.imageUrl,
      amount: currentAmount,
      previous: previousAmount,
      currency: currentCurrency,
      ...contextFor(current),
    }),
    previousSeenAt: previous.last_seen_at,
  }
}

export function detectNewListing(current: ObservedAdState): DetectedAlert {
  return {
    type: 'new',
    payload: buildPayload({
      title: current.title,
      imageUrl: current.imageUrl,
      amount: fixedAmount(current.price),
      previous: null,
      currency: normalizeAlertCurrency(current.price.currency) || 'UNKNOWN',
      ...contextFor(current),
    }),
    previousSeenAt: null,
  }
}

export function buildAlertDedupeKey(input: {
  subscriptionId: string
  adId: number
  type: AlertType
  previous: number | null
  amount: number | null
  currency: string
  previousSeenAt?: number | null
}): string {
  const previous = input.previous == null ? 'null' : String(input.previous)
  const amount = input.amount == null ? 'null' : String(input.amount)
  const parts = [
    input.subscriptionId,
    String(input.adId),
    input.type,
    `${previous}>${amount}`,
    normalizeAlertCurrency(input.currency) || 'UNKNOWN',
  ]
  if (input.previousSeenAt != null) parts.push(String(input.previousSeenAt))
  return parts.join(':')
}

export function parseAlertAdTarget(target: string): number | null {
  const trimmed = target.trim()
  if (!/^[1-9]\d{0,9}$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

export function canonicalAlertSearchTarget(target: string): string | null {
  const canonical = canonicalSavedSearchQuery(parseSavedSearchQuery(target))
  return canonical || null
}

export function parseAlertSearchTarget(target: string): ParsedAlertSearchTarget | null {
  const state = parseSavedSearchQuery(target)
  const canonical = canonicalSavedSearchQuery(state)
  if (!canonical) return null
  const normalized: SearchUrlState = { ...state, sort: 'newest', page: 1 }
  delete normalized.view
  const params = searchStateToParams(normalized)
  const budget =
    typeof state.priceTo === 'number' && Number.isFinite(state.priceTo) && state.priceTo > 0
      ? state.priceTo
      : null
  return {
    canonical,
    params: { ...params, sort: 'newest', page: 1 },
    budget,
  }
}
