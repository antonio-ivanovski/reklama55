import { createContext, useContext } from 'react'

import type { AdSummary, Locale } from '#/lib/domain'
import type { SearchUrlState } from '#/lib/search-params'
import type { SimilarChoice, SimilarMode } from '#/lib/similar'
import { localizeUpstreamLabel, lookupEnglishLabel } from '#/lib/taxonomy-i18n.en'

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

export function isSimilarChoiceBlocked(
  choice: Pick<SimilarChoice, 'parentKey'>,
  selected: ReadonlySet<string>,
): boolean {
  return Boolean(choice.parentKey && !selected.has(choice.parentKey))
}

/**
 * Toggles one matching choice. Dependent choices stay disabled until their
 * parent is selected, and deselecting a parent also clears all descendants.
 * Returns the next exact selection in choice order, or null when the toggle is
 * not allowed.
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
    if (choice.parentKey && !active.has(choice.parentKey)) return null
    active.add(key)
  }
  const ordered = choices.map((item) => item.key).filter((itemKey) => active.has(itemKey))
  for (const existing of selected) {
    if (active.has(existing) && !ordered.includes(existing)) ordered.push(existing)
  }
  return ordered
}

export interface SimilarMatchValue {
  adId: number
  mode: SimilarMode
  choices: SimilarChoice[]
  selected: string[]
  items: AdSummary[]
  search: SearchUrlState | null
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
