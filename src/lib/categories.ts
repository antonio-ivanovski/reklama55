import { getCuratedCategory, curatedCategoryTitle } from './catalog'
import type { Category, City, Locale, Taxonomy } from './domain'
import { categoryOrderPositions, orderTopLevelCategories, sortCategoryChildren } from './ordering'
import { foldText, matchesFoldedQuery } from './search-text'

export function topLevelCategories(taxonomy: Taxonomy): Category[] {
  return orderTopLevelCategories(taxonomy.categories)
}

export function rootCities(taxonomy: Taxonomy): City[] {
  return taxonomy.cities
    .filter((city) => city.parentId === null)
    .toSorted((a, b) => {
      if (a.id === 1) return -1
      if (b.id === 1) return 1
      return a.name.localeCompare(b.name, 'mk')
    })
}

export interface CityGroup {
  root: City
  children: City[]
}

/** Root cities ordered for selectors, with child municipalities grouped under their root. */
export function groupedCities(taxonomy: Taxonomy): CityGroup[] {
  const roots = rootCities(taxonomy)
  const rootIds = new Set(roots.map((city) => city.id))
  const byId = new Map(taxonomy.cities.map((city) => [city.id, city]))
  const childrenByRoot = new Map<number, City[]>()

  for (const city of taxonomy.cities) {
    if (city.parentId === null || rootIds.has(city.id)) continue
    let current: City | undefined = city
    let guard = 0
    while (current && current.parentId != null && guard < 10) {
      current = byId.get(current.parentId)
      guard += 1
    }
    if (!current || current.parentId !== null || !rootIds.has(current.id)) continue
    const children = childrenByRoot.get(current.id) ?? []
    children.push(city)
    childrenByRoot.set(current.id, children)
  }

  return roots.map((root) => ({
    root,
    children: (childrenByRoot.get(root.id) ?? []).toSorted(
      (a, b) => a.name.localeCompare(b.name, 'mk') || a.id - b.id,
    ),
  }))
}

export function categoryOptionLabel(
  locale: Locale,
  category: { id: number; title: string },
): string {
  const curated = getCuratedCategory(category.id)
  return curated ? curatedCategoryTitle(curated, locale) : category.title
}

const childrenMapCache = new WeakMap<Category[], Map<number | null, Category[]>>()

export function buildCategoryChildrenMap(categories: Category[]): Map<number | null, Category[]> {
  const cached = childrenMapCache.get(categories)
  if (cached) return cached
  const map = new Map<number | null, Category[]>()
  for (const category of categories) {
    const siblings = map.get(category.parentId) ?? []
    siblings.push(category)
    map.set(category.parentId, siblings)
  }
  for (const [parentId, siblings] of map) {
    map.set(parentId, sortCategoryChildren(parentId, siblings))
  }
  childrenMapCache.set(categories, map)
  return map
}

export function categoryChildren(categories: Category[], parentId: number | null): Category[] {
  return buildCategoryChildrenMap(categories).get(parentId) ?? []
}

export function categoryBreadcrumb(categories: Category[], id: number | null): Category[] {
  if (id == null) return []
  const byId = new Map(categories.map((category) => [category.id, category]))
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

export interface CategoryIndexEntry {
  id: number
  title: string
  path: string
  level: number
  hasChildren: boolean
  /** Diacritic-free haystack used for tolerant search. */
  haystack: string
}

/**
 * English search terms for frequent upstream categories whose titles are only
 * available in Macedonian. Keeps the category picker bilingual in both locales
 * (e.g. "tyres" finds „Гуми“); unknown categories still match by transliteration.
 */
const CATEGORY_EN_ALIASES: Readonly<Record<string, string>> = {
  автомобили: 'cars',
  'авто делови и авто опрема': 'car parts auto parts',
  гуми: 'tyres tires',
  'гуми и бандажи': 'tyres tires rims',
  станови: 'apartments flats',
  'куќи / вили': 'houses villas',
  мотоцикли: 'motorcycles',
  'мобилни телефони': 'mobile phones',
  компјутери: 'computers',
  вработување: 'jobs employment',
  недвижности: 'property real estate',
}

const foldedEnAliases = new Map(
  Object.entries(CATEGORY_EN_ALIASES).map(([title, aliases]) => [foldText(title), aliases]),
)

/** English search aliases for a category title, or an empty string when none exist. */
export function categorySearchAliases(title: string): string {
  return foldedEnAliases.get(foldText(title)) ?? ''
}

function buildCategoryIndexUncached(categories: Category[], locale: Locale): CategoryIndexEntry[] {
  const byId = new Map(categories.map((category) => [category.id, category]))
  const positions = categoryOrderPositions(categories)
  const ordered = [...categories].toSorted((a, b) => {
    const posA = positions.get(a.id)
    const posB = positions.get(b.id)
    if (posA !== undefined && posB !== undefined) return posA - posB
    if (posA !== undefined) return -1
    if (posB !== undefined) return 1
    return a.rank - b.rank || a.title.localeCompare(b.title, 'mk') || a.id - b.id
  })
  const index: CategoryIndexEntry[] = []
  for (const category of ordered) {
    const path: Category[] = []
    let current: Category | undefined = category
    let guard = 0
    while (current && guard < 10) {
      path.unshift(current)
      current = current.parentId != null ? byId.get(current.parentId) : undefined
      guard += 1
    }
    const titles = path.map((item) => categoryOptionLabel(locale, item))
    const title = categoryOptionLabel(locale, category)
    const curatedEn = getCuratedCategory(category.id)?.en ?? ''
    const curatedPathEn = path
      .map((item) => getCuratedCategory(item.id)?.en ?? '')
      .filter(Boolean)
      .join(' ')
    const aliases = categorySearchAliases(category.title)
    index.push({
      id: category.id,
      title,
      path: titles.join(' › '),
      level: category.level,
      hasChildren: category.hasChildren,
      haystack: foldText(
        `${title} ${titles.slice(0, -1).join(' ')} ${category.title} ${curatedEn} ${curatedPathEn} ${aliases}`,
      ),
    })
  }
  return index
}

const indexCache = new WeakMap<Category[], Map<Locale, CategoryIndexEntry[]>>()

export function buildCategoryIndex(categories: Category[], locale: Locale): CategoryIndexEntry[] {
  let byLocale = indexCache.get(categories)
  if (!byLocale) {
    byLocale = new Map()
    indexCache.set(categories, byLocale)
  }
  const cached = byLocale.get(locale)
  if (cached) return cached
  const index = buildCategoryIndexUncached(categories, locale)
  byLocale.set(locale, index)
  return index
}

export function searchCategoryIndex(
  index: CategoryIndexEntry[],
  query: string,
  limit = 60,
): CategoryIndexEntry[] {
  const trimmed = query.trim()
  if (!trimmed) return index.slice(0, limit)
  const folded = foldText(trimmed)
  const scored: Array<{ entry: CategoryIndexEntry; score: number }> = []
  for (const entry of index) {
    if (!matchesFoldedQuery(entry.haystack, trimmed)) continue
    const titleFolded = foldText(entry.title)
    const score = titleFolded.startsWith(folded) ? 0 : titleFolded.includes(folded) ? 1 : 2
    scored.push({ entry, score })
  }
  return scored
    .toSorted((a, b) => a.score - b.score || a.entry.path.length - b.entry.path.length)
    .slice(0, limit)
    .map((item) => item.entry)
}
