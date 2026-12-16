import type { AdSummary, HomeData } from '#/lib/domain'
import { applyPricePlausibility } from '#/lib/price-plausibility'
import { dedupeAdsById } from '#/lib/seo'
import { cachedJson } from '#/server/cache.server'
import { assertApiOk, upstreamRequest } from '#/server/upstream/client.server'
import { normalizeAdRow } from '#/server/upstream/normalize'
import { homeAdsResponseSchema, totalCountResponseSchema } from '#/server/upstream/raw'

import { createTaxonomyPriceContextResolver } from './price-plausibility.server'
import { searchAds } from './search.server'
import { buildTaxonomyLookup, getTaxonomy } from './taxonomy.server'

function parseCount(raw: string | null): number | null {
  if (!raw) return null
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) ? parsed : null
}

export async function getHomeData(): Promise<HomeData> {
  return cachedJson('home:v2', 120, async () => {
    const taxonomy = await getTaxonomy()
    const lookup = buildTaxonomyLookup(taxonomy)
    const priceContextFor = createTaxonomyPriceContextResolver(taxonomy)

    const [countResult, featuredResult, latestResult] = await Promise.allSettled([
      cachedJson('total-count:v1', 300, async () => {
        const response = await upstreamRequest('GetTotalAdCount', totalCountResponseSchema)
        assertApiOk(response, 'GetTotalAdCount')
        return parseCount(response.value)
      }),
      cachedJson('home-featured:v2', 180, async () => {
        const response = await upstreamRequest('GetHomePageAds', homeAdsResponseSchema)
        assertApiOk(response, 'GetHomePageAds')
        return response
      }),
      searchAds({
        q: '',
        categoryId: null,
        cityId: null,
        priceFrom: null,
        priceTo: null,
        sort: 'newest',
        page: 1,
        filters: {},
      }),
    ])

    const totalAds = countResult.status === 'fulfilled' ? countResult.value : null

    let featured: AdSummary[] = []
    if (featuredResult.status === 'fulfilled') {
      const seen = new Set<number>()
      featured = featuredResult.value.values
        .map((row) => normalizeAdRow(row, lookup))
        .filter((item): item is AdSummary => {
          if (!item || seen.has(item.id)) return false
          seen.add(item.id)
          return true
        })
        .map((item) =>
          applyPricePlausibility(item, priceContextFor(item.categoryId, [item.categoryName])),
        )
        .slice(0, 10)
    } else {
      console.error(
        JSON.stringify({
          message: 'home featured ads failed',
          error: String(featuredResult.reason),
        }),
      )
    }

    let latest: AdSummary[] = []
    if (latestResult.status === 'fulfilled') {
      const featuredIds = new Set(featured.map((item) => item.id))
      const promotedIds = new Set(latestResult.value.promoted.map((item) => item.id))
      latest = dedupeAdsById(latestResult.value.organic)
        .filter((item) => !featuredIds.has(item.id) && !promotedIds.has(item.id))
        .slice(0, 8)
    } else {
      console.error(
        JSON.stringify({ message: 'home latest ads failed', error: String(latestResult.reason) }),
      )
    }

    return { totalAds, featured, latest }
  })
}
