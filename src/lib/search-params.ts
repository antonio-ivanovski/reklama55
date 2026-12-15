import type { SearchParams, SearchSort } from './domain'
import { parseNumericAmount } from './money'

export interface SearchUrlState {
  q?: string
  cat?: number
  city?: number
  priceFrom?: number
  priceTo?: number
  sort?: SearchSort
  page?: number
}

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

export function parseSearchUrl(search: object): SearchUrlState {
  const qValue = Reflect.get(search, 'q')
  const q = typeof qValue === 'string' ? qValue.trim().slice(0, 80) : ''
  const cat = parsePositiveInt(Reflect.get(search, 'cat'))
  const city = parsePositiveInt(Reflect.get(search, 'city'))
  const priceFrom = parsePrice(Reflect.get(search, 'priceFrom'))
  const priceTo = parsePrice(Reflect.get(search, 'priceTo'))
  const sort = Reflect.get(search, 'sort') === 'price_asc' ? 'price_asc' : undefined
  const page = Math.min(parsePositiveInt(Reflect.get(search, 'page')) ?? 1, 500)

  const state: SearchUrlState = {}
  if (q) state.q = q
  if (cat) state.cat = cat
  if (city) state.city = city
  if (priceFrom && priceFrom > 0) state.priceFrom = priceFrom
  if (priceTo && priceTo > 0) state.priceTo = priceTo
  if (sort) state.sort = sort
  if (page > 1) state.page = page
  return state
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
    filters: {},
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
  if (state.page && state.page > 1) params.set('page', String(state.page))
  const query = params.toString()
  return query ? `?${query}` : ''
}

export function hasActiveFilters(state: SearchUrlState): boolean {
  return Boolean(state.cat || state.city || state.priceFrom || state.priceTo || state.q)
}

export function activeFilterCount(state: SearchUrlState): number {
  return [state.cat, state.city, state.priceFrom, state.priceTo].filter(Boolean).length
}
