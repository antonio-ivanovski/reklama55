import type { Category, Taxonomy } from '#/lib/domain'
import type { PricePlausibilityContext } from '#/lib/price-plausibility'

function nonEmptyNames(names: readonly (string | null | undefined)[] = []): string[] {
  const out: string[] = []
  for (const name of names) {
    if (typeof name !== 'string') continue
    const trimmed = name.trim()
    if (trimmed) out.push(trimmed)
  }
  return out
}

export function priceContextForCategoryPath(
  categoryId: number | null | undefined,
  path: readonly Category[],
  extraNames: readonly (string | null | undefined)[] = [],
): PricePlausibilityContext {
  return {
    ...(categoryId != null ? { categoryId } : {}),
    categoryIds: path.map((category) => category.id),
    categoryNames: [...path.map((category) => category.title), ...nonEmptyNames(extraNames)],
  }
}

export type TaxonomyPriceContextResolver = (
  categoryId: number | null | undefined,
  extraNames?: readonly (string | null | undefined)[],
) => PricePlausibilityContext

/**
 * Builds an ancestry-aware price-plausibility context resolver over a taxonomy,
 * so service boundaries can normalize listing prices without re-scanning the
 * category tree per ad.
 */
export function createTaxonomyPriceContextResolver(
  taxonomy: Taxonomy,
): TaxonomyPriceContextResolver {
  const categoriesById = new Map(taxonomy.categories.map((category) => [category.id, category]))
  return (categoryId, extraNames) => {
    const path: Category[] = []
    let current = categoryId != null ? categoriesById.get(categoryId) : undefined
    let guard = 0
    while (current && guard < 10) {
      path.unshift(current)
      current = current.parentId != null ? categoriesById.get(current.parentId) : undefined
      guard += 1
    }
    return priceContextForCategoryPath(categoryId, path, extraNames)
  }
}
