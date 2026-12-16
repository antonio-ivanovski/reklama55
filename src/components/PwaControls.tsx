import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'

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
    install: string
    iosHint: string
    close: string
    appLabel: string
  }
> = {
  mk: {
    offline: 'Нема интернет врска. Прикажани се достапните податоци.',
    install: 'Инсталирај апликација',
    iosHint: 'За да ја инсталираш апликацијата: Сподели → Додај на почетен екран.',
    close: 'Затвори',
    appLabel: 'reklama55',
  },
  en: {
    offline: 'You are offline. Available data is shown.',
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
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [iosHintDismissed, setIosHintDismissed] = useState(false)

  // Service worker registration + eager updates (production only).
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return undefined

    let hasSeenController = navigator.serviceWorker.controller !== null
    let reloading = false

    const handleControllerChange = () => {
      if (!navigator.serviceWorker.controller) return
      // The first claim on a fresh install is not an update; don't reload for it.
      if (!hasSeenController) {
        hasSeenController = true
        return
      }
      if (reloading) return
      reloading = true
      window.location.reload()
    }

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange)
    try {
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        // A failed service worker registration must never break the app shell.
      })
    } catch {
      // A failed service worker registration must never break the app shell.
    }

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange)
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

  const showInstall = installPrompt !== null
  // iOS Safari install hint (Share -> Add to Home Screen), never on desktop or standalone.
  const showIosHint = iosHintEligible && !iosHintDismissed
  const hasBottomBanners = showInstall || showIosHint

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
