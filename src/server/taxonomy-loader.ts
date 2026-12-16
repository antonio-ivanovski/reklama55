import type { Taxonomy } from '#/lib/domain'
import { getTaxonomyData } from '#/server/public.functions'

const EMPTY_TAXONOMY: Taxonomy = { categories: [], cities: [] }

/** Best-effort taxonomy for client-first pages that also work with an empty fallback. */
export async function loadTaxonomyBestEffort(label: string): Promise<{ taxonomy: Taxonomy }> {
  try {
    const data = await getTaxonomyData()
    if (data?.taxonomy?.categories && data.taxonomy.cities) {
      return { taxonomy: data.taxonomy }
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        message: `${label} taxonomy load failed; using empty fallback`,
        error: error instanceof Error ? error.message : String(error),
      }),
    )
  }
  return { taxonomy: EMPTY_TAXONOMY }
}
