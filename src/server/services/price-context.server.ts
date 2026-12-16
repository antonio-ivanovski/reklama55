import type { AdDetail, SearchResult, SearchSourceParams } from '#/lib/domain'
import {
  extractComparableFields,
  pricePosition,
  summarizePrices,
  type AdPriceContext,
  type ComparableFields,
  type ComparableLevel,
  type ExtractedComparableFields,
} from '#/lib/price-context'
import { cachedJson } from '#/server/cache.server'

import { searchAds } from './search.server'

export const PRICE_CONTEXT_TTL_SECONDS = 3600
/** Minimum comparable EUR listings required before the card is shown. */
export const MIN_SAMPLE_SIZE = 4
/** Bounded stratified sample: first, middle and last price-sorted pages. */
export const MAX_PAGES_PER_TIER = 3
export const MAX_SAMPLE_PAGE = 500
export const MAX_COMPARABLE_PRICES = 60

export interface ComparableTier {
  level: ComparableLevel
  q: string
}

/**
 * Chooses up to three pages spread across the price-sorted result set (first,
 * middle, last) so median/max are not computed from the cheapest prefix alone.
 */
export function buildSamplePages(totalPages: number): number[] {
  if (!Number.isFinite(totalPages) || totalPages < 1) return [1]
  const last = Math.min(Math.trunc(totalPages), MAX_SAMPLE_PAGE)
  if (last <= 1) return [1]
  const mid = Math.ceil(last / 2)
  return [...new Set([1, mid, last])].toSorted((left, right) => left - right)
}

/** Keeps at most `max` prices evenly spread across the sorted collected sample. */
export function capComparablePrices(
  prices: readonly number[],
  max = MAX_COMPARABLE_PRICES,
): number[] {
  const sorted = prices.toSorted((left, right) => left - right)
  if (sorted.length <= max) return sorted
  if (max <= 0) return []
  if (max === 1) return sorted[0] === undefined ? [] : [sorted[0]]
  const picked: number[] = []
  for (let index = 0; index < max; index += 1) {
    const sourceIndex = Math.round((index * (sorted.length - 1)) / (max - 1))
    const value = sorted[sourceIndex]
    if (value !== undefined) picked.push(value)
  }
  return picked
}

/**
 * Builds the bounded tier plan: brand+model first, then brand, then category.
 * Each tier is only queried when the previous one lacks enough comparable prices.
 */
export function buildComparableTiers(
  fields: Pick<ExtractedComparableFields, 'brand' | 'model'>,
): ComparableTier[] {
  const tiers: ComparableTier[] = []
  if (fields.brand && fields.model) {
    tiers.push({ level: 'model', q: `${fields.brand} ${fields.model}`.trim() })
  }
  if (fields.brand) tiers.push({ level: 'brand', q: fields.brand })
  tiers.push({ level: 'category', q: '' })
  return tiers
}

/**
 * Computes comparable price context for an ad using price-sorted upstream
 * searches. Pure orchestration over the injected `search` so unit tests can
 * exercise tier fallback, page budget, and filtering without network access.
 */
export async function computePriceContext(
  ad: AdDetail,
  search: (params: SearchSourceParams) => Promise<SearchResult>,
): Promise<AdPriceContext | null> {
  const categoryId = ad.categoryId
  if (categoryId == null) return null

  if (ad.price.kind !== 'fixed' || ad.price.currency !== 'EUR') return null
  const adPrice = ad.price.amount
  if (adPrice == null || !Number.isFinite(adPrice) || adPrice <= 0) return null

  const extracted = extractComparableFields(ad)
  const tiers = buildComparableTiers(extracted)

  for (const tier of tiers) {
    const prices: number[] = []
    const seenIds = new Set<number>()

    const collect = (result: SearchResult): void => {
      for (const item of result.items) {
        if (item.id === ad.id || seenIds.has(item.id)) continue
        const { kind, currency, amount } = item.price
        if (kind !== 'fixed' || currency !== 'EUR') continue
        if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) continue
        seenIds.add(item.id)
        prices.push(amount)
      }
    }

    const baseParams = {
      q: tier.q,
      categoryId,
      cityId: null,
      priceFrom: null,
      priceTo: null,
      sort: 'price_asc' as const,
      filters: {},
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- tiers run sequentially so later tiers only load when an earlier tier has fewer than 4 comparables
    const first = await search({ ...baseParams, page: 1 })
    collect(first)
    if (first.totalPages > 1) {
      // Sample the middle and last price-sorted pages too; fetching only page 1
      // would compute median/max from the cheapest slice of the population.
      const extraPages = buildSamplePages(first.totalPages).filter((page) => page !== 1)
      for (const page of extraPages) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- bounded at two extra pages per tier
        const next = await search({ ...baseParams, page })
        collect(next)
      }
    }

    if (prices.length < MIN_SAMPLE_SIZE) continue

    const stats = summarizePrices(capComparablePrices(prices))
    if (!stats) continue

    const comparable: ComparableFields = {
      category: extracted.category,
      ...(extracted.brand ? { brand: extracted.brand } : {}),
      ...(extracted.model ? { model: extracted.model } : {}),
      ...(extracted.year != null ? { year: extracted.year } : {}),
      level: tier.level,
    }

    return {
      ...stats,
      categoryId,
      comparable,
      adPrice,
      position: pricePosition(adPrice, stats),
    }
  }

  return null
}

export async function getPriceContextForAd(ad: AdDetail): Promise<AdPriceContext | null> {
  const amountKey = ad.price.amount == null ? 'none' : String(ad.price.amount)
  const cacheKey = `price-context:v1:${ad.id}:${ad.price.currency}:${amountKey}`
  return cachedJson(cacheKey, PRICE_CONTEXT_TTL_SECONDS, () => computePriceContext(ad, searchAds))
}
