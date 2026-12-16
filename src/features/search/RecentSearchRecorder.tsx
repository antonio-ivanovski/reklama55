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
 * Records meaningful search URLs once per distinct canonical query (page and
 * view are ignored). Renders nothing.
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
    if (!hydrated) return
    const latest = latestRef.current
    if (latest.key !== searchKey || !latest.meaningful) return
    addRecentSearch(latest.label, latest.canonical)
  }, [hydrated, searchKey])

  return null
}
