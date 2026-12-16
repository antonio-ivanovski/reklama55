import type { AccountSavedSearch } from './account'
import type { AdSummary, Locale } from './domain'
import type { SavedAd, SavedSearch } from './local-store'
import { buildSearchQueryString, parseSearchUrl, type SearchUrlState } from './search-params'

/**
 * Canonical flat query string stored upstream in `AddToSaveSearch`
 * (`token` + `queryString`). Paging and display view are never part of a saved
 * search; filters stay as `f<id>=<value>` keys.
 */
export function canonicalSavedSearchQuery(search: SearchUrlState): string {
  const state: SearchUrlState = { ...search }
  delete state.page
  delete state.view
  return buildSearchQueryString(state).replace(/^\?/, '')
}

/** Tolerant parser for saved search query strings (with or without `?`). */
export function parseSavedSearchQuery(queryString: string): SearchUrlState {
  const raw = queryString.trim().replace(/^\?/, '')
  const parsed: Record<string, string> = {}
  if (raw) {
    const params = new URLSearchParams(raw)
    for (const [key, value] of params) {
      if (!(key in parsed)) parsed[key] = value
    }
  }
  return parseSearchUrl(parsed)
}

export function localSavedSearchQuery(saved: SavedSearch): string {
  return canonicalSavedSearchQuery(saved.search)
}

export function favoriteIdsToPush(
  localIds: readonly number[],
  remoteIds: readonly number[],
): number[] {
  const remote = new Set(remoteIds)
  const seen = new Set<number>()
  const out: number[] = []
  for (const id of localIds) {
    if (!Number.isInteger(id) || id <= 0 || remote.has(id) || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

/**
 * Local saved searches whose canonical query string is not yet stored in the
 * account. Empty query strings (no criteria) are not pushed.
 */
export function savedSearchesToPush(
  localSearches: readonly SavedSearch[],
  remote: readonly AccountSavedSearch[],
): Array<{ saved: SavedSearch; queryString: string }> {
  const remoteQueries = new Set(remote.map((item) => canonicalizeRemoteQuery(item.queryString)))
  const pushedQueries = new Set<string>()
  const out: Array<{ saved: SavedSearch; queryString: string }> = []
  for (const saved of localSearches) {
    const queryString = localSavedSearchQuery(saved)
    if (!queryString || remoteQueries.has(queryString) || pushedQueries.has(queryString)) continue
    pushedQueries.add(queryString)
    out.push({ saved, queryString })
  }
  return out
}

function canonicalizeRemoteQuery(queryString: string): string {
  const trimmed = queryString.trim().replace(/^\?/, '')
  if (!trimmed) return ''
  return canonicalSavedSearchQuery(parseSavedSearchQuery(trimmed))
}

/** Remote saved searches that do not yet exist locally (matched canonically). */
export function remoteSearchesMissingLocally(
  remote: readonly AccountSavedSearch[],
  localSearches: readonly SavedSearch[],
): Array<{ remote: AccountSavedSearch; queryString: string; search: SearchUrlState }> {
  const localQueries = new Set(localSearches.map(localSavedSearchQuery))
  const seen = new Set<string>()
  const out: Array<{ remote: AccountSavedSearch; queryString: string; search: SearchUrlState }> = []
  for (const item of remote) {
    const queryString = canonicalizeRemoteQuery(item.queryString)
    if (queryString) {
      if (localQueries.has(queryString) || seen.has(queryString)) continue
      seen.add(queryString)
      out.push({ remote: item, queryString, search: parseSavedSearchQuery(queryString) })
      continue
    }
    // Preserve empty/legacy non-canonical entries? Keep them keyed by raw id only if
    // truly empty; an empty saved search cannot be reopened meaningfully, skip it.
  }
  return out
}

/** Picks a remote saved-search id matching a local search (canonical query match). */
export function findRemoteSavedSearchId(
  saved: SavedSearch,
  remote: readonly AccountSavedSearch[],
): number | null {
  const query = localSavedSearchQuery(saved)
  if (!query) return null
  return remote.find((item) => canonicalizeRemoteQuery(item.queryString) === query)?.id ?? null
}

export function autoSavedSearchLabel(search: SearchUrlState, locale: Locale): string {
  const mk = locale === 'mk'
  const parts: string[] = []
  if (search.q?.trim()) parts.push(`„${search.q.trim().slice(0, 40)}“`)
  if (search.priceFrom) parts.push(`≥ €${search.priceFrom}`)
  if (search.priceTo) parts.push(`≤ €${search.priceTo}`)
  if (parts.length > 0) return parts.join(' · ').slice(0, 80)
  if (search.cat) {
    return mk ? `Категорија #${search.cat}` : `Category #${search.cat}`
  }
  return mk ? 'Зачувано пребарување' : 'Saved search'
}

export interface SavedReconcileInput {
  localSavedAds: Record<string, SavedAd>
  localSavedSearches: Record<string, SavedSearch>
  remoteFavorites: readonly AdSummary[]
  remoteSearches: readonly AccountSavedSearch[]
  locale: Locale
  nowIso: string
  newSearchId: () => string
  /** Locally added favorites awaiting remote confirmation (see reconcile semantics). */
  pendingSavedAdIds?: readonly number[]
  /** Locally added saved searches awaiting remote confirmation, keyed by local id. */
  pendingSavedSearchIds?: readonly string[]
}

export interface SavedReconcileResult {
  savedAds: Record<string, SavedAd>
  savedSearches: Record<string, SavedSearch>
}

/**
 * Mirrors the signed-in account's favorites and saved searches into the local
 * store. Local-only metadata (notes, collections, label) survives for entries
 * that still exist remotely; entries previously mirrored from the account but
 * missing remotely are removed as intentional remote deletions.
 *
 * Local-only additions explicitly listed as pending (for example saved before
 * the session resolved or before their write-through completed) are preserved
 * even when they are not in the remote snapshot yet. Passing an explicit
 * pending list avoids treating every local-only entry as pending, which would
 * resurrect remote deletions forever.
 */
export function reconcileSavedState(input: SavedReconcileInput): SavedReconcileResult {
  const savedAds: Record<string, SavedAd> = {}
  for (const ad of input.remoteFavorites) {
    const key = String(ad.id)
    if (Object.hasOwn(savedAds, key)) continue
    const existing = input.localSavedAds[key]
    savedAds[key] = existing
      ? { ...existing, ad }
      : { ad, note: '', collectionIds: [], savedAt: input.nowIso }
  }
  for (const id of input.pendingSavedAdIds ?? []) {
    const key = String(id)
    if (Object.hasOwn(savedAds, key)) continue
    const existing = input.localSavedAds[key]
    if (existing) savedAds[key] = existing
  }

  const remoteByQuery = new Map<string, SearchUrlState>()
  for (const item of input.remoteSearches) {
    const query = canonicalizeRemoteQuery(item.queryString)
    if (!query || remoteByQuery.has(query)) continue
    remoteByQuery.set(query, parseSavedSearchQuery(query))
  }
  const pendingSearchIds = new Set(input.pendingSavedSearchIds ?? [])

  const savedSearches: Record<string, SavedSearch> = {}
  const matchedRemote = new Set<string>()
  for (const local of Object.values(input.localSavedSearches)) {
    const query = localSavedSearchQuery(local)
    if (!query) {
      // Searches without criteria cannot round-trip upstream; keep them local-only.
      savedSearches[local.id] = local
      continue
    }
    if (!remoteByQuery.has(query)) {
      if (pendingSearchIds.has(local.id)) savedSearches[local.id] = local
      continue
    }
    if (matchedRemote.has(query)) continue
    matchedRemote.add(query)
    savedSearches[local.id] = local
  }
  for (const [query, search] of remoteByQuery) {
    if (matchedRemote.has(query)) continue
    const id = input.newSearchId()
    savedSearches[id] = {
      id,
      label: autoSavedSearchLabel(search, input.locale),
      search,
      createdAt: input.nowIso,
    }
  }

  return { savedAds, savedSearches }
}
