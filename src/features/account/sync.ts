import type { AccountSavedSearch } from '#/lib/account'
import {
  addFavoriteRequest,
  addSavedSearchRequest,
  fetchFavoritesRequest,
  fetchSavedSearchesRequest,
} from '#/lib/account-client'
import {
  canonicalSavedSearchQuery,
  favoriteIdsToPush,
  localSavedSearchQuery,
  parseSavedSearchQuery,
  reconcileSavedState,
  savedSearchesToPush,
} from '#/lib/account-sync'
import type { Locale } from '#/lib/domain'
import {
  applySavedSyncResult,
  detachAccountSavedState,
  ensureLocalStoreHydrated,
  getLocalSavedRevision,
  getLocalSnapshot,
  getSavedOwnershipToken,
  isSavedOwnershipCurrent,
  registerLocalStoreResetListener,
  type LocalSnapshot,
  type SavedOwnershipToken,
  type SavedSearch,
} from '#/lib/local-store'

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

// ---------------------------------------------------------------------------
// Sync status (external store for SavedPage)
// ---------------------------------------------------------------------------

export type SavedSyncStatusKind = 'idle' | 'syncing' | 'synced' | 'error'

export interface SavedSyncStatusSnapshot {
  userId: number | null
  status: SavedSyncStatusKind
}

const IDLE_STATUS: SavedSyncStatusSnapshot = Object.freeze({ userId: null, status: 'idle' })
let statusSnapshot: SavedSyncStatusSnapshot = IDLE_STATUS
const statusListeners = new Set<() => void>()

function publishStatus(next: SavedSyncStatusSnapshot): void {
  if (statusSnapshot.userId === next.userId && statusSnapshot.status === next.status) return
  statusSnapshot = next
  for (const listener of Array.from(statusListeners)) {
    try {
      listener()
    } catch {
      // A failing listener must not prevent the remaining listeners from running.
    }
  }
}

export function subscribeSavedSyncStatus(listener: () => void): () => void {
  statusListeners.add(listener)
  return () => {
    statusListeners.delete(listener)
  }
}

export function getSavedSyncStatusSnapshot(): SavedSyncStatusSnapshot {
  return statusSnapshot
}

export function getServerSavedSyncStatusSnapshot(): SavedSyncStatusSnapshot {
  return IDLE_STATUS
}

// ---------------------------------------------------------------------------
// Active account lifecycle & in-flight coordination
// ---------------------------------------------------------------------------

interface ActiveSyncAccount {
  initialized: boolean
  userId: number | null
  generation: number
}

interface InFlightSync {
  generation: number
  promise: Promise<boolean>
}

let activeSyncAccount: ActiveSyncAccount = {
  initialized: false,
  userId: null,
  generation: 0,
}
const inFlight = new Map<number, InFlightSync>()

function isValidAccountId(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

/**
 * Records the resolved session account (or null for guests/unresolved session).
 * Any change bumps the sync generation so older in-flight results are ignored.
 */
export function setActiveSavedSyncAccount(userId: number | null): void {
  const normalized = isValidAccountId(userId) ? userId : null
  if (activeSyncAccount.initialized && activeSyncAccount.userId === normalized) return
  activeSyncAccount = {
    initialized: true,
    userId: normalized,
    generation: activeSyncAccount.generation + 1,
  }
  publishStatus({ userId: normalized, status: 'idle' })
}

function isCurrentSyncAccount(userId: number, generation: number): boolean {
  if (activeSyncAccount.generation !== generation) return false
  if (activeSyncAccount.initialized && activeSyncAccount.userId !== userId) return false
  return true
}

function canStartSyncFor(userId: number, generation: number): boolean {
  if (activeSyncAccount.generation !== generation) return false
  if (activeSyncAccount.initialized && activeSyncAccount.userId !== userId) return false
  return true
}

// ---------------------------------------------------------------------------
// Sync implementation
// ---------------------------------------------------------------------------

type SyncOutcome = 'synced' | 'failed' | 'aborted'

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

function canonicalRemoteQuery(queryString: string): string {
  const trimmed = queryString.trim().replace(/^\?/, '')
  if (!trimmed) return ''
  return canonicalSavedSearchQuery(parseSavedSearchQuery(trimmed))
}

function remainingPendingAds(
  pendingKeys: readonly string[],
  localAds: LocalSnapshot['savedAds'],
  remoteFavorites: readonly { id: number }[],
): Record<string, true> {
  const remoteIds = new Set(remoteFavorites.map((ad) => String(ad.id)))
  const remaining: Record<string, true> = {}
  for (const key of pendingKeys) {
    if (Object.hasOwn(localAds, key) && !remoteIds.has(key)) remaining[key] = true
  }
  return remaining
}

function remainingPendingSearches(
  pendingIds: readonly string[],
  localSearches: Record<string, SavedSearch>,
  remoteSearches: readonly AccountSavedSearch[],
): Record<string, true> {
  const remoteQueries = new Set<string>()
  for (const item of remoteSearches) {
    const query = canonicalRemoteQuery(item.queryString)
    if (query) remoteQueries.add(query)
  }
  const remaining: Record<string, true> = {}
  for (const id of pendingIds) {
    const local = localSearches[id]
    if (!local) continue
    const query = localSavedSearchQuery(local)
    // Empty searches cannot be pushed upstream; stop retrying them.
    if (!query) continue
    if (remoteQueries.has(query)) continue
    remaining[id] = true
  }
  return remaining
}

async function performSync(
  locale: Locale,
  userId: number,
  generation: number,
): Promise<SyncOutcome> {
  try {
    await ensureLocalStoreHydrated()
    if (!isCurrentSyncAccount(userId, generation)) return 'aborted'
    const hydrated = getLocalSnapshot()
    if (hydrated.linkedAccountId !== null && hydrated.linkedAccountId !== userId) {
      // Never treat another account's mirrored saved items as guest state.
      detachAccountSavedState()
    }
    if (!isCurrentSyncAccount(userId, generation)) return 'aborted'
    if (pendingMutations > 0) return 'aborted'

    const ownership: SavedOwnershipToken = getSavedOwnershipToken()
    const initial = getLocalSnapshot()
    const firstLink = initial.linkedAccountId !== userId
    const revision = getLocalSavedRevision()
    const stillValid = () =>
      pendingMutations === 0 &&
      getLocalSavedRevision() === revision &&
      isCurrentSyncAccount(userId, generation) &&
      isSavedOwnershipCurrent(ownership)

    let favorites = await fetchFavoritesRequest()
    if (!stillValid()) return 'aborted'
    let remoteSearches = (await fetchSavedSearchesRequest()).items
    if (!stillValid()) return 'aborted'

    if (firstLink) {
      const favoriteIds = favoriteIdsToPush(
        localFavoriteIds(),
        favorites.items.map((ad) => ad.id),
      )
      for (const id of favoriteIds) {
        if (!stillValid()) return 'aborted'
        // oxlint-disable-next-line eslint/no-await-in-loop -- pushes stay sequential so an abort stops later writes
        await addFavoriteRequest(id)
      }
      if (favoriteIds.length > 0) {
        if (!stillValid()) return 'aborted'
        favorites = await fetchFavoritesRequest()
      }

      const searchesToPush = savedSearchesToPush(
        Object.values(getLocalSnapshot().savedSearches),
        remoteSearches,
      )
      for (const item of searchesToPush) {
        if (!stillValid()) return 'aborted'
        // oxlint-disable-next-line eslint/no-await-in-loop -- sequential so each response advances the remote list
        const result = await addSavedSearchRequest(item.queryString)
        remoteSearches = result.items
      }
    } else {
      // Already linked: push only explicit local additions (e.g. a save made
      // before the session resolved) so remote deletions are not resurrected.
      const pendingAdIds = Object.keys(initial.pendingSavedAds)
        .map(Number)
        .filter((id) => isValidAccountId(id) && Object.hasOwn(initial.savedAds, String(id)))
      const remoteFavoriteIds = new Set(favorites.items.map((ad) => ad.id))
      const adsToPush = pendingAdIds.filter((id) => !remoteFavoriteIds.has(id))
      for (const id of adsToPush) {
        if (!stillValid()) return 'aborted'
        // oxlint-disable-next-line eslint/no-await-in-loop -- pushes stay sequential so an abort stops later writes
        await addFavoriteRequest(id)
      }
      if (adsToPush.length > 0) {
        if (!stillValid()) return 'aborted'
        favorites = await fetchFavoritesRequest()
      }

      const pendingSearchEntries = Object.keys(initial.pendingSavedSearches)
        .map((id) => initial.savedSearches[id])
        .filter((entry): entry is SavedSearch => entry !== undefined)
      const searchesToPush = savedSearchesToPush(pendingSearchEntries, remoteSearches)
      for (const item of searchesToPush) {
        if (!stillValid()) return 'aborted'
        // oxlint-disable-next-line eslint/no-await-in-loop -- sequential so each response advances the remote list
        const result = await addSavedSearchRequest(item.queryString)
        remoteSearches = result.items
      }
    }

    if (!stillValid()) return 'aborted'
    const latest = getLocalSnapshot()
    const pendingAdKeys = Object.keys(latest.pendingSavedAds)
    const pendingSearchIds = Object.keys(latest.pendingSavedSearches)
    const reconciled = reconcileSavedState({
      localSavedAds: latest.savedAds,
      localSavedSearches: latest.savedSearches,
      remoteFavorites: favorites.items,
      remoteSearches,
      locale,
      nowIso: new Date().toISOString(),
      newSearchId: createSavedSearchId,
      pendingSavedAdIds: pendingAdKeys
        .map(Number)
        .filter((id) => isValidAccountId(id) && Object.hasOwn(latest.savedAds, String(id))),
      pendingSavedSearchIds: pendingSearchIds.filter((id) =>
        Object.hasOwn(latest.savedSearches, id),
      ),
    })
    if (!stillValid()) return 'aborted'
    const applied = applySavedSyncResult({
      savedAds: reconciled.savedAds,
      savedSearches: reconciled.savedSearches,
      linkedAccountId: userId,
      pendingSavedAds: remainingPendingAds(pendingAdKeys, latest.savedAds, favorites.items),
      pendingSavedSearches: remainingPendingSearches(
        pendingSearchIds,
        latest.savedSearches,
        remoteSearches,
      ),
      expectedOwnership: ownership,
    })
    if (!applied) return 'aborted'
    return 'synced'
  } catch {
    return 'failed'
  }
}

async function executeSync(locale: Locale, userId: number, generation: number): Promise<boolean> {
  if (!isCurrentSyncAccount(userId, generation)) return false
  publishStatus({ userId, status: 'syncing' })
  const outcome = await performSync(locale, userId, generation)
  if (!isCurrentSyncAccount(userId, generation)) return false
  if (outcome === 'synced') {
    publishStatus({ userId, status: 'synced' })
    return true
  }
  if (outcome === 'failed') {
    publishStatus({ userId, status: 'error' })
    return false
  }
  publishStatus({ userId, status: 'idle' })
  return false
}

/**
 * Automatic background reconcile for signed-in saved items. First link merges
 * guest items into the account; afterwards the account is authoritative while
 * explicit pending local additions are pushed/retained. Results are keyed by
 * user and generation, and verified against session + ownership before apply.
 */
export function syncSavedItems(locale: Locale, userId: number): Promise<boolean> {
  if (!isValidAccountId(userId)) return Promise.resolve(false)
  const generation = activeSyncAccount.generation
  if (!canStartSyncFor(userId, generation)) return Promise.resolve(false)
  const existing = inFlight.get(userId)
  if (existing && existing.generation === generation) return existing.promise
  const entry: InFlightSync = { generation, promise: Promise.resolve(false) }
  const promise = executeSync(locale, userId, generation).finally(() => {
    if (inFlight.get(userId) === entry) inFlight.delete(userId)
  })
  entry.promise = promise
  inFlight.set(userId, entry)
  return promise
}

/** Resets sync coordination for tests; registered with local-store resets. */
export function resetSavedSyncStateForTests(): void {
  activeSyncAccount = {
    initialized: false,
    userId: null,
    generation: activeSyncAccount.generation + 1,
  }
  inFlight.clear()
  pendingMutations = 0
  publishStatus(IDLE_STATUS)
}

registerLocalStoreResetListener(resetSavedSyncStateForTests)
