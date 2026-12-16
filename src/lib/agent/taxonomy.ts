import { getCuratedCategory } from '#/lib/catalog'
import { categoryOptionLabel, categorySearchAliases } from '#/lib/categories'
import type { Category, City, Taxonomy } from '#/lib/domain'
import { foldText } from '#/lib/search-text'

export const DEFAULT_TAXONOMY_CANDIDATE_LIMIT = 8
export const MAX_TAXONOMY_CANDIDATE_LIMIT = 20

const MAX_TAXONOMY_ID = 1_000_000_000

export type TaxonomyIdInput = string | number
export type TaxonomyMatchKind = 'id' | 'slug' | 'exact' | 'alias' | 'prefix' | 'contains'
export type TaxonomyResolvedMatch = Exclude<TaxonomyMatchKind, 'prefix' | 'contains'>
export type TaxonomyCandidate<T> = { value: T; score: number; match: TaxonomyMatchKind }
export type TaxonomyCandidateOptions = { limit?: number }
export type TaxonomyResolution<T> =
  | { status: 'resolved'; value: T; match: TaxonomyResolvedMatch }
  | { status: 'ambiguous'; candidates: T[] }
  | { status: 'not_found' }
export type CategoryResolution = TaxonomyResolution<Category>
export type CityResolution = TaxonomyResolution<City>
export type CategoryCandidate = TaxonomyCandidate<Category>
export type CityCandidate = TaxonomyCandidate<City>

type ParsedInput =
  | { kind: 'id'; id: number }
  | { kind: 'text'; text: string; folded: string }
  | { kind: 'invalid' }

type Scored<T> = TaxonomyCandidate<T> & { order: number }

function parseInput(raw: TaxonomyIdInput): ParsedInput {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw > 0 && raw <= MAX_TAXONOMY_ID
      ? { kind: 'id', id: raw }
      : { kind: 'invalid' }
  }
  const text = raw.trim()
  if (!text) return { kind: 'invalid' }
  if (/^[+-]?\d+(?:\.\d+)?$/.test(text)) {
    const id = /^[1-9]\d{0,9}$/.test(text) ? Number(text) : 0
    return id > 0 && id <= MAX_TAXONOMY_ID ? { kind: 'id', id } : { kind: 'invalid' }
  }
  const folded = foldText(text)
  return folded ? { kind: 'text', text, folded } : { kind: 'invalid' }
}

function candidateLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_TAXONOMY_CANDIDATE_LIMIT
  return Math.min(Math.max(Math.floor(limit), 0), MAX_TAXONOMY_CANDIDATE_LIMIT)
}

function scoreName(
  name: string,
  folded: string,
): { score: number; match: TaxonomyMatchKind } | null {
  if (!name) return null
  if (name === folded) return { score: 900, match: 'exact' }
  if (name.startsWith(folded)) return { score: 700, match: 'prefix' }
  if (name.split(' ').some((word) => word.startsWith(folded)))
    return { score: 650, match: 'prefix' }
  if (name.includes(folded)) return { score: 500, match: 'contains' }
  return null
}

function bestMatch(
  options: Array<{ score: number; match: TaxonomyMatchKind } | null>,
): { score: number; match: TaxonomyMatchKind } | null {
  let best: { score: number; match: TaxonomyMatchKind } | null = null
  for (const option of options) {
    if (option && (!best || option.score > best.score)) best = option
  }
  return best
}

function hasPhrase(text: string, phrase: string): boolean {
  return Boolean(text && phrase) && ` ${text} `.includes(` ${phrase} `)
}

function categoryMatches(raw: TaxonomyIdInput, taxonomy: Taxonomy): Scored<Category>[] {
  const input = parseInput(raw)
  if (input.kind === 'invalid') return []
  if (input.kind === 'id') {
    const found = taxonomy.categories.find((category) => category.id === input.id)
    return found ? [{ value: found, score: 1000, match: 'id', order: 0 }] : []
  }
  const slugQuery = input.text.toLowerCase()
  const matches: Scored<Category>[] = []
  taxonomy.categories.forEach((category, order) => {
    const slug = getCuratedCategory(category.id)?.slug ?? ''
    const aliases = foldText(categorySearchAliases(category.title))
    const match = bestMatch([
      slug === slugQuery ? { score: 950, match: 'slug' } : null,
      slug.startsWith(slugQuery) ? { score: 700, match: 'prefix' } : null,
      slug.includes(slugQuery) ? { score: 450, match: 'contains' } : null,
      scoreName(foldText(category.title), input.folded),
      scoreName(foldText(categoryOptionLabel('mk', category)), input.folded),
      scoreName(foldText(categoryOptionLabel('en', category)), input.folded),
      hasPhrase(aliases, input.folded) ? { score: 850, match: 'alias' } : null,
      aliases.split(' ').some((word) => word.startsWith(input.folded))
        ? { score: 600, match: 'prefix' }
        : null,
      aliases.includes(input.folded) ? { score: 450, match: 'contains' } : null,
    ])
    if (match) matches.push({ value: category, order, ...match })
  })
  return matches
}

function cityMatches(raw: TaxonomyIdInput, taxonomy: Taxonomy): Scored<City>[] {
  const input = parseInput(raw)
  if (input.kind === 'invalid') return []
  if (input.kind === 'id') {
    const found = taxonomy.cities.find((city) => city.id === input.id)
    return found ? [{ value: found, score: 1000, match: 'id', order: 0 }] : []
  }
  const matches: Scored<City>[] = []
  taxonomy.cities.forEach((city, order) => {
    const match = scoreName(foldText(city.name), input.folded)
    if (!match) return
    const score = match.score + (city.parentId === null ? 20 : 0)
    matches.push({ value: city, order, score, match: match.match })
  })
  return matches
}

function isResolvableMatch(match: TaxonomyMatchKind): match is TaxonomyResolvedMatch {
  return match === 'id' || match === 'slug' || match === 'exact' || match === 'alias'
}

function resolveMatches<T>(matches: Scored<T>[]): TaxonomyResolution<T> {
  const eligible = matches.filter((match): match is Scored<T> & { match: TaxonomyResolvedMatch } =>
    isResolvableMatch(match.match),
  )
  if (eligible.length === 0) return { status: 'not_found' }
  const topScore = Math.max(...eligible.map((match) => match.score))
  const top = eligible.filter((match) => match.score === topScore)
  const [only] = top
  if (top.length === 1 && only) return { status: 'resolved', value: only.value, match: only.match }
  return {
    status: 'ambiguous',
    candidates: top.slice(0, MAX_TAXONOMY_CANDIDATE_LIMIT).map((match) => match.value),
  }
}

function toCandidates<T>(matches: Scored<T>[], limit: number): TaxonomyCandidate<T>[] {
  return matches
    .toSorted((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map(({ value, score, match }) => ({ value, score, match }))
}

function resolvedValue<T>(result: TaxonomyResolution<T>): T | null {
  return result.status === 'resolved' ? result.value : null
}

export const resolveCategoryResult = (
  raw: TaxonomyIdInput,
  taxonomy: Taxonomy,
): CategoryResolution => resolveMatches(categoryMatches(raw, taxonomy))

export const resolveCategory = (raw: TaxonomyIdInput, taxonomy: Taxonomy): Category | null =>
  resolvedValue(resolveCategoryResult(raw, taxonomy))

export const resolveCityResult = (raw: TaxonomyIdInput, taxonomy: Taxonomy): CityResolution =>
  resolveMatches(cityMatches(raw, taxonomy))

export const resolveCity = (raw: TaxonomyIdInput, taxonomy: Taxonomy): City | null =>
  resolvedValue(resolveCityResult(raw, taxonomy))

export function findCategoryCandidates(
  raw: TaxonomyIdInput,
  taxonomy: Taxonomy,
  options: TaxonomyCandidateOptions = {},
): CategoryCandidate[] {
  const limit = candidateLimit(options.limit)
  return limit === 0 ? [] : toCandidates(categoryMatches(raw, taxonomy), limit)
}

export function findCityCandidates(
  raw: TaxonomyIdInput,
  taxonomy: Taxonomy,
  options: TaxonomyCandidateOptions = {},
): CityCandidate[] {
  const limit = candidateLimit(options.limit)
  if (limit === 0) return []
  const groups = new Map<string, Scored<City>[]>()
  for (const match of cityMatches(raw, taxonomy)) {
    const key = foldText(match.value.name)
    const group = groups.get(key) ?? []
    group.push(match)
    groups.set(key, group)
  }
  const preferred = [...groups.values()].flatMap((group) => {
    const roots = group.filter((match) => match.value.parentId === null)
    return roots.length > 0 ? roots : group
  })
  return toCandidates(preferred, limit)
}
