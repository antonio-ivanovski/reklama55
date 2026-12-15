import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { sanitizeFiltersWithSchema, type FilterSchema } from '#/lib/filters'
import {
  extractFilters,
  parseSearchUrl,
  searchStateToParams,
  withoutPropertyFilters,
  type SearchUrlState,
} from '#/lib/search-params'
import { applySmartQuery, cleanSearchState } from '#/lib/smart-search'

import {
  getAdById,
  getAdEnrichment,
  getSimilarAds,
  SSR_ENRICHMENT_COUNT,
} from './services/ads.server'
import { getFilterSchema } from './services/filters.server'
import { getHomeData } from './services/home.server'
import { searchAds } from './services/search.server'
import { getTaxonomy } from './services/taxonomy.server'

const EMPTY_SCHEMA: FilterSchema = { categoryId: 0, controls: [] }

export const getHomePageData = createServerFn({ method: 'GET' }).handler(async () => {
  const [home, taxonomy] = await Promise.all([getHomeData(), getTaxonomy()])
  return { home, taxonomy }
})

export const getSearchPageData = createServerFn({ method: 'GET' })
  .validator((data: SearchUrlState): SearchUrlState => parseSearchUrl(data))
  .handler(async ({ data }) => {
    const taxonomy = await getTaxonomy()
    const effective = cleanSearchState(applySmartQuery(data, taxonomy))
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
    const firstIds = [...result.promoted, ...result.organic]
      .slice(0, SSR_ENRICHMENT_COUNT)
      .map((ad) => ad.id)
    const enrichments = firstIds.length > 0 ? await getAdEnrichment(firstIds) : {}

    return { result, taxonomy, state: validated, filterSchema, enrichments }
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
    if (!ad) return { ad: null, similar: [] }
    const similar = await getSimilarAds(ad)
    return { ad, similar }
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
