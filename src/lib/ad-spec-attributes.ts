import type { AdDetail, AdSpec } from './domain'
import { parseAreaSqm } from './listing-facts'
import {
  MAX_MILEAGE_KM,
  MAX_VEHICLE_YEAR,
  MIN_VEHICLE_YEAR,
  parseLocalizedNumberText,
  parseMileageKm,
  parseVehicleYearFromSpecs,
} from './price-model'

/**
 * Conservative extraction of reliable, spec-backed attributes from a listing's
 * detail specs. Only labels with well-understood meanings are mapped; missing
 * or placeholder values are ignored so structured data never invents facts.
 */
export interface AdEngineDisplacement {
  value: number
  unitCode: 'CMQ' | 'LTR'
}

export interface AdEnginePower {
  value: number
  unitCode: 'KWT' | 'BHP' | 'N12'
}

export interface AdExtraProperty {
  name: string
  value: string
}

export interface AdSpecAttributes {
  brand?: string
  model?: string
  year?: number
  mileageKm?: number
  bodyType?: string
  fuelType?: string
  transmission?: string
  driveWheelConfiguration?: string
  doors?: number
  seats?: number
  emissionStandard?: string
  color?: string
  material?: string
  weightKg?: number
  engineDisplacement?: AdEngineDisplacement
  enginePower?: AdEnginePower
  areaSqm?: number
  rooms?: number
  bathrooms?: number
  floorLevel?: string
  propertyTypeHint?: 'Apartment' | 'House'
  extraProductProperties: readonly AdExtraProperty[]
}

export type AdAccommodationType = 'House' | 'Apartment' | 'Accommodation'

const BRAND_LABEL_PATTERN = /^(?:марка|бренд|производител|brand|make|manufacturer)$/iu
const MODEL_LABEL_PATTERN = /^(?:модел|model)$/iu

const BODY_LABEL_PATTERN = /каросерија|\bbody\s*type\b|\bbody\b/iu
const FUEL_LABEL_PATTERN = /гориво|\bfuel\b/iu
const TRANSMISSION_LABEL_PATTERN = /менувач|трансмисија|\btransmission\b|\bgearbox\b/iu
const DRIVETRAIN_LABEL_PATTERN = /погон|\bdrivetrain\b|\b4x4\b|\bawd\b|\bfwd\b|\brwd\b|\b4wd\b/iu
const DOORS_LABEL_PATTERN = /врати|\bdoors?\b/iu
const SEATS_LABEL_PATTERN = /седишта|седиште|\bseats?\b/iu
const EMISSION_LABEL_PATTERN = /емисија|\bemissions?\b|еуро|euro\s*\d/iu
const COLOR_LABEL_PATTERN = /боја|\bcolou?rs?\b/iu
const MATERIAL_LABEL_PATTERN = /материјал|\bmaterial\b|состав|fabric|ткаенина/iu
const WEIGHT_LABEL_PATTERN = /тежина|\bweight\b|маса/iu
const ENGINE_LABEL_PATTERN =
  /волумен|зафатнина|работна зафатнина|\bengine\b|мотор|кубика|cm3|cm³|\bcc\b/iu
const POWER_LABEL_PATTERN =
  /моќност|снага|сила на мотор|\bpower\b|kw|киловат|\bhp\b|\bks\b|коњ|кс/iu
const ROOMS_LABEL_PATTERN = /соби|соба|\brooms?\b/iu
const BATHROOMS_LABEL_PATTERN = /бањи|бања|\bbathrooms?\b/iu
const FLOOR_LABEL_PATTERN = /^(?:спрат|кат|floor|floor\s*level)$/iu
const PROPERTY_TYPE_LABEL_PATTERN =
  /тип на (?:дом|стан|домот|станот)|вид на (?:дом|стан)|\bhouse\s*type\b|\bapartment\s*type\b|\bhome\s*type\b/iu

const PLACEHOLDER_VALUE_PATTERN =
  /^(?:other|unknown|unbranded|none|null|n\s*\/\s*a|-+|—|–|друго|други|друга|друг модел|останато|останати|непознато|без бренд|без марка|не е наведено)$/iu

const EXTRA_PRODUCT_LABEL_PATTERNS: readonly RegExp[] = [
  /мемориј|storage|капацитет|capacity|ssd|hdd|хард диск|\bram\b|рам(?:\s|$)/iu,
  /процесор|processor|\bcpu\b/iu,
  /графичка|\bgpu\b|graphics/iu,
  /екран|screen|display|дисплеј/iu,
  /батерија|battery|автономија/iu,
  /резолуција|resolution|мегапиксел|megapixel/iu,
  /тип на панел|panel type/iu,
  /мрежа|network|\b5g\b|\b4g\b/iu,
  /состојба|\bcondition\b/iu,
  /гаранција|warranty/iu,
]

const HOUSE_CATEGORY_IDS = new Set([158, 161])
const APARTMENT_CATEGORY_IDS = new Set([159])
const GENERIC_DWELLING_CATEGORY_IDS = new Set([160, 176])

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/gu, ' ').trim()
}

function cleanSpecLabel(label: string): string {
  return collapseWhitespace(label).replace(/:\s*$/u, '').trim()
}

function cleanSpecValue(value: string): string | undefined {
  const cleaned = collapseWhitespace(value)
  if (!cleaned || cleaned.length > 160) return undefined
  if (!/[\p{L}\p{N}]/u.test(cleaned)) return undefined
  if (PLACEHOLDER_VALUE_PATTERN.test(cleaned)) return undefined
  return cleaned
}

function findSpec(
  specs: readonly AdSpec[],
  labelPattern: RegExp,
): { label: string; value: string } | undefined {
  for (const spec of specs) {
    const label = cleanSpecLabel(spec.label)
    if (!label || !labelPattern.test(label)) continue
    const value = cleanSpecValue(spec.value)
    if (value) return { label, value }
  }
  return undefined
}

function findSpecValue(specs: readonly AdSpec[], labelPattern: RegExp): string | undefined {
  return findSpec(specs, labelPattern)?.value
}

function parsePositiveInteger(
  value: string | undefined,
  min: number,
  max: number,
): number | undefined {
  if (!value) return undefined
  const parsed = parseLocalizedNumberText(value)
  if (parsed === null || !Number.isInteger(parsed) || parsed < min || parsed > max) return undefined
  return parsed
}

function parseEngineDisplacement(
  value: string | undefined,
  label: string,
): AdEngineDisplacement | undefined {
  if (!value) return undefined
  const number = parseLocalizedNumberText(value)
  if (number === null || number <= 0) return undefined
  const text = `${label} ${value}`
  if (/cc|cm3|cm³|cubic|кубик/i.test(text)) {
    return number >= 300 && number <= 20_000 ? { value: number, unitCode: 'CMQ' } : undefined
  }
  if (/\bl\b|ltr|litres?|liters?|литр/i.test(text)) {
    return number >= 0.5 && number <= 20 ? { value: number, unitCode: 'LTR' } : undefined
  }
  if (!/волумен|зафатнина|\bengine\b|кубика/i.test(label)) return undefined
  if (number >= 0.5 && number <= 10) return { value: number, unitCode: 'LTR' }
  if (number >= 300 && number <= 20_000) return { value: number, unitCode: 'CMQ' }
  return undefined
}

function parseEnginePower(value: string | undefined, label: string): AdEnginePower | undefined {
  if (!value) return undefined
  const number = parseLocalizedNumberText(value)
  if (number === null || number < 20 || number > 2000) return undefined
  const valueUnit = value
    .match(/\d+(?:[.,]\d+)*\s*(kw|kilowatt|киловат|bhp|hp|ks|ps|кс|коњ)/i)?.[1]
    ?.toLowerCase()
  const unit =
    valueUnit ??
    (/kw|kilowatt|киловат/i.test(label)
      ? 'kw'
      : /(?:^|[^a-z])(?:bhp|hp)(?:$|[^a-z])/i.test(label)
        ? 'hp'
        : /(?:^|[^a-z])(?:ks|ps)(?:$|[^a-z])|коњ|кс/i.test(label)
          ? 'ks'
          : undefined)
  if (!unit) return undefined
  if (unit === 'kw' || unit === 'kilowatt' || unit === 'киловат') {
    return { value: number, unitCode: 'KWT' }
  }
  if (unit === 'bhp' || unit === 'hp') return { value: number, unitCode: 'BHP' }
  return { value: number, unitCode: 'N12' }
}

function parseWeightKg(value: string | undefined, label: string): number | undefined {
  if (!value) return undefined
  const number = parseLocalizedNumberText(value)
  if (number === null || number < 1 || number > 100_000) return undefined
  if (/kg|кг|kilogram|килограм/i.test(`${label} ${value}`)) return number
  return undefined
}

function driveWheelConfigurationFor(value: string): string {
  const folded = value.toLocaleLowerCase('mk-MK')
  if (/4x4|4wd|\bawd\b|all[\s-]?wheel|сите тркала/.test(folded)) {
    return 'FourWheelDriveConfiguration'
  }
  if (/преден|front|\bfwd\b/.test(folded)) return 'FrontWheelDriveConfiguration'
  if (/заден|rear|\brwd\b/.test(folded)) return 'RearWheelDriveConfiguration'
  return value
}

function propertyTypeHintFor(value: string | undefined): 'Apartment' | 'House' | undefined {
  if (!value) return undefined
  const folded = value.toLocaleLowerCase('mk-MK')
  if (/куќ|kukj|vila|villa|\bhouse\b/.test(folded)) return 'House'
  if (/стан|apartman|apartment|\bflat\b|garso|garsunjera|студио|\bstudio\b/.test(folded)) {
    return 'Apartment'
  }
  return undefined
}

function collectExtraProductProperties(specs: readonly AdSpec[]): readonly AdExtraProperty[] {
  const seen = new Set<string>()
  const properties: AdExtraProperty[] = []
  for (const spec of specs) {
    if (properties.length >= 8) break
    const name = cleanSpecLabel(spec.label)
    const value = cleanSpecValue(spec.value)
    if (!name || !value || name.length > 60) continue
    if (!EXTRA_PRODUCT_LABEL_PATTERNS.some((pattern) => pattern.test(name))) continue
    const key = `${name}\u0000${value}`
    if (seen.has(key)) continue
    seen.add(key)
    properties.push({ name, value })
  }
  return properties
}

export interface AdBrandModel {
  brand?: string
  model?: string
}

/** Brand and model names read only from dedicated identity specs, never titles. */
export function extractAdBrandModel(specs: readonly AdSpec[]): AdBrandModel {
  const brand = findSpecValue(specs, BRAND_LABEL_PATTERN)
  const model = findSpecValue(specs, MODEL_LABEL_PATTERN)
  return {
    ...(brand ? { brand } : {}),
    ...(model ? { model } : {}),
  }
}

export function extractAdSpecAttributes(ad: Pick<AdDetail, 'specs'>): AdSpecAttributes {
  // A range or a lower bound is not an exact quantity for structured data.
  const specs = ad.specs.filter(({ value }) => !/[-–—+<>]|\d\s*(?:до|to)\s*\d/iu.test(value))
  const identity = extractAdBrandModel(ad.specs)

  const year = parseVehicleYearFromSpecs([], specs)
  const validYear =
    year !== null && year >= MIN_VEHICLE_YEAR && year <= MAX_VEHICLE_YEAR ? year : undefined

  const parsedMileage = parseMileageKm(
    [],
    specs.filter(({ value }) => /^[\d\s.,'’]+(?:km|км)?$/iu.test(value.trim())),
  )
  const mileageKm =
    parsedMileage !== null && parsedMileage >= 0 && parsedMileage <= MAX_MILEAGE_KM
      ? parsedMileage
      : undefined

  const engineSpec = findSpec(specs, ENGINE_LABEL_PATTERN)
  const powerSpec = findSpec(specs, POWER_LABEL_PATTERN)
  const engineDisplacement = parseEngineDisplacement(engineSpec?.value, engineSpec?.label ?? '')
  const enginePower = parseEnginePower(powerSpec?.value, powerSpec?.label ?? '')

  const areaSqm = parseAreaSqm([], specs) ?? undefined
  const rooms = parsePositiveInteger(findSpecValue(specs, ROOMS_LABEL_PATTERN), 1, 50)
  const bathrooms = parsePositiveInteger(findSpecValue(specs, BATHROOMS_LABEL_PATTERN), 1, 20)

  const bodyType = findSpecValue(specs, BODY_LABEL_PATTERN)
  const fuelType = findSpecValue(specs, FUEL_LABEL_PATTERN)
  const transmission = findSpecValue(specs, TRANSMISSION_LABEL_PATTERN)
  const drivetrain = findSpecValue(specs, DRIVETRAIN_LABEL_PATTERN)
  const doors = parsePositiveInteger(findSpecValue(specs, DOORS_LABEL_PATTERN), 1, 8)
  const seats = parsePositiveInteger(findSpecValue(specs, SEATS_LABEL_PATTERN), 1, 12)
  const emissionStandard = findSpecValue(specs, EMISSION_LABEL_PATTERN)
  const color = findSpecValue(specs, COLOR_LABEL_PATTERN)
  const material = findSpecValue(specs, MATERIAL_LABEL_PATTERN)
  const weightSpec = findSpec(specs, WEIGHT_LABEL_PATTERN)
  const weightKg = parseWeightKg(weightSpec?.value, weightSpec?.label ?? '')
  const floorLevel = findSpecValue(specs, FLOOR_LABEL_PATTERN)
  const propertyTypeHint = propertyTypeHintFor(findSpecValue(specs, PROPERTY_TYPE_LABEL_PATTERN))

  return {
    ...identity,
    ...(validYear !== undefined ? { year: validYear } : {}),
    ...(mileageKm !== undefined ? { mileageKm } : {}),
    ...(bodyType ? { bodyType } : {}),
    ...(fuelType ? { fuelType } : {}),
    ...(transmission ? { transmission } : {}),
    ...(drivetrain ? { driveWheelConfiguration: driveWheelConfigurationFor(drivetrain) } : {}),
    ...(doors !== undefined ? { doors } : {}),
    ...(seats !== undefined ? { seats } : {}),
    ...(emissionStandard ? { emissionStandard } : {}),
    ...(color ? { color } : {}),
    ...(material ? { material } : {}),
    ...(weightKg !== undefined ? { weightKg } : {}),
    ...(engineDisplacement ? { engineDisplacement } : {}),
    ...(enginePower ? { enginePower } : {}),
    ...(areaSqm !== undefined ? { areaSqm } : {}),
    ...(rooms !== undefined ? { rooms } : {}),
    ...(bathrooms !== undefined ? { bathrooms } : {}),
    ...(floorLevel ? { floorLevel } : {}),
    ...(propertyTypeHint ? { propertyTypeHint } : {}),
    extraProductProperties: collectExtraProductProperties(specs),
  }
}

/**
 * Returns the accommodation type for dwelling categories, or null for land,
 * garages, commercial premises and other non-dwelling real-estate branches.
 */
export function resolvePropertyAccommodationType(
  categoryId: number | null | undefined,
  attributes: AdSpecAttributes,
): AdAccommodationType | null {
  if (attributes.propertyTypeHint) return attributes.propertyTypeHint
  if (categoryId == null) return null
  if (HOUSE_CATEGORY_IDS.has(categoryId)) return 'House'
  if (APARTMENT_CATEGORY_IDS.has(categoryId)) return 'Apartment'
  if (GENERIC_DWELLING_CATEGORY_IDS.has(categoryId)) return 'Accommodation'
  if (
    categoryId === 157 &&
    (attributes.rooms !== undefined || attributes.bathrooms !== undefined)
  ) {
    return 'Accommodation'
  }
  return null
}
