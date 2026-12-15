import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { parseSearchUrl, searchStateToParams, type SearchUrlState } from '#/lib/search-params'
import { applySmartQuery, cleanSearchState } from '#/lib/smart-search'

import { getAdById, getSimilarAds } from './services/ads.server'
import { getHomeData } from './services/home.server'
import { searchAds } from './services/search.server'
import { getTaxonomy } from './services/taxonomy.server'

export const getHomePageData = createServerFn({ method: 'GET' }).handler(async () => {
  const [home, taxonomy] = await Promise.all([getHomeData(), getTaxonomy()])
  return { home, taxonomy }
})

export const getSearchPageData = createServerFn({ method: 'GET' })
  .validator((data: SearchUrlState): SearchUrlState => parseSearchUrl(data))
  .handler(async ({ data }) => {
    const taxonomy = await getTaxonomy()
    const effective = cleanSearchState(applySmartQuery(data, taxonomy))
    const result = await searchAds(searchStateToParams(effective))
    return { result, taxonomy, state: effective }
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
