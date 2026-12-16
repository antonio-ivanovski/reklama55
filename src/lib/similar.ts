import type { AdDetail, AdSummary } from './domain'
import { normalizeRangeFilterValue, sanitizeFiltersWithSchema, type FilterSchema } from './filters'
import { parseAreaSqm } from './listing-facts'
import {
  classifyAdPriceFamily,
  mapAdSpecFilters,
  type AdSpecFilterRole,
  type MappedAdSpecFilter,
} from './price-cohorts'
import {
  MAX_VEHICLE_YEAR,
  MIN_VEHICLE_YEAR,
  parseMileageKm,
  parseVehicleYearFromSpecs,
} from './price-model'
import type { PriceFamily } from './price-plausibility'
import type { SearchUrlState } from './search-params'
import { comparablePriceEur } from './search-stream'

export type SimilarMode = 'auto' | 'alternatives' | 'price'

export const SIMILAR_MODES: readonly SimilarMode[] = ['auto', 'alternatives', 'price']
export const SIMILAR_DEFAULT_LIMIT = 6
/** Hybrid ad-page results served for local 8-at-a-time reveal. */
export const SIMILAR_HYBRID_LIMIT = 24
/** Exact manual selection returns one query and one page of results. */
export const SIMILAR_EXACT_LIMIT = 8
/** Upper bound on source queries merged per hybrid preset. */
export const SIMILAR_MAX_SEARCHES = 4
export const SIMILAR_AUTO_YEAR_RANGE = 2
export const SIMILAR_ALTERNATIVES_YEAR_RANGE = 3
export const SIMILAR_ALTERNATIVES_PRICE_BAND_FRACTION = 0.25
export const SIMILAR_PRICE_BAND_FRACTION = 0.15
/** Legacy exported fractions kept for callers; hybrid modes use fixed bands. */
export const SIMILAR_PRICE_BAND_FRACTIONS = [0.2, 0.35, 0.5] as const

const MAX_MEANINGFUL_EXTRAS = 4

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
  ad: Pick<AdDetail, 'id' | 'title' | 'specs' | 'price' | 'cityId' | 'categoryId'> &
    Partial<Pick<AdDetail, 'categoryName' | 'categoryText'>>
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

const MANUAL_ONLY_LABEL_PATTERN =
  /боја|бои|\bcolors?\b|\bcolours?\b|емиси|emission|евро|еуро|euro\s*(?:standard|\d)|километр|миља|милји|\bmileage\b|моќ|сила|\bpower\b|horsepower|киловат|\bkw\b|\bhp\b|\bks\b|коњ/i

const REGISTRATION_LABEL_PATTERN = /регистраци|регистрир|registration/i

const BODY_LABEL_PATTERN = /каросериј|\bbody\b|тип\s+на\s+возило|vehicle\s+type/i

/**
 * Color, emissions, mileage and power stay selectable manual choices, but are
 * never included in automatic presets.
 */
function isManualOnlyEntry(entry: Pick<MappedAdSpecFilter, 'role' | 'label' | 'labelEn'>): boolean {
  if (entry.role === 'mileage') return true
  return MANUAL_ONLY_LABEL_PATTERN.test(`${entry.label} ${entry.labelEn ?? ''}`)
}

/**
 * Registration is excluded from similarity choices, validation, presets and
 * ranking while remaining untouched in the normal mapped specs.
 */
function isRegistrationEntry(entry: Pick<MappedAdSpecFilter, 'label' | 'labelEn'>): boolean {
  return REGISTRATION_LABEL_PATTERN.test(`${entry.label} ${entry.labelEn ?? ''}`)
}

function isSimilaritySelectableEntry(
  entry: Pick<MappedAdSpecFilter, 'label' | 'labelEn'>,
): boolean {
  return !isRegistrationEntry(entry)
}

function isAutoPresetEntry(entry: Pick<MappedAdSpecFilter, 'role' | 'label' | 'labelEn'>): boolean {
  return !isManualOnlyEntry(entry) && !isRegistrationEntry(entry)
}

function isBodyEntry(entry: Pick<MappedAdSpecFilter, 'label' | 'labelEn'>): boolean {
  return BODY_LABEL_PATTERN.test(`${entry.label} ${entry.labelEn ?? ''}`)
}

/**
 * Converts schema-mapped ad specs into stable selectable similarity choices.
 * Manual-only specs stay registered/unchecked; registration entries never
 * become choices.
 */
export function toSimilarChoices(mapped: readonly MappedAdSpecFilter[]): SimilarChoice[] {
  return mapped.filter(isSimilaritySelectableEntry).map((entry) => ({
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
    if (typeof key !== 'string') {
      return { provided: true, valid: false, keys: [], entries: [] }
    }
    const entry = byKey.get(key)
    if (!entry || !isSimilaritySelectableEntry(entry)) {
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

function familyFor(
  ad: SimilarQueryInput['ad'],
  mapped: readonly MappedAdSpecFilter[],
): PriceFamily {
  const family = classifyAdPriceFamily({
    categoryId: ad.categoryId,
    categoryName: ad.categoryName ?? null,
    categoryText: ad.categoryText ?? null,
  })
  if (family !== 'general') return family
  if (
    ad.categoryId === 24 ||
    mapped.some(
      (entry) => entry.role === 'fuel' || entry.role === 'transmission' || isBodyEntry(entry),
    )
  ) {
    return 'vehicles'
  }
  if (mapped.some((entry) => entry.role === 'area' || entry.role === 'rooms')) return 'real_estate'
  if (mapped.some((entry) => entry.role === 'storage')) return 'electronics'
  return family
}

function yearTargetForEntry(entry: MappedAdSpecFilter, specs: AdDetail['specs']): number | null {
  const parsed = parseVehicleYearFromSpecs([], specs)
  if (parsed !== null) return parsed
  if (entry.range) return Math.round((entry.range.from + entry.range.to) / 2)
  return null
}

function reshapeYearEntry(
  entry: MappedAdSpecFilter,
  schema: FilterSchema,
  specs: AdDetail['specs'],
  delta: number,
): MappedAdSpecFilter {
  if (entry.role !== 'year') return entry
  const target = yearTargetForEntry(entry, specs)
  if (target === null) return entry
  const control = schema.controls.find(
    (item) => item.kind === 'range' && item.fromKey === entry.controlKey,
  )
  if (!control || control.kind !== 'range') return entry
  const from = Math.max(MIN_VEHICLE_YEAR, target - delta)
  const to = Math.min(MAX_VEHICLE_YEAR, target + delta)
  const fromValue = normalizeRangeFilterValue(String(from))
  const toValue = normalizeRangeFilterValue(String(to))
  if (fromValue === null || toValue === null) return entry
  const rawFilters = { [control.fromKey]: fromValue, [control.toKey]: toValue }
  const clean = sanitizeFiltersWithSchema(rawFilters, schema)
  if (clean[control.fromKey] !== fromValue || clean[control.toKey] !== toValue) return entry
  const unit = control.unit ?? ''
  const unitLower = unit.toLowerCase()
  const suffix =
    unit &&
    unitLower !== control.label.toLowerCase() &&
    unitLower !== (control.labelEn ?? '').toLowerCase()
      ? ` ${unit}`
      : ''
  return {
    ...entry,
    filters: clean,
    value: `${fromValue.replaceAll('.', ',')} – ${toValue.replaceAll('.', ',')}${suffix}`,
    range: { from, to },
  }
}

function presetExtraCandidates(mapped: readonly MappedAdSpecFilter[]): MappedAdSpecFilter[] {
  return mapped.filter((entry) => !IDENTITY_ROLES.has(entry.role) && isAutoPresetEntry(entry))
}

function autoExtraEntries(
  family: PriceFamily,
  mapped: readonly MappedAdSpecFilter[],
): MappedAdSpecFilter[] {
  const candidates = presetExtraCandidates(mapped)
  if (family === 'vehicles') {
    return candidates
      .filter(
        (entry) =>
          entry.role === 'year' ||
          entry.role === 'fuel' ||
          entry.role === 'transmission' ||
          isBodyEntry(entry),
      )
      .toSorted(compareExtra)
  }
  return candidates.toSorted(compareExtra).slice(0, MAX_MEANINGFUL_EXTRAS)
}

function alternativesExtraEntries(
  family: PriceFamily,
  mapped: readonly MappedAdSpecFilter[],
): MappedAdSpecFilter[] {
  const candidates = presetExtraCandidates(mapped)
  if (family === 'vehicles') {
    const body = candidates.filter((entry) => isBodyEntry(entry))
    const rest = candidates
      .filter(
        (entry) =>
          !isBodyEntry(entry) &&
          (entry.role === 'year' || entry.role === 'fuel' || entry.role === 'transmission'),
      )
      .toSorted(compareExtra)
    return [...body, ...rest].slice(0, MAX_MEANINGFUL_EXTRAS)
  }
  return candidates.toSorted(compareExtra).slice(0, MAX_MEANINGFUL_EXTRAS)
}

function priceAnchorEntries(
  family: PriceFamily,
  mapped: readonly MappedAdSpecFilter[],
): MappedAdSpecFilter[] {
  if (family === 'vehicles') {
    return mapped
      .filter(
        (entry) =>
          !IDENTITY_ROLES.has(entry.role) && isAutoPresetEntry(entry) && isBodyEntry(entry),
      )
      .slice(0, 1)
  }
  if (family === 'real_estate') {
    const area = mapped.find((entry) => entry.role === 'area' && isAutoPresetEntry(entry))
    if (area) return [area]
    const rooms = mapped.find((entry) => entry.role === 'rooms' && isAutoPresetEntry(entry))
    return rooms ? [rooms] : []
  }
  if (family === 'electronics') {
    const storage = mapped.find((entry) => entry.role === 'storage' && isAutoPresetEntry(entry))
    if (storage) return [storage]
    const condition = mapped.find((entry) => entry.role === 'condition' && isAutoPresetEntry(entry))
    return condition ? [condition] : []
  }
  const meaningful = mapped
    .filter((entry) => !IDENTITY_ROLES.has(entry.role) && isAutoPresetEntry(entry))
    .toSorted(compareExtra)
  return meaningful.slice(0, 1)
}

/**
 * Builds distinct OR-like subsets anchored on the first (most important) extra:
 * anchor + pairs of the remaining extras, then anchored pairs/single, then the
 * anchor alone. With [body, year, fuel, transmission] this yields
 * body+year+fuel, body+year+transmission, body+fuel+transmission, body+year.
 */
function anchoredOrSubsets(
  extras: readonly MappedAdSpecFilter[],
  maxSets: number,
): MappedAdSpecFilter[][] {
  const anchor = extras[0]
  if (!anchor || maxSets <= 0) return []
  const rest = extras.slice(1)
  const sets: MappedAdSpecFilter[][] = []
  const seen = new Set<string>()
  const push = (entries: readonly MappedAdSpecFilter[]) => {
    if (entries.length === 0 || sets.length >= maxSets) return
    const signature = entries
      .map((entry) => entry.key)
      .toSorted()
      .join('|')
    if (seen.has(signature)) return
    seen.add(signature)
    sets.push([...entries])
  }

  if (rest.length >= 2) {
    for (let first = 0; first < rest.length && sets.length < maxSets; first += 1) {
      for (let second = first + 1; second < rest.length && sets.length < maxSets; second += 1) {
        const a = rest[first]
        const b = rest[second]
        if (a && b) push([anchor, a, b])
      }
    }
    for (const entry of rest) {
      if (sets.length >= maxSets) break
      push([anchor, entry])
    }
  } else if (rest.length === 1) {
    const only = rest[0]
    if (only) push([anchor, only])
  }
  push([anchor])
  return sets
}

function vehicleAutoCandidateSets(
  identity: readonly MappedAdSpecFilter[],
  mapped: readonly MappedAdSpecFilter[],
): MappedAdSpecFilter[][] {
  const candidates = presetExtraCandidates(mapped)
  const body = candidates.find((entry) => isBodyEntry(entry))
  const year = candidates.find((entry) => entry.role === 'year')
  const fuel = candidates.find((entry) => entry.role === 'fuel')
  const transmission = candidates.find((entry) => entry.role === 'transmission')
  const sets: MappedAdSpecFilter[][] = []
  const push = (entries: Array<MappedAdSpecFilter | undefined>) => {
    const chosen = entries.filter((entry): entry is MappedAdSpecFilter => entry !== undefined)
    const combined = [...identity, ...chosen]
    if (combined.length > 0) sets.push(combined)
  }
  push([body, year, fuel])
  push([transmission])
  push([year])
  push([])
  return sets
}

function autoCandidateSets(
  family: PriceFamily,
  identity: readonly MappedAdSpecFilter[],
  extras: readonly MappedAdSpecFilter[],
  mapped: readonly MappedAdSpecFilter[],
): MappedAdSpecFilter[][] {
  if (family === 'vehicles' && identity.length > 0) {
    return vehicleAutoCandidateSets(identity, mapped)
  }
  if (identity.length > 0) {
    const subsets = anchoredOrSubsets(extras, SIMILAR_MAX_SEARCHES - 1)
    return [...subsets.map((entries) => [...identity, ...entries]), [...identity]]
  }
  return anchoredOrSubsets(extras, SIMILAR_MAX_SEARCHES)
}

function alternativeCandidateSets(extras: readonly MappedAdSpecFilter[]): MappedAdSpecFilter[][] {
  return anchoredOrSubsets(extras, SIMILAR_MAX_SEARCHES)
}

/**
 * Builds bounded, deterministic hybrid search tiers for similar ads:
 * - auto: full identity plus year (±2 for vehicles), fuel, transmission and
 *   body combinations down to identity; other families use their meaningful
 *   non-manual subsets; never category-only
 * - alternatives: body-anchored non-identity combinations (year ±3 for
 *   vehicles) with a ±25% comparable price band when available
 * - price: family anchor (vehicle body) with a ±15% comparable price band
 * An explicit validated selection is used exactly as one query with no
 * progressive loosening; an empty selection never issues a category-only query.
 */
export function planSimilarQuery(input: SimilarQueryInput): SimilarQueryPlan {
  const mode = input.mode ?? 'auto'
  const schema = input.schema
  const mapped = input.mapped ?? mapAdSpecFilters(input.ad, schema)
  const family = familyFor(input.ad, mapped)
  const yearDelta =
    mode === 'alternatives'
      ? SIMILAR_ALTERNATIVES_YEAR_RANGE
      : mode === 'auto'
        ? SIMILAR_AUTO_YEAR_RANGE
        : null
  const modeMapped =
    yearDelta === null
      ? mapped
      : mapped.map((entry) => reshapeYearEntry(entry, schema, input.ad.specs, yearDelta))
  const choices = toSimilarChoices(modeMapped)
  const unsupported = (): SimilarQueryPlan => ({ supported: false, choices, tiers: [] })

  if (!SIMILAR_MODES.includes(mode)) return unsupported()
  const categoryId = input.ad.categoryId
  if (categoryId == null || !Number.isInteger(categoryId) || categoryId <= 0) return unsupported()

  const selection = validateSimilarSelection(modeMapped, input.selected)
  if (!selection.valid) return unsupported()

  const priceEur = comparablePriceEur(input.ad.price)

  if (selection.provided) {
    if (mode === 'auto') {
      const tier = buildTier(categoryId, schema, modeMapped, selection.entries, { tierIndex: 0 })
      return tier ? { supported: true, choices, tiers: [tier] } : unsupported()
    }
    if (mode === 'alternatives') {
      const band =
        priceEur !== null
          ? similarPriceBand(priceEur, SIMILAR_ALTERNATIVES_PRICE_BAND_FRACTION)
          : null
      const tier = buildTier(categoryId, schema, modeMapped, selection.entries, {
        priceFrom: band?.from ?? null,
        priceTo: band?.to ?? null,
        tierIndex: 0,
      })
      return tier ? { supported: true, choices, tiers: [tier] } : unsupported()
    }
    if (priceEur === null) return unsupported()
    const band = similarPriceBand(priceEur, SIMILAR_PRICE_BAND_FRACTION)
    if (!band) return unsupported()
    const tier = buildTier(categoryId, schema, modeMapped, selection.entries, {
      priceFrom: band.from,
      priceTo: band.to,
      tierIndex: 0,
    })
    return tier ? { supported: true, choices, tiers: [tier] } : unsupported()
  }

  if (mode === 'auto') {
    const identity = modeMapped.filter((entry) => IDENTITY_ROLES.has(entry.role))
    const extras = autoExtraEntries(family, modeMapped)
    const candidateSets = autoCandidateSets(family, identity, extras, modeMapped)
    const tiers: SimilarSearchTier[] = []
    for (const entries of candidateSets) {
      if (entries.length === 0) continue
      const tier = buildTier(categoryId, schema, modeMapped, entries, { tierIndex: 0 })
      if (tier) tiers.push(tier)
    }
    const deduped = dedupeTiers(tiers)
    return deduped.length > 0 ? { supported: true, choices, tiers: deduped } : unsupported()
  }

  if (mode === 'alternatives') {
    const band =
      priceEur !== null
        ? similarPriceBand(priceEur, SIMILAR_ALTERNATIVES_PRICE_BAND_FRACTION)
        : null
    const extras = alternativesExtraEntries(family, modeMapped)
    const candidateSets = alternativeCandidateSets(extras)
    const tiers: SimilarSearchTier[] = []
    const addTier = (entries: readonly MappedAdSpecFilter[]) => {
      const tier = buildTier(categoryId, schema, modeMapped, entries, {
        priceFrom: band?.from ?? null,
        priceTo: band?.to ?? null,
        tierIndex: 0,
      })
      if (tier) tiers.push(tier)
    }
    for (const entries of candidateSets) addTier(entries)
    if (candidateSets.length === 0) {
      if (!band) return unsupported()
      addTier([])
    }
    const deduped = dedupeTiers(tiers)
    return deduped.length > 0 ? { supported: true, choices, tiers: deduped } : unsupported()
  }

  if (priceEur === null) return unsupported()
  const band = similarPriceBand(priceEur, SIMILAR_PRICE_BAND_FRACTION)
  if (!band) return unsupported()
  const anchors = priceAnchorEntries(family, modeMapped)
  const tier = buildTier(categoryId, schema, modeMapped, anchors, {
    priceFrom: band.from,
    priceTo: band.to,
    tierIndex: 0,
  })
  return tier ? { supported: true, choices, tiers: [tier] } : unsupported()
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
    if (entry.range || isRegistrationEntry(entry)) continue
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

export interface SimilarCandidateEvidence {
  keys: readonly string[]
  queryHits?: number
}

const EVIDENCE_ROLE_WEIGHT: Record<AdSpecFilterRole, number> = {
  brand: 3,
  model: 6,
  year: 4,
  area: 4,
  rooms: 3,
  mileage: 2,
  fuel: 3,
  transmission: 3,
  storage: 3,
  condition: 2,
  other: 2,
}

function evidenceScoreForKeys(
  keys: readonly string[],
  mapped: readonly MappedAdSpecFilter[],
): number {
  if (keys.length === 0) return 0
  const byKey = new Map(mapped.map((entry) => [entry.key, entry]))
  let score = 0
  for (const key of keys) {
    const entry = byKey.get(key)
    if (entry && !isRegistrationEntry(entry)) score += EVIDENCE_ROLE_WEIGHT[entry.role]
  }
  return score
}

/**
 * Dedupes candidates by id (preferring a promoted copy when repeated), excludes
 * the source ad, and returns a deterministic relevance-ordered cap. Verified
 * query evidence (choice keys from the matching queries that returned the ad)
 * ranks ahead of the summary score; source order is the final tiebreak so
 * equal matches preserve upstream order.
 */
export function dedupeAndRankSimilarCandidates(
  source: SimilarSourceAd,
  candidates: readonly AdSummary[],
  mapped: readonly MappedAdSpecFilter[],
  limit: number,
  evidence?: ReadonlyMap<number, SimilarCandidateEvidence>,
): AdSummary[] {
  const byId = new Map<
    number,
    { item: AdSummary; order: number; score: number; evidenceScore: number; hits: number }
  >()
  let order = 0
  for (const item of candidates) {
    if (item.id === source.id) continue
    const existing = byId.get(item.id)
    if (existing) {
      if (item.badges.promoted && !existing.item.badges.promoted) existing.item = item
      continue
    }
    const matched = evidence?.get(item.id)
    byId.set(item.id, {
      item,
      order: order++,
      score: scoreSimilarCandidate(source, item, mapped),
      evidenceScore: matched ? evidenceScoreForKeys(matched.keys, mapped) : 0,
      hits: matched?.queryHits ?? 0,
    })
  }
  const ranked = [...byId.values()].toSorted(
    (left, right) =>
      right.evidenceScore - left.evidenceScore ||
      right.score - left.score ||
      right.hits - left.hits ||
      left.order - right.order,
  )
  const cap = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : ranked.length
  return ranked.slice(0, cap).map((entry) => entry.item)
}
