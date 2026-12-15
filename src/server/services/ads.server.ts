import type { AdDetail, AdSummary } from '#/lib/domain'
import { cachedJson } from '#/server/cache.server'
import { assertApiOk, upstreamRequest } from '#/server/upstream/client.server'
import { normalizeAdDetail } from '#/server/upstream/normalize'
import { adDetailResponseSchema } from '#/server/upstream/raw'

import { searchAds } from './search.server'
import { getTaxonomy, resolveCategoryIdFromBreadcrumb } from './taxonomy.server'

export async function getAdById(id: number): Promise<AdDetail | null> {
  if (!Number.isInteger(id) || id <= 0) return null

  const [taxonomy, raw] = await Promise.all([
    getTaxonomy(),
    cachedJson(`ad:v2:${id}`, 180, async () => {
      const response = await upstreamRequest(`GetAdById/${id}`, adDetailResponseSchema)
      if (response.status === false && response.errorCode === 404) return null
      assertApiOk(response, `GetAdById/${id}`)
      return response
    }),
  ])

  if (!raw) return null
  const row = raw.values[0]
  if (!row) return null
  const detail = normalizeAdDetail(row, raw.userDetails[0])
  if (!detail) return null

  detail.categoryId = resolveCategoryIdFromBreadcrumb(taxonomy.categories, detail.categoryText)
  return detail
}

export async function getSimilarAds(ad: AdDetail, limit = 6): Promise<AdSummary[]> {
  if (ad.categoryId == null) return []
  try {
    const result = await searchAds({
      q: '',
      categoryId: ad.categoryId,
      cityId: null,
      priceFrom: null,
      priceTo: null,
      sort: 'newest',
      page: 1,
      filters: {},
    })
    const pool = [...result.organic, ...result.promoted]
    return pool.filter((item) => item.id !== ad.id).slice(0, limit)
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'similar ads failed',
        adId: ad.id,
        error: error instanceof Error ? error.message : String(error),
      }),
    )
    return []
  }
}
