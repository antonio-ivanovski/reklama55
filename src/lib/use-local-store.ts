import { useEffect, useSyncExternalStore } from 'react'

import type { LocalPersistenceSnapshot, LocalSnapshot } from './local-store'
import {
  ensureLocalStoreHydrated,
  getLocalPersistenceSnapshot,
  getLocalSnapshot,
  getServerLocalPersistenceSnapshot,
  getServerLocalSnapshot,
  subscribeLocalPersistence,
  subscribeLocalStore,
} from './local-store'

function useEnsureLocalStoreHydrated(): void {
  useEffect(() => {
    void ensureLocalStoreHydrated()
  }, [])
}

/**
 * Subscribes to the local-first store. The server/hydration render uses the
 * unhydrated empty snapshot, then hydration fills storage on mount.
 */
export function useLocalStore(): LocalSnapshot {
  const snapshot = useSyncExternalStore(
    subscribeLocalStore,
    getLocalSnapshot,
    getServerLocalSnapshot,
  )

  useEnsureLocalStoreHydrated()

  return snapshot
}

/**
 * Narrow subscription to whether local storage finished hydrating. Avoids
 * rerendering list items when unrelated saved/compare/currency state changes.
 */
export function useLocalStoreHydrated(): boolean {
  useEnsureLocalStoreHydrated()
  return useSyncExternalStore(
    subscribeLocalStore,
    () => getLocalSnapshot().hydrated,
    () => getServerLocalSnapshot().hydrated,
  )
}

/** Narrow subscription to the persisted display currency preference. */
export function useLocalDisplayCurrency(): LocalSnapshot['displayCurrency'] {
  useEnsureLocalStoreHydrated()
  return useSyncExternalStore(
    subscribeLocalStore,
    () => getLocalSnapshot().displayCurrency ?? 'EUR',
    () => getServerLocalSnapshot().displayCurrency ?? 'EUR',
  )
}

/** Narrow subscription to whether one ad is saved locally. */
export function useIsAdSaved(adId: number | string): boolean {
  useEnsureLocalStoreHydrated()
  const key = String(adId)
  return useSyncExternalStore(
    subscribeLocalStore,
    () => Object.hasOwn(getLocalSnapshot().savedAds, key),
    () => false,
  )
}

/** Narrow subscription to whether one ad is queued for comparison. */
export function useIsAdInCompare(adId: number | string): boolean {
  useEnsureLocalStoreHydrated()
  const key = String(adId)
  return useSyncExternalStore(
    subscribeLocalStore,
    () => getLocalSnapshot().compare.some((entry) => String(entry.id) === key),
    () => false,
  )
}

/**
 * Narrow subscription to the compare queue. The store keeps the compare array
 * referentially stable across unrelated changes, so list items do not rerender
 * when saved items or currency change.
 */
export function useCompareEntries(): LocalSnapshot['compare'] {
  useEnsureLocalStoreHydrated()
  return useSyncExternalStore(
    subscribeLocalStore,
    () => getLocalSnapshot().compare,
    () => getServerLocalSnapshot().compare,
  )
}

/**
 * Subscribes to local persistence status/error state for save indicators and
 * retry banners. SSR uses the idle server snapshot.
 */
export function useLocalPersistenceStatus(): LocalPersistenceSnapshot {
  return useSyncExternalStore(
    subscribeLocalPersistence,
    getLocalPersistenceSnapshot,
    getServerLocalPersistenceSnapshot,
  )
}
