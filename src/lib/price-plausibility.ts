import { EUR_TO_MKD } from './currency-rate'
import type { Price } from './domain'

export type PriceFamily = 'vehicles' | 'real_estate' | 'electronics' | 'general'

export interface PricePlausibilityContext {
  /** Category ancestry ids (root → leaf) when available from the taxonomy. */
  categoryIds?: readonly number[]
  categoryId?: number | null
  /** Category ancestry titles and/or breadcrumb text used as keyword fallback. */
  categoryNames?: readonly (string | null | undefined)[]
  categoryName?: string | null
}

export const VEHICLE_ROOT_CATEGORY_IDS: readonly number[] = [1]
export const REAL_ESTATE_ROOT_CATEGORY_IDS: readonly number[] = [157]
export const ELECTRONICS_ROOT_CATEGORY_IDS: readonly number[] = [558, 580, 637]

/**
 * Low-price thresholds in EUR. The general floor rejects any fixed price at or
 * below €1; the family floors reject fixed prices strictly below the floor.
 */
export const PRICE_FAMILY_FLOOR_EUR: Readonly<Record<PriceFamily, number>> = {
  general: 1,
  vehicles: 100,
  real_estate: 500,
  electronics: 10,
}

/**
 * Conservative hard-ceiling thresholds in EUR for unmistakable absurd sentinel
 * amounts. Ordinary expensive listings stay untouched.
 */
export const PRICE_FAMILY_CEILING_EUR: Readonly<Record<PriceFamily, number>> = {
  general: 100_000_000,
  vehicles: 10_000_000,
  real_estate: 100_000_000,
  electronics: 1_000_000,
}

const VEHICLE_KEYWORDS =
  /моторни\s+возила|моторно\s+возило|возило|возила|\bvehicles?\b|автомобил|мотоцикл|камион|автобус|трактор|приколк|\bcars?\b|\bmotorcycles?\b|\btrucks?\b|\bbus(?:es)?\b|\btractors?\b|\btrailers?\b/

const REAL_ESTATE_KEYWORDS =
  /недвижност|\bproperties\b|\bproperty\b|\breal\s+estate\b|\bhouses?\b|\bapartments?\b|\bflats?\b|\bland\b|\bgarages?\b|куќ|станови|станбен|вили|вила|земјиште|парцел|гараж|деловен\s+простор|деловни\s+простори/

const ELECTRONICS_KEYWORDS =
  /телефон|\bphones?\b|компјутер|\bcomputers?\b|\blaptops?\b|таблет|\btablets?\b|телевизор|\btvs?\b|камер|\bcameras?\b|(?:^|\s)тв(?:\s|$)/

const PARTS_ACCESSORY_EXCLUSION =
  /делови|опрема|гуми|гума|части|прибор|додатоци|алат|\bparts?\b|\baccessor(?:y|ies)?\b|\bspare\b|\btires?\b|\btyres?\b|\bwheels?\b|\bequipment\b|\btools?\b/

function normalizeCategoryText(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('mk-MK')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function collectCategoryIds(context: PricePlausibilityContext): number[] {
  const ids: number[] = []
  if (typeof context.categoryId === 'number') ids.push(context.categoryId)
  if (context.categoryIds) {
    for (const id of context.categoryIds) {
      if (typeof id === 'number') ids.push(id)
    }
  }
  return ids
}

function collectCategoryText(context: PricePlausibilityContext): string {
  const parts: string[] = []
  if (typeof context.categoryName === 'string') parts.push(context.categoryName)
  if (context.categoryNames) {
    for (const name of context.categoryNames) {
      if (typeof name === 'string') parts.push(name)
    }
  }
  return parts
    .map(normalizeCategoryText)
    .filter((value) => value.length > 0)
    .join(' ')
}

export function classifyPriceFamily(context: PricePlausibilityContext): PriceFamily {
  const ids = collectCategoryIds(context)
  const text = collectCategoryText(context)
  const excluded = PARTS_ACCESSORY_EXCLUSION.test(text)

  const hasVehicleRoot = ids.some((id) => VEHICLE_ROOT_CATEGORY_IDS.includes(id))
  const hasRealEstateRoot = ids.some((id) => REAL_ESTATE_ROOT_CATEGORY_IDS.includes(id))
  const hasElectronicsRoot = ids.some((id) => ELECTRONICS_ROOT_CATEGORY_IDS.includes(id))

  if (!excluded && (hasVehicleRoot || VEHICLE_KEYWORDS.test(text))) return 'vehicles'
  if (hasRealEstateRoot || REAL_ESTATE_KEYWORDS.test(text)) return 'real_estate'
  if (!excluded && (hasElectronicsRoot || ELECTRONICS_KEYWORDS.test(text))) return 'electronics'
  return 'general'
}

function toEurEquivalent(amount: number, currency: Price['currency']): number | null {
  if (currency === 'EUR') return amount
  if (currency === 'MKD') return amount / EUR_TO_MKD
  return null
}

function isBelowLowFloor(family: PriceFamily, eurAmount: number): boolean {
  const floor = PRICE_FAMILY_FLOOR_EUR[family]
  return family === 'general' ? eurAmount <= floor : eurAmount < floor
}

/**
 * Returns true for fixed prices that are implausibly low placeholders for the
 * listing's category family or unmistakable absurd high sentinel amounts.
 * Negotiable/unknown prices and non-finite amounts are left untouched.
 */
export function isInvalidFixedPrice(price: Price, context: PricePlausibilityContext = {}): boolean {
  if (price.kind !== 'fixed') return false
  const rawAmount = price.amount
  if (typeof rawAmount !== 'number' || !Number.isFinite(rawAmount)) return false

  const family = classifyPriceFamily(context)
  const eurAmount = toEurEquivalent(rawAmount, price.currency)
  if (eurAmount === null) {
    // USD/UNKNOWN have no supported peg: only reject unmistakable global sentinels.
    return rawAmount > PRICE_FAMILY_CEILING_EUR.general
  }
  if (isBelowLowFloor(family, eurAmount)) return true
  return eurAmount > PRICE_FAMILY_CEILING_EUR[family]
}

/**
 * Normalizes invalid fixed prices to negotiable while preserving currency,
 * returning a new object only when a change is needed.
 */
export function applyPricePlausibility<T extends { price: Price }>(
  ad: T,
  context: PricePlausibilityContext = {},
): T {
  if (!isInvalidFixedPrice(ad.price, context)) return ad
  const price: Price = {
    ...ad.price,
    kind: 'negotiable',
    amount: null,
    previousAmount: null,
  }
  return { ...ad, price }
}
