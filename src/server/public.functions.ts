import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { sanitizeFiltersWithSchema, type FilterSchema } from '#/lib/filters'
import {
  FILTER_KEY_PATTERN,
  FILTER_VALUE_PATTERN,
  cleanSearchState,
  extractFilters,
  parseSearchUrl,
  searchStateToParams,
  withoutPropertyFilters,
  type SearchUrlState,
} from '#/lib/search-params'
import { visibleSearchAds } from '#/lib/seo'

import {
  getAdById,
  getAdEnrichment,
  getCategoryHubSearchData,
  getSimilarAds,
  SSR_ENRICHMENT_COUNT,
} from './services/ads.server'
import { getFilterSchema } from './services/filters.server'
import { getHomeData } from './services/home.server'
import { searchAds } from './services/search.server'
import { getTaxonomy, resolveCategoryPathFromBreadcrumb } from './services/taxonomy.server'

const EMPTY_SCHEMA: FilterSchema = { categoryId: 0, controls: [] }

export const getHomePageData = createServerFn({ method: 'GET' }).handler(async () => {
  const [home, taxonomy] = await Promise.all([getHomeData(), getTaxonomy()])
  return { home, taxonomy }
})

export const getSearchPageData = createServerFn({ method: 'GET' })
  .validator((data: SearchUrlState): SearchUrlState => parseSearchUrl(data))
  .handler(async ({ data }) => {
    const taxonomy = await getTaxonomy()
    const effective = cleanSearchState(data)
    const filterSchema = effective.cat
      ? await getFilterSchema(effective.cat)
      : (EMPTY_SCHEMA satisfies FilterSchema)

    const validFilters = sanitizeFiltersWithSchema(
      extractFilters(effective),
      effective.cat ? filterSchema : null,
    )
    const validated = withoutPropertyFilters(effective)
    for (const [key, value] of Object.entries(validFilters)) {
      validated[key as `f${string}`] = value
    }

    const result = await searchAds(searchStateToParams(validated))
    const firstIds = visibleSearchAds(result, SSR_ENRICHMENT_COUNT).map((ad) => ad.id)
    const enrichments = firstIds.length > 0 ? await getAdEnrichment(firstIds) : {}

    return { result, taxonomy, state: validated, filterSchema, enrichments }
  })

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
  .handler(async ({ data }) => {
    const [taxonomy, filterSchema] = await Promise.all([getTaxonomy(), getFilterSchema(data.cat)])
    const clean = sanitizeFiltersWithSchema({ [data.filterKey]: data.value }, filterSchema)
    if (clean[data.filterKey] !== data.value) return { available: false as const }
    const state: SearchUrlState = { cat: data.cat }
    state[data.filterKey as `f${string}`] = data.value
    const result = await searchAds(searchStateToParams(state))
    const category = taxonomy.categories.find((item) => item.id === data.cat) ?? null
    return { available: true as const, result, filterSchema, category }
  })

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
  .handler(async ({ data }) => {
    const ad = await getAdById(data.id)
    if (!ad) return { ad: null, similar: [], categoryPath: [] }
    const [similar, taxonomy] = await Promise.all([getSimilarAds(ad), getTaxonomy()])
    const categoryPath = resolveCategoryPathFromBreadcrumb(taxonomy.categories, ad.categoryText)
    return { ad, similar, categoryPath }
  })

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
