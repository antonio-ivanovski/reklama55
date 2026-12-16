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

  useEffect(() => {
    void ensureLocalStoreHydrated()
  }, [])

  return snapshot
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
