import { CURATED_CATEGORIES } from './catalog'
import type { Taxonomy } from './domain'
import { parseNumericAmount } from './money'
import type { SearchUrlState } from './search-params'

/**
 * Deterministic bilingual query understanding. No model calls: it extracts a
 * price constraint, a category alias and a city from free text and leaves the
 * remaining keywords for the upstream `q` parameter.
 */

export const MKD_PER_EUR = 61.5

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  ѓ: 'gj',
  е: 'e',
  ж: 'zh',
  з: 'z',
  ѕ: 'dz',
  и: 'i',
  ј: 'j',
  к: 'k',
  л: 'l',
  љ: 'lj',
  м: 'm',
  н: 'n',
  њ: 'nj',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  ќ: 'kj',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'ch',
  џ: 'dj',
  ш: 'sh',
}

export function transliterateToLatin(input: string): string {
  let output = ''
  for (const char of input.toLowerCase()) {
    output += CYRILLIC_TO_LATIN[char] ?? char
  }
  return output
}

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim()
}

function normalizeQuery(input: string): string {
  return normalizeWhitespace(input.toLowerCase().replace(/[’‘`]/g, "'").replace(/[–—]/g, '-'))
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function tokenRegex(alias: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(alias)}(?![\\p{L}\\p{N}])`, 'gu')
}

function regexMatches(regex: RegExp, input: string): boolean {
  regex.lastIndex = 0
  return regex.test(input)
}

function regexRemove(regex: RegExp, input: string): string {
  regex.lastIndex = 0
  return input.replace(regex, ' ')
}

const NUM = '(?:\\d{1,3}(?:[\\s.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)'
const CUR = '(?:€|(?:eur(?:o|s)?|evra|евра|евро|mkd|denari|денари|den|ден)(?![\\p{L}\\p{N}]))'
const L = '(?<![\\p{L}\\p{N}])'
const R = '(?![\\p{L}\\p{N}])'

const RANGE_RE = new RegExp(
  `${L}(?:(od|од|from|between|помеѓу|megju|меѓу)\\s+)?(${NUM})\\s*(?:-|do|до|to)\\s*(${NUM})(?:\\s*(${CUR}))?${R}`,
  'u',
)
const UPPER_RE = new RegExp(
  `${L}(pod|под|under|below|max|up to|do|до|najmnogu|најмногу)\\s*(${CUR}\\s*)?(${NUM})\\s*(${CUR})?`,
  'u',
)
const LOWER_RE = new RegExp(
  `${L}(nad|над|over|above|min|from|od|од|starting at)\\s*(${CUR}\\s*)?(${NUM})\\s*(${CUR})?`,
  'u',
)
const BARE_CURRENCY_FIRST_RE = new RegExp(`${L}(${CUR})\\s*(${NUM})${R}`, 'u')
const BARE_CURRENCY_LAST_RE = new RegExp(`${L}(${NUM})\\s*(${CUR})`, 'u')

function currencyIsMkd(currency: string | undefined): boolean {
  if (!currency) return false
  const normalized = currency.trim().toLowerCase()
  return ['mkd', 'den', 'denari', 'ден', 'денари'].includes(normalized)
}

function toEuro(amount: number, currency: string | undefined): number {
  if (currencyIsMkd(currency)) return Math.max(1, Math.round(amount / MKD_PER_EUR))
  return Math.max(1, Math.round(amount))
}

function looksLikeYear(amount: number): boolean {
  return amount >= 1900 && amount <= 2100
}

interface PriceExtraction {
  priceFrom: number | null
  priceTo: number | null
  rest: string
}

function extractPrice(input: string): PriceExtraction {
  // Range: "od 5000 do 10000 evra", "300-500 evra"
  const rangeMatch = RANGE_RE.exec(input)
  if (rangeMatch) {
    const [whole = '', cue, first = '', second = '', currency] = rangeMatch
    const lowAmount = parseNumericAmount(first)
    const highAmount = parseNumericAmount(second)
    const hasCue = Boolean(cue)
    const hasCurrency = Boolean(currency)
    const acceptsAsPrice = hasCurrency || hasCue
    const onlyYears =
      lowAmount !== null &&
      highAmount !== null &&
      looksLikeYear(lowAmount) &&
      looksLikeYear(highAmount)
    if (
      acceptsAsPrice &&
      (!onlyYears || hasCurrency) &&
      lowAmount !== null &&
      highAmount !== null
    ) {
      const low = toEuro(Math.min(lowAmount, highAmount), currency)
      const high = toEuro(Math.max(lowAmount, highAmount), currency)
      return {
        priceFrom: low > 0 ? low : null,
        priceTo: high > 0 ? high : null,
        rest: input.replace(whole, ' '),
      }
    }
  }

  // Upper bound: "pod 10000 evra", "under €10,000", "do 5000"
  const upperMatch = UPPER_RE.exec(input)
  if (upperMatch) {
    const [whole = '', cue = '', leadingCurrency, rawFirst = '', trailingCurrency] = upperMatch
    const numText = rawFirst || upperMatch[3] || ''
    const currency = leadingCurrency || trailingCurrency
    const amount = parseNumericAmount(numText)
    if (amount !== null && amount > 0) {
      const isDoCue = cue === 'do' || cue === 'до'
      if (!(isDoCue && !currency && looksLikeYear(amount))) {
        return {
          priceFrom: null,
          priceTo: toEuro(amount, currency),
          rest: input.replace(whole, ' '),
        }
      }
    }
  }

  // Lower bound: "nad 5000 evra", "from €5,000"
  const lowerMatch = LOWER_RE.exec(input)
  if (lowerMatch) {
    const [whole = '', cue = '', leadingCurrency, rawFirst = '', trailingCurrency] = lowerMatch
    const numText = rawFirst || lowerMatch[3] || ''
    const currency = leadingCurrency || trailingCurrency
    const amount = parseNumericAmount(numText)
    if (amount !== null && amount > 0) {
      const isOdCue = cue === 'od' || cue === 'од'
      if (!(isOdCue && !currency && looksLikeYear(amount))) {
        return {
          priceFrom: toEuro(amount, currency),
          priceTo: null,
          rest: input.replace(whole, ' '),
        }
      }
    }
  }

  // Bare currency amount: "10000 evra" / "€10,000" — treated as a budget ceiling.
  const currencyFirst = BARE_CURRENCY_FIRST_RE.exec(input)
  if (currencyFirst) {
    const [whole = '', currency, numText = ''] = currencyFirst
    const amount = parseNumericAmount(numText)
    if (amount !== null && amount > 0) {
      return { priceFrom: null, priceTo: toEuro(amount, currency), rest: input.replace(whole, ' ') }
    }
  }
  const currencyLast = BARE_CURRENCY_LAST_RE.exec(input)
  if (currencyLast) {
    const [whole = '', numText = '', currency] = currencyLast
    const amount = parseNumericAmount(numText)
    if (amount !== null && amount > 0) {
      return { priceFrom: null, priceTo: toEuro(amount, currency), rest: input.replace(whole, ' ') }
    }
  }

  return { priceFrom: null, priceTo: null, rest: input }
}

const EXTRA_CATEGORY_ALIASES: Record<number, string[]> = {
  1: ['motorni vozila', 'vozila', 'vozilo', 'vehicles', 'vehicle'],
  24: [
    'kola',
    'koli',
    'avto',
    'avtomobil',
    'avtomobili',
    'car',
    'cars',
    'automobile',
    'automobiles',
  ],
  157: [
    'nedviznini',
    'nedviznina',
    'real estate',
    'property',
    'properties',
    'stan',
    'stanovi',
    'apartman',
    'apartmani',
    'kukja',
    'kuki',
    'kuka',
    'apartment',
    'apartments',
    'house',
    'houses',
  ],
  558: [
    'telefoni',
    'telefon',
    'mobilni telefoni',
    'mobilni',
    'phones',
    'phone',
    'smartphone',
    'smartphones',
    'mobilen',
  ],
  580: ['kompjuteri', 'kompjuter', 'laptop', 'laptops', 'computers', 'computer', 'pc'],
  189: ['dom i gradina', 'dom', 'gradina', 'home', 'garden', 'home & garden'],
  396: ['moda', 'obleka', 'obuvki', 'fashion', 'clothes', 'clothing', 'shoes'],
  637: [
    'tv',
    'televizor',
    'televizori',
    'foto',
    'kamera',
    'kameras',
    'multimedia',
    'cameras',
    'camera',
  ],
  1063: ['sport', 'sports', 'sportska oprema', 'fitness', 'teretana'],
  1256: ['vrabotuvanje', 'rabota', 'posao', 'jobs', 'job', 'employment', 'career'],
  1255: ['uslugi', 'servisi', 'services', 'service'],
  1207: ['biznis', 'masini', 'alati', 'business', 'tools', 'machinery'],
  776: ['nakit', 'chasovnici', 'casovnici', 'watches', 'watch', 'jewelry', 'jewellery'],
  1235: ['hrana', 'gotvenje', 'food', 'cooking'],
  1260: ['ostanato', 'other', 'misc'],
}

interface AliasMatcher {
  alias: string
  regex: RegExp
}

interface CategoryMatcher extends AliasMatcher {
  categoryId: number
}

function buildCategoryMatchers(): CategoryMatcher[] {
  const byAlias = new Map<string, number>()
  for (const category of CURATED_CATEGORIES) {
    const seeds = [category.mk, category.en, ...(EXTRA_CATEGORY_ALIASES[category.id] ?? [])]
    for (const seed of seeds) {
      const mk = normalizeQuery(seed)
      const latin = transliterateToLatin(mk)
      byAlias.set(mk, category.id)
      byAlias.set(latin, category.id)
    }
  }
  for (const [id, aliases] of Object.entries(EXTRA_CATEGORY_ALIASES)) {
    const categoryId = Number(id)
    if (CURATED_CATEGORIES.some((category) => category.id === categoryId)) continue
    for (const alias of aliases) {
      const normalized = normalizeQuery(alias)
      byAlias.set(normalized, categoryId)
      byAlias.set(transliterateToLatin(normalized), categoryId)
    }
  }
  // Generic "auto" style words should map to cars (24) rather than the whole vehicle tree.
  byAlias.set('avto', 24).set('avtomobil', 24).set('avtomobili', 24).set('kola', 24).set('koli', 24)
  byAlias.set('car', 24).set('cars', 24)

  return [...byAlias.entries()]
    .filter(([alias]) => alias.length >= 2)
    .toSorted((a, b) => b[0].length - a[0].length)
    .map(([alias, categoryId]) => ({ alias, categoryId, regex: tokenRegex(alias) }))
}

const CATEGORY_MATCHERS = buildCategoryMatchers()

interface CityMatcher extends AliasMatcher {
  cityId: number
}

const cityMatcherCache = new WeakMap<Taxonomy, CityMatcher[]>()

function buildCityMatchers(taxonomy: Taxonomy): CityMatcher[] {
  const cached = cityMatcherCache.get(taxonomy)
  if (cached) return cached
  const byAlias = new Map<string, number>()
  for (const city of taxonomy.cities) {
    const name = normalizeQuery(city.name)
    if (!name) continue
    byAlias.set(name, city.id)
    byAlias.set(transliterateToLatin(name), city.id)
  }
  const matchers = [...byAlias.entries()]
    .filter(([alias]) => alias.length >= 3)
    .toSorted((a, b) => b[0].length - a[0].length)
    .map(([alias, cityId]) => ({ alias, cityId, regex: tokenRegex(alias) }))
  cityMatcherCache.set(taxonomy, matchers)
  return matchers
}

function isDescendantCity(taxonomy: Taxonomy, childId: number, ancestorId: number): boolean {
  if (childId === ancestorId) return true
  const byId = new Map(taxonomy.cities.map((city) => [city.id, city]))
  let current = byId.get(childId)
  let guard = 0
  while (current && current.parentId != null && guard < 10) {
    if (current.parentId === ancestorId) return true
    current = byId.get(current.parentId)
    guard += 1
  }
  return false
}

function pickDeepestCity(taxonomy: Taxonomy, cityIds: number[]): number | null {
  const unique = [...new Set(cityIds)]
  if (unique.length === 0) return null
  if (unique.length === 1) return unique[0] ?? null
  const deepest = unique.filter((candidate) =>
    unique.every((other) => other === candidate || isDescendantCity(taxonomy, candidate, other)),
  )
  return deepest.length === 1 ? (deepest[0] ?? null) : null
}

const STOPWORDS = new Set([
  'vo',
  'in',
  'so',
  'with',
  'za',
  'for',
  'na',
  'at',
  'od',
  'from',
  'do',
  'to',
  'pod',
  'under',
  'i',
  'and',
  'the',
  'a',
  'an',
  'во',
  'со',
  'за',
  'на',
  'од',
  'до',
  'под',
  'и',
])

function cleanupResidual(input: string): string {
  const tokens = normalizeWhitespace(
    input
      .replace(/[|,;]+/g, ' ')
      .replace(/\s+-\s+/g, ' ')
      .replace(/\s+/g, ' '),
  )
    .split(' ')
    .map((token) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((token) => token.length > 0 && !STOPWORDS.has(token))
  return normalizeWhitespace(tokens.join(' '))
}

export interface SmartQueryResult {
  q: string
  categoryId: number | null
  cityId: number | null
  priceFrom: number | null
  priceTo: number | null
}

export function parseSmartQuery(rawInput: string, taxonomy: Taxonomy): SmartQueryResult {
  const normalized = normalizeQuery(rawInput)
  if (!normalized) {
    return { q: '', categoryId: null, cityId: null, priceFrom: null, priceTo: null }
  }

  const price = extractPrice(normalized)
  let working = price.rest

  // Category: remove matched aliases for the first category found.
  let categoryId: number | null = null
  let categoryWorking = working
  for (const matcher of CATEGORY_MATCHERS) {
    if (!regexMatches(matcher.regex, categoryWorking)) continue
    if (categoryId === null) categoryId = matcher.categoryId
    if (categoryId === matcher.categoryId) {
      categoryWorking = regexRemove(matcher.regex, categoryWorking)
    }
  }
  working = categoryWorking

  // City: collect matches, then keep the deepest one only when unambiguous.
  const cityMatches: number[] = []
  let cityWorking = working
  for (const matcher of buildCityMatchers(taxonomy)) {
    if (!regexMatches(matcher.regex, cityWorking)) continue
    cityMatches.push(matcher.cityId)
    cityWorking = regexRemove(matcher.regex, cityWorking)
  }
  const chosenCity = pickDeepestCity(taxonomy, cityMatches)
  if (chosenCity !== null) working = cityWorking

  return {
    q: cleanupResidual(working),
    categoryId,
    cityId: chosenCity,
    priceFrom: price.priceFrom,
    priceTo: price.priceTo,
  }
}

export function mergeSmartQuery(state: SearchUrlState, parsed: SmartQueryResult): SearchUrlState {
  const next: SearchUrlState = { ...state }
  if (parsed.q) next.q = parsed.q
  else delete next.q
  if (next.cat === undefined && parsed.categoryId !== null) next.cat = parsed.categoryId
  if (next.city === undefined && parsed.cityId !== null) next.city = parsed.cityId
  if (next.priceFrom === undefined && parsed.priceFrom !== null) next.priceFrom = parsed.priceFrom
  if (next.priceTo === undefined && parsed.priceTo !== null) next.priceTo = parsed.priceTo
  if (next.priceFrom !== undefined && next.priceTo !== undefined && next.priceFrom > next.priceTo) {
    const swap = next.priceFrom
    next.priceFrom = next.priceTo
    next.priceTo = swap
  }
  return next
}

export function applySmartQuery(state: SearchUrlState, taxonomy: Taxonomy): SearchUrlState {
  return mergeSmartQuery(state, parseSmartQuery(state.q ?? '', taxonomy))
}

export function cleanSearchState(state: SearchUrlState): SearchUrlState {
  const next: SearchUrlState = { ...state }
  if (!next.q) delete next.q
  if (!next.cat) delete next.cat
  if (!next.city) delete next.city
  if (!next.priceFrom) delete next.priceFrom
  if (!next.priceTo) delete next.priceTo
  if (!next.page) delete next.page
  return next
}
