import type { AdDetail, AdSpec } from './domain'
import {
  identityPairForSchema,
  isBrandFilter,
  normalizeRangeFilterValue,
  parseFilterNumber,
  sanitizeFiltersWithSchema,
  type FilterOption,
  type FilterSchema,
  type RangeFilterControl,
  type SelectFilterControl,
} from './filters'
import { MAX_AREA_SQM, MIN_AREA_SQM } from './listing-facts'
import type { ComparableCriterion, ComparableLevel, ComparableYearRange } from './price-context'
import {
  parseLocalizedNumberText,
  parseMileageKm,
  parseVehicleYearFromSpecs,
  MAX_MILEAGE_KM,
  MAX_VEHICLE_YEAR,
  MIN_VEHICLE_YEAR,
} from './price-model'
import { classifyPriceFamily, type PriceFamily } from './price-plausibility'

export type ComparableProfile = 'cars' | 'property' | 'electronics' | 'generic'

export const CAR_YEAR_RANGE = 2
export const AREA_BAND_FRACTION = 0.2
export const GENERIC_NUMERIC_BAND_FRACTION = 0.2
export const MAX_GENERIC_ATTRIBUTES = 4

export interface ComparableTier {
  level: ComparableLevel
  filters: Record<string, string>
  cityId?: number
  cityName?: string
  criteria: ComparableCriterion[]
  yearRange?: ComparableYearRange
}

export interface ComparableMetadata {
  category: string
  brand?: string
  model?: string
  year?: number
}

export interface ComparableRegressionPlan {
  kind: 'car' | 'property'
  filters: Record<string, string>
  criteria: ComparableCriterion[]
  targetYear?: number
  targetMileageKm?: number
  targetAreaSqm?: number
  city?: { id: number; name: string; criterion: ComparableCriterion }
}

export interface ComparablePlan {
  profile: ComparableProfile
  level: ComparableLevel
  metadata: ComparableMetadata
  tiers: ComparableTier[]
  regression?: ComparableRegressionPlan
}

const PATTERNS = {
  brand: /марка|бренд|производител|\b(?:brand|make|manufacturer)\b/i,
  model: /модел|\bmodel\b/i,
  year: /година|\byear\b/i,
  fuel: /гориво|\bfuel\b/i,
  transmission: /менувач|пренос|\btransmission\b|\bgearbox\b/i,
  mileage: /километр|миља|милји|mileage|\bkm\b|\bкм\b/i,
  area: /површин|квадратур|изградена|плоштина|\barea\b/i,
  rooms: /соби|\brooms?\b/i,
  storage: /мемориј|storage|капацитет|capacity/i,
  condition: /состојб|\bcondition\b/i,
} as const

function controlText(control: { label: string; labelEn?: string }): string {
  return `${control.label} ${control.labelEn ?? ''}`
}

function foldedText(value: string): string {
  return value
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLocaleLowerCase('mk-MK')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function isSelectControl(
  control: FilterSchema['controls'][number],
): control is SelectFilterControl {
  return control.kind === 'select'
}

function isRangeControl(control: FilterSchema['controls'][number]): control is RangeFilterControl {
  return control.kind === 'range' && control.propertyId > 0
}

function findSelectControl(
  schema: FilterSchema,
  pattern: RegExp,
  excludeKeys: ReadonlySet<string> = new Set(),
): SelectFilterControl | undefined {
  return schema.controls.find(
    (control): control is SelectFilterControl =>
      isSelectControl(control) &&
      !excludeKeys.has(control.key) &&
      control.options.length > 0 &&
      pattern.test(controlText(control)),
  )
}

function findRangeControl(
  schema: FilterSchema,
  pattern: RegExp,
  excludeKeys: ReadonlySet<string> = new Set(),
): RangeFilterControl | undefined {
  return schema.controls.find(
    (control): control is RangeFilterControl =>
      isRangeControl(control) &&
      !excludeKeys.has(control.fromKey) &&
      pattern.test(controlText(control)),
  )
}

function specsForControl(
  specs: readonly AdSpec[],
  control: { propertyId: number; label: string; labelEn?: string },
  rolePattern?: RegExp,
): AdSpec[] {
  if (control.propertyId > 0) {
    const propertyMatches = specs.filter((spec) => spec.propertyId === control.propertyId)
    if (propertyMatches.length > 0) return propertyMatches
  }
  const labels = new Set<string>()
  const label = foldedText(control.label)
  if (label) labels.add(label)
  if (control.labelEn) {
    const labelEn = foldedText(control.labelEn)
    if (labelEn) labels.add(labelEn)
  }
  return specs.filter((spec) => {
    if (labels.has(foldedText(spec.label))) return true
    if (!rolePattern) return false
    return rolePattern.test(spec.label)
  })
}

function matchSelectOption(
  control: SelectFilterControl,
  specs: readonly AdSpec[],
  parentValue: string | undefined,
  rolePattern?: RegExp,
): FilterOption | null {
  if (control.dependsOn && !parentValue) return null
  const matchingSpecs = specsForControl(specs, control, rolePattern)
  if (matchingSpecs.length === 0) return null
  const candidates: string[] = []
  for (const spec of matchingSpecs) {
    if (spec.valueId?.trim()) candidates.push(spec.valueId.trim())
    if (spec.value.trim()) candidates.push(spec.value.trim())
  }
  if (candidates.length === 0) return null

  const allowed = control.options.filter((option) => {
    if (parentValue !== undefined && option.parentValue && option.parentValue !== parentValue) {
      return false
    }
    return true
  })
  if (allowed.length === 0) return null

  const exact = allowed.filter((option) => candidates.includes(option.value))
  if (exact.length === 1) return exact[0] ?? null
  if (exact.length > 1) return null

  const foldedCandidates = new Set(candidates.map(foldedText).filter(Boolean))
  const byLabel = allowed.filter(
    (option) =>
      foldedCandidates.has(foldedText(option.label)) ||
      (option.labelEn ? foldedCandidates.has(foldedText(option.labelEn)) : false),
  )
  if (byLabel.length === 1) return byLabel[0] ?? null
  return null
}

function numericTargetForControl(
  control: { propertyId: number; label: string; labelEn?: string },
  specs: readonly AdSpec[],
  rolePattern?: RegExp,
): number | null {
  const matching = specsForControl(specs, control, rolePattern)
  for (const spec of matching) {
    const value = parseLocalizedNumberText(spec.value)
    if (value !== null) return value
  }
  return null
}

interface TierPart {
  filters: Record<string, string>
  criterion: ComparableCriterion
  yearRange?: ComparableYearRange
  cityId?: number
  cityName?: string
}

function selectPart(control: SelectFilterControl, option: FilterOption): TierPart {
  return {
    filters: { [control.key]: option.value },
    criterion: {
      key: control.key,
      label: control.label,
      ...(control.labelEn ? { labelEn: control.labelEn } : {}),
      value: option.label,
      ...(option.labelEn ? { valueEn: option.labelEn } : {}),
    },
  }
}

function rangePart(
  control: RangeFilterControl,
  from: number,
  to: number,
  yearRange?: ComparableYearRange,
): TierPart | null {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null
  const lower = Math.min(from, to)
  const upper = Math.max(from, to)
  const fromValue = normalizeRangeFilterValue(String(lower))
  const toValue = normalizeRangeFilterValue(String(upper))
  if (fromValue === null || toValue === null) return null
  const unit = control.unit ?? ''
  const unitLower = unit.toLowerCase()
  const suffix =
    unit &&
    unitLower !== control.label.toLowerCase() &&
    unitLower !== (control.labelEn ?? '').toLowerCase()
      ? ` ${unit}`
      : ''
  const fromText = fromValue.replaceAll('.', ',')
  const toText = toValue.replaceAll('.', ',')
  return {
    filters: {
      [control.fromKey]: fromValue,
      [control.toKey]: toValue,
    },
    criterion: {
      key: control.fromKey,
      label: control.label,
      ...(control.labelEn ? { labelEn: control.labelEn } : {}),
      value: `${fromText} – ${toText}${suffix}`,
    },
    ...(yearRange ? { yearRange } : {}),
  }
}

function cityPart(cityId: number, cityName: string): TierPart {
  return {
    filters: {},
    criterion: {
      key: 'city',
      label: 'Локација',
      labelEn: 'Location',
      value: cityName,
    },
    cityId,
    cityName,
  }
}

function buildTier(
  level: ComparableLevel,
  schema: FilterSchema,
  parts: readonly TierPart[],
): ComparableTier | null {
  if (parts.length === 0) return null
  const rawFilters: Record<string, string> = {}
  for (const part of parts) Object.assign(rawFilters, part.filters)
  const clean = sanitizeFiltersWithSchema(rawFilters, schema)
  for (const [key, value] of Object.entries(rawFilters)) {
    if (clean[key] !== value) return null
  }
  const yearRange = parts.find((part) => part.yearRange)?.yearRange
  const city = parts.find((part) => part.cityId !== undefined)
  return {
    level,
    filters: clean,
    criteria: parts.map((part) => part.criterion),
    ...(yearRange ? { yearRange } : {}),
    ...(city?.cityId
      ? { cityId: city.cityId, ...(city.cityName ? { cityName: city.cityName } : {}) }
      : {}),
  }
}

function addTier(
  tiers: ComparableTier[],
  seen: Set<string>,
  level: ComparableLevel,
  schema: FilterSchema,
  parts: readonly TierPart[],
): void {
  const tier = buildTier(level, schema, parts)
  if (!tier) return
  const filterKey = Object.entries(tier.filters)
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join('&')
  const key = `${filterKey}|${tier.cityId ?? ''}`
  if (seen.has(key)) return
  seen.add(key)
  tiers.push(tier)
}

interface IdentityMatch {
  brandControl: SelectFilterControl
  modelControl: SelectFilterControl
  brandOption: FilterOption
  modelOption: FilterOption
  brandPart: TierPart
  modelPart: TierPart
}

function findIdentityControls(
  schema: FilterSchema,
): { brand: SelectFilterControl; model: SelectFilterControl } | null {
  const pair = identityPairForSchema(schema)
  if (pair) return pair
  const selects = schema.controls.filter(isSelectControl)
  const brand =
    selects.find(
      (control) => !control.dependsOn && control.options.length > 0 && isBrandFilter(control),
    ) ?? selects.find((control) => control.options.length > 0 && isBrandFilter(control))
  if (!brand) return null
  const model = selects.find(
    (control) =>
      control.key !== brand.key &&
      control.options.length > 0 &&
      PATTERNS.model.test(controlText(control)) &&
      (!control.dependsOn || control.dependsOn === brand.key),
  )
  if (!model) return null
  return { brand, model }
}

function mapIdentity(schema: FilterSchema, specs: readonly AdSpec[]): IdentityMatch | null {
  const controls = findIdentityControls(schema)
  if (!controls) return null
  const brandOption = matchSelectOption(controls.brand, specs, undefined, PATTERNS.brand)
  if (!brandOption) return null
  const modelOption = matchSelectOption(controls.model, specs, brandOption.value, PATTERNS.model)
  if (!modelOption) return null
  return {
    brandControl: controls.brand,
    modelControl: controls.model,
    brandOption,
    modelOption,
    brandPart: selectPart(controls.brand, brandOption),
    modelPart: selectPart(controls.model, modelOption),
  }
}

function extractMetadataYear(specs: readonly AdSpec[]): number | undefined {
  return parseVehicleYearFromSpecs([], specs) ?? undefined
}

function baseMetadata(
  ad: AdDetail,
  identity: IdentityMatch | null,
  year?: number,
): ComparableMetadata {
  const category = ad.categoryName?.trim() || ad.categoryText?.trim() || ''
  const metadataYear = year ?? extractMetadataYear(ad.specs)
  return {
    category,
    ...(identity ? { brand: identity.brandOption.label, model: identity.modelOption.label } : {}),
    ...(metadataYear != null ? { year: metadataYear } : {}),
  }
}

function mapRoomsPart(schema: FilterSchema, specs: readonly AdSpec[]): TierPart | null {
  const select = findSelectControl(schema, PATTERNS.rooms)
  if (select) {
    const option = matchSelectOption(select, specs, undefined, PATTERNS.rooms)
    return option ? selectPart(select, option) : null
  }
  const range = findRangeControl(schema, PATTERNS.rooms)
  if (!range) return null
  const target = numericTargetForControl(range, specs, PATTERNS.rooms)
  if (target === null || !Number.isInteger(target) || target < 1 || target > 30) return null
  return rangePart(range, target, target)
}

function planCars(
  ad: AdDetail,
  schema: FilterSchema,
  specs: readonly AdSpec[],
): ComparablePlan | null {
  const identity = mapIdentity(schema, specs)
  if (!identity) return null
  const baseParts: TierPart[] = [identity.brandPart, identity.modelPart]

  const yearControl = findRangeControl(schema, PATTERNS.year)
  let targetYear: number | null = null
  let yearPart: TierPart | null = null
  if (yearControl) {
    const parsed = numericTargetForControl(yearControl, specs, PATTERNS.year)
    if (
      parsed !== null &&
      Number.isInteger(parsed) &&
      parsed >= MIN_VEHICLE_YEAR &&
      parsed <= MAX_VEHICLE_YEAR
    ) {
      targetYear = parsed
      const from = Math.max(MIN_VEHICLE_YEAR, parsed - CAR_YEAR_RANGE)
      const to = Math.min(MAX_VEHICLE_YEAR, parsed + CAR_YEAR_RANGE)
      yearPart = rangePart(yearControl, from, to, { from, to })
    }
  }
  const metadataYear = targetYear ?? extractMetadataYear(specs)

  const fuelControl = findSelectControl(schema, PATTERNS.fuel)
  const fuelOption = fuelControl
    ? matchSelectOption(fuelControl, specs, undefined, PATTERNS.fuel)
    : null
  const fuelPart = fuelControl && fuelOption ? selectPart(fuelControl, fuelOption) : null
  const transmissionControl = findSelectControl(schema, PATTERNS.transmission)
  const transmissionOption = transmissionControl
    ? matchSelectOption(transmissionControl, specs, undefined, PATTERNS.transmission)
    : null
  const transmissionPart =
    transmissionControl && transmissionOption
      ? selectPart(transmissionControl, transmissionOption)
      : null

  const auxParts: TierPart[] = []
  if (fuelPart) auxParts.push(fuelPart)
  if (transmissionPart) auxParts.push(transmissionPart)

  const candidateParts: TierPart[][] = []
  candidateParts.push([...baseParts, ...(yearPart ? [yearPart] : []), ...auxParts])
  if (yearPart) candidateParts.push([...baseParts, yearPart])
  if (auxParts.length > 0) candidateParts.push([...baseParts, ...auxParts])
  candidateParts.push(baseParts)

  const tiers: ComparableTier[] = []
  const seen = new Set<string>()
  for (const parts of candidateParts) addTier(tiers, seen, 'model', schema, parts)
  if (tiers.length === 0) return null

  const metadata = baseMetadata(ad, identity, metadataYear)
  const regressionYear = extractMetadataYear(specs) ?? targetYear
  const regressionMileage = parseMileageKm([], specs)
  const regression: ComparableRegressionPlan | undefined =
    regressionYear != null && regressionMileage != null
      ? {
          kind: 'car',
          filters: { ...identity.brandPart.filters, ...identity.modelPart.filters },
          criteria: [identity.brandPart.criterion, identity.modelPart.criterion],
          targetYear: regressionYear,
          targetMileageKm: regressionMileage,
        }
      : undefined

  return {
    profile: 'cars',
    level: 'model',
    metadata,
    tiers,
    ...(regression ? { regression } : {}),
  }
}

function planProperty(
  ad: AdDetail,
  schema: FilterSchema,
  specs: readonly AdSpec[],
): ComparablePlan | null {
  const areaControl =
    findRangeControl(schema, PATTERNS.area) ??
    schema.controls.find(
      (control): control is RangeFilterControl => isRangeControl(control) && control.unit === 'm²',
    )
  if (!areaControl) return null
  const areaTarget = numericTargetForControl(areaControl, specs, PATTERNS.area)
  if (
    areaTarget === null ||
    !Number.isFinite(areaTarget) ||
    areaTarget < MIN_AREA_SQM ||
    areaTarget > MAX_AREA_SQM
  ) {
    return null
  }
  const areaFrom = Math.max(1, Math.round(areaTarget * (1 - AREA_BAND_FRACTION)))
  const areaTo = Math.max(areaFrom, Math.round(areaTarget * (1 + AREA_BAND_FRACTION)))
  const areaPart = rangePart(areaControl, areaFrom, areaTo)
  if (!areaPart) return null
  const roomsPart = mapRoomsPart(schema, specs)

  const cityId =
    ad.cityId != null && Number.isInteger(ad.cityId) && ad.cityId > 0 ? ad.cityId : null
  const cityName = ad.cityName?.trim() || null
  const city =
    cityId !== null && cityName
      ? { id: cityId, name: cityName, part: cityPart(cityId, cityName) }
      : null

  const candidateParts: TierPart[][] = []
  if (city) {
    candidateParts.push([city.part, areaPart, ...(roomsPart ? [roomsPart] : [])])
    candidateParts.push([city.part, areaPart])
  }
  candidateParts.push(roomsPart ? [areaPart, roomsPart] : [areaPart])
  if (roomsPart) candidateParts.push([areaPart])

  const tiers: ComparableTier[] = []
  const seen = new Set<string>()
  for (const parts of candidateParts) addTier(tiers, seen, 'property', schema, parts)
  if (tiers.length === 0) return null

  const metadata = baseMetadata(ad, null, extractMetadataYear(specs))
  const regression: ComparableRegressionPlan = {
    kind: 'property',
    filters: {},
    criteria: [],
    targetAreaSqm: areaTarget,
    ...(city
      ? {
          city: {
            id: city.id,
            name: city.name,
            criterion: city.part.criterion,
          },
        }
      : {}),
  }
  return { profile: 'property', level: 'property', metadata, tiers, regression }
}

function planElectronics(
  ad: AdDetail,
  schema: FilterSchema,
  specs: readonly AdSpec[],
): ComparablePlan | null {
  const identity = mapIdentity(schema, specs)
  if (!identity) return null
  const baseParts: TierPart[] = [identity.brandPart, identity.modelPart]

  const storageControl = findSelectControl(schema, PATTERNS.storage)
  const storageOption = storageControl
    ? matchSelectOption(storageControl, specs, undefined, PATTERNS.storage)
    : null
  const storagePart =
    storageControl && storageOption ? selectPart(storageControl, storageOption) : null
  const conditionControl = findSelectControl(schema, PATTERNS.condition)
  const conditionOption = conditionControl
    ? matchSelectOption(conditionControl, specs, undefined, PATTERNS.condition)
    : null
  const conditionPart =
    conditionControl && conditionOption ? selectPart(conditionControl, conditionOption) : null

  const fullParts: TierPart[] = [
    ...baseParts,
    ...(storagePart ? [storagePart] : []),
    ...(conditionPart ? [conditionPart] : []),
  ]
  const midParts: TierPart[] = storagePart
    ? [...baseParts, storagePart]
    : conditionPart
      ? [...baseParts, conditionPart]
      : baseParts
  const candidateParts: TierPart[][] = [fullParts, midParts, baseParts]

  const tiers: ComparableTier[] = []
  const seen = new Set<string>()
  for (const parts of candidateParts) addTier(tiers, seen, 'electronics', schema, parts)
  if (tiers.length === 0) return null

  return {
    profile: 'electronics',
    level: 'electronics',
    metadata: baseMetadata(ad, identity, extractMetadataYear(specs)),
    tiers,
  }
}

function genericRangePart(control: RangeFilterControl, specs: readonly AdSpec[]): TierPart | null {
  const text = controlText(control)
  if (PATTERNS.year.test(text)) {
    const target = numericTargetForControl(control, specs, PATTERNS.year)
    if (
      target === null ||
      !Number.isInteger(target) ||
      target < MIN_VEHICLE_YEAR ||
      target > MAX_VEHICLE_YEAR
    ) {
      return null
    }
    const from = Math.max(MIN_VEHICLE_YEAR, target - CAR_YEAR_RANGE)
    const to = Math.min(MAX_VEHICLE_YEAR, target + CAR_YEAR_RANGE)
    return rangePart(control, from, to, { from, to })
  }
  if (PATTERNS.area.test(text)) {
    const target = numericTargetForControl(control, specs, PATTERNS.area)
    if (target === null || target < MIN_AREA_SQM || target > MAX_AREA_SQM) return null
    const from = Math.max(1, Math.round(target * (1 - AREA_BAND_FRACTION)))
    const to = Math.max(from, Math.round(target * (1 + AREA_BAND_FRACTION)))
    return rangePart(control, from, to)
  }
  if (PATTERNS.rooms.test(text)) {
    const target = numericTargetForControl(control, specs, PATTERNS.rooms)
    if (target === null || !Number.isInteger(target) || target < 1 || target > 30) return null
    return rangePart(control, target, target)
  }
  if (PATTERNS.mileage.test(text)) {
    const target = numericTargetForControl(control, specs, PATTERNS.mileage)
    if (target === null || target < 0 || target > MAX_MILEAGE_KM) return null
    const from = Math.max(0, Math.round(target * (1 - GENERIC_NUMERIC_BAND_FRACTION)))
    const to = Math.max(from, Math.round(target * (1 + GENERIC_NUMERIC_BAND_FRACTION)))
    return rangePart(control, from, to)
  }
  const target = numericTargetForControl(control, specs)
  if (target === null || target <= 0) return null
  const from = Math.max(0, Math.round(target * (1 - GENERIC_NUMERIC_BAND_FRACTION)))
  const to = Math.max(from + 1, Math.round(target * (1 + GENERIC_NUMERIC_BAND_FRACTION)))
  return rangePart(control, from, to)
}

function planGeneric(
  ad: AdDetail,
  schema: FilterSchema,
  specs: readonly AdSpec[],
): ComparablePlan | null {
  const parts: TierPart[] = []
  const includedSelectOptions = new Map<string, string>()
  const includedKeys = new Set<string>()
  const identity = mapIdentity(schema, specs)
  if (identity) {
    parts.push(identity.brandPart, identity.modelPart)
    includedSelectOptions.set(identity.brandControl.key, identity.brandOption.value)
    includedSelectOptions.set(identity.modelControl.key, identity.modelOption.value)
    includedKeys.add(identity.brandControl.key)
    includedKeys.add(identity.modelControl.key)
  }

  for (const control of schema.controls) {
    if (parts.length >= MAX_GENERIC_ATTRIBUTES) break
    if (includedKeys.has(control.kind === 'range' ? control.fromKey : control.key)) continue
    if (control.kind === 'select') {
      if (control.options.length === 0) continue
      let parentValue: string | undefined
      if (control.dependsOn) {
        if (!includedKeys.has(control.dependsOn)) continue
        parentValue = includedSelectOptions.get(control.dependsOn)
        if (!parentValue) continue
      }
      const rolePattern = PATTERNS.brand.test(controlText(control))
        ? PATTERNS.brand
        : PATTERNS.model.test(controlText(control))
          ? PATTERNS.model
          : PATTERNS.fuel.test(controlText(control))
            ? PATTERNS.fuel
            : PATTERNS.transmission.test(controlText(control))
              ? PATTERNS.transmission
              : PATTERNS.rooms.test(controlText(control))
                ? PATTERNS.rooms
                : PATTERNS.storage.test(controlText(control))
                  ? PATTERNS.storage
                  : PATTERNS.condition.test(controlText(control))
                    ? PATTERNS.condition
                    : undefined
      const option = matchSelectOption(control, specs, parentValue, rolePattern)
      if (!option) continue
      parts.push(selectPart(control, option))
      includedSelectOptions.set(control.key, option.value)
      includedKeys.add(control.key)
    } else if (control.kind === 'range' && control.propertyId > 0) {
      const part = genericRangePart(control, specs)
      if (!part) continue
      parts.push(part)
      includedKeys.add(control.fromKey)
    } else {
      continue
    }
  }

  if (parts.length < 2) return null
  const cappedParts = parts.slice(0, MAX_GENERIC_ATTRIBUTES)
  const candidateParts: TierPart[][] = []
  for (let count = cappedParts.length; count >= 2; count -= 1) {
    candidateParts.push(cappedParts.slice(0, count))
  }
  const tiers: ComparableTier[] = []
  const seen = new Set<string>()
  for (const partsSlice of candidateParts) addTier(tiers, seen, 'generic', schema, partsSlice)
  if (tiers.length === 0) return null

  return {
    profile: 'generic',
    level: 'generic',
    metadata: baseMetadata(ad, identity, extractMetadataYear(specs)),
    tiers,
  }
}

/** Classifies the ad's category family for the comparable profile selector. */
export function classifyAdPriceFamily(
  ad: Pick<AdDetail, 'categoryId' | 'categoryName' | 'categoryText'>,
): PriceFamily {
  return classifyPriceFamily({
    ...(ad.categoryId != null ? { categoryId: ad.categoryId } : {}),
    categoryName: ad.categoryName,
    categoryNames: [ad.categoryText],
  })
}

/**
 * Builds the structured comparable cohort plan from the ad's detail specs and
 * category filter schema. Returns null when the profile's identity/attributes
 * cannot be mapped to valid schema options/ranges — there is never a brand or
 * category-only fallback. Each tier is sanitized against the schema before use.
 */
export function planComparableCohorts(ad: AdDetail, schema: FilterSchema): ComparablePlan | null {
  if (!schema || schema.controls.length === 0) return null
  const family = classifyAdPriceFamily(ad)
  const specs = ad.specs
  switch (family) {
    case 'real_estate':
      return planProperty(ad, schema, specs)
    case 'electronics':
      return planElectronics(ad, schema, specs)
    case 'vehicles': {
      // Vehicles/parts exclusions already map excluded categories to general.
      return planCars(ad, schema, specs)
    }
    default:
      return planGeneric(ad, schema, specs)
  }
}

export type AdSpecFilterRole =
  | 'brand'
  | 'model'
  | 'year'
  | 'mileage'
  | 'fuel'
  | 'transmission'
  | 'area'
  | 'rooms'
  | 'storage'
  | 'condition'
  | 'other'

/**
 * Schema-validated filter mapped from an ad detail spec, independent of the
 * ad's price or comparable family. Used by shared similar-listing matching.
 */
export interface MappedAdSpecFilter {
  /** Stable choice key: schema select key or base range key (e.g. f31, f33). */
  key: string
  label: string
  labelEn?: string
  value: string
  valueEn?: string
  filters: Record<string, string>
  propertyId: number
  parentKey?: string
  role: AdSpecFilterRole
  /** Underlying select/range control key (range uses fromKey). */
  controlKey: string
  /** Parsed range endpoints when mapped from a range control. */
  range?: { from: number; to: number }
  order: number
}

function roleForControl(control: { label: string; labelEn?: string }): AdSpecFilterRole {
  const text = controlText(control)
  if (PATTERNS.brand.test(text)) return 'brand'
  if (PATTERNS.model.test(text)) return 'model'
  if (PATTERNS.year.test(text)) return 'year'
  if (PATTERNS.mileage.test(text)) return 'mileage'
  if (PATTERNS.area.test(text)) return 'area'
  if (PATTERNS.rooms.test(text)) return 'rooms'
  if (PATTERNS.fuel.test(text)) return 'fuel'
  if (PATTERNS.transmission.test(text)) return 'transmission'
  if (PATTERNS.storage.test(text)) return 'storage'
  if (PATTERNS.condition.test(text)) return 'condition'
  return 'other'
}

function rolePatternForControl(control: { label: string; labelEn?: string }): RegExp | undefined {
  const text = controlText(control)
  if (PATTERNS.brand.test(text)) return PATTERNS.brand
  if (PATTERNS.model.test(text)) return PATTERNS.model
  if (PATTERNS.fuel.test(text)) return PATTERNS.fuel
  if (PATTERNS.transmission.test(text)) return PATTERNS.transmission
  if (PATTERNS.rooms.test(text)) return PATTERNS.rooms
  if (PATTERNS.storage.test(text)) return PATTERNS.storage
  if (PATTERNS.condition.test(text)) return PATTERNS.condition
  if (PATTERNS.year.test(text)) return PATTERNS.year
  if (PATTERNS.area.test(text)) return PATTERNS.area
  if (PATTERNS.mileage.test(text)) return PATTERNS.mileage
  return undefined
}

/**
 * Maps every validly matched detail spec of an ad onto the category filter
 * schema, reusing the comparable cohort matchers. Unlike price-cohort plans it
 * does not depend on a fixed price, family profile or minimum attribute count:
 * all mapped select/range specs are returned in schema order with stable keys
 * and dependent parent keys, and every filter was already validated by the
 * cohort matchers (dependent options use the mapped parent value).
 */
export function mapAdSpecFilters(
  ad: Pick<AdDetail, 'specs'>,
  schema: FilterSchema,
): MappedAdSpecFilter[] {
  if (!schema || schema.controls.length === 0) return []
  const specs = ad.specs
  const entries: MappedAdSpecFilter[] = []
  const selectedOptions = new Map<string, FilterOption>()
  const settled = new Set<string>()
  const controlOrder = new Map<string, number>()
  schema.controls.forEach((control, index) => {
    controlOrder.set(control.kind === 'range' ? control.fromKey : control.key, index)
  })

  const selectControls = schema.controls.filter(isSelectControl)
  let progress = true
  while (progress) {
    progress = false
    for (const control of selectControls) {
      if (settled.has(control.key)) continue
      if (control.dependsOn && !settled.has(control.dependsOn)) continue
      settled.add(control.key)
      progress = true
      let parentValue: string | undefined
      if (control.dependsOn) {
        parentValue = selectedOptions.get(control.dependsOn)?.value
        if (!parentValue) continue
      }
      const option = matchSelectOption(control, specs, parentValue, rolePatternForControl(control))
      if (!option) continue
      selectedOptions.set(control.key, option)
      entries.push({
        key: control.key,
        label: control.label,
        ...(control.labelEn ? { labelEn: control.labelEn } : {}),
        value: option.label,
        ...(option.labelEn ? { valueEn: option.labelEn } : {}),
        filters: { [control.key]: option.value },
        propertyId: control.propertyId,
        ...(control.dependsOn ? { parentKey: control.dependsOn } : {}),
        role: roleForControl(control),
        controlKey: control.key,
        order: controlOrder.get(control.key) ?? entries.length,
      })
    }
  }

  for (const control of schema.controls) {
    if (!isRangeControl(control)) continue
    const part = genericRangePart(control, specs)
    if (!part) continue
    const fromRaw = part.filters[control.fromKey]
    const toRaw = part.filters[control.toKey]
    const from = fromRaw !== undefined ? parseFilterNumber(fromRaw) : null
    const to = toRaw !== undefined ? parseFilterNumber(toRaw) : null
    const baseKey = control.fromKey.replace(/_from$/, '')
    entries.push({
      key: baseKey,
      label: control.label,
      ...(control.labelEn ? { labelEn: control.labelEn } : {}),
      value: part.criterion.value,
      ...(part.criterion.valueEn ? { valueEn: part.criterion.valueEn } : {}),
      filters: part.filters,
      propertyId: control.propertyId,
      role: roleForControl(control),
      controlKey: control.fromKey,
      ...(from !== null && to !== null ? { range: { from, to } } : {}),
      order: controlOrder.get(control.fromKey) ?? entries.length,
    })
  }

  entries.sort((left, right) => left.order - right.order)
  return entries
}
