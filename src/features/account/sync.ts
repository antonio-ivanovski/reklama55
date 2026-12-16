import type { QueryClient } from '@tanstack/react-query'

import {
  accountKeys,
  addFavoriteRequest,
  addSavedSearchRequest,
  fetchFavoritesRequest,
  fetchSavedSearchesRequest,
} from '#/lib/account-client'
import {
  autoSavedSearchLabel,
  favoriteIdsToPush,
  remoteSearchesMissingLocally,
  savedSearchesToPush,
} from '#/lib/account-sync'
import type { Locale } from '#/lib/domain'
import {
  addSavedAd,
  ensureLocalStoreHydrated,
  getLocalSnapshot,
  saveSearch,
} from '#/lib/local-store'

export interface AccountSyncOutcome {
  pushedFavorites: number
  pulledFavorites: number
  pushedSearches: number
  pulledSearches: number
}

/**
 * Two-way merge between the device store and the signed-in Reklama5 account.
 * Local-only favorites and saved searches are pushed; account-only ones are
 * pulled into the device store. Matching is canonical (no duplicates).
 */
export async function syncAccountWithLocal(
  locale: Locale,
  queryClient: QueryClient,
): Promise<AccountSyncOutcome> {
  await ensureLocalStoreHydrated()
  const [favorites, searches] = await Promise.all([
    fetchFavoritesRequest(),
    fetchSavedSearchesRequest(),
  ])

  let snapshot = getLocalSnapshot()
  const localFavoriteIds = Object.keys(snapshot.savedAds)
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0)
  const favoriteIdsToAdd = favoriteIdsToPush(
    localFavoriteIds,
    favorites.items.map((ad) => ad.id),
  )
  for (const id of favoriteIdsToAdd) await addFavoriteRequest(id)

  let pulledFavorites = 0
  for (const ad of favorites.items) {
    if (snapshot.savedAds[String(ad.id)]) continue
    addSavedAd(ad)
    pulledFavorites += 1
  }

  snapshot = getLocalSnapshot()
  const searchesToAdd = savedSearchesToPush(Object.values(snapshot.savedSearches), searches.items)
  let remoteSearches = searches.items
  for (const item of searchesToAdd) {
    const result = await addSavedSearchRequest(item.queryString)
    remoteSearches = result.items
  }

  snapshot = getLocalSnapshot()
  const remoteToPull = remoteSearchesMissingLocally(
    remoteSearches,
    Object.values(snapshot.savedSearches),
  )
  let pulledSearches = 0
  for (const item of remoteToPull) {
    saveSearch(autoSavedSearchLabel(item.search, locale), item.search)
    pulledSearches += 1
  }

  void queryClient.invalidateQueries({ queryKey: accountKeys.favorites, exact: true })
  void queryClient.invalidateQueries({ queryKey: accountKeys.savedSearches, exact: true })

  return {
    pushedFavorites: favoriteIdsToAdd.length,
    pulledFavorites,
    pushedSearches: searchesToAdd.length,
    pulledSearches,
  }
}
