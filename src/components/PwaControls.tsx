import { Download, RefreshCw, Share, Smartphone, WifiOff, X } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import type { Locale } from '#/lib/domain'

const INSTALL_DISMISSED_KEY = 'reklama55:pwa-install-dismissed'
const IOS_HINT_DISMISSED_KEY = 'reklama55:pwa-ios-hint-dismissed'

interface BeforeInstallPromptEvent extends Event {
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt: () => Promise<void>
}

const COPY: Record<
  Locale,
  {
    offline: string
    updateTitle: string
    refresh: string
    later: string
    install: string
    iosHint: string
    close: string
    appLabel: string
  }
> = {
  mk: {
    offline: 'Нема интернет врска. Прикажани се достапните податоци.',
    updateTitle: 'Достапна е нова верзија',
    refresh: 'Освежи',
    later: 'Подоцна',
    install: 'Инсталирај апликација',
    iosHint: 'За да ја инсталираш апликацијата: Сподели → Додај на почетен екран.',
    close: 'Затвори',
    appLabel: 'reklama55',
  },
  en: {
    offline: 'You are offline. Available data is shown.',
    updateTitle: 'A new version is available',
    refresh: 'Refresh',
    later: 'Later',
    install: 'Install app',
    iosHint: 'To install: Share → Add to Home Screen.',
    close: 'Close',
    appLabel: 'reklama55',
  },
}

function readDismissed(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeDismissed(key: string): void {
  try {
    window.localStorage.setItem(key, '1')
  } catch {
    // localStorage may be unavailable (private mode / disabled storage); dismissal stays best-effort.
  }
}

function isStandaloneDisplay(): boolean {
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return true
  } catch {
    // matchMedia unavailable; fall through to the iOS standalone flag.
  }
  const nav = navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true
}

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

function isIosSafari(): boolean {
  const ua = navigator.userAgent
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (!isIos) return false
  // Exclude Chrome, Firefox, Edge, Opera and in-app browsers on iOS.
  return /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)
}

function getIosHintEligible(): boolean {
  return isIosSafari() && !isStandaloneDisplay() && !readDismissed(IOS_HINT_DISMISSED_KEY)
}

function subscribeToNothing(): () => void {
  return () => {}
}

export function PwaControls({ locale }: { locale: Locale }) {
  const copy = COPY[locale]
  const isOffline = useSyncExternalStore(subscribeOnline, getIsOffline, getServerFalse)
  const iosHintEligible = useSyncExternalStore(
    subscribeToNothing,
    getIosHintEligible,
    getServerFalse,
  )
  const [updateReady, setUpdateReady] = useState(false)
  const [updateDismissed, setUpdateDismissed] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [iosHintDismissed, setIosHintDismissed] = useState(false)
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null)
  const reloadOnControllerChangeRef = useRef(false)

  // Service worker registration + update prompt (production only).
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return undefined

    let disposed = false
    let watchedWorker: ServiceWorker | null = null
    let stateChangeHandler: (() => void) | null = null
    let updateFoundHandler: (() => void) | null = null

    const handleControllerChange = () => {
      if (!reloadOnControllerChangeRef.current) return
      reloadOnControllerChangeRef.current = false
      window.location.reload()
    }

    const markUpdateReady = () => {
      if (disposed || !navigator.serviceWorker.controller) return
      setUpdateReady(true)
      setUpdateDismissed(false)
    }

    const watchInstallingWorker = (worker: ServiceWorker | null) => {
      if (!worker || worker === watchedWorker) return
      if (watchedWorker && stateChangeHandler) {
        watchedWorker.removeEventListener('statechange', stateChangeHandler)
      }
      watchedWorker = worker
      const onStateChange = () => {
        if (worker.state === 'installed') markUpdateReady()
      }
      stateChangeHandler = onStateChange
      worker.addEventListener('statechange', onStateChange)
    }

    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
        if (disposed) return
        registrationRef.current = registration
        if (registration.waiting) markUpdateReady()
        watchInstallingWorker(registration.installing)
        const onUpdateFound = () => watchInstallingWorker(registration.installing)
        updateFoundHandler = onUpdateFound
        registration.addEventListener('updatefound', onUpdateFound)
      } catch {
        // A failed service worker registration must never break the app shell.
      }
    }

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange)
    void register()

    return () => {
      disposed = true
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange)
      const registration = registrationRef.current
      if (registration && updateFoundHandler) {
        registration.removeEventListener('updatefound', updateFoundHandler)
      }
      if (watchedWorker && stateChangeHandler) {
        watchedWorker.removeEventListener('statechange', stateChangeHandler)
      }
    }
  }, [])

  // Install prompt (Chromium beforeinstallprompt) and appinstalled.
  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      if (isStandaloneDisplay() || readDismissed(INSTALL_DISMISSED_KEY)) return
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    const handleAppInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  const handleRefresh = () => {
    const waiting = registrationRef.current?.waiting
    if (!waiting) {
      window.location.reload()
      return
    }
    reloadOnControllerChangeRef.current = true
    // ServiceWorker.postMessage takes no targetOrigin; the rule targets window.postMessage.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    waiting.postMessage({ type: 'SKIP_WAITING' })
  }

  const handleInstall = async () => {
    const promptEvent = installPrompt
    if (!promptEvent) return
    try {
      await promptEvent.prompt()
      await promptEvent.userChoice
    } catch {
      // The browser may reject a stale prompt event; hide the button either way.
    }
    setInstallPrompt(null)
  }

  const dismissInstall = () => {
    writeDismissed(INSTALL_DISMISSED_KEY)
    setInstallPrompt(null)
  }

  const dismissIosHint = () => {
    writeDismissed(IOS_HINT_DISMISSED_KEY)
    setIosHintDismissed(true)
  }

  const showUpdate = updateReady && !updateDismissed
  const showInstall = installPrompt !== null
  // iOS Safari install hint (Share -> Add to Home Screen), never on desktop or standalone.
  const showIosHint = iosHintEligible && !iosHintDismissed
  const hasBottomBanners = showUpdate || showInstall || showIosHint

  if (!isOffline && !hasBottomBanners) return null

  return (
    <>
      {/* Offline pill: fixed just below the 68px header so it never covers the CompareTray / bottom nav. */}
      {isOffline && (
        <div className="pointer-events-none fixed inset-x-0 top-[68px] z-[70] flex justify-center px-4 pt-2">
          <output
            aria-live="polite"
            className="border-ink bg-ink text-surface shadow-tag pointer-events-auto inline-flex max-w-full items-center gap-2.5 rounded-full border-2 py-2 pr-4 pl-2 text-sm font-bold"
          >
            <span className="bg-butter text-ink grid size-7 shrink-0 place-items-center rounded-full">
              <WifiOff aria-hidden="true" className="size-4" />
            </span>
            <span className="text-pretty">{copy.offline}</span>
          </output>
        </div>
      )}

      {hasBottomBanners && (
        <div
          lang={locale}
          className="pointer-events-none fixed inset-x-0 bottom-0 z-[65] flex flex-col items-center gap-2 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-end sm:px-6"
        >
          {showUpdate && (
            <output
              aria-live="polite"
              className="border-ink bg-surface text-ink shadow-tag pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border-2 p-3.5"
            >
              <span className="bg-butter border-ink grid size-9 shrink-0 place-items-center rounded-xl border-2">
                <RefreshCw aria-hidden="true" className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm leading-snug font-extrabold">
                  {copy.updateTitle}
                </span>
                <span className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRefresh}
                    className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-extrabold transition-colors"
                  >
                    <RefreshCw aria-hidden="true" className="size-3.5" />
                    {copy.refresh}
                  </button>
                  <button
                    type="button"
                    onClick={() => setUpdateDismissed(true)}
                    className="border-line bg-surface text-ink hover:border-ink inline-flex h-9 items-center rounded-full border px-3.5 text-xs font-bold transition-colors"
                  >
                    {copy.later}
                  </button>
                </span>
              </span>
            </output>
          )}

          {showInstall && (
            <div className="border-ink bg-surface text-ink shadow-tag pointer-events-auto flex w-full max-w-sm items-center gap-1.5 rounded-2xl border-2 p-1.5">
              <button
                type="button"
                onClick={() => {
                  void handleInstall()
                }}
                className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold transition-colors"
              >
                <Download aria-hidden="true" className="size-4" />
                {copy.install}
              </button>
              <button
                type="button"
                aria-label={copy.close}
                onClick={dismissInstall}
                className="text-muted hover:bg-canvas hover:text-ink grid size-11 shrink-0 place-items-center rounded-xl transition-colors"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          )}

          {showIosHint && (
            <div className="border-ink bg-surface text-ink shadow-tag pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border-2 p-3.5">
              <span className="bg-skyblock border-ink grid size-9 shrink-0 place-items-center rounded-xl border-2">
                <Share aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-muted flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide uppercase">
                  <Smartphone aria-hidden="true" className="size-3.5" />
                  {copy.appLabel}
                </p>
                <p className="mt-1 text-sm leading-snug font-semibold">{copy.iosHint}</p>
              </div>
              <button
                type="button"
                aria-label={copy.close}
                onClick={dismissIosHint}
                className="text-muted hover:bg-canvas hover:text-ink -mt-1 -mr-1 grid size-9 shrink-0 place-items-center rounded-full transition-colors"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </>
  )
}
