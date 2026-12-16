import type { AdDetail, AdSummary } from './domain'
import { sanitizeFiltersWithSchema, type FilterSchema } from './filters'
import { parseAreaSqm } from './listing-facts'
import { mapAdSpecFilters, type AdSpecFilterRole, type MappedAdSpecFilter } from './price-cohorts'
import { parseMileageKm, parseVehicleYearFromSpecs } from './price-model'
import type { SearchUrlState } from './search-params'
import { comparablePriceEur } from './search-stream'

export type SimilarMode = 'auto' | 'alternatives' | 'price'

export const SIMILAR_MODES: readonly SimilarMode[] = ['auto', 'alternatives', 'price']
export const SIMILAR_DEFAULT_LIMIT = 6
/** Upper bound on progressive source queries per similar-ads request. */
export const SIMILAR_MAX_SEARCHES = 4
/** Price bands tried in order by the price mode and alternatives mode. */
export const SIMILAR_PRICE_BAND_FRACTIONS = [0.2, 0.35, 0.5] as const

export interface SimilarChoice {
  key: string
  label: string
  value: string
  propertyId?: number
  parentKey?: string
}

export interface SimilarSearchTier {
  filters: Record<string, string>
  priceFrom: number | null
  priceTo: number | null
  selected: string[]
  search: SearchUrlState
  tierIndex: number
}

export interface SimilarQueryPlan {
  supported: boolean
  choices: SimilarChoice[]
  tiers: SimilarSearchTier[]
}

export interface SimilarSelectionValidation {
  provided: boolean
  valid: boolean
  keys: string[]
  entries: MappedAdSpecFilter[]
}

export interface SimilarQueryInput {
  ad: Pick<AdDetail, 'id' | 'title' | 'specs' | 'price' | 'cityId' | 'categoryId'>
  schema: FilterSchema
  mode?: SimilarMode
  selected?: readonly string[]
  mapped?: readonly MappedAdSpecFilter[]
}

export type SimilarSourceAd = Pick<AdDetail, 'id' | 'title' | 'specs' | 'price' | 'cityId'>

const IDENTITY_ROLES: ReadonlySet<AdSpecFilterRole> = new Set(['brand', 'model'])

const EXTRA_ROLE_PRIORITY: Record<AdSpecFilterRole, number> = {
  year: 0,
  area: 1,
  rooms: 2,
  mileage: 3,
  fuel: 4,
  transmission: 5,
  storage: 6,
  condition: 7,
  other: 8,
  brand: 9,
  model: 10,
}

function compareExtra(left: MappedAdSpecFilter, right: MappedAdSpecFilter): number {
  return (
    EXTRA_ROLE_PRIORITY[left.role] - EXTRA_ROLE_PRIORITY[right.role] ||
    left.order - right.order ||
    left.key.localeCompare(right.key)
  )
}

function foldSimilarText(value: string): string {
  return value
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLocaleLowerCase('mk-MK')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function containsFoldedTerm(haystack: string, needle: string): boolean {
  if (!needle) return false
  return ` ${haystack} `.includes(` ${needle} `)
}

/** Converts schema-mapped ad specs into stable selectable similarity choices. */
export function toSimilarChoices(mapped: readonly MappedAdSpecFilter[]): SimilarChoice[] {
  return mapped.map((entry) => ({
    key: entry.key,
    label: entry.label,
    value: entry.value,
    ...(entry.propertyId !== undefined ? { propertyId: entry.propertyId } : {}),
    ...(entry.parentKey ? { parentKey: entry.parentKey } : {}),
  }))
}

/**
 * Validates an explicit selection against the ad's mapped choices. Selection is
 * exact and strict: unknown keys or dependent choices without their parent are
 * rejected instead of being silently loosened. An explicit empty selection is a
 * valid exact selection with no spec constraints; an absent selection triggers
 * automatic matching.
 */
export function validateSimilarSelection(
  mapped: readonly MappedAdSpecFilter[],
  selected: readonly string[] | undefined,
): SimilarSelectionValidation {
  if (selected === undefined) {
    return { provided: false, valid: true, keys: [], entries: [] }
  }
  if (selected.length === 0) {
    return { provided: true, valid: true, keys: [], entries: [] }
  }
  const byKey = new Map(mapped.map((entry) => [entry.key, entry]))
  const requested = new Set<string>()
  for (const key of selected) {
    if (typeof key !== 'string' || !byKey.has(key)) {
      return { provided: true, valid: false, keys: [], entries: [] }
    }
    requested.add(key)
  }
  const chosen = mapped.filter((entry) => requested.has(entry.key))
  for (const entry of chosen) {
    if (entry.parentKey && !requested.has(entry.parentKey)) {
      return { provided: true, valid: false, keys: [], entries: [] }
    }
  }
  return {
    provided: true,
    valid: true,
    keys: chosen.map((entry) => entry.key),
    entries: chosen,
  }
}

export function similarPriceBand(
  priceEur: number,
  fraction: number,
): { from: number; to: number } | null {
  if (!Number.isFinite(priceEur) || priceEur <= 0) return null
  if (!Number.isFinite(fraction) || fraction < 0) return null
  const from = Math.max(1, Math.floor(priceEur * (1 - fraction)))
  const to = Math.min(1_000_000_000, Math.max(from, Math.ceil(priceEur * (1 + fraction))))
  return { from, to }
}

function filtersSignature(filters: Record<string, string>): string {
  return Object.entries(filters)
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join('&')
}

function buildTier(
  categoryId: number,
  schema: FilterSchema,
  allMapped: readonly MappedAdSpecFilter[],
  entries: readonly MappedAdSpecFilter[],
  options: {
    priceFrom?: number | null
    priceTo?: number | null
    tierIndex: number
  },
): SimilarSearchTier | null {
  const priceFrom = options.priceFrom ?? null
  const priceTo = options.priceTo ?? null
  if (entries.length === 0 && priceFrom === null && priceTo === null) return null

  const rawFilters: Record<string, string> = {}
  for (const entry of entries) Object.assign(rawFilters, entry.filters)
  const clean = sanitizeFiltersWithSchema(rawFilters, schema)
  for (const [key, value] of Object.entries(rawFilters)) {
    if (clean[key] !== value) return null
  }

  const entryKeys = new Set(entries.map((entry) => entry.key))
  const selected = allMapped.filter((entry) => entryKeys.has(entry.key)).map((entry) => entry.key)

  const search: SearchUrlState = { cat: categoryId }
  if (priceFrom !== null) search.priceFrom = priceFrom
  if (priceTo !== null) search.priceTo = priceTo
  Object.assign(search, clean)

  return {
    filters: clean,
    priceFrom,
    priceTo,
    selected,
    search,
    tierIndex: options.tierIndex,
  }
}

function dedupeTiers(tiers: readonly SimilarSearchTier[]): SimilarSearchTier[] {
  const seen = new Set<string>()
  const result: SimilarSearchTier[] = []
  for (const tier of tiers) {
    const signature = `${filtersSignature(tier.filters)}|${tier.priceFrom ?? ''}|${tier.priceTo ?? ''}`
    if (seen.has(signature)) continue
    seen.add(signature)
    result.push({ ...tier, tierIndex: result.length })
  }
  return result.slice(0, SIMILAR_MAX_SEARCHES)
}

/**
 * Builds bounded, deterministic search tiers for similar ads:
 * - auto: same-model progressive matching (identity always kept, optional
 *   specs relaxed by priority down to model/brand identity; never category-only)
 * - alternatives: category + similar price band + non-identity specs
 * - price: category + progressive price bands around a fixed comparable price
 * An explicit validated selection is used exactly as one query with no
 * progressive loosening; an empty selection never issues a category-only query.
 */
export function planSimilarQuery(input: SimilarQueryInput): SimilarQueryPlan {
  const mode = input.mode ?? 'auto'
  const mapped = input.mapped ?? mapAdSpecFilters(input.ad, input.schema)
  const choices = toSimilarChoices(mapped)
  const unsupported = (): SimilarQueryPlan => ({ supported: false, choices, tiers: [] })

  if (!SIMILAR_MODES.includes(mode)) return unsupported()
  const categoryId = input.ad.categoryId
  if (categoryId == null || !Number.isInteger(categoryId) || categoryId <= 0) return unsupported()

  const selection = validateSimilarSelection(mapped, input.selected)
  if (!selection.valid) return unsupported()
  const schema = input.schema

  if (mode === 'auto') {
    if (selection.provided) {
      const tier = buildTier(categoryId, schema, mapped, selection.entries, { tierIndex: 0 })
      return tier ? { supported: true, choices, tiers: [tier] } : unsupported()
    }
    const identity = mapped.filter((entry) => IDENTITY_ROLES.has(entry.role))
    const extras = mapped.filter((entry) => !IDENTITY_ROLES.has(entry.role)).toSorted(compareExtra)
    const candidateSets: MappedAdSpecFilter[][] = []
    if (identity.length > 0) {
      candidateSets.push([...identity, ...extras])
      if (extras.length > 2) candidateSets.push([...identity, ...extras.slice(0, 2)])
      if (extras.length > 1) candidateSets.push([...identity, ...extras.slice(0, 1)])
      candidateSets.push(identity)
    } else {
      if (extras.length === 0) return unsupported()
      candidateSets.push(extras)
      if (extras.length > 2) {
        const mid = extras.slice(0, Math.max(1, Math.ceil(extras.length / 2)))
        if (mid.length < extras.length) candidateSets.push(mid)
      }
      if (extras.length > 1) candidateSets.push(extras.slice(0, 1))
    }
    const tiers: SimilarSearchTier[] = []
    for (const entries of candidateSets) {
      if (entries.length === 0) continue
      const tier = buildTier(categoryId, schema, mapped, entries, { tierIndex: 0 })
      if (tier) tiers.push(tier)
    }
    const deduped = dedupeTiers(tiers)
    return deduped.length > 0 ? { supported: true, choices, tiers: deduped } : unsupported()
  }

  if (mode === 'alternatives') {
    const extras = mapped.filter((entry) => !IDENTITY_ROLES.has(entry.role)).toSorted(compareExtra)
    const priceEur = comparablePriceEur(input.ad.price)
    if (selection.provided) {
      const band =
        priceEur !== null ? similarPriceBand(priceEur, SIMILAR_PRICE_BAND_FRACTIONS[0]) : null
      const tier = buildTier(categoryId, schema, mapped, selection.entries, {
        priceFrom: band?.from ?? null,
        priceTo: band?.to ?? null,
        tierIndex: 0,
      })
      return tier ? { supported: true, choices, tiers: [tier] } : unsupported()
    }
    const tiers: SimilarSearchTier[] = []
    const addTier = (
      entries: readonly MappedAdSpecFilter[],
      priceFrom: number | null,
      priceTo: number | null,
    ) => {
      const tier = buildTier(categoryId, schema, mapped, entries, {
        priceFrom,
        priceTo,
        tierIndex: 0,
      })
      if (tier) tiers.push(tier)
    }
    if (priceEur !== null) {
      const tight = similarPriceBand(priceEur, SIMILAR_PRICE_BAND_FRACTIONS[0])
      const wide = similarPriceBand(priceEur, SIMILAR_PRICE_BAND_FRACTIONS[1])
      if (tight) {
        if (extras.length > 0) {
          addTier(extras, tight.from, tight.to)
          if (extras.length > 1) {
            const trimmed = extras.slice(0, Math.max(1, Math.ceil(extras.length / 2)))
            if (trimmed.length < extras.length) addTier(trimmed, tight.from, tight.to)
          }
        }
        addTier([], tight.from, tight.to)
      }
      if (wide) addTier([], wide.from, wide.to)
    } else {
      if (extras.length === 0) return unsupported()
      addTier(extras, null, null)
      if (extras.length > 1) {
        const trimmed = extras.slice(0, Math.max(1, Math.ceil(extras.length / 2)))
        if (trimmed.length < extras.length) addTier(trimmed, null, null)
        addTier(extras.slice(0, 1), null, null)
      }
    }
    const deduped = dedupeTiers(tiers)
    return deduped.length > 0 ? { supported: true, choices, tiers: deduped } : unsupported()
  }

  const priceEur = comparablePriceEur(input.ad.price)
  if (priceEur === null) return unsupported()
  if (selection.provided) {
    const band = similarPriceBand(priceEur, SIMILAR_PRICE_BAND_FRACTIONS[0])
    if (!band) return unsupported()
    const tier = buildTier(categoryId, schema, mapped, selection.entries, {
      priceFrom: band.from,
      priceTo: band.to,
      tierIndex: 0,
    })
    return tier ? { supported: true, choices, tiers: [tier] } : unsupported()
  }
  const tiers: SimilarSearchTier[] = []
  for (const fraction of SIMILAR_PRICE_BAND_FRACTIONS) {
    const band = similarPriceBand(priceEur, fraction)
    if (!band) continue
    const tier = buildTier(categoryId, schema, mapped, [], {
      priceFrom: band.from,
      priceTo: band.to,
      tierIndex: 0,
    })
    if (tier) tiers.push(tier)
  }
  const deduped = dedupeTiers(tiers)
  return deduped.length > 0 ? { supported: true, choices, tiers: deduped } : unsupported()
}

/**
 * Deterministic relevance score for sorting candidates available as summaries
 * (no per-candidate detail requests): mapped spec text mentions, numeric
 * year/mileage/area closeness, city and comparable price proximity.
 */
export function scoreSimilarCandidate(
  source: SimilarSourceAd,
  candidate: Pick<AdSummary, 'title' | 'specs' | 'price' | 'cityId'>,
  mapped: readonly MappedAdSpecFilter[],
): number {
  let score = 0
  const candidateText = foldSimilarText(`${candidate.title} ${candidate.specs.join(' ')}`)
  for (const entry of mapped) {
    if (entry.range) continue
    const value = foldSimilarText(entry.value)
    if (!containsFoldedTerm(candidateText, value)) continue
    if (entry.role === 'model') score += 6
    else if (entry.role === 'brand') score += 3
    else score += 2
  }

  const sourceYear = parseVehicleYearFromSpecs([], source.specs)
  const candidateYear = parseVehicleYearFromSpecs(candidate.specs)
  if (sourceYear !== null && candidateYear !== null) {
    const diff = Math.abs(sourceYear - candidateYear)
    if (diff === 0) score += 2
    else if (diff <= 2) score += 1.5
    else if (diff <= 5) score += 0.5
  }

  const sourceMileage = parseMileageKm([], source.specs)
  const candidateMileage = parseMileageKm(candidate.specs)
  if (sourceMileage !== null && candidateMileage !== null) {
    if (sourceMileage === 0) {
      if (candidateMileage === 0) score += 1.5
    } else {
      const ratio = Math.abs(candidateMileage - sourceMileage) / sourceMileage
      if (ratio <= 0.15) score += 1.5
      else if (ratio <= 0.35) score += 0.75
    }
  }

  const sourceArea = parseAreaSqm([], source.specs)
  const candidateArea = parseAreaSqm(candidate.specs)
  if (sourceArea !== null && candidateArea !== null && sourceArea > 0) {
    const ratio = Math.abs(candidateArea - sourceArea) / sourceArea
    if (ratio <= 0.2) score += 1.5
    else if (ratio <= 0.5) score += 0.75
  }

  if (source.cityId != null && candidate.cityId === source.cityId) score += 0.5

  const sourcePrice = comparablePriceEur(source.price)
  const candidatePrice = comparablePriceEur(candidate.price)
  if (sourcePrice !== null && candidatePrice !== null) {
    const logDelta = Math.abs(Math.log(candidatePrice / sourcePrice))
    score += Math.max(0, 2 * (1 - logDelta / Math.log(2)))
  }
  return score
}

/**
 * Dedupes candidates by id (preferring a promoted copy when repeated), excludes
 * the source ad, and returns a deterministic relevance-ordered cap. Source
 * order is the final tiebreak so equal matches preserve upstream order.
 */
export function dedupeAndRankSimilarCandidates(
  source: SimilarSourceAd,
  candidates: readonly AdSummary[],
  mapped: readonly MappedAdSpecFilter[],
  limit: number,
): AdSummary[] {
  const byId = new Map<number, { item: AdSummary; order: number; score: number }>()
  let order = 0
  for (const item of candidates) {
    if (item.id === source.id) continue
    const existing = byId.get(item.id)
    if (existing) {
      if (item.badges.promoted && !existing.item.badges.promoted) existing.item = item
      continue
    }
    byId.set(item.id, {
      item,
      order: order++,
      score: scoreSimilarCandidate(source, item, mapped),
    })
  }
  const ranked = [...byId.values()].toSorted(
    (left, right) => right.score - left.score || left.order - right.order,
  )
  const cap = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : ranked.length
  return ranked.slice(0, cap).map((entry) => entry.item)
}
