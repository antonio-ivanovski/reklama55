import type { FilterOption, FilterSchema } from './filters'
import { foldText } from './search-text'
import type { SubjectIconSlug } from './subject-icons'

export type HeroVisual = 'body' | 'brand' | 'fuel' | 'chips' | 'swatches'

export type CarBodyVariant =
  | 'city'
  | 'hatchback'
  | 'sedan'
  | 'estate'
  | 'minivan'
  | 'suv'
  | 'convertible'
  | 'coupe'
  | 'other'

export type FuelVisualKey = 'electric' | 'hybrid' | 'petrol' | 'diesel' | 'lpg' | 'other'

export interface HeroFilterOption {
  value: string
  label: string
  labelEn?: string
  visual: HeroVisual
  visualKey?: string
  /** Custom subject glyph for option chips that map to a visual concept. */
  icon?: SubjectIconSlug
}

export interface HeroFilter {
  key: string
  label: string
  labelEn?: string
  visual: HeroVisual
  options: HeroFilterOption[]
}

interface HeroControlConfig {
  key: string
  visual: HeroVisual
}

/**
 * Ordered quick-filter controls per category. Keys refer to upstream property
 * controls already normalized into the category's `FilterSchema`; missing keys
 * are skipped so partial upstream schemas still render gracefully.
 */
const HERO_CONFIG: Record<number, readonly HeroControlConfig[]> = {
  24: [
    { key: 'f38', visual: 'body' },
    { key: 'f31', visual: 'brand' },
    { key: 'f35', visual: 'fuel' },
  ],
  23: [
    { key: 'f133', visual: 'chips' },
    { key: 'f131', visual: 'brand' },
  ],
  158: [
    { key: 'f10017', visual: 'chips' },
    { key: 'f10018', visual: 'chips' },
  ],
  159: [
    { key: 'f10029', visual: 'chips' },
    { key: 'f10030', visual: 'chips' },
  ],
  173: [{ key: 'f88', visual: 'chips' }],
  559: [
    { key: 'f39', visual: 'brand' },
    { key: 'f10007', visual: 'chips' },
  ],
  582: [
    { key: 'f172', visual: 'brand' },
    { key: 'f10011', visual: 'chips' },
  ],
  583: [
    { key: 'f10004', visual: 'brand' },
    { key: 'f10005', visual: 'chips' },
  ],
  581: [
    { key: 'f10012', visual: 'chips' },
    { key: 'f178', visual: 'chips' },
  ],
  638: [
    { key: 'f183', visual: 'brand' },
    { key: 'f185', visual: 'chips' },
  ],
  640: [
    { key: 'f182', visual: 'brand' },
    { key: 'f181', visual: 'chips' },
  ],
  397: [
    { key: 'f139', visual: 'chips' },
    { key: 'f141', visual: 'swatches' },
  ],
  398: [
    { key: 'f142', visual: 'chips' },
    { key: 'f144', visual: 'swatches' },
  ],
  399: [
    { key: 'f145', visual: 'chips' },
    { key: 'f147', visual: 'swatches' },
  ],
  400: [
    { key: 'f148', visual: 'chips' },
    { key: 'f150', visual: 'swatches' },
  ],
  1033: [
    { key: 'f10043', visual: 'chips' },
    { key: 'f10045', visual: 'chips' },
  ],
  1300: [{ key: 'f116', visual: 'chips' }],
  1301: [{ key: 'f122', visual: 'chips' }],
}

export const HERO_CATEGORY_IDS: readonly number[] = Object.keys(HERO_CONFIG)
  .map(Number)
  .toSorted((a, b) => a - b)

function carBodyVariantFromFolded(folded: string): CarBodyVariant {
  if (/\b(?:mali gradski|city|gradski)\b/.test(folded)) return 'city'
  if (/\b(?:hedjbek|hatchback|hatch)\b/.test(folded)) return 'hatchback'
  if (/\b(?:sedan|sedani|sedans)\b/.test(folded)) return 'sedan'
  if (/\b(?:karavan|karavani|estate|station wagon|wagon)\b/.test(folded)) return 'estate'
  if (/\b(?:monovolumen|mpv|minivan|van)\b/.test(folded)) return 'minivan'
  if (/\b(?:terenci|terence|suv|crossover)\b/.test(folded)) return 'suv'
  if (/\b(?:kabriolet|kabrioleti|convertible|cabrio)\b/.test(folded)) return 'convertible'
  if (/\b(?:kupe|kupea|coupe|coupes)\b/.test(folded)) return 'coupe'
  return 'other'
}

/**
 * Maps a Macedonian or English body-type option label to a self-hosted
 * silhouette variant. Mixed scripts such as upstream „Maли градски“ fold to
 * the same Latin key as the Cyrillic spelling.
 */
export function carBodyVariant(label: string): CarBodyVariant {
  return carBodyVariantFromFolded(foldText(label))
}

const COLOR_SWATCHES: ReadonlyArray<{ pattern: RegExp; hex: string }> = [
  { pattern: /\b(?:bela|belo|bel|white)\b/, hex: '#f8fafc' },
  { pattern: /\b(?:crna|crno|crn|black)\b/, hex: '#111827' },
  { pattern: /\b(?:siva|sivo|siv|gray|grey)\b/, hex: '#9ca3af' },
  { pattern: /\b(?:srebrena|srebren|srebro|silver)\b/, hex: '#cbd5e1' },
  { pattern: /\b(?:kafeava|kafeav|kafe|brown)\b/, hex: '#8b5e3c' },
  { pattern: /\b(?:crvena|crveno|crven|red)\b/, hex: '#dc2626' },
  { pattern: /\b(?:zholta|zholto|zholt|yellow)\b/, hex: '#facc15' },
  { pattern: /\b(?:zelena|zeleno|zelen|green)\b/, hex: '#16a34a' },
  { pattern: /\b(?:sina|sino|sin|blue)\b/, hex: '#2563eb' },
  { pattern: /\b(?:portokalova|portokalov|orange)\b/, hex: '#f97316' },
  { pattern: /\b(?:violetova|violetov|purple)\b/, hex: '#7c3aed' },
  { pattern: /\b(?:rozeva|rozev|pink)\b/, hex: '#ec4899' },
  { pattern: /\b(?:zlatna|zlaten|gold)\b/, hex: '#d4a017' },
]

/** Maps MK/EN paint color labels to a CSS hex swatch; null when unknown. */
export function colorSwatchHex(label: string): string | null {
  const folded = foldText(label)
  if (!folded) return null
  return COLOR_SWATCHES.find((swatch) => swatch.pattern.test(folded))?.hex ?? null
}

/** Coarse fuel family used to pick a custom subject glyph for fuel chips. */
export function fuelVisualKey(label: string): FuelVisualKey {
  const folded = foldText(label)
  if (/\b(?:hibrid|hybrid)\b/.test(folded)) return 'hybrid'
  if (/\b(?:plin|lpg|cng|gas)\b/.test(folded)) return 'lpg'
  if (/(?:elektr|electric)|\bev\b/.test(folded)) return 'electric'
  if (/\b(?:dizel|diesel)\b/.test(folded)) return 'diesel'
  if (/\b(?:benzin|petrol|gasoline)\b/.test(folded)) return 'petrol'
  return 'other'
}

const FUEL_SUBJECT: Record<FuelVisualKey, SubjectIconSlug> = {
  petrol: 'fuel',
  diesel: 'fuel-diesel',
  electric: 'fuel-electric',
  hybrid: 'fuel-hybrid',
  lpg: 'fuel-lpg',
  other: 'fuel-other',
}

/** Maps a fuel filter option label to the shared custom subject glyph. */
export function fuelSubjectIcon(label: string): SubjectIconSlug {
  return FUEL_SUBJECT[fuelVisualKey(label)]
}

/** Maps hero option labels to custom subject glyphs for concept-mapped chip rows. */
export function heroOptionIcon(
  categoryId: number,
  key: string,
  label: string,
): SubjectIconSlug | undefined {
  const folded = foldText(label)
  if (!folded) return undefined

  if (key === 'f35') return fuelSubjectIcon(label)

  if (categoryId === 23 && key === 'f133') {
    if (/skuter|scooter/.test(folded)) return 'moto-scooter'
    if (/choper|chopper/.test(folded)) return 'moto-chopper'
    if (/\batv\b|chetiri trkala|quad/.test(folded)) return 'moto-atv'
    if (/terenski|offroad|off-road/.test(folded)) return 'moto-offroad'
    if (/turing|touring/.test(folded)) return 'moto-touring'
    if (/sportski|\bsport\b/.test(folded)) return 'moto-sport'
    if (/kros|enduro|motocross/.test(folded)) return 'moto-enduro'
    return 'moto-other'
  }

  if (categoryId === 158 && key === 'f10017') {
    if (/multi/.test(folded)) return 'home-multifamily'
    if (/dupleks|lepena|townhouse/.test(folded)) return 'home-townhouse'
    if (/polovina|\bhalf\b/.test(folded)) return 'home-half'
    if (/vila|villa/.test(folded)) return 'home-villa'
    if (/dvo-semejna|dvo semejna|two-family|two family|duplex/.test(folded)) return 'home-duplex'
    if (/edna semejna|samostojna|single|detached/.test(folded)) return 'home-single'
    return 'home-other'
  }

  if ((categoryId === 158 && key === 'f10018') || (categoryId === 159 && key === 'f10030')) {
    if (/renovir|renovat/.test(folded)) return 'condition-renovated'
    if (/gradba|construction/.test(folded)) return 'condition-building'
    if (/stara|\bstar\b|\bold\b|used/.test(folded)) return 'condition-old'
    if (/nova|\bnov\b|\bnew\b/.test(folded)) return 'condition'
    return undefined
  }

  if (categoryId === 159 && key === 'f10029') {
    if (/zgrada|building|block/.test(folded)) return 'building'
    if (/kukja|house/.test(folded)) return 'house-type'
    return undefined
  }

  if (categoryId === 173 && key === 'f88') {
    if (/gradezhno|construction|building/.test(folded)) return 'land-construction'
    if (/zemjodelsko|agricultural|farm/.test(folded)) return 'land-agricultural'
    if (/ostanato|\bother\b/.test(folded)) return 'land-other'
    return undefined
  }

  if (categoryId === 1033 && key === 'f10043') {
    if (/elektrichen|electric|e-bike/.test(folded)) return 'bike-electric'
    if (/mehanichki|mechanical|classic|pedal/.test(folded)) return 'bike-mechanical'
    return undefined
  }

  return undefined
}

function toHeroOption(
  option: FilterOption,
  visual: HeroVisual,
  categoryId: number,
  key: string,
): HeroFilterOption {
  const hero: HeroFilterOption = {
    value: option.value,
    label: option.label,
    ...(option.labelEn ? { labelEn: option.labelEn } : {}),
    visual,
  }
  if (visual === 'body') hero.visualKey = carBodyVariant(option.label)
  else if (visual === 'fuel') {
    const fuel = fuelVisualKey(option.label)
    hero.visualKey = fuel
    hero.icon = FUEL_SUBJECT[fuel]
  } else if (visual === 'swatches') {
    const hex = colorSwatchHex(option.label)
    if (hex) hero.visualKey = hex
  } else if (visual === 'chips') {
    const icon = heroOptionIcon(categoryId, key, option.label)
    if (icon) hero.icon = icon
  }
  return hero
}

/**
 * Resolves the configured hero quick filters from a category's normalized
 * filter schema. Returns none when the schema belongs to another category or
 * contains no configured select controls with options.
 */
export function heroFiltersFor(
  categoryId: number | null | undefined,
  schema: FilterSchema,
): HeroFilter[] {
  if (categoryId == null || schema.categoryId !== categoryId) return []
  const config = HERO_CONFIG[categoryId]
  if (!config || schema.controls.length === 0) return []
  const heroes: HeroFilter[] = []
  for (const entry of config) {
    const control = schema.controls.find((item) => item.kind === 'select' && item.key === entry.key)
    if (!control || control.kind !== 'select' || control.options.length === 0) continue
    heroes.push({
      key: control.key,
      label: control.label,
      ...(control.labelEn ? { labelEn: control.labelEn } : {}),
      visual: entry.visual,
      options: control.options.map((option) =>
        toHeroOption(option, entry.visual, categoryId, control.key),
      ),
    })
  }
  return heroes
}
