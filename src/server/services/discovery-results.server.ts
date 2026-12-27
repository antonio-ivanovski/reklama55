import {
  discoveryBrowseState,
  parseDiscoveryResultsPage,
  type DiscoveryResultsPage,
} from '#/lib/discovery-pagination'
import type { SearchPageResult, Taxonomy } from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
import type { SearchUrlState } from '#/lib/search-params'

import {
  loadMoreSearchPageData,
  loadSearchPageViewData,
  type SearchPageViewData,
} from './search.server'

export interface DiscoveryResultsPageData {
  page: DiscoveryResultsPage
  state: SearchUrlState
  result: SearchPageResult
  taxonomy: Taxonomy
  filterSchema: FilterSchema
}

function hasVisibleAds(result: SearchPageResult): boolean {
  return result.timeline.some((entry) => entry.kind === 'ad')
}

function collectVisibleIds(result: SearchPageResult, seen: Set<number>): void {
  for (const entry of result.timeline) {
    if (entry.kind === 'ad') seen.add(entry.ad.id)
  }
}

/** Removes ads already shown on an earlier SSR page so continuation pages stay distinct. */
function withoutSeenAds(result: SearchPageResult, seen: ReadonlySet<number>): SearchPageResult {
  const timeline = result.timeline.filter((entry) => entry.kind !== 'ad' || !seen.has(entry.ad.id))
  if (timeline.length === result.timeline.length) return result
  return { ...result, timeline }
}

/**
 * Loads one bounded crawlable continuation page (2–4) for a clean discovery
 * state. Pages follow the same criteria-bound cursor stream as Load more, so
 * each page continues exactly where the previous 45-item batch ended (no raw
 * upstream page offset replay or overlap). Listings repeated by upstream on a
 * later source page are dropped when they already appeared on an earlier SSR
 * page, matching the append dedupe of Load more. The walk is capped at four
 * stream batches; repeated upstream source pages stay in the existing 90s page
 * cache.
 */
export async function loadDiscoveryResultsPageData(input: {
  state: SearchUrlState
  page: number
}): Promise<DiscoveryResultsPageData | null> {
  const page = parseDiscoveryResultsPage(input.page)
  const clean = discoveryBrowseState(input.state)
  if (page === null || !clean) return null

  const first: SearchPageViewData = await loadSearchPageViewData(clean)
  const state = first.state
  let current = first.result
  const seenIds = new Set<number>()
  collectVisibleIds(current, seenIds)

  for (let currentPage = 2; currentPage <= page; currentPage += 1) {
    const cursor = current.nextCursor
    if (!cursor) return null
    // oxlint-disable-next-line eslint/no-await-in-loop -- each cursor depends on the previous page result
    const next = await loadMoreSearchPageData({ state, cursor })
    if (!next.ok) return null
    const fresh = withoutSeenAds(next.result, seenIds)
    collectVisibleIds(next.result, seenIds)
    if (!hasVisibleAds(fresh)) return null
    if (currentPage === page) {
      return {
        page,
        state,
        result: fresh,
        taxonomy: first.taxonomy,
        filterSchema: first.filterSchema,
      }
    }
    current = next.result
  }

  return null
}
