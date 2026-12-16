import { z } from 'zod'

import { redactAgentContactDetails } from '#/lib/agent/chat'
import { EUR_TO_MKD } from '#/lib/currency'
import type { AdDetail, AdSpec, CurrencyCode, Locale, PriceKind } from '#/lib/domain'
import { toPlainLine } from '#/lib/text'

const MAX_ID = 1_000_000_000
const MAX_BATCH = 4
const MIN_COMPARE = 2
const MAX_TITLE_LENGTH = 100
const MAX_FIELD_LENGTH = 80
const MAX_FACT_LABEL_LENGTH = 48
const MAX_FACT_VALUE_LENGTH = 100
const MAX_FACTS = 10

export const getAdsInputSchema = z.object({
  ids: z
    .array(z.number().int().positive().max(MAX_ID))
    .min(1)
    .max(MAX_BATCH)
    .describe('Listing ids to inspect (1-4); duplicates collapse preserving order.'),
})

export const compareListingsInputSchema = z
  .object({
    ids: z
      .array(z.number().int().positive().max(MAX_ID))
      .min(MIN_COMPARE)
      .max(MAX_BATCH)
      .describe('Distinct listing ids to compare (2-4).'),
  })
  .refine((input) => new Set(input.ids).size === input.ids.length, {
    message: 'Listing ids must be distinct.',
    path: ['ids'],
  })

export type GetAdsInput = z.infer<typeof getAdsInputSchema>
export type CompareListingsInput = z.infer<typeof compareListingsInputSchema>

export interface ListingPriceEvidence {
  kind: PriceKind
  amount: number | null
  currency: CurrencyCode
  previousAmount: number | null
}

export interface ListingFact {
  propertyId: number | null
  label: string
  value: string
}

export interface ListingEvidence {
  id: number
  url: string
  title: string
  price: ListingPriceEvidence
  /** Whole-euro estimate for fixed MKD prices at the pegged rate; null otherwise. */
  priceEurEstimate: number | null
  category: string | null
  location: string | null
  publishedAt: string | null
  facts: ListingFact[]
  /** True when valid facts beyond the per-ad cap were omitted. */
  factsTruncated: boolean
}

export interface ListingLookupOk {
  id: number
  status: 'ok'
  listing: ListingEvidence
}

export interface ListingLookupNotFound {
  id: number
  status: 'not_found'
  listing: null
}

export interface ListingLookupUnavailable {
  id: number
  status: 'unavailable'
  listing: null
  reason: 'id_mismatch' | 'lookup_failed'
}

export type ListingLookup = ListingLookupOk | ListingLookupNotFound | ListingLookupUnavailable

export interface GetAdsResult {
  locale: Locale
  items: ListingLookup[]
}

export interface ListingComparisonFact {
  propertyId: number | null
  label: string
  /** One cell per compared listing in order; null when the listing lacks the fact or loaded data. */
  values: Array<string | null>
  shared: boolean
}

export interface ListingPriceDelta {
  fromId: number
  toId: number
  /** `to - from` in EUR for fixed EUR or fixed MKD prices; null when either price is not comparable. */
  deltaEur: number | null
}

export interface ListingComparison {
  ids: number[]
  comparisonUrl: string
  differences: ListingComparisonFact[]
  sharedFacts: ListingComparisonFact[]
  priceDeltas: ListingPriceDelta[]
}

export interface CompareListingsResult extends ListingComparison {
  locale: Locale
  items: ListingLookup[]
}

function cleanText(value: string | null | undefined, maxLength: number): string {
  const plain = redactAgentContactDetails(toPlainLine(value ?? ''))
  if (plain.length <= maxLength) return plain
  return `${plain.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`
}

function nullableText(value: string | null | undefined, maxLength: number): string | null {
  const text = cleanText(value, maxLength)
  return text.length > 0 ? text : null
}

function positiveAmount(value: number | null): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function projectPrice(price: AdDetail['price']): ListingPriceEvidence {
  return {
    kind: price.kind,
    amount: positiveAmount(price.amount),
    currency: price.currency,
    previousAmount: positiveAmount(price.previousAmount),
  }
}

function eurEstimateFor(price: ListingPriceEvidence): number | null {
  if (price.kind !== 'fixed' || price.currency !== 'MKD' || price.amount === null) return null
  return Math.round(price.amount / EUR_TO_MKD)
}

function foldLabel(label: string): string {
  return label.trim().toLocaleLowerCase('mk-MK')
}

function listingFactKey(fact: Pick<ListingFact, 'propertyId' | 'label'>): string {
  return fact.propertyId !== null ? `p:${fact.propertyId}` : `l:${foldLabel(fact.label)}`
}

function normalizeListingFacts(specs: readonly AdSpec[]): {
  facts: ListingFact[]
  factsTruncated: boolean
} {
  const facts: ListingFact[] = []
  const seen = new Set<string>()
  let factsTruncated = false
  for (const spec of specs) {
    const label = cleanText(spec.label, MAX_FACT_LABEL_LENGTH)
    const value = cleanText(spec.value, MAX_FACT_VALUE_LENGTH)
    if (!label || !value) continue
    const propertyId =
      typeof spec.propertyId === 'number' &&
      Number.isInteger(spec.propertyId) &&
      spec.propertyId > 0
        ? spec.propertyId
        : null
    const fact: ListingFact = { propertyId, label, value }
    const key = listingFactKey(fact)
    if (seen.has(key)) continue
    seen.add(key)
    if (facts.length >= MAX_FACTS) {
      factsTruncated = true
      continue
    }
    facts.push(fact)
  }
  return { facts, factsTruncated }
}

/** Projects a whitelisted, contact-redacted listing view with plain-text fields only. */
export function projectListingEvidence(ad: AdDetail, locale: Locale = 'mk'): ListingEvidence {
  const price = projectPrice(ad.price)
  const { facts, factsTruncated } = normalizeListingFacts(ad.specs)
  return {
    id: ad.id,
    url: `/${locale}/ad/${ad.id}`,
    title: cleanText(ad.title, MAX_TITLE_LENGTH),
    price,
    priceEurEstimate: eurEstimateFor(price),
    category: nullableText(ad.categoryName || ad.categoryText, MAX_FIELD_LENGTH),
    location: nullableText(ad.locationText || ad.cityName, MAX_FIELD_LENGTH),
    publishedAt: nullableText(ad.publishedAt, 40),
    facts,
    factsTruncated,
  }
}

function listingComparableEur(listing: ListingEvidence): number | null {
  if (listing.price.kind !== 'fixed') return null
  if (listing.price.currency === 'EUR') return positiveAmount(listing.price.amount)
  if (listing.price.currency === 'MKD') {
    const estimate = listing.priceEurEstimate
    return typeof estimate === 'number' && Number.isFinite(estimate) && estimate > 0
      ? estimate
      : null
  }
  return null
}

export function buildListingComparison(
  items: readonly ListingLookup[],
  locale: Locale = 'mk',
): ListingComparison {
  const ids = items.map((item) => item.id)
  const allLoaded = items.length > 0 && items.every((item) => item.status === 'ok')

  const factMaps = items.map((item) => {
    const map = new Map<string, ListingFact>()
    for (const fact of item.listing?.facts ?? []) {
      const key = listingFactKey(fact)
      if (!map.has(key)) map.set(key, fact)
    }
    return map
  })

  const order: string[] = []
  const labels = new Map<string, { propertyId: number | null; label: string }>()
  for (const map of factMaps) {
    for (const [key, fact] of map) {
      if (labels.has(key)) continue
      labels.set(key, { propertyId: fact.propertyId, label: fact.label })
      order.push(key)
    }
  }

  const differences: ListingComparisonFact[] = []
  const sharedFacts: ListingComparisonFact[] = []
  for (const key of order) {
    const meta = labels.get(key)
    if (!meta) continue
    const values = factMaps.map((map) => map.get(key)?.value ?? null)
    const present = values.filter((value): value is string => value !== null)
    const shared =
      allLoaded && present.length === values.length && new Set(present.map(foldLabel)).size === 1
    const row: ListingComparisonFact = {
      propertyId: meta.propertyId,
      label: meta.label,
      values,
      shared,
    }
    if (shared) sharedFacts.push(row)
    else differences.push(row)
  }

  const comparable = items.map((item) => ({
    id: item.id,
    eur: item.status === 'ok' ? listingComparableEur(item.listing) : null,
  }))
  const priceDeltas: ListingPriceDelta[] = []
  for (let i = 0; i < comparable.length; i += 1) {
    const from = comparable[i]
    if (!from) continue
    for (let j = i + 1; j < comparable.length; j += 1) {
      const to = comparable[j]
      if (!to) continue
      priceDeltas.push({
        fromId: from.id,
        toId: to.id,
        deltaEur: from.eur !== null && to.eur !== null ? to.eur - from.eur : null,
      })
    }
  }

  return {
    ids,
    comparisonUrl: `/${locale}/compare?ids=${ids.join(',')}`,
    differences,
    sharedFacts,
    priceDeltas,
  }
}
