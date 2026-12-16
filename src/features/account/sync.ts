import {
  addFavoriteRequest,
  addSavedSearchRequest,
  fetchFavoritesRequest,
  fetchSavedSearchesRequest,
} from '#/lib/account-client'
import { favoriteIdsToPush, reconcileSavedState, savedSearchesToPush } from '#/lib/account-sync'
import type { Locale } from '#/lib/domain'
import {
  applySavedSyncResult,
  ensureLocalStoreHydrated,
  getLocalSavedRevision,
  getLocalSnapshot,
} from '#/lib/local-store'

let inFlight: Promise<boolean> | null = null
let pendingMutations = 0

/** Tracks write-through saved mutations so background reconcile never races them. */
export async function runSavedMutation<T>(operation: () => Promise<T>): Promise<T> {
  pendingMutations += 1
  try {
    return await operation()
  } finally {
    pendingMutations -= 1
  }
}

export function hasPendingSavedMutations(): boolean {
  return pendingMutations > 0
}

function createSavedSearchId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    // Fall through to the non-cryptographic id generator below.
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function localFavoriteIds(): number[] {
  return Object.keys(getLocalSnapshot().savedAds)
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0)
}

async function performSync(locale: Locale, userId: number): Promise<boolean> {
  await ensureLocalStoreHydrated()
  if (pendingMutations > 0) return false

  const initial = getLocalSnapshot()
  const firstLink = initial.linkedAccountId !== userId
  const revision = getLocalSavedRevision()
  const unchanged = () => pendingMutations === 0 && getLocalSavedRevision() === revision

  try {
    let favorites = await fetchFavoritesRequest()
    let remoteSearches = (await fetchSavedSearchesRequest()).items
    if (!unchanged()) return false

    if (firstLink) {
      const favoriteIds = favoriteIdsToPush(
        localFavoriteIds(),
        favorites.items.map((ad) => ad.id),
      )
      for (const id of favoriteIds) await addFavoriteRequest(id)
      if (favoriteIds.length > 0) {
        if (!unchanged()) return false
        favorites = await fetchFavoritesRequest()
      }

      const searchesToPush = savedSearchesToPush(
        Object.values(getLocalSnapshot().savedSearches),
        remoteSearches,
      )
      for (const item of searchesToPush) {
        const result = await addSavedSearchRequest(item.queryString)
        remoteSearches = result.items
      }
    }

    if (!unchanged()) return false
    const latest = getLocalSnapshot()
    const reconciled = reconcileSavedState({
      localSavedAds: latest.savedAds,
      localSavedSearches: latest.savedSearches,
      remoteFavorites: favorites.items,
      remoteSearches,
      locale,
      nowIso: new Date().toISOString(),
      newSearchId: createSavedSearchId,
    })
    applySavedSyncResult({
      savedAds: reconciled.savedAds,
      savedSearches: reconciled.savedSearches,
      linkedAccountId: userId,
    })
    return true
  } catch {
    return false
  }
}

/**
 * Automatic background reconcile for signed-in saved items. First link merges
 * local guest items into the account; afterwards the account is authoritative.
 * Failures are silent and retried on the next trigger.
 */
export function syncSavedItems(locale: Locale, userId: number): Promise<boolean> {
  if (inFlight) return inFlight
  inFlight = performSync(locale, userId)
    .catch(() => false)
    .finally(() => {
      inFlight = null
    })
  return inFlight
}
