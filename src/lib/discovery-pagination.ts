import { browseLandingSlug } from './browse'
import { curatedCategoryHubSlugForSearch } from './category-hubs'
import type { Locale } from './domain'
import { FILTER_KEY_PATTERN, buildSearchQueryString, type SearchUrlState } from './search-params'
import { absoluteUrl } from './seo'

/** Crawlable continuation pages only cover compact discovery states (base, cat, city or both). */
export type DiscoveryResultsPage = 2 | 3 | 4

export const DISCOVERY_RESULTS_MIN_PAGE: DiscoveryResultsPage = 2
export const DISCOVERY_RESULTS_MAX_PAGE: DiscoveryResultsPage = 4

export function isDiscoveryResultsPage(value: unknown): value is DiscoveryResultsPage {
  return value === 2 || value === 3 || value === 4
}

/** Strict parser for the `$page` path segment; only canonical digits 2, 3 and 4 are allowed. */
export function parseDiscoveryResultsPage(value: unknown): DiscoveryResultsPage | null {
  if (typeof value === 'number') return isDiscoveryResultsPage(value) ? value : null
  if (value === '2') return 2
  if (value === '3') return 3
  if (value === '4') return 4
  return null
}

/**
 * Returns a clean discovery browse state when `state` contains only valid
 * positive `cat` and/or `city` criteria. Queries, price bounds, non-default
 * sort, active property filters and unknown keys make the state ineligible for
 * crawlable continuation pages. Presentation-only `view` and default `newest`
 * sort are ignored and stripped, matching the search canonicalization rules.
 * The returned object is a fresh copy in canonical order.
 */
export function discoveryBrowseState(
  state: SearchUrlState | null | undefined,
): SearchUrlState | null {
  if (!state) return null
  const clean: SearchUrlState = {}
  for (const [key, value] of Object.entries(state)) {
    if (value === undefined) continue
    if (
      (key === 'cat' || key === 'city') &&
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value > 0
    ) {
      clean[key] = value
      continue
    }
    if (key === 'view' && value === 'grid') continue
    if (key === 'sort' && value === 'newest') continue
    if (key === 'q' && typeof value === 'string' && value.trim() === '') continue
    if ((key === 'priceFrom' || key === 'priceTo') && typeof value === 'number' && value === 0) {
      continue
    }
    if (FILTER_KEY_PATTERN.test(key) && typeof value === 'string' && value.trim() === '') {
      continue
    }
    return null
  }
  return clean
}

export function isDiscoveryBrowseState(state: SearchUrlState | null | undefined): boolean {
  return discoveryBrowseState(state) !== null
}

/** Reads the legacy `?page=` query value from a raw search string, if present. */
export function legacySearchPageParam(searchStr: string | null | undefined): string | null {
  if (!searchStr) return null
  const query = searchStr.startsWith('?') ? searchStr.slice(1) : searchStr
  return new URLSearchParams(query).get('page')
}

/** First page path for a clean discovery state (existing search landing). */
export function discoveryFirstPagePath(locale: Locale, state: SearchUrlState): string {
  const clean = discoveryBrowseState(state)
  if (!clean) throw new RangeError('Unsupported discovery criteria.')
  return `/${locale}/search${buildSearchQueryString(clean)}`
}

/** Path for one bounded crawlable continuation page (2–4) with canonical criteria query. */
export function discoveryResultsPath(
  locale: Locale,
  page: DiscoveryResultsPage,
  state: SearchUrlState,
): string {
  const clean = discoveryBrowseState(state)
  if (!clean || !isDiscoveryResultsPage(page)) {
    throw new RangeError('Unsupported discovery results page or criteria.')
  }
  return `/${locale}/results/${page}${buildSearchQueryString(clean)}`
}

/** Absolute self-canonical URL for a crawlable continuation page. */
export function discoveryResultsUrl(
  locale: Locale,
  page: DiscoveryResultsPage,
  state: SearchUrlState,
): string {
  return absoluteUrl(discoveryResultsPath(locale, page, state))
}

/** Previous crawlable page URL (page 1 → search landing; 2–4 → results route). */
export function discoveryPreviousPagePath(
  locale: Locale,
  page: DiscoveryResultsPage,
  state: SearchUrlState,
): string {
  if (page === DISCOVERY_RESULTS_MIN_PAGE) {
    const first = discoveryFirstPagePath(locale, state)
    // A preview only shows 12 cards; return to the full first batch instead.
    return browseLandingSlug(state) || curatedCategoryHubSlugForSearch(state)
      ? `${first}&mode=all`
      : first
  }
  const previous: DiscoveryResultsPage = page === 4 ? 3 : 2
  return discoveryResultsPath(locale, previous, state)
}

/** Next bounded continuation page URL, or null at the page-4 cap. */
export function discoveryNextPagePath(
  locale: Locale,
  page: DiscoveryResultsPage,
  state: SearchUrlState,
  hasNext: boolean,
): string | null {
  if (!hasNext || page >= DISCOVERY_RESULTS_MAX_PAGE) return null
  const next: DiscoveryResultsPage | null = page === 2 ? 3 : page === 3 ? 4 : null
  return next === null ? null : discoveryResultsPath(locale, next, state)
}
