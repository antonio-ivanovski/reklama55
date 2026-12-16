import { useEffect, useRef } from 'react'

import type { AdSummary } from '#/lib/domain'
import { recordViewedAd } from '#/lib/local-store'
import { useLocalStore } from '#/lib/use-local-store'

/**
 * Records one recently-viewed entry per ad view once the local store is
 * hydrated. Renders nothing; deps are limited to hydration + ad id so store
 * updates from the record call never re-trigger the effect.
 */
export function RecentlyViewedTracker({ ad }: { ad: AdSummary }) {
  const store = useLocalStore()
  const hydrated = store.hydrated
  const adId = ad.id
  const adRef = useRef(ad)

  useEffect(() => {
    adRef.current = ad
  }, [ad])

  useEffect(() => {
    if (!hydrated) return
    const current = adRef.current
    if (current.id !== adId) return
    recordViewedAd(current)
  }, [hydrated, adId])

  return null
}
