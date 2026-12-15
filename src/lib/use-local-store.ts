import { useEffect, useSyncExternalStore } from 'react'

import type { LocalSnapshot } from './local-store'
import {
  ensureLocalStoreHydrated,
  getLocalSnapshot,
  getServerLocalSnapshot,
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
