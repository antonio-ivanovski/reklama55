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
  getLocalSavedRevision,
  getLocalSnapshot,
  getSavedOwnershipToken,
  isSavedOwnershipCurrent,
  removeSavedAd,
  removeSavedSearch,
  restoreSavedAd,
  restoreSavedSearch,
  saveSearch,
  type SavedOwnershipToken,
  type SavedSearch,
} from '#/lib/local-store'
import type { SearchUrlState } from '#/lib/search-params'

import { runSavedMutation } from './sync'
import { useAlertRemoval, type AlertTargetKind } from './use-alert-removal'

interface SavedActionGuard {
  ownership: SavedOwnershipToken
  revision: number
}

function captureSavedActionGuard(): SavedActionGuard {
  return { ownership: getSavedOwnershipToken(), revision: getLocalSavedRevision() }
}

function isSavedActionGuardCurrent(guard: SavedActionGuard): boolean {
  return isSavedOwnershipCurrent(guard.ownership) && getLocalSavedRevision() === guard.revision
}

export type SavedActionResult =
  | { ok: true; alertRemoved: boolean; alertCleanupFailed?: boolean }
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
 * state if the BFF call fails. Alert cleanup runs only after the core
 * favorite/search delete succeeds and is best-effort, so alerts are never
 * deleted and recreated for rollback.
 */
export function useSavedItemActions(_locale: Locale): SavedItemActions {
  const { authenticated, removeAlertForTarget } = useAlertRemoval()

  async function cleanupAlert(
    kind: AlertTargetKind,
    target: string,
  ): Promise<{ alertRemoved: boolean; alertCleanupFailed?: boolean }> {
    if (!authenticated) return { alertRemoved: false }
    try {
      const removed = await removeAlertForTarget(kind, target)
      return { alertRemoved: removed != null }
    } catch {
      return { alertRemoved: false, alertCleanupFailed: true }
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
      const guard = captureSavedActionGuard()
      if (authenticated) {
        try {
          if (saved) {
            await addFavoriteRequest(ad.id)
          } else {
            await removeFavoriteRequest(ad.id)
          }
        } catch (error) {
          if (isSavedActionGuardCurrent(guard)) {
            if (saved) {
              if (!previous) removeSavedAd(ad.id)
            } else if (previous) {
              restoreSavedAd(previous)
            }
          }
          return { ok: false, errorCode: accountErrorCode(error) }
        }
      }
      if (saved || !authenticated) return { ok: true, alertRemoved: false }
      if (!isSavedActionGuardCurrent(guard)) return { ok: true, alertRemoved: false }
      const cleanup = await cleanupAlert('ad', String(ad.id))
      return { ok: true, ...cleanup }
    })
  }

  async function removeFavorite(adId: number): Promise<SavedActionResult> {
    return runSavedMutation(async () => {
      const previous = getLocalSnapshot().savedAds[String(adId)]
      if (!previous) return { ok: true, alertRemoved: false }
      removeSavedAd(adId)
      const guard = captureSavedActionGuard()
      if (!authenticated) return { ok: true, alertRemoved: false }
      try {
        await removeFavoriteRequest(adId)
      } catch (error) {
        if (isSavedActionGuardCurrent(guard)) restoreSavedAd(previous)
        return { ok: false, errorCode: accountErrorCode(error) }
      }
      if (!isSavedActionGuardCurrent(guard)) return { ok: true, alertRemoved: false }
      const cleanup = await cleanupAlert('ad', String(adId))
      return { ok: true, ...cleanup }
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
      const guard = captureSavedActionGuard()
      if (!authenticated) return { ok: true, saved }
      try {
        await addSavedSearchRequest(canonicalSavedSearchQuery(saved.search))
        return { ok: true, saved }
      } catch (error) {
        if (isSavedActionGuardCurrent(guard)) {
          if (existing) {
            removeSavedSearch(saved.id)
            restoreSavedSearch(existing)
          } else {
            removeSavedSearch(saved.id)
          }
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
      const guard = captureSavedActionGuard()
      if (!authenticated) return { ok: true, alertRemoved: false }

      try {
        const remote = await fetchSavedSearchesRequest()
        const remoteId = findRemoteSavedSearchId(previous, remote.items)
        if (remoteId != null) await removeSavedSearchRequest(remoteId)
      } catch (error) {
        if (isSavedActionGuardCurrent(guard)) restoreSavedSearch(previous)
        return { ok: false, errorCode: accountErrorCode(error) }
      }
      if (!isSavedActionGuardCurrent(guard)) return { ok: true, alertRemoved: false }
      const cleanup = await cleanupAlert('search', canonicalSavedSearchQuery(previous.search))
      return { ok: true, ...cleanup }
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
