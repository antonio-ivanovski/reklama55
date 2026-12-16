import { normalizeFilterSchema, type FilterSchema } from '#/lib/filters'
import { cachedJson } from '#/server/cache.server'
import { assertApiOk, upstreamRequest } from '#/server/upstream/client.server'
import { searchPropertiesResponseSchema } from '#/server/upstream/raw'

import { findCategoryById, getTaxonomy } from './taxonomy.server'

export const FILTER_SCHEMA_TTL_SECONDS = 86_400

/**
 * Loads and normalizes the upstream filter schema for one category. Positive
 * and valid empty schemas for known taxonomy categories are cached for 24h.
 * Unknown non-taxonomy ids return an uncached empty schema without calling the
 * filter upstream. Upstream failures propagate as `UpstreamError` so callers
 * never silently run unfiltered searches.
 */
export async function getFilterSchema(
  categoryId: number | null | undefined,
): Promise<FilterSchema> {
  if (categoryId == null || !Number.isInteger(categoryId) || categoryId <= 0) {
    return { categoryId: 0, controls: [] }
  }
  const taxonomy = await getTaxonomy()
  if (!findCategoryById(taxonomy, categoryId)) {
    return { categoryId, controls: [] }
  }
  return await cachedJson(`filters:v3:cat:${categoryId}`, FILTER_SCHEMA_TTL_SECONDS, async () => {
    const response = await upstreamRequest('GetSearchProperties', searchPropertiesResponseSchema, {
      query: { catId: categoryId },
    })
    // Categories without filters answer with an API error ("no parameters") or an empty list;
    // both are valid empty schemas and are cached like any other result.
    if (response.status === false && (response.errorCode === 1 || response.errorCode === 404)) {
      return normalizeFilterSchema(categoryId, [])
    }
    assertApiOk(response, `GetSearchProperties?catId=${categoryId}`)
    return normalizeFilterSchema(categoryId, response.values)
  })
}
