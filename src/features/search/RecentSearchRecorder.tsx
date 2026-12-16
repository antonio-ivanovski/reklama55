import { useEffect, useRef } from 'react'

import { categoryOptionLabel } from '#/lib/categories'
import type { Locale, Taxonomy } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { addRecentSearch } from '#/lib/local-store'
import {
  buildSearchQueryString,
  extractFilters,
  hasActiveFilters,
  type SearchUrlState,
} from '#/lib/search-params'
import { useLocalStore } from '#/lib/use-local-store'

function stripPaging(state: SearchUrlState): SearchUrlState {
  const next: SearchUrlState = { ...state }
  delete next.page
  delete next.view
  return next
}

function buildRecentSearchLabel(locale: Locale, state: SearchUrlState, taxonomy: Taxonomy): string {
  const mk = locale === 'mk'
  const parts: string[] = []
  if (state.q) parts.push(`„${state.q}“`)
  if (state.cat) {
    const category = taxonomy.categories.find((item) => item.id === state.cat)
    parts.push(
      category
        ? categoryOptionLabel(locale, category)
        : `${mk ? 'Категорија' : 'Category'} #${state.cat}`,
    )
  }
  if (state.city) {
    const city = taxonomy.cities.find((item) => item.id === state.city)
    parts.push(city?.name ?? `${mk ? 'Град' : 'City'} #${state.city}`)
  }
  if (state.priceFrom) parts.push(`≥ €${formatNumber(state.priceFrom, locale)}`)
  if (state.priceTo) parts.push(`≤ €${formatNumber(state.priceTo, locale)}`)
  const filterCount = Object.keys(extractFilters(state)).length
  if (filterCount > 0) {
    parts.push(`${filterCount} ${mk ? 'филтри' : filterCount === 1 ? 'filter' : 'filters'}`)
  }
  return parts.join(' · ') || (mk ? 'Пребарување' : 'Search')
}

/**
 * How long the URL must stay unchanged before a search counts as settled.
 * Live filter updates are debounced by the filter form, so recording on every
 * intermediate URL change would fill history with partial typing prefixes.
 */
export const RECENT_SEARCH_SETTLE_MS = 500

/**
 * Records meaningful search URLs once per distinct canonical query after it
 * settles (page and view are ignored). Renders nothing.
 */
export function RecentSearchRecorder({
  locale,
  state,
  taxonomy,
}: {
  locale: Locale
  state: SearchUrlState
  taxonomy: Taxonomy
}) {
  const store = useLocalStore()
  const hydrated = store.hydrated
  const canonical = stripPaging(state)
  const searchKey = buildSearchQueryString(canonical)
  const meaningful = hasActiveFilters(canonical)
  const label = buildRecentSearchLabel(locale, canonical, taxonomy)
  const latestRef = useRef({ canonical, key: searchKey, label, meaningful })

  useEffect(() => {
    latestRef.current = { canonical, key: searchKey, label, meaningful }
  }, [canonical, searchKey, label, meaningful])

  useEffect(() => {
    if (!hydrated) return undefined
    const latest = latestRef.current
    if (latest.key !== searchKey || !latest.meaningful) return undefined
    const timer = setTimeout(() => {
      const settled = latestRef.current
      if (settled.key !== searchKey || !settled.meaningful) return
      addRecentSearch(settled.label, settled.canonical)
    }, RECENT_SEARCH_SETTLE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [hydrated, searchKey])

  return null
}
