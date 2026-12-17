import { useNavigate, useRouterState } from '@tanstack/react-router'
import { Bot, LoaderCircle } from 'lucide-react'
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'

import { isOpenAssistantEvent, OPEN_ASSISTANT_EVENT } from '#/features/agent/agent-launcher'
import type { AgentPrefill } from '#/features/agent/use-agent-chat'
import type { AgentRequestContext } from '#/lib/agent/chat'
import {
  agentContextForBrowsing,
  agentContextFromSearch,
  agentSearchParamsFromContext,
  isValidAgentThreadId,
  resolveAgentPath,
  validateAgentSearch,
} from '#/lib/agent/route-context'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { useCompareEntries, useLocalStoreHydrated } from '#/lib/use-local-store'
import { useModalBehavior } from '#/lib/use-modal'

type AgentMode = 'full' | 'mini' | 'hidden'

const MOBILE_MEDIA_QUERY = '(max-width: 639px)'
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

function subscribeMobile(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const media = window.matchMedia(MOBILE_MEDIA_QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

function getIsMobile(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(MOBILE_MEDIA_QUERY).matches
  )
}

function getServerIsMobile(): boolean {
  return false
}

// Keep the chat bundle out of browsing routes until the full chat route or the
// mini panel is opened.
const LazyAgentChatPage = lazy(() =>
  import('#/features/agent/AgentChatPage').then((module) => ({
    default: module.AgentChatPage,
  })),
)

/**
 * Persistent assistant host mounted once by the locale layout. It owns the
 * lazy chat component in a stable tree position across full, mini and hidden
 * modes so switching modes never remounts the conversation state.
 */
export function AgentHost({ locale }: { locale: Locale }) {
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const mk = locale === 'mk'
  const pathInfo = useMemo(
    () => resolveAgentPath(locale, location.pathname),
    [locale, location.pathname],
  )
  const fullContext = useMemo(() => {
    if (!pathInfo.full) return undefined
    return agentContextFromSearch(validateAgentSearch(location.search))
  }, [pathInfo.full, location.search])
  const miniContext = useMemo(
    () => agentContextForBrowsing(pathInfo, location.search),
    [pathInfo, location.search],
  )

  const [hasOpened, setHasOpened] = useState(pathInfo.full)
  const [miniOpen, setMiniOpen] = useState(false)
  const isMobile = useSyncExternalStore(subscribeMobile, getIsMobile, getServerIsMobile)
  const hydrated = useLocalStoreHydrated()
  const compare = useCompareEntries()
  const compareVisible = hydrated && compare.length > 0

  const isFull = pathInfo.full
  const canShowMini = pathInfo.showFab && pathInfo.isBrowsing
  const miniVisible = miniOpen && canShowMini && !isFull
  const mode: AgentMode = isFull ? 'full' : miniVisible ? 'mini' : 'hidden'
  const threadId = isFull ? pathInfo.threadId : undefined
  const context = isFull ? fullContext : miniVisible ? miniContext : undefined
  const shouldMount = hasOpened || mode !== 'hidden'
  const mobileModal = mode === 'mini' && isMobile
  const desktopMini = mode === 'mini' && !isMobile

  // Guarded render-time resets (same pattern as SiteHeader's menu state).
  if (!hasOpened && mode !== 'hidden') {
    setHasOpened(true)
  }
  if (miniOpen && (isFull || !canShowMini)) {
    setMiniOpen(false)
  }

  const handleMinimize = useCallback(() => {
    setMiniOpen(false)
  }, [])

  const handleExpand = useCallback(
    (id: string | undefined, nextContext: AgentRequestContext | undefined) => {
      setMiniOpen(false)
      const search = agentSearchParamsFromContext(nextContext)
      if (id && isValidAgentThreadId(id)) {
        void navigate({
          to: '/$locale/agent/$threadId',
          params: { locale, threadId: id },
          search,
        })
        return
      }
      void navigate({ to: '/$locale/agent', params: { locale }, search })
    },
    [locale, navigate],
  )

  const handleOpenMini = useCallback(() => {
    if (!canShowMini) return
    setHasOpened(true)
    setMiniOpen(true)
  }, [canShowMini])

  const [prefill, setPrefill] = useState<AgentPrefill | undefined>(undefined)

  useEffect(() => {
    if (!canShowMini) return undefined
    function handleOpenRequest(event: Event) {
      if (!isOpenAssistantEvent(event)) return
      event.preventDefault()
      const prompt = event.detail.prompt?.trim()
      if (prompt) setPrefill((current) => ({ id: (current?.id ?? 0) + 1, text: prompt }))
      setHasOpened(true)
      setMiniOpen(true)
    }
    window.addEventListener(OPEN_ASSISTANT_EVENT, handleOpenRequest)
    return () => window.removeEventListener(OPEN_ASSISTANT_EVENT, handleOpenRequest)
  }, [canShowMini])

  const panelRef = useModalBehavior(mobileModal, handleMinimize)

  // Desktop mini chat is non-modal: it keeps page scrolling and tab order,
  // only moves focus into the panel and closes on Escape.
  useEffect(() => {
    if (!desktopMini) return undefined
    const panel = panelRef.current
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const initial =
      panel?.querySelector<HTMLElement>('[data-autofocus]') ??
      panel?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
    const focusTarget = initial ?? panel
    focusTarget?.focus()
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      handleMinimize()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      previouslyFocused?.focus()
    }
  }, [desktopMini, handleMinimize, panelRef])

  const fabPositionClass = compareVisible
    ? 'bottom-[calc(8.75rem+env(safe-area-inset-bottom))] sm:bottom-[calc(6.5rem+env(safe-area-inset-bottom))]'
    : 'bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-[max(1.5rem,env(safe-area-inset-bottom))]'

  const panelClassName = cn(
    'overscroll-contain [&>div]:h-full [&>div]:min-h-0',
    mode === 'full' && 'mx-auto h-[calc(100dvh-4.0625rem)] min-h-0 w-full overflow-hidden',
    mode === 'mini' &&
      'border-ink bg-surface shadow-lift fixed inset-x-0 bottom-0 z-[46] flex h-[min(85dvh,620px)] w-full flex-col overflow-hidden rounded-t-[26px] border-2 border-b-0 pb-[env(safe-area-inset-bottom)] focus:outline-none sm:inset-x-auto sm:right-6 sm:bottom-6 sm:h-[580px] sm:w-[400px] sm:max-h-[calc(100dvh-5rem)] sm:rounded-[26px] sm:border-b-2 sm:pb-0',
    mode === 'mini' &&
      compareVisible &&
      'sm:bottom-[calc(6.5rem+env(safe-area-inset-bottom))] sm:max-h-[calc(100dvh-8.5rem)]',
    mode === 'mini' &&
      '[html:has([data-pwa-banner])_&]:bottom-[calc(13rem+env(safe-area-inset-bottom))] [html:has([data-pwa-banner])_&]:max-h-[calc(100dvh-15rem)] [html:has([data-pwa-banner])_&]:rounded-b-[26px] [html:has([data-pwa-banner])_&]:border-b-2 [html:has([data-pwa-banner])_&]:pb-0',
  )

  return (
    <>
      {pathInfo.showFab && (
        <button
          key="agent-fab"
          type="button"
          onClick={handleOpenMini}
          aria-label={mk ? 'Отвори асистент' : 'Open assistant'}
          title={mk ? 'Асистент' : 'Assistant'}
          aria-haspopup="dialog"
          aria-expanded={miniVisible}
          aria-controls="agent-host-panel"
          className={cn(
            'border-ink bg-butter text-ink shadow-tag hover:bg-surface focus-visible:ring-cobalt/40 fixed z-30 inline-flex h-14 min-w-14 items-center justify-center gap-2 rounded-full border-2 p-2 transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none sm:justify-start sm:pr-4',
            'right-[max(1rem,env(safe-area-inset-right))] sm:right-[max(1.5rem,env(safe-area-inset-right))]',
            fabPositionClass,
            '[html:has([data-pwa-banner])_&]:bottom-[calc(13rem+env(safe-area-inset-bottom))]',
          )}
        >
          <span
            aria-hidden="true"
            className="border-ink bg-ink text-butter grid size-9 shrink-0 place-items-center rounded-full border-2"
          >
            <Bot className="size-[18px]" />
          </span>
          <span className="hidden pr-1 text-sm font-extrabold sm:inline">
            {mk ? 'Асистент' : 'Assistant'}
          </span>
        </button>
      )}

      {mobileModal && (
        <button
          key="agent-backdrop"
          type="button"
          aria-label={mk ? 'Затвори асистент' : 'Close assistant'}
          tabIndex={-1}
          onClick={handleMinimize}
          className="bg-ink/45 fixed inset-0 z-[45] cursor-default backdrop-blur-[1px]"
        />
      )}

      <div
        key="agent-host-panel"
        id="agent-host-panel"
        ref={panelRef}
        role={mode === 'mini' ? 'dialog' : undefined}
        aria-modal={mobileModal ? true : undefined}
        aria-label={mode === 'mini' ? (mk ? 'Асистент' : 'Assistant') : undefined}
        tabIndex={mode === 'mini' ? -1 : undefined}
        hidden={mode === 'hidden'}
        className={panelClassName}
      >
        {shouldMount ? (
          <Suspense
            fallback={
              mode === 'hidden' ? null : (
                <div className="text-muted flex h-full w-full items-center justify-center gap-2 text-sm font-bold">
                  <LoaderCircle
                    aria-hidden="true"
                    className="text-cobalt size-4 animate-spin motion-reduce:animate-none"
                  />
                  {mk ? 'Асистентот се вчитува…' : 'Loading assistant…'}
                </div>
              )
            }
          >
            <LazyAgentChatPage
              locale={locale}
              context={context}
              threadId={threadId}
              mode={mode}
              prefill={mode === 'mini' ? prefill : undefined}
              onMinimize={handleMinimize}
              onExpand={handleExpand}
            />
          </Suspense>
        ) : null}
      </div>
    </>
  )
}
