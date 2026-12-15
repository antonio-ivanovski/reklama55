import type { ToolContext } from '#/lib/agent/define-tool'
import { curatedCategoryTitle, getCuratedCategory, getCuratedCategoryBySlug } from '#/lib/catalog'
import { buildCategoryIndex, categoryOptionLabel, searchCategoryIndex } from '#/lib/categories'
import type {
  AdDetail,
  AdSummary,
  Category,
  City,
  Locale,
  RowEnrichment,
  SearchResult,
  Taxonomy,
} from '#/lib/domain'
import type { FilterOption, FilterSchema, SelectFilterControl } from '#/lib/filters'
import type { SearchUrlState } from '#/lib/search-params'
import { foldText } from '#/lib/search-text'
import { parseSmartQuery } from '#/lib/smart-search'

export const SEARCH_ITEMS_PAGE_SIZE = 8
export const FILTER_OPTION_PAGE_SIZE = 8
export const SAVED_PAGE_SIZE = 8
export const MAX_COMPARE_IDS = 4

export interface SearchPageData {
  result: SearchResult
  taxonomy: Taxonomy
  state: SearchUrlState
  filterSchema: FilterSchema
  enrichments?: Record<string, RowEnrichment>
}

export type AdLookupResult = { ad: AdDetail | null }

export type AdLookup = (id: number, context: ToolContext) => Promise<AdLookupResult>

export interface SearchNavigationOptions {
  to: '/$locale/search'
  params: { locale: Locale }
  search: SearchUrlState
}

export type SearchNavigate = (options: SearchNavigationOptions) => Promise<unknown> | void

export interface AdNavigationOptions {
  to: '/$locale/ad/$adId'
  params: { locale: Locale; adId: string }
}

export type AdNavigate = (options: AdNavigationOptions) => Promise<unknown> | void

export interface CompareNavigationOptions {
  to: '/$locale/compare'
  params: { locale: Locale }
  search: { ids: string }
}

export type CompareNavigate = (options: CompareNavigationOptions) => Promise<unknown> | void

/** Resolves a category name, id, alias, or curated slug against the taxonomy. */
export function resolveCategory(raw: string, taxonomy: Taxonomy): Category | null {
  const text = raw.trim()
  if (!text) return null
  const byId = new Map(taxonomy.categories.map((category) => [category.id, category]))
  if (/^[1-9]\d{0,9}$/.test(text)) {
    return byId.get(Number(text)) ?? null
  }

  const curated = getCuratedCategoryBySlug(text.toLowerCase())
  if (curated) {
    const matched = byId.get(curated.id)
    if (matched) return matched
  }

  const folded = foldText(text)
  const exact = taxonomy.categories.find(
    (category) =>
      foldText(category.title) === folded ||
      foldText(categoryOptionLabel('mk', category)) === folded ||
      foldText(categoryOptionLabel('en', category)) === folded,
  )
  if (exact) return exact

  const smart = parseSmartQuery(text, taxonomy)
  if (smart.categoryId !== null) {
    const matched = byId.get(smart.categoryId)
    if (matched) return matched
  }

  for (const locale of ['en', 'mk'] as const) {
    const index = buildCategoryIndex(taxonomy.categories, locale)
    const hits = searchCategoryIndex(index, text, 5)
    const exactHit = hits.find((hit) => foldText(hit.title) === folded)
    if (exactHit) {
      const matched = byId.get(exactHit.id)
      if (matched) return matched
    }
    const first = hits[0]
    if (first) {
      const matched = byId.get(first.id)
      if (matched) return matched
    }
  }
  return null
}

/** Resolves a city name, bilingual spelling, alias, or id against the taxonomy. */
export function resolveCity(raw: string, taxonomy: Taxonomy): City | null {
  const text = raw.trim()
  if (!text) return null
  const byId = new Map(taxonomy.cities.map((city) => [city.id, city]))
  if (/^[1-9]\d{0,9}$/.test(text)) {
    return byId.get(Number(text)) ?? null
  }
  const folded = foldText(text)
  const exact = taxonomy.cities.find((city) => foldText(city.name) === folded)
  if (exact) return exact
  const smart = parseSmartQuery(text, taxonomy)
  if (smart.cityId !== null) {
    const matched = byId.get(smart.cityId)
    if (matched) return matched
  }
  return null
}

export function categoryLabel(locale: Locale, category: { id: number; title: string }): string {
  return categoryOptionLabel(locale, category)
}

export function adCategoryLabel(ad: AdSummary | AdDetail, locale: Locale): string {
  const curated = getCuratedCategory(ad.categoryId)
  if (curated) return curatedCategoryTitle(curated, locale)
  return ad.categoryName ?? ''
}

export function findCategory(taxonomy: Taxonomy, id: number): Category | undefined {
  return taxonomy.categories.find((category) => category.id === id)
}

export function findCity(taxonomy: Taxonomy, id: number): City | undefined {
  return taxonomy.cities.find((city) => city.id === id)
}

export function resolveSelectOption(
  control: SelectFilterControl,
  raw: string,
  options: { parentValue?: string } = {},
): FilterOption | null {
  const text = raw.trim()
  if (!text) return null
  const byValue = control.options.find((option) => option.value === text)
  if (byValue) return byValue
  const folded = foldText(text)
  const byLabel = control.options.filter(
    (option) =>
      foldText(option.label) === folded ||
      (option.labelEn !== undefined && foldText(option.labelEn) === folded),
  )
  if (options.parentValue !== undefined) {
    const match = byLabel.find(
      (option) => !option.parentValue || option.parentValue === options.parentValue,
    )
    if (match) return match
  }
  return byLabel.at(0) ?? null
}

export function sampleOptionLabels(
  control: SelectFilterControl,
  locale: Locale,
  limit = 4,
): string {
  const labelFor = (option: FilterOption): string =>
    locale === 'en' && option.labelEn ? option.labelEn : option.label
  return control.options
    .slice(0, limit)
    .map((option) => `${labelFor(option)} (${option.value})`)
    .join(', ')
}

export function isValidId(id: number): boolean {
  return Number.isInteger(id) && id > 0
}

export function isSchemaRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function clampPriceValue(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(Math.max(1, Math.round(value)), 1_000_000_000)
}
