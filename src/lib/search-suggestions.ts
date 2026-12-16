import { BRAND_HUBS, brandHubSearchState } from './brand-hubs'
import { categoryIconFor, type CategoryIconName, type CategoryTone } from './catalog'
import { buildCategoryIndex, rootCities, searchCategoryIndex } from './categories'
import type { City, Locale, Taxonomy } from './domain'
import type { SearchUrlState } from './search-params'
import { foldText, matchesFoldedQuery } from './search-text'

export type SearchSuggestion =
  | {
      type: 'category'
      id: number
      label: string
      path: string
      icon: CategoryIconName
      tone: CategoryTone
      search: SearchUrlState
    }
  | {
      type: 'city'
      id: number
      name: string
      search: SearchUrlState
    }
  | {
      type: 'brand'
      slug: string
      name: string
      brandLabel: string
      categoryId: number
      search: SearchUrlState
    }

const DEFAULT_LIMIT = 9
const CATEGORY_LIMIT = 4
const BRAND_LIMIT = 3
const CITY_LIMIT = 2

function cityHaystack(city: City, byId: Map<number, City>): string {
  const parts: string[] = [city.name]
  let parent = city.parentId != null ? byId.get(city.parentId) : undefined
  let guard = 0
  while (parent && guard < 6) {
    parts.push(parent.name)
    parent = parent.parentId != null ? byId.get(parent.parentId) : undefined
    guard += 1
  }
  return foldText(parts.join(' '))
}

function citySuggestions(
  taxonomy: Taxonomy,
  query: string,
  foldedQuery: string,
  limit: number,
): SearchSuggestion[] {
  if (limit <= 0) return []
  const roots = rootCities(taxonomy)
  const rootIds = new Set(roots.map((city) => city.id))
  const rest = taxonomy.cities
    .filter((city) => !rootIds.has(city.id))
    .toSorted((a, b) => a.name.localeCompare(b.name, 'mk'))
  const byId = new Map(taxonomy.cities.map((city) => [city.id, city]))
  const scored: Array<{ city: City; score: number; root: boolean }> = []

  for (const city of [...roots, ...rest]) {
    const nameFolded = foldText(city.name)
    const haystack = cityHaystack(city, byId)
    if (!matchesFoldedQuery(haystack, query)) continue
    const score = nameFolded.startsWith(foldedQuery) ? 0 : nameFolded.includes(foldedQuery) ? 1 : 2
    scored.push({ city, score, root: rootIds.has(city.id) })
  }

  return scored
    .toSorted(
      (a, b) =>
        a.score - b.score ||
        Number(b.root) - Number(a.root) ||
        a.city.name.localeCompare(b.city.name, 'mk'),
    )
    .slice(0, limit)
    .map(({ city }) => ({
      type: 'city' as const,
      id: city.id,
      name: city.name,
      search: { city: city.id },
    }))
}

function brandSuggestions(query: string, foldedQuery: string, limit: number): SearchSuggestion[] {
  if (limit <= 0) return []
  const scored: Array<{ seed: (typeof BRAND_HUBS)[number]; score: number; index: number }> = []
  for (const [index, seed] of BRAND_HUBS.entries()) {
    const displayFolded = foldText(seed.displayName)
    const slugFolded = foldText(seed.slug.replaceAll('-', ' '))
    const aliases = seed.aliases.map((alias) => foldText(alias))
    const haystack = foldText(
      `${seed.displayName} ${seed.slug.replaceAll('-', ' ')} ${seed.brandLabel} ${seed.aliases.join(' ')}`,
    )
    if (!matchesFoldedQuery(haystack, query)) continue
    let score: number
    if (displayFolded.startsWith(foldedQuery)) score = 0
    else if (displayFolded.includes(foldedQuery) || slugFolded.startsWith(foldedQuery)) score = 1
    else if (aliases.some((alias) => alias.startsWith(foldedQuery))) score = 2
    else score = 3
    scored.push({ seed, score, index })
  }
  // Equal match scores keep the curated BRAND_HUBS relevance order.
  return scored
    .toSorted(
      (a, b) =>
        a.score - b.score || a.index - b.index || a.seed.slug.localeCompare(b.seed.slug, 'en'),
    )
    .slice(0, limit)
    .map(({ seed }) => ({
      type: 'brand' as const,
      slug: seed.slug,
      name: seed.displayName,
      brandLabel: seed.brandLabel,
      categoryId: seed.categoryId,
      search: brandHubSearchState(seed),
    }))
}

/**
 * Deterministic, client-safe search suggestions for the header/home search
 * strip: matching categories, curated brands and cities, bounded in count.
 * Empty or whitespace-only queries return no suggestions.
 */
export function getSearchSuggestions(
  query: string,
  taxonomy: Taxonomy,
  locale: Locale,
  options: { limit?: number } = {},
): SearchSuggestion[] {
  const trimmed = query.trim()
  if (trimmed.length < 1) return []
  const foldedQuery = foldText(trimmed)
  // Punctuation/apostrophe-only input folds to an empty string; never match everything.
  if (!foldedQuery) return []
  const requested = options.limit ?? DEFAULT_LIMIT
  const limit = Number.isFinite(requested)
    ? Math.max(1, Math.min(Math.trunc(requested), 20))
    : DEFAULT_LIMIT

  const categoryIndex = buildCategoryIndex(taxonomy.categories, locale)
  const categories: SearchSuggestion[] = searchCategoryIndex(
    categoryIndex,
    trimmed,
    CATEGORY_LIMIT + 2,
  )
    .filter((entry) => entry.id !== 0)
    .slice(0, CATEGORY_LIMIT)
    .map((entry) => {
      const meta = categoryIconFor(entry.id, entry.title)
      return {
        type: 'category' as const,
        id: entry.id,
        label: entry.title,
        path: entry.path,
        icon: meta.icon,
        tone: meta.tone,
        search: { cat: entry.id },
      }
    })

  const brands = brandSuggestions(trimmed, foldedQuery, BRAND_LIMIT)
  const cities = citySuggestions(taxonomy, trimmed, foldedQuery, CITY_LIMIT)

  return [...categories, ...brands, ...cities].slice(0, limit)
}
