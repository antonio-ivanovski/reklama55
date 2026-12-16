import type { Category, Taxonomy } from '#/lib/domain'
import { toPlainLine } from '#/lib/text'
import { cachedJson } from '#/server/cache.server'
import { assertApiOk, upstreamRequest } from '#/server/upstream/client.server'
import {
  buildCityDisplayMap,
  normalizeCategories,
  normalizeCities,
  type NormalizeLookup,
} from '#/server/upstream/normalize'
import { categoriesResponseSchema, citiesResponseSchema } from '#/server/upstream/raw'

export async function getTaxonomy(): Promise<Taxonomy> {
  return cachedJson('taxonomy:v2', 86_400, async () => {
    const [categoriesRaw, citiesRaw] = await Promise.all([
      upstreamRequest('GetCategories', categoriesResponseSchema),
      upstreamRequest('GetCities', citiesResponseSchema),
    ])
    assertApiOk(categoriesRaw, 'GetCategories')
    assertApiOk(citiesRaw, 'GetCities')
    return {
      categories: normalizeCategories(categoriesRaw),
      cities: normalizeCities(citiesRaw),
    }
  })
}

export function buildTaxonomyLookup(taxonomy: Taxonomy): NormalizeLookup {
  const categoryTitleById: Record<string, string> = {}
  for (const category of taxonomy.categories)
    categoryTitleById[String(category.id)] = category.title
  return {
    categoryTitleById,
    cityNameById: buildCityDisplayMap(taxonomy.cities),
  }
}

function normalizeTitle(value: string): string {
  return toPlainLine(value).toLocaleLowerCase('mk-MK')
}

/**
 * Detail responses expose only `fullCategoryName` (e.g. "Недвижности / Куќи / Вили"),
 * not a category ID. Resolve the matching category chain through the taxonomy tree.
 */
export function resolveCategoryPathFromBreadcrumb(
  categories: Category[],
  breadcrumb: string | null | undefined,
): Category[] {
  if (!breadcrumb) return []
  const parts = toPlainLine(breadcrumb)
    .split('/')
    .map((part) => normalizeTitle(part))
    .filter(Boolean)
  if (parts.length === 0) return []

  const childrenByParent = new Map<number | null, Category[]>()
  for (const category of categories) {
    const siblings = childrenByParent.get(category.parentId) ?? []
    siblings.push(category)
    childrenByParent.set(category.parentId, siblings)
  }
  for (const siblings of childrenByParent.values()) {
    siblings.sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title, 'mk'))
  }

  const path: Category[] = []
  let currentParent: number | null = null
  for (const part of parts) {
    const siblings: Category[] = childrenByParent.get(currentParent) ?? []
    const next: Category | undefined = siblings.find(
      (category: Category) => normalizeTitle(category.title) === part,
    )
    if (!next) break
    path.push(next)
    currentParent = next.id
  }
  return path
}

export function resolveCategoryIdFromBreadcrumb(
  categories: Category[],
  breadcrumb: string | null | undefined,
): number | null {
  return resolveCategoryPathFromBreadcrumb(categories, breadcrumb).at(-1)?.id ?? null
}

export function findCategoryById(taxonomy: Taxonomy, id: number): Category | null {
  return taxonomy.categories.find((category) => category.id === id) ?? null
}

export function categoryBreadcrumb(taxonomy: Taxonomy, id: number | null): Category[] {
  if (id == null) return []
  const byId = new Map(taxonomy.categories.map((category) => [category.id, category]))
  const path: Category[] = []
  let current = byId.get(id)
  let guard = 0
  while (current && guard < 10) {
    path.unshift(current)
    current = current.parentId != null ? byId.get(current.parentId) : undefined
    guard += 1
  }
  return path
}
