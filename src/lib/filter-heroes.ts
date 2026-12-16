import { foldText } from './search-text'
import type { SubjectIconSlug } from './subject-icons'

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
 * Maps a Macedonian or English body-type value to a self-hosted silhouette
 * variant. Mixed scripts such as upstream „Maли градски“ fold to the same
 * Latin key as the Cyrillic spelling.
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

/** Maps MK/EN paint colour values to a CSS hex swatch; null when unknown. */
export function colorSwatchHex(label: string): string | null {
  const folded = foldText(label)
  if (!folded) return null
  return COLOR_SWATCHES.find((swatch) => swatch.pattern.test(folded))?.hex ?? null
}

/** Coarse fuel family used to pick a custom subject glyph for fuel values. */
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

/** Maps a fuel value to the shared custom subject glyph. */
export function fuelSubjectIcon(label: string): SubjectIconSlug {
  return FUEL_SUBJECT[fuelVisualKey(label)]
}
