import {
  buildListingComparison,
  compareListingsInputSchema,
  getAdsInputSchema,
  projectListingEvidence,
  type CompareListingsInput,
  type CompareListingsResult,
  type GetAdsInput,
  type GetAdsResult,
  type ListingLookup,
} from '#/lib/agent/listing-evidence'
import type { AdDetail, Locale } from '#/lib/domain'
import { getAdById } from '#/server/services/ads.server'

export interface ListingsCapabilityOptions {
  locale?: Locale
  getAdById?: (id: number) => Promise<AdDetail | null>
}

async function lookupListing(
  id: number,
  loadAd: (id: number) => Promise<AdDetail | null>,
  locale: Locale,
): Promise<ListingLookup> {
  let ad: AdDetail | null
  try {
    ad = await loadAd(id)
  } catch {
    return { id, status: 'unavailable', listing: null, reason: 'lookup_failed' }
  }
  if (ad === null) return { id, status: 'not_found', listing: null }
  if (ad.id !== id) {
    return { id, status: 'unavailable', listing: null, reason: 'id_mismatch' }
  }
  return { id, status: 'ok', listing: projectListingEvidence(ad, locale) }
}

export async function getAds(
  input: GetAdsInput,
  options: ListingsCapabilityOptions = {},
): Promise<GetAdsResult> {
  const { ids } = getAdsInputSchema.parse(input)
  const locale = options.locale ?? 'mk'
  const loadAd = options.getAdById ?? getAdById
  const uniqueIds = [...new Set(ids)]
  const items = await Promise.all(uniqueIds.map((id) => lookupListing(id, loadAd, locale)))
  return { locale, items }
}

export async function compareListings(
  input: CompareListingsInput,
  options: ListingsCapabilityOptions = {},
): Promise<CompareListingsResult> {
  const { ids } = compareListingsInputSchema.parse(input)
  const locale = options.locale ?? 'mk'
  const loadAd = options.getAdById ?? getAdById
  const items = await Promise.all(ids.map((id) => lookupListing(id, loadAd, locale)))
  return {
    locale,
    items,
    ...buildListingComparison(items, locale),
  }
}
