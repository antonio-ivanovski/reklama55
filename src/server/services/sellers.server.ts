import type { SellerAdsPageData, SellerProfile, SellerProfilePageData } from '#/lib/domain'
import { cachedJson } from '#/server/cache.server'
import { assertApiOk, upstreamRequest } from '#/server/upstream/client.server'
import { mergeSellerProfileIdentity, normalizeSellerProfile } from '#/server/upstream/normalize'
import { sellerProfileResponseSchema } from '#/server/upstream/raw'

import { getAdById } from './ads.server'

export const SELLER_PROFILE_CACHE_TTL_SECONDS = 600
export const SELLER_PAGE_SIZE = 24
export const MAX_SELLER_ID = 2_147_483_647

export function isValidSellerId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0 && id <= MAX_SELLER_ID
}

async function loadSellerProfileUncached(id: number): Promise<SellerProfile | null> {
  const response = await upstreamRequest('GetPremiumUserInfo', sellerProfileResponseSchema, {
    query: { id },
  })
  if (response.status === false && response.errorCode === 404) return null
  assertApiOk(response, 'GetPremiumUserInfo')
  const profile = normalizeSellerProfile(response)
  if (!profile || profile.ads.length === 0) return profile

  // The public profile endpoint omits verified/premium/company flags and
  // social links; one cached ad detail supplies them for Premium sellers.
  const firstAd = profile.ads[0]
  if (!firstAd) return profile
  try {
    const ad = await getAdById(firstAd.id)
    if (ad?.seller) {
      if (ad.seller.id === profile.id) return mergeSellerProfileIdentity(profile, ad.seller)
      console.error(
        JSON.stringify({
          message: 'seller identity mismatch',
          sellerId: id,
          adSellerId: ad.seller.id,
        }),
      )
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'seller identity lookup failed',
        sellerId: id,
        errorName: error instanceof Error ? error.name : 'unknown',
      }),
    )
  }
  return profile
}

/**
 * Public profile for a Premium seller plus all compact listing previews
 * returned by `GetPremiumUserInfo`. Non-premium profiles come back with an
 * empty ads array (the upstream endpoint does not expose their other ads).
 */
export async function getSellerProfile(id: number): Promise<SellerProfile | null> {
  if (!isValidSellerId(id)) return null
  return cachedJson(`seller:v1:${id}`, SELLER_PROFILE_CACHE_TTL_SECONDS, () =>
    loadSellerProfileUncached(id),
  )
}

/** SSR page payload: profile summary plus the first page of seller ads. */
export async function loadSellerProfilePageData(
  id: number,
): Promise<Omit<SellerProfilePageData, 'indexable'> | null> {
  const profile = await getSellerProfile(id)
  if (!profile || profile.ads.length === 0) return null
  const ads = profile.ads.slice(0, SELLER_PAGE_SIZE)
  const { ads: _ads, ...summary } = profile
  return {
    profile: summary,
    ads,
    totalAds: profile.totalAds,
    nextOffset: ads.length < profile.ads.length ? ads.length : null,
  }
}

/** Loads the next page of seller ads from the cached profile. */
export async function loadSellerProfileAdsPage(
  id: number,
  offset: number,
): Promise<SellerAdsPageData> {
  const profile = await getSellerProfile(id)
  if (!profile) return { ads: [], nextOffset: null }
  const start = Number.isFinite(offset) ? Math.max(0, Math.trunc(offset)) : 0
  const ads = profile.ads.slice(start, start + SELLER_PAGE_SIZE)
  const next = start + ads.length
  return { ads, nextOffset: next < profile.ads.length ? next : null }
}
