import type { SearchParams, SearchSort, SearchView } from './domain'
import { parseNumericAmount } from './money'

export interface SearchUrlState {
  q?: string
  cat?: number
  city?: number
  priceFrom?: number
  priceTo?: number
  sort?: SearchSort
  view?: SearchView
  page?: number
  [filter: `f${string}`]: string | undefined
}

export const FILTER_KEY_PATTERN = /^f\d{1,6}(?:_from|_to)?$/
export const FILTER_VALUE_PATTERN = /^-?\d{1,9}(?:[.,]\d{1,3})?$/

function parsePositiveInt(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  if (!Number.isFinite(parsed)) return undefined
  const rounded = Math.trunc(parsed)
  return rounded >= 0 ? rounded : undefined
}

function parsePrice(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? (parseNumericAmount(value) ?? Number.NaN)
        : Number.NaN
  if (!Number.isFinite(parsed) || parsed < 0) return undefined
  return Math.min(parsed, 1_000_000_000)
}

function parseFilterValue(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const trimmed = String(value).trim()
  if (!FILTER_VALUE_PATTERN.test(trimmed)) return undefined
  return trimmed
}

export function parseSearchUrl(search: object): SearchUrlState {
  const qValue = Reflect.get(search, 'q')
  const q = typeof qValue === 'string' ? qValue.trim().slice(0, 80) : ''
  const cat = parsePositiveInt(Reflect.get(search, 'cat'))
  const city = parsePositiveInt(Reflect.get(search, 'city'))
  const priceFrom = parsePrice(Reflect.get(search, 'priceFrom'))
  const priceTo = parsePrice(Reflect.get(search, 'priceTo'))
  const sort = Reflect.get(search, 'sort') === 'price_asc' ? 'price_asc' : undefined
  const viewRaw = Reflect.get(search, 'view')
  const view: SearchView | undefined = viewRaw === 'grid' ? 'grid' : undefined
  const page = Math.min(parsePositiveInt(Reflect.get(search, 'page')) ?? 1, 500)

  const state: SearchUrlState = {}
  if (q) state.q = q
  if (cat) state.cat = cat
  if (city) state.city = city
  if (priceFrom && priceFrom > 0) state.priceFrom = priceFrom
  if (priceTo && priceTo > 0) state.priceTo = priceTo
  if (sort) state.sort = sort
  if (view) state.view = view
  if (page > 1) state.page = page

  for (const [key, value] of Object.entries(search)) {
    if (!FILTER_KEY_PATTERN.test(key)) continue
    const parsed = parseFilterValue(value)
    if (parsed !== undefined) state[key as `f${string}`] = parsed
  }
  return state
}

/** Drops empty values and invalid property filter keys/values from search state. */
export function cleanSearchState(state: SearchUrlState): SearchUrlState {
  const next: SearchUrlState = { ...state }
  if (!next.q) delete next.q
  if (!next.cat) delete next.cat
  if (!next.city) delete next.city
  if (!next.priceFrom) delete next.priceFrom
  if (!next.priceTo) delete next.priceTo
  if (!next.page) delete next.page
  if (next.view !== 'grid') delete next.view
  for (const key of Object.keys(next)) {
    if (!FILTER_KEY_PATTERN.test(key)) continue
    const filterKey = key as `f${string}`
    const value = next[filterKey]
    if (typeof value === 'string' && value && FILTER_VALUE_PATTERN.test(value)) {
      next[filterKey] = value
    } else {
      delete next[filterKey]
    }
  }
  return next
}

export function extractFilters(state: SearchUrlState): Record<string, string> {
  const filters: Record<string, string> = {}
  for (const key of Object.keys(state).toSorted()) {
    if (!FILTER_KEY_PATTERN.test(key)) continue
    const value = state[key as `f${string}`]
    if (typeof value === 'string' && value) filters[key] = value
  }
  return filters
}

export function withoutPropertyFilters(state: SearchUrlState): SearchUrlState {
  const next: SearchUrlState = { ...state }
  for (const key of Object.keys(next)) {
    if (FILTER_KEY_PATTERN.test(key)) delete next[key as `f${string}`]
  }
  return next
}

export function searchStateToParams(state: SearchUrlState): SearchParams {
  return {
    q: state.q ?? '',
    categoryId: state.cat && state.cat > 0 ? state.cat : null,
    cityId: state.city && state.city > 0 ? state.city : null,
    priceFrom: state.priceFrom ?? null,
    priceTo: state.priceTo ?? null,
    sort: state.sort ?? 'newest',
    page: state.page ?? 1,
    filters: extractFilters(state),
  }
}

export function buildSearchQueryString(state: SearchUrlState): string {
  const params = new URLSearchParams()
  if (state.q) params.set('q', state.q)
  if (state.cat) params.set('cat', String(state.cat))
  if (state.city) params.set('city', String(state.city))
  if (state.priceFrom) params.set('priceFrom', String(state.priceFrom))
  if (state.priceTo) params.set('priceTo', String(state.priceTo))
  if (state.sort === 'price_asc') params.set('sort', 'price_asc')
  if (state.view === 'grid') params.set('view', 'grid')
  for (const [key, value] of Object.entries(extractFilters(state))) {
    params.set(key, value)
  }
  if (state.page && state.page > 1) params.set('page', String(state.page))
  const query = params.toString()
  return query ? `?${query}` : ''
}

export function hasActiveFilters(state: SearchUrlState): boolean {
  return Boolean(
    state.cat ||
    state.city ||
    state.priceFrom ||
    state.priceTo ||
    state.q ||
    Object.keys(extractFilters(state)).length > 0,
  )
}

/** Counts applied filter controls; range pairs and base price bounds count once. */
export function activeFilterCount(state: SearchUrlState): number {
  const baseCount = [
    Boolean(state.cat),
    Boolean(state.city),
    Boolean(state.priceFrom || state.priceTo),
  ].filter(Boolean).length
  const propertyIds = new Set<string>()
  for (const key of Object.keys(state)) {
    const match = key.match(/^f(\d{1,6})/)
    if (match?.[1] && state[key as `f${string}`]) propertyIds.add(match[1])
  }
  return baseCount + propertyIds.size
}
