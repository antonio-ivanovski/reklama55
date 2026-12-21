import { RefreshCw, WifiOff, X } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import type { Locale } from '#/lib/domain'
import { flushLocalStoreWrites } from '#/lib/local-store'

const COPY: Record<
  Locale,
  {
    offline: string
    updateAvailable: string
    refresh: string
    close: string
  }
> = {
  mk: {
    offline: 'Нема интернет врска. Прикажани се достапните податоци.',
    updateAvailable: 'Достапна е нова верзија. Освежи за да ја вчиташ.',
    refresh: 'Освежи',
    close: 'Затвори',
  },
  en: {
    offline: 'You are offline. Available data is shown.',
    updateAvailable: 'A new version is available. Refresh to load it.',
    refresh: 'Refresh',
    close: 'Close',
  },
}

// Keep floating banners clear of the mobile tab bar and compare tray wherever they render.
const PWA_BOTTOM_OFFSETS = [
  'max-lg:[body:has([data-mobile-tabbar]):has([data-compare-tray])_&]:bottom-[calc(7.75rem+env(safe-area-inset-bottom))]',
  'max-lg:[body:has([data-mobile-tabbar]):not(:has([data-compare-tray]))_&]:bottom-[calc(3.5rem+env(safe-area-inset-bottom))]',
  // Ad, post and chat screens reserve the bottom for their own actions.
  'max-lg:[body:not(:has([data-mobile-tabbar]))_&]:top-16 max-lg:[body:not(:has([data-mobile-tabbar]))_&]:bottom-auto',
  'lg:[html:has([data-compare-tray])_&]:bottom-[calc(4.25rem+env(safe-area-inset-bottom))]',
  'max-lg:[body:has([data-mobile-tabbar])_&]:pb-2',
  'max-lg:[body:has([data-compare-tray])_&]:pb-2',
  'lg:[html:has([data-compare-tray])_&]:pb-2',
].join(' ')

function subscribeOnline(onChange: () => void): () => void {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

function getIsOffline(): boolean {
  return !navigator.onLine
}

function getServerFalse(): boolean {
  return false
}

export function PwaControls({ locale }: { locale: Locale }) {
  const copy = COPY[locale]
  const isOffline = useSyncExternalStore(subscribeOnline, getIsOffline, getServerFalse)
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const [updateDismissed, setUpdateDismissed] = useState(false)
  const requestRefreshRef = useRef<() => void>(() => {})

  // Service worker registration + user-confirmed updates (production only).
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return undefined

    const sw = navigator.serviceWorker
    let hasSeenController = sw.controller !== null
    let updateConfirmed = false
    let reloading = false
    let disposed = false
    let registration: ServiceWorkerRegistration | null = null
    const trackedWorkers: { worker: ServiceWorker; listener: () => void }[] = []

    const flushAndReload = () => {
      if (reloading || disposed) return
      reloading = true
      void (async () => {
        try {
          await flushLocalStoreWrites()
        } catch {
          // Never trap the user on an old worker because persistence cleanup threw.
        }
        if (!disposed) window.location.reload()
      })()
    }

    const requestRefresh = () => {
      if (updateConfirmed) return
      updateConfirmed = true
      void (async () => {
        try {
          await flushLocalStoreWrites()
        } catch {
          // Best effort; reload still applies.
        }
        const waiting = registration?.waiting
        if (waiting) {
          try {
            // ServiceWorker.postMessage has no targetOrigin parameter; the unicorn rule targets window.postMessage.
            // oxlint-disable-next-line unicorn/require-post-message-target-origin
            waiting.postMessage({ type: 'SKIP_WAITING' })
            // controllerchange performs the final flush + reload once active.
            return
          } catch {
            // Fall through to a direct reload if the waiting worker cannot be messaged.
          }
        }
        if (reloading || disposed) return
        reloading = true
        window.location.reload()
      })()
    }
    requestRefreshRef.current = requestRefresh

    const markUpdateReady = () => {
      if (disposed || !hasSeenController || !sw.controller) return
      setUpdateAvailable(true)
    }

    const trackWorker = (worker: ServiceWorker | null) => {
      if (!worker) return
      const onStateChange = () => {
        if (worker.state === 'installed') markUpdateReady()
      }
      worker.addEventListener('statechange', onStateChange)
      trackedWorkers.push({ worker, listener: onStateChange })
      if (worker.state === 'installed') markUpdateReady()
    }

    const handleUpdateFound = () => {
      if (registration) trackWorker(registration.installing)
    }

    const handleRegister = (reg: ServiceWorkerRegistration) => {
      if (disposed) return
      registration = reg
      if (reg.waiting) markUpdateReady()
      if (reg.installing) trackWorker(reg.installing)
      reg.addEventListener('updatefound', handleUpdateFound)
    }

    const handleControllerChange = () => {
      if (!sw.controller) return
      if (!hasSeenController) {
        hasSeenController = true
        return
      }
      if (updateConfirmed) {
        flushAndReload()
        return
      }
      // A new worker took control without this page confirming (for example
      // another tab confirmed). Never force-reload active work; offer refresh.
      setUpdateAvailable(true)
    }

    sw.addEventListener('controllerchange', handleControllerChange)
    try {
      void sw
        .register('/sw.js', { scope: '/' })
        .then(handleRegister)
        .catch(() => {
          // A failed service worker registration must never break the app shell.
        })
    } catch {
      // A failed service worker registration must never break the app shell.
    }

    return () => {
      disposed = true
      requestRefreshRef.current = () => {}
      sw.removeEventListener('controllerchange', handleControllerChange)
      if (registration) registration.removeEventListener('updatefound', handleUpdateFound)
      for (const item of trackedWorkers) {
        item.worker.removeEventListener('statechange', item.listener)
      }
    }
  }, [])

  const handleRefreshUpdate = () => {
    requestRefreshRef.current()
  }

  const dismissUpdate = () => {
    setUpdateDismissed(true)
  }

  // The browser install prompt and iOS install hint live inside the shell menus
  // (see PwaInstallMenu); only offline status and app updates float globally.
  const showUpdate = updateAvailable && !updateDismissed

  if (!isOffline && !showUpdate) return null

  return (
    <>
      {/* Offline pill: fixed just below the 68px header so it never covers the CompareTray / bottom nav. */}
      {isOffline && (
        <div className="pointer-events-none fixed inset-x-0 top-[68px] z-[70] flex justify-center px-4 pt-2">
          <output
            aria-live="polite"
            className="border-line bg-surface text-ink shadow-lift pointer-events-auto inline-flex max-w-full items-center gap-2.5 rounded-full border py-2 pr-4 pl-2 text-sm font-bold"
          >
            <span className="bg-canvas text-ink border-line grid size-7 shrink-0 place-items-center rounded-full border">
              <WifiOff aria-hidden="true" className="size-4" />
            </span>
            <span className="text-pretty">{copy.offline}</span>
          </output>
        </div>
      )}

      {showUpdate && (
        <div
          lang={locale}
          data-pwa-banner
          className={`pointer-events-none fixed inset-x-0 bottom-0 z-[65] flex flex-col items-center gap-2 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-end sm:px-6 ${PWA_BOTTOM_OFFSETS}`}
        >
          <div className="border-line bg-surface text-ink shadow-lift rounded-card pointer-events-auto flex w-full max-w-sm items-center gap-2.5 border p-2">
            <span className="bg-canvas border-line text-ink grid size-9 shrink-0 place-items-center rounded-lg border">
              <RefreshCw aria-hidden="true" className="size-4" />
            </span>
            <p className="min-w-0 flex-1 text-sm leading-snug font-semibold">
              {copy.updateAvailable}
            </p>
            <button
              type="button"
              onClick={handleRefreshUpdate}
              className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 shrink-0 items-center justify-center rounded-lg px-3 text-sm font-extrabold transition-colors"
            >
              {copy.refresh}
            </button>
            <button
              type="button"
              aria-label={copy.close}
              onClick={dismissUpdate}
              className="text-muted hover:bg-canvas hover:text-ink grid size-11 shrink-0 place-items-center rounded-full transition-colors"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        </div>
      )}
    </>
  )
}
