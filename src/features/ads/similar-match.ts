import { createContext, useContext } from 'react'

import type { AdSummary, Locale, Price } from '#/lib/domain'
import type { SearchUrlState } from '#/lib/search-params'
import { comparablePriceEur } from '#/lib/search-stream'
import type { SimilarChoice, SimilarMode } from '#/lib/similar'
import { localizeUpstreamLabel, lookupEnglishLabel } from '#/lib/taxonomy-i18n.en'

export interface SimilarPriceBand {
  from: number
  to: number
}

export type SimilarMatches = Record<string, string[]>

export interface SimilarChoiceDisplay {
  label: string
  value: string
  labelLang: 'mk' | undefined
  valueLang: 'mk' | undefined
}

const CYRILLIC_PATTERN = /[\u0400-\u04FF]/

/** Localizes a mapped similar-spec choice for chips and table controls. */
export function displaySimilarChoice(choice: SimilarChoice, locale: Locale): SimilarChoiceDisplay {
  if (locale === 'mk') {
    return {
      label: choice.label,
      value: choice.value,
      labelLang: undefined,
      valueLang: undefined,
    }
  }
  const label = localizeUpstreamLabel(choice.label, 'en')
  const englishValue = lookupEnglishLabel(choice.value.trim())
  const value = englishValue ?? choice.value
  return {
    label: label.text,
    value,
    labelLang: label.fallback && CYRILLIC_PATTERN.test(label.text) ? 'mk' : undefined,
    valueLang: !englishValue && CYRILLIC_PATTERN.test(value) ? 'mk' : undefined,
  }
}

export function normalizeSimilarText(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase('mk-MK').replace(/\s+/g, ' ')
}

/**
 * Toggles one matching choice. Selecting a dependent choice automatically
 * selects its parent chain, while clearing a parent also clears all
 * descendants. Returns the next exact selection in choice order, or null when
 * the key is not a known choice.
 */
export function toggleSimilarChoice(
  choices: readonly SimilarChoice[],
  selected: readonly string[],
  key: string,
): string[] | null {
  const choice = choices.find((item) => item.key === key)
  if (!choice) return null
  const active = new Set(selected)
  if (active.has(key)) {
    const removed = new Set([key])
    let foundChild = true
    while (foundChild) {
      foundChild = false
      for (const candidate of choices) {
        if (
          candidate.parentKey &&
          removed.has(candidate.parentKey) &&
          !removed.has(candidate.key)
        ) {
          removed.add(candidate.key)
          foundChild = true
        }
      }
    }
    for (const removedKey of removed) active.delete(removedKey)
  } else {
    const byKey = new Map(choices.map((item) => [item.key, item]))
    const visited = new Set<string>()
    let current: SimilarChoice | undefined = choice
    while (current && !visited.has(current.key)) {
      visited.add(current.key)
      active.add(current.key)
      if (!current.parentKey) break
      current = byKey.get(current.parentKey)
    }
  }
  const ordered = choices.map((item) => item.key).filter((itemKey) => active.has(itemKey))
  for (const existing of selected) {
    if (active.has(existing) && !ordered.includes(existing)) ordered.push(existing)
  }
  return ordered
}

/** True only when a fixed comparable price falls inside the verified EUR band. */
export function isSimilarPriceWithinBand(
  price: Price,
  priceBand: SimilarPriceBand | null,
): boolean {
  if (!priceBand) return false
  if (!Number.isFinite(priceBand.from) || !Number.isFinite(priceBand.to)) return false
  if (priceBand.from > priceBand.to) return false
  const priceEur = comparablePriceEur(price)
  if (priceEur === null) return false
  return priceEur >= priceBand.from && priceEur <= priceBand.to
}

/**
 * Builds localized verified match badges from server-returned choice keys and
 * the verified price band. Unknown keys are ignored and price is included only
 * when the listing's comparable price actually falls inside the band.
 */
export function similarMatchBadges(
  choices: readonly SimilarChoice[],
  matchKeys: readonly string[] | undefined,
  locale: Locale,
  price: Price,
  priceBand: SimilarPriceBand | null,
  similarPriceLabel: string,
): string[] {
  const byKey = new Map(choices.map((choice) => [choice.key, choice]))
  const seen = new Set<string>()
  const labels: string[] = []
  for (const key of matchKeys ?? []) {
    if (seen.has(key)) continue
    const choice = byKey.get(key)
    if (!choice) continue
    seen.add(key)
    const display = displaySimilarChoice(choice, locale)
    labels.push(`${display.label}: ${display.value}`)
  }
  if (isSimilarPriceWithinBand(price, priceBand)) labels.push(similarPriceLabel)
  return labels
}

export interface SimilarMatchValue {
  adId: number
  mode: SimilarMode
  choices: SimilarChoice[]
  selected: string[]
  items: AdSummary[]
  search: SearchUrlState | null
  matches: SimilarMatches
  priceBand: SimilarPriceBand | null
  loading: boolean
  updating: boolean
  failed: boolean
  canReset: boolean
  onModeChange: (mode: SimilarMode) => void
  onToggleChoice: (key: string) => void
  onRetry: () => void
  onReset: () => void
}

export const SimilarMatchContext = createContext<SimilarMatchValue | null>(null)

/** Shared ad-page similar matching state; null when rendered standalone. */
export function useSimilarMatchContext(): SimilarMatchValue | null {
  return useContext(SimilarMatchContext)
}
