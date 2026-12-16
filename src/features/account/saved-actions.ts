import {
  accountErrorCode,
  addFavoriteRequest,
  addSavedSearchRequest,
  fetchSavedSearchesRequest,
  removeFavoriteRequest,
  removeSavedSearchRequest,
} from '#/lib/account-client'
import { canonicalSavedSearchQuery, findRemoteSavedSearchId } from '#/lib/account-sync'
import type { AdSummary, Locale } from '#/lib/domain'
import {
  addSavedAd,
  getLocalSnapshot,
  removeSavedAd,
  removeSavedSearch,
  restoreSavedAd,
  restoreSavedSearch,
  saveSearch,
  type SavedSearch,
} from '#/lib/local-store'
import type { AlertSubscription } from '#/lib/notifications'
import type { SearchUrlState } from '#/lib/search-params'

import { runSavedMutation } from './sync'
import { useAlertRemoval } from './use-alert-removal'

export type SavedActionResult =
  | { ok: true; alertRemoved: boolean }
  | { ok: false; errorCode: string }

export type SavedSearchActionResult =
  | { ok: true; saved: SavedSearch }
  | { ok: false; errorCode: string }

export interface SavedItemActions {
  authenticated: boolean
  setFavorite: (ad: AdSummary, saved: boolean) => Promise<SavedActionResult>
  removeFavorite: (adId: number) => Promise<SavedActionResult>
  saveSearch: (label: string, search: SearchUrlState) => Promise<SavedSearchActionResult>
  removeSearch: (saved: SavedSearch) => Promise<SavedActionResult>
}

/**
 * Shared local-first saved item mutations: update the device store immediately,
 * write through to the account when signed in, and restore the previous local
 * state (and any matching alert) if the BFF call fails.
 */
export function useSavedItemActions(locale: Locale): SavedItemActions {
  const { authenticated, removeAlertForTarget, restoreAlert } = useAlertRemoval()

  async function restoreAlertBestEffort(removed: AlertSubscription | null): Promise<void> {
    if (!removed) return
    try {
      await restoreAlert(removed, locale)
    } catch {
      // Best-effort alert rollback; the saved-item error is still surfaced.
    }
  }

  async function setFavorite(ad: AdSummary, saved: boolean): Promise<SavedActionResult> {
    return runSavedMutation(async () => {
      const previous = getLocalSnapshot().savedAds[String(ad.id)]
      if (saved) {
        if (!previous) addSavedAd(ad)
      } else if (previous) {
        removeSavedAd(ad.id)
      }
      if (!authenticated) return { ok: true, alertRemoved: false }

      let removedAlert: AlertSubscription | null = null
      try {
        if (saved) {
          await addFavoriteRequest(ad.id)
        } else {
          removedAlert = await removeAlertForTarget('ad', String(ad.id))
          try {
            await removeFavoriteRequest(ad.id)
          } catch (cause) {
            await restoreAlertBestEffort(removedAlert)
            throw cause
          }
        }
        return { ok: true, alertRemoved: Boolean(removedAlert) }
      } catch (error) {
        if (saved) {
          if (!previous) removeSavedAd(ad.id)
        } else if (previous) {
          restoreSavedAd(previous)
        }
        return { ok: false, errorCode: accountErrorCode(error) }
      }
    })
  }

  async function removeFavorite(adId: number): Promise<SavedActionResult> {
    return runSavedMutation(async () => {
      const previous = getLocalSnapshot().savedAds[String(adId)]
      if (!previous) return { ok: true, alertRemoved: false }
      removeSavedAd(adId)
      if (!authenticated) return { ok: true, alertRemoved: false }

      let removedAlert: AlertSubscription | null = null
      try {
        removedAlert = await removeAlertForTarget('ad', String(adId))
        try {
          await removeFavoriteRequest(adId)
        } catch (cause) {
          await restoreAlertBestEffort(removedAlert)
          throw cause
        }
        return { ok: true, alertRemoved: Boolean(removedAlert) }
      } catch (error) {
        restoreSavedAd(previous)
        return { ok: false, errorCode: accountErrorCode(error) }
      }
    })
  }

  async function createSavedSearch(
    label: string,
    search: SearchUrlState,
  ): Promise<SavedSearchActionResult> {
    return runSavedMutation(async () => {
      const canonicalQuery = canonicalSavedSearchQuery(search)
      const existing = Object.values(getLocalSnapshot().savedSearches).find(
        (entry) => canonicalSavedSearchQuery(entry.search) === canonicalQuery,
      )
      const saved = saveSearch(label, search)
      if (!authenticated) return { ok: true, saved }
      try {
        await addSavedSearchRequest(canonicalSavedSearchQuery(saved.search))
        return { ok: true, saved }
      } catch (error) {
        if (existing) {
          removeSavedSearch(saved.id)
          restoreSavedSearch(existing)
        } else {
          removeSavedSearch(saved.id)
        }
        return { ok: false, errorCode: accountErrorCode(error) }
      }
    })
  }

  async function deleteSavedSearch(saved: SavedSearch): Promise<SavedActionResult> {
    return runSavedMutation(async () => {
      const snapshotEntry = getLocalSnapshot().savedSearches[saved.id]
      const previous = snapshotEntry ?? saved
      removeSavedSearch(previous.id)
      if (!authenticated) return { ok: true, alertRemoved: false }

      let removedAlert: AlertSubscription | null = null
      try {
        removedAlert = await removeAlertForTarget(
          'search',
          canonicalSavedSearchQuery(previous.search),
        )
        try {
          const remote = await fetchSavedSearchesRequest()
          const remoteId = findRemoteSavedSearchId(previous, remote.items)
          if (remoteId != null) await removeSavedSearchRequest(remoteId)
        } catch (cause) {
          await restoreAlertBestEffort(removedAlert)
          throw cause
        }
        return { ok: true, alertRemoved: Boolean(removedAlert) }
      } catch (error) {
        restoreSavedSearch(previous)
        return { ok: false, errorCode: accountErrorCode(error) }
      }
    })
  }

  return {
    authenticated,
    setFavorite,
    removeFavorite,
    saveSearch: createSavedSearch,
    removeSearch: deleteSavedSearch,
  }
}
