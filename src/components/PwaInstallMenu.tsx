import { Download, Share, X } from 'lucide-react'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

import type { Locale } from '#/lib/domain'

const INSTALL_DISMISSED_KEY = 'reklama55:pwa-install-dismissed'
const IOS_HINT_DISMISSED_KEY = 'reklama55:pwa-ios-hint-dismissed'

interface BeforeInstallPromptEvent extends Event {
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt: () => Promise<void>
}

const COPY: Record<Locale, { app: string; install: string; iosHint: string; close: string }> = {
  mk: {
    app: 'Апликација',
    install: 'Инсталирај апликација',
    iosHint: 'За да ја инсталираш апликацијата: Сподели → Додај на почетен екран.',
    close: 'Затвори',
  },
  en: {
    app: 'App',
    install: 'Install app',
    iosHint: 'To install: Share → Add to Home Screen.',
    close: 'Close',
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

function getServerFalse(): boolean {
  return false
}

function subscribeToNothing(): () => void {
  return () => {}
}

function isBeforeInstallPromptEvent(event: Event): event is BeforeInstallPromptEvent {
  const candidate: unknown = event
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    'prompt' in candidate &&
    typeof candidate.prompt === 'function' &&
    'userChoice' in candidate
  )
}

export interface PwaInstallOffer {
  installReady: boolean
  iosHint: boolean
  promptInstall: () => void
  dismissInstall: () => void
  dismissIosHint: () => void
}

/**
 * Captures the browser install prompt and iOS Safari hint once in the shell so
 * they can be surfaced inside the shell menus instead of floating over pages.
 */
export function usePwaInstallOffer(): PwaInstallOffer {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [iosHintDismissed, setIosHintDismissed] = useState(false)
  const iosHintEligible = useSyncExternalStore(
    subscribeToNothing,
    getIosHintEligible,
    getServerFalse,
  )

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      if (!isBeforeInstallPromptEvent(event)) return
      event.preventDefault()
      if (isStandaloneDisplay() || readDismissed(INSTALL_DISMISSED_KEY)) return
      setInstallPrompt(event)
    }
    const handleAppInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  const promptInstall = useCallback(() => {
    const promptEvent = installPrompt
    if (!promptEvent) return
    void (async () => {
      try {
        await promptEvent.prompt()
        await promptEvent.userChoice
      } catch {
        // The browser may reject a stale prompt event; hide the action either way.
      }
      setInstallPrompt(null)
    })()
  }, [installPrompt])

  const dismissInstall = useCallback(() => {
    writeDismissed(INSTALL_DISMISSED_KEY)
    setInstallPrompt(null)
  }, [])

  const dismissIosHint = useCallback(() => {
    writeDismissed(IOS_HINT_DISMISSED_KEY)
    setIosHintDismissed(true)
  }, [])

  return {
    installReady: installPrompt !== null,
    iosHint: iosHintEligible && !iosHintDismissed,
    promptInstall,
    dismissInstall,
    dismissIosHint,
  }
}

export function PwaInstallMenu({ locale, offer }: { locale: Locale; offer: PwaInstallOffer }) {
  if (!offer.installReady && !offer.iosHint) return null
  const copy = COPY[locale]

  return (
    <div className="border-line mt-3 flex flex-col gap-2 border-t pt-3">
      <p className="text-muted text-[11px] font-bold tracking-[0.1em] uppercase">{copy.app}</p>
      {offer.installReady && (
        <div className="border-line bg-surface rounded-card flex items-center gap-1 border p-1">
          <button
            type="button"
            onClick={offer.promptInstall}
            className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-extrabold transition-colors"
          >
            <Download aria-hidden="true" className="size-4 shrink-0" />
            {copy.install}
          </button>
          <button
            type="button"
            aria-label={copy.close}
            title={copy.close}
            onClick={offer.dismissInstall}
            className="text-muted hover:bg-canvas hover:text-ink grid size-10 shrink-0 place-items-center rounded-full transition-colors"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}
      {offer.iosHint && (
        <div className="border-line bg-canvas rounded-card flex items-start gap-2.5 border p-2.5">
          <span className="bg-surface border-line text-ink grid size-8 shrink-0 place-items-center rounded-lg border">
            <Share aria-hidden="true" className="size-4" />
          </span>
          <p className="text-ink min-w-0 flex-1 pt-0.5 text-xs leading-snug font-semibold">
            {copy.iosHint}
          </p>
          <button
            type="button"
            aria-label={copy.close}
            title={copy.close}
            onClick={offer.dismissIosHint}
            className="text-muted hover:bg-surface hover:text-ink -mt-1 -mr-1 grid size-8 shrink-0 place-items-center rounded-full transition-colors"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}
    </div>
  )
}
