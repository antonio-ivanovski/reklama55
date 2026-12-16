import { CURATED_CATEGORIES } from './catalog'
import type { Category } from './domain'
import {
  CATEGORY_CHILD_ORDER,
  FILTER_PRIORITY,
  LOW_PRIORITY_CATEGORY_PATTERN,
  POPULAR_OPTION_ORDER,
  type FilterPriority,
} from './ordering-priors'
import { foldText } from './search-text'

const ROOT_POSITION = new Map(CURATED_CATEGORIES.map((category, index) => [category.id, index]))
const LOW_PRIORITY_OPTION_PATTERN =
  /^(?:ostanato|ostanati|drugo|drugi|razno|other|misc|ne e vazhno|not important|druga marka|drugi marki)\b/
const BRAND_CONTROL_LABEL_PATTERN = /\b(?:marka|proizvoditel|brend|brand|manufacturer)\b/

function compareCategoryFallback(a: Category, b: Category): number {
  const priorityA = LOW_PRIORITY_CATEGORY_PATTERN.test(foldText(a.title)) ? 1 : 0
  const priorityB = LOW_PRIORITY_CATEGORY_PATTERN.test(foldText(b.title)) ? 1 : 0
  return (
    priorityA - priorityB || a.rank - b.rank || a.title.localeCompare(b.title, 'mk') || a.id - b.id
  )
}

/** Orders siblings: curated root/child order first, then low-priority demotion, then upstream rank. */
function compareCategorySiblings(
  parentId: number | null,
  a: Category,
  b: Category,
  curatedPositions: Map<number, number> | null,
): number {
  if (parentId === null) {
    const lowA = LOW_PRIORITY_CATEGORY_PATTERN.test(foldText(a.title))
    const lowB = LOW_PRIORITY_CATEGORY_PATTERN.test(foldText(b.title))
    if (lowA !== lowB) return lowA ? 1 : -1
    const rootA = ROOT_POSITION.get(a.id)
    const rootB = ROOT_POSITION.get(b.id)
    if (rootA !== undefined || rootB !== undefined) {
      if (rootA === undefined) return 1
      if (rootB === undefined) return -1
      return rootA - rootB
    }
    return compareCategoryFallback(a, b)
  }
  if (curatedPositions) {
    const posA = curatedPositions.get(a.id)
    const posB = curatedPositions.get(b.id)
    if (posA !== undefined || posB !== undefined) {
      if (posA === undefined) return 1
      if (posB === undefined) return -1
      return posA - posB
    }
  }
  return compareCategoryFallback(a, b)
}

export function sortCategoryChildren(
  parentId: number | null,
  siblings: readonly Category[],
): Category[] {
  const curated = parentId != null ? CATEGORY_CHILD_ORDER[parentId] : undefined
  const curatedPositions = curated ? new Map(curated.map((id, index) => [id, index])) : null
  return [...siblings].toSorted((a, b) => compareCategorySiblings(parentId, a, b, curatedPositions))
}

export function orderTopLevelCategories(categories: readonly Category[]): Category[] {
  return sortCategoryChildren(
    null,
    categories.filter((category) => category.parentId === null),
  )
}

interface OrderedTree {
  /** All category IDs in deterministic prior pre-order. */
  positions: Map<number, number>
}

const treeCache = new WeakMap<Category[], OrderedTree>()

function buildOrderedTree(categories: Category[]): OrderedTree {
  const cached = treeCache.get(categories)
  if (cached) return cached

  const byId = new Map(categories.map((category) => [category.id, category]))
  const childrenByParent = new Map<number | null, Category[]>()
  for (const category of categories) {
    const parentKey =
      category.parentId != null && byId.has(category.parentId) ? category.parentId : null
    const siblings = childrenByParent.get(parentKey) ?? []
    siblings.push(category)
    childrenByParent.set(parentKey, siblings)
  }
  const sortedChildren = new Map<number | null, Category[]>()
  const getChildren = (parentId: number | null): Category[] => {
    const existing = sortedChildren.get(parentId)
    if (existing) return existing
    const sorted = sortCategoryChildren(parentId, childrenByParent.get(parentId) ?? [])
    sortedChildren.set(parentId, sorted)
    return sorted
  }

  const positions = new Map<number, number>()
  const visited = new Set<number>()
  let position = 0
  const visit = (category: Category, depth: number) => {
    if (visited.has(category.id) || depth > 12) return
    visited.add(category.id)
    positions.set(category.id, position++)
    for (const child of getChildren(category.id)) visit(child, depth + 1)
  }
  for (const root of getChildren(null)) visit(root, 0)
  // Defensive: include any category not reachable from the roots.
  for (const category of [...categories].toSorted(compareCategoryFallback)) {
    if (!visited.has(category.id)) visit(category, 0)
  }

  const tree = { positions }
  treeCache.set(categories, tree)
  return tree
}

/** Deterministic prior position for every category ID in the tree. */
export function categoryOrderPositions(categories: Category[]): Map<number, number> {
  return buildOrderedTree(categories).positions
}

/** Orders an arbitrary category slice using the prior tree positions of `reference`. */
export function orderCategoriesByPrior(
  categories: readonly Category[],
  reference?: Category[],
): Category[] {
  const positions = categoryOrderPositions(reference ?? [...categories])
  return [...categories].toSorted((a, b) => {
    const posA = positions.get(a.id)
    const posB = positions.get(b.id)
    if (posA !== undefined && posB !== undefined) return posA - posB
    if (posA !== undefined) return -1
    if (posB !== undefined) return 1
    return compareCategoryFallback(a, b)
  })
}

// ---------------------------------------------------------------------------
// Filter controls
// ---------------------------------------------------------------------------

export function filterPriorityFor(categoryId: number): FilterPriority | null {
  return FILTER_PRIORITY[categoryId] ?? null
}

const primaryKeyCache = new Map<number, ReadonlySet<string>>()

export function primaryFilterKeys(categoryId: number): ReadonlySet<string> | null {
  const priority = FILTER_PRIORITY[categoryId]
  if (!priority) return null
  let cached = primaryKeyCache.get(categoryId)
  if (!cached) {
    cached = new Set(priority.primary)
    primaryKeyCache.set(categoryId, cached)
  }
  return cached
}

/** Sorts normalized filter controls (or pending entries) by curated priority. */
export function sortFilterControlEntries<T>(
  categoryId: number,
  entries: readonly T[],
  getKey: (entry: T) => string,
): T[] {
  const priority = FILTER_PRIORITY[categoryId]
  if (!priority) return [...entries]
  const positions = new Map(priority.order.map((key, index) => [key, index]))
  const indexed = entries.map((entry, index) => ({
    entry,
    index,
    position: positions.get(getKey(entry)),
  }))
  indexed.sort((a, b) => {
    if (a.position !== undefined && b.position !== undefined) return a.position - b.position
    if (a.position !== undefined) return -1
    if (b.position !== undefined) return 1
    return a.index - b.index
  })
  return indexed.map((entry) => entry.entry)
}

// ---------------------------------------------------------------------------
// Filter options
// ---------------------------------------------------------------------------

export interface FilterOptionOrderContext {
  categoryId: number
  key: string
  label: string
}

type OptionPatternOrder = readonly RegExp[]

const FUEL_ORDER: OptionPatternOrder = [
  /^benzin\s*$/,
  /^dizel\s*$/,
  /\bplin\b|\blpg\b|\bcng\b/,
  /hibrid.*dizel|hybrid.*diesel/,
  /hibrid.*benzin|hybrid.*petrol/,
  /hibrid|hybrid/,
  /elektrichen|electric|\bev\b/,
]

const BODY_ORDER: OptionPatternOrder = [
  /hedjbek|hatchback|hatch/,
  /sedan/,
  /terenc|suv/,
  /karavan|estate|wagon/,
  /gradski|city/,
  /monovolumen|minivan|\bmpv\b/,
  /kupe|coupe/,
  /kabriolet|convertible/,
]

const MOTO_TYPE_ORDER: OptionPatternOrder = [
  /skuter|scooter/,
  /sport/,
  /kros|enduro|motocross/,
  /terensk|offroad/,
  /turing|touring/,
  /choper|chopper/,
  /\batv\b|chetiri trkala|quad/,
]

const CONDITION_ORDER: OptionPatternOrder = [
  /^nov(a|o)?\b|^new\b/,
  /renovir|renovat/,
  /^star(a|o)?\b|\bold\b|\bused\b/,
  /gradba|construction/,
]

const FURNISHING_ORDER: OptionPatternOrder = [
  /^(?!polu\b).*namesten|furnished/,
  /polu namesten|semi[- ]?furnished/,
  /prazen|empty|unfurnished/,
  /luksuz|luxur/,
]

const FURNISHED_YES_NO_ORDER: OptionPatternOrder = [
  /^da\b|^yes\b/,
  /delumno|partial/,
  /^ne\b|^no\b/,
]

const HEATING_ORDER: OptionPatternOrder = [
  /central/,
  /struja|electric/,
  /drva|wood/,
  /solarn|solar/,
  /drugo|other/,
  /nema|none/,
]

const HOME_TYPE_ORDER: OptionPatternOrder = [
  /edna semejna|samostojna|single|detached/,
  /dvo-semejna|two[- ]family/,
  /multi semejna|multi[- ]?family/,
  /dupleks|lepena|townhouse/,
  /polovina|half/,
  /vila|villa/,
]

const APARTMENT_TYPE_ORDER: OptionPatternOrder = [/zgrada|building|block/, /kukja|house/]

const LAND_TYPE_ORDER: OptionPatternOrder = [
  /gradezhno|construction|building/,
  /zemjodelsko|agricultural|farm/,
]

const BIKE_TYPE_ORDER: OptionPatternOrder = [
  /elektrichen|electric|e-bike/,
  /mehanichki|mechanical|classic|pedal/,
]

const GEARBOX_ORDER: OptionPatternOrder = [
  /^rachen\b|manual/,
  /^avtomatski\b|^automatic\b/,
  /poluavtomatski|semi/,
]

const REGISTRATION_ORDER: OptionPatternOrder = [/makedonska|macedonian/, /stranska|foreign/]

const EMISSION_ORDER: OptionPatternOrder = [
  /euro\s*6/,
  /euro\s*5/,
  /euro\s*4/,
  /euro\s*3/,
  /euro\s*2/,
  /euro\s*1/,
]

const COLOR_ORDER: OptionPatternOrder = [
  /bela|belo|^bel\b|white/,
  /crna|crno|^crn\b|black/,
  /siva|sivo|^siv\b|grey|gray/,
  /srebren|silver/,
  /sina|sino|^sin\b|blue/,
  /crven|bordo|^red\b/,
  /kaf|braon|brown/,
  /zelen|green/,
  /zholt|yellow/,
  /portokal|orange/,
  /violet|lila|purpur|purple/,
  /rozev|roza|rosa|rose|pink/,
  /zlaten|zlatna|zlat|gold/,
]

const SEMANTIC_ORDER_BY_KEY: Readonly<Record<string, OptionPatternOrder>> = {
  f35: FUEL_ORDER,
  f38: BODY_ORDER,
  f37: GEARBOX_ORDER,
  f138: REGISTRATION_ORDER,
  f10042: EMISSION_ORDER,
  f10001: COLOR_ORDER,
  f10006: COLOR_ORDER,
  f141: COLOR_ORDER,
  f144: COLOR_ORDER,
  f147: COLOR_ORDER,
  f150: COLOR_ORDER,
  f153: COLOR_ORDER,
  f156: COLOR_ORDER,
  f159: COLOR_ORDER,
  f162: COLOR_ORDER,
  f10017: HOME_TYPE_ORDER,
  f10018: CONDITION_ORDER,
  f10030: CONDITION_ORDER,
  f10028: FURNISHING_ORDER,
  f10040: FURNISHING_ORDER,
  f44: HEATING_ORDER,
  f47: HEATING_ORDER,
  f52: HEATING_ORDER,
  f55: HEATING_ORDER,
  f59: HEATING_ORDER,
  f10029: APARTMENT_TYPE_ORDER,
  f88: LAND_TYPE_ORDER,
  f10043: BIKE_TYPE_ORDER,
  f56: FURNISHED_YES_NO_ORDER,
}

const SEMANTIC_ORDER_BY_LABEL: ReadonlyArray<{
  pattern: RegExp
  order: OptionPatternOrder
}> = [
  { pattern: /greenje|heating/, order: HEATING_ORDER },
  { pattern: /karoserij|body type/, order: BODY_ORDER },
  { pattern: /menuvach|gearbox/, order: GEARBOX_ORDER },
  { pattern: /registracija|registration/, order: REGISTRATION_ORDER },
  { pattern: /emisij|emission/, order: EMISSION_ORDER },
  { pattern: /\bboja\b|\bcolor\b|\bcolour\b/, order: COLOR_ORDER },
  { pattern: /tip na domot|home type/, order: HOME_TYPE_ORDER },
  { pattern: /sostojba|\bcondition\b/, order: CONDITION_ORDER },
  { pattern: /^oprema\b|furnish/, order: FURNISHING_ORDER },
  { pattern: /tip na stanot/, order: APARTMENT_TYPE_ORDER },
  { pattern: /tip na zemjishte/, order: LAND_TYPE_ORDER },
  { pattern: /vid na velosipedot/, order: BIKE_TYPE_ORDER },
  { pattern: /^gorivo\b|\bfuel\b/, order: FUEL_ORDER },
]

function semanticOptionOrder(context: FilterOptionOrderContext): OptionPatternOrder | null {
  if (context.categoryId === 23 && context.key === 'f133') return MOTO_TYPE_ORDER
  const byKey = SEMANTIC_ORDER_BY_KEY[context.key]
  if (byKey) return byKey
  const foldedControl = foldText(context.label)
  return SEMANTIC_ORDER_BY_LABEL.find((rule) => rule.pattern.test(foldedControl))?.order ?? null
}

const popularOptionCache = new Map<string, Map<string, number>>()

function popularOptionPositions(key: string): Map<string, number> | null {
  const labels = POPULAR_OPTION_ORDER[key]
  if (!labels) return null
  let cached = popularOptionCache.get(key)
  if (!cached) {
    cached = new Map(labels.map((label, index) => [foldText(label), index]))
    popularOptionCache.set(key, cached)
  }
  return cached
}

function isLowPriorityOptionLabel(folded: string): boolean {
  return LOW_PRIORITY_OPTION_PATTERN.test(folded)
}

/**
 * Orders select options deterministically:
 * - semantic closed sets in a fixed logical order;
 * - brand/manufacturer controls with an editorial popular tier then alphabetical;
 * - everything else keeps upstream order with "other"/"not important" demoted.
 */
export function sortFilterOptions<T extends { label: string }>(
  options: readonly T[],
  context: FilterOptionOrderContext,
): T[] {
  if (options.length < 2) return [...options]
  const foldedLabel = foldText(context.label)
  const semantic = semanticOptionOrder(context)
  const popular = popularOptionPositions(context.key)
  const isBrand = popular !== null || BRAND_CONTROL_LABEL_PATTERN.test(foldedLabel)

  const indexed = options.map((option, index) => {
    const folded = foldText(option.label)
    return { option, index, folded, lowPriority: isLowPriorityOptionLabel(folded) }
  })

  if (semantic) {
    const ranked = indexed.map((entry) => {
      const ruleIndex = semantic.findIndex((pattern) => pattern.test(entry.folded))
      const rank = ruleIndex >= 0 ? ruleIndex : entry.lowPriority ? 900 : 500
      return { ...entry, rank }
    })
    ranked.sort((a, b) => a.rank - b.rank || a.index - b.index)
    return ranked.map((entry) => entry.option)
  }

  if (isBrand) {
    const ranked = indexed.map((entry) => {
      const popularIndex = popular?.get(entry.folded)
      const rank = popularIndex ?? (entry.lowPriority ? 2000 : 1000)
      return { ...entry, rank }
    })
    ranked.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank
      if (a.folded !== b.folded) return a.folded < b.folded ? -1 : 1
      return a.index - b.index
    })
    return ranked.map((entry) => entry.option)
  }

  const ranked = indexed.map((entry) => ({ ...entry, rank: entry.lowPriority ? 1 : 0 }))
  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index)
  return ranked.map((entry) => entry.option)
}
