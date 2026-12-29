import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { DISCOVERY_RESULTS_MIN_PAGE, DISCOVERY_RESULTS_MAX_PAGE } from '#/lib/discovery-pagination'
import {
  FILTER_KEY_PATTERN,
  FILTER_VALUE_PATTERN,
  parseSearchUrl,
  type SearchUrlState,
} from '#/lib/search-params'

import {
  getAdById,
  getAdEnrichment,
  getBrandHubSearchData,
  getCategoryHubSearchData,
  getSimilarAdsForIdData,
  loadAdPageData,
} from './services/ads.server'
import { loadDiscoveryResultsPageData } from './services/discovery-results.server'
import { getFilterSchema } from './services/filters.server'
import { getHomeData } from './services/home.server'
import {
  loadHiddenSearchPageData,
  loadMoreSearchPageData,
  loadSearchPageData,
  loadSearchPageViewData,
} from './services/search.server'
import { isSellerProfileIndexable } from './services/seller-discovery.server'
import { loadSellerProfileAdsPage, loadSellerProfilePageData } from './services/sellers.server'
import { getTaxonomy } from './services/taxonomy.server'

export const getHomePageData = createServerFn({ method: 'GET' }).handler(async () => {
  const [home, taxonomy] = await Promise.all([getHomeData(), getTaxonomy()])
  return { home, taxonomy }
})

/**
 * Full search-page payload including flat `items` for the global WebMCP
 * `search_ads` tool. The route page loader uses `getSearchPageViewData` so
 * SSR/RPC page payloads stay lean.
 */
export const getSearchPageData = createServerFn({ method: 'GET' })
  .validator((data: SearchUrlState): SearchUrlState => parseSearchUrl(data))
  .handler(async ({ data }) => loadSearchPageData(data))

/**
 * Lightweight search page loader: streams the first batch of visible
 * listings plus collapsed hidden-segment descriptors with no SSR row
 * enrichments.
 */
export const getSearchPageViewData = createServerFn({ method: 'GET' })
  .validator((data: SearchUrlState): SearchUrlState => parseSearchUrl(data))
  .handler(async ({ data }) => loadSearchPageViewData(data))

const searchStateRecordSchema = z.record(z.string(), z.unknown())

const discoveryResultsInputSchema = z.object({
  state: searchStateRecordSchema,
  page: z.number().int().min(DISCOVERY_RESULTS_MIN_PAGE).max(DISCOVERY_RESULTS_MAX_PAGE),
})

export const getDiscoveryResultsPageData = createServerFn({ method: 'GET' })
  .validator((data: unknown) => discoveryResultsInputSchema.parse(data))
  .handler(async ({ data }) =>
    loadDiscoveryResultsPageData({ state: parseSearchUrl(data.state), page: data.page }),
  )

const loadMoreSearchInputSchema = z.object({
  state: searchStateRecordSchema,
  cursor: z.string().trim().min(1).max(200),
  limit: z.number().int().min(1).max(45).optional(),
  includeItemCursors: z.boolean().optional(),
})

/** Continues the criteria-bound visible stream from a cursor. */
export const loadMoreSearchResults = createServerFn({ method: 'GET' })
  .validator((data: unknown) => loadMoreSearchInputSchema.parse(data))
  .handler(async ({ data }) =>
    loadMoreSearchPageData({
      state: parseSearchUrl(data.state),
      cursor: data.cursor,
      limit: data.limit,
      includeItemCursors: data.includeItemCursors,
    }),
  )

const loadHiddenSearchInputSchema = z.object({
  state: searchStateRecordSchema,
  cursor: z.string().trim().min(1).max(200),
})

/** Lazily expands one contiguous hidden invalid-price segment. */
export const loadHiddenSearchSegment = createServerFn({ method: 'GET' })
  .validator((data: unknown) => loadHiddenSearchInputSchema.parse(data))
  .handler(async ({ data }) =>
    loadHiddenSearchPageData({
      state: parseSearchUrl(data.state),
      cursor: data.cursor,
    }),
  )

/**
 * Lightweight category-hub loader: searches the curated category and returns
 * taxonomy/state without SSR row enrichments (hub cards render as cards and
 * fetch enrichments lazily on the client).
 */
export const getCategoryHubData = createServerFn({ method: 'GET' })
  .validator((data: unknown) => z.object({ cat: z.coerce.number().int().positive() }).parse(data))
  .handler(async ({ data }) => getCategoryHubSearchData(data.cat))

/**
 * Lightweight brand-hub loader: skips row enrichment (brand hubs render cards,
 * not enriched rows) and validates the seed filter against the live schema so a
 * missing/dropped filter can never silently show the whole category.
 */
export const getBrandHubData = createServerFn({ method: 'GET' })
  .validator((data: unknown) =>
    z
      .object({
        cat: z.coerce.number().int().positive(),
        filterKey: z.string().regex(FILTER_KEY_PATTERN),
        value: z.string().regex(FILTER_VALUE_PATTERN),
      })
      .parse(data),
  )
  .handler(async ({ data }) => getBrandHubSearchData(data))

export const getFilterSchemaData = createServerFn({ method: 'GET' })
  .validator((data: unknown) => z.object({ catId: z.coerce.number().int().positive() }).parse(data))
  .handler(async ({ data }) => {
    const schema = await getFilterSchema(data.catId)
    return { schema }
  })

export const getRowEnrichments = createServerFn({ method: 'GET' })
  .validator((data: unknown) =>
    z
      .object({
        ids: z.array(z.coerce.number().int().positive()).max(8),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const enrichments = await getAdEnrichment(data.ids)
    return { enrichments }
  })

const adPageInput = z.object({
  id: z.coerce.number().int().positive(),
})

export const getAdPageData = createServerFn({ method: 'GET' })
  .validator((data: unknown) => adPageInput.parse(data))
  .handler(async ({ data }) => loadAdPageData(data.id))

const similarAdsInput = adPageInput.extend({
  mode: z.enum(['auto', 'alternatives', 'price']).optional(),
  selected: z.array(z.string().trim().min(1).max(80)).max(64).optional(),
})

/**
 * Deferred similar-ads query for the ad page (loaded after first paint):
 * returns matching items, selectable mapped spec choices, the exact applied
 * selection, and the search state describing the winning query.
 */
export const getSimilarAdsData = createServerFn({ method: 'GET' })
  .validator((data: unknown) => similarAdsInput.parse(data))
  .handler(async ({ data }) => getSimilarAdsForIdData(data))

const sellerPageInput = z.object({
  id: z.coerce.number().int().positive(),
})

/** Seller profile page loader (Premium sellers with at least one active ad). */
export const getSellerProfilePageData = createServerFn({ method: 'GET' })
  .validator((data: unknown) => sellerPageInput.parse(data))
  .handler(async ({ data }) => {
    const [page, indexable] = await Promise.all([
      loadSellerProfilePageData(data.id),
      isSellerProfileIndexable(data.id),
    ])
    return page ? { ...page, indexable } : null
  })

const sellerAdsPageInput = sellerPageInput.extend({
  offset: z.coerce.number().int().min(0).max(100_000),
})

/** Loads the next page of seller listings from the cached profile. */
export const loadSellerProfileAdsData = createServerFn({ method: 'GET' })
  .validator((data: unknown) => sellerAdsPageInput.parse(data))
  .handler(async ({ data }) => loadSellerProfileAdsPage(data.id, data.offset))

export const getTaxonomyData = createServerFn({ method: 'GET' }).handler(async () => {
  const taxonomy = await getTaxonomy()
  return { taxonomy }
})

export const getCompareData = createServerFn({ method: 'GET' })
  .validator((data: unknown) =>
    z.object({ ids: z.array(z.coerce.number().int().positive()).min(1).max(4) }).parse(data),
  )
  .handler(async ({ data }) => {
    const ads = await Promise.all(data.ids.map((id) => getAdById(id)))
    return { ads: ads.filter((ad) => ad !== null) }
  })

/** Minimal public ad fields for URL-shared compare metadata and OG cards. */
export const getCompareCardData = createServerFn({ method: 'GET' })
  .validator((data: unknown) =>
    z.object({ ids: z.array(z.coerce.number().int().positive()).min(1).max(4) }).parse(data),
  )
  .handler(async ({ data }) => {
    const ads = await Promise.all(data.ids.map((id) => getAdById(id)))
    return {
      ads: ads.flatMap((ad) =>
        ad
          ? [
              {
                id: ad.id,
                title: ad.title,
                price: ad.price,
                cityName: ad.cityName,
                promoted: ad.badges.promoted,
                categoryId: ad.categoryId,
              },
            ]
          : [],
      ),
    }
  })
