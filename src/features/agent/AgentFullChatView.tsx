/* oxlint-disable jsx-a11y/prefer-tag-over-role -- full-page history drawer is a custom modal dialog with a focus trap */
import {
  Archive,
  Bot,
  MessagesSquare,
  MessageSquarePlus,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { useModalBehavior } from '#/lib/use-modal'

import {
  AGENT_EXAMPLE_PROMPTS,
  AgentChatErrorAlert,
  AgentComposer,
  AgentComposerFooter,
  AgentContextChip,
  AgentMissingThreadNotice,
  AgentTranscript,
  type AgentChatViewState,
} from './AgentChatParts'
import {
  agentListingPrompts,
  matchingListing,
  type AgentListingInfo,
  type AgentPromptSuggestion,
} from './listing-context'

const DESKTOP_LAYOUT_QUERY = '(min-width: 1024px)'

function subscribeToDesktopLayout(onChange: () => void): () => void {
  const media = window.matchMedia(DESKTOP_LAYOUT_QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

function getDesktopLayoutSnapshot(): boolean {
  return window.matchMedia(DESKTOP_LAYOUT_QUERY).matches
}

function getServerDesktopLayoutSnapshot(): boolean {
  return true
}

function useIsDesktopLayout(): boolean {
  return useSyncExternalStore(
    subscribeToDesktopLayout,
    getDesktopLayoutSnapshot,
    getServerDesktopLayoutSnapshot,
  )
}

export function AgentFullChatView({
  locale,
  chat,
  listing,
}: {
  locale: Locale
  chat: AgentChatViewState
  listing?: AgentListingInfo | null
}) {
  const mk = locale === 'mk'
  const isDesktop = useIsDesktopLayout()
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false)
  const isEmpty = chat.messages.length === 0
  const activeConversation = chat.savedConversations.find(
    (conversation) => conversation.id === chat.conversationId,
  )
  const headerTitle = activeConversation?.title || (mk ? 'AI асистент' : 'AI assistant')
  const matchedListing = matchingListing(listing, chat.context?.adId)

  useEffect(() => {
    const media = window.matchMedia(DESKTOP_LAYOUT_QUERY)
    const handleLayoutChange = (event: MediaQueryListEvent) => {
      if (event.matches) setHistoryDrawerOpen(false)
    }
    media.addEventListener('change', handleLayoutChange)
    return () => media.removeEventListener('change', handleLayoutChange)
  }, [])

  return (
    <div className="bg-canvas text-ink flex h-[calc(100dvh-4rem)] min-h-0 w-full overflow-hidden">
      {isDesktop &&
        !historyDrawerOpen &&
        (sidebarOpen ? (
          <ExpandedHistorySidebar
            locale={locale}
            chat={chat}
            onCollapse={() => setSidebarOpen(false)}
          />
        ) : (
          <CollapsedHistoryRail locale={locale} chat={chat} onExpand={() => setSidebarOpen(true)} />
        ))}

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <header
          className={cn(
            'border-line bg-surface/90 flex h-14 shrink-0 items-center gap-1.5 border-b px-2 backdrop-blur sm:px-4',
            isEmpty && 'lg:hidden',
          )}
        >
          <button
            type="button"
            onClick={() => setHistoryDrawerOpen(true)}
            aria-label={mk ? 'Отвори разговори' : 'Open conversations'}
            className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 grid size-11 shrink-0 place-items-center rounded-xl border transition-colors lg:hidden"
          >
            <PanelLeft aria-hidden="true" className="size-4" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2 px-1">
            <span className="border-ink bg-butter grid size-8 shrink-0 place-items-center rounded-lg border-2">
              <Bot aria-hidden="true" className="size-3.5" />
            </span>
            <p className="font-display min-w-0 truncate text-sm font-extrabold tracking-[-0.03em]">
              {headerTitle}
            </p>
          </div>
          {!isDesktop && (
            <button
              type="button"
              onClick={() => {
                setHistoryDrawerOpen(false)
                chat.requestConversationAction({ type: 'new' })
              }}
              disabled={!chat.hydrated}
              aria-label={mk ? 'Нов разговор' : 'New chat'}
              title={mk ? 'Нов разговор' : 'New chat'}
              className="border-ink bg-butter text-ink hover:bg-butter/80 shadow-tag-sm grid size-11 shrink-0 place-items-center rounded-xl border-2 transition-colors disabled:cursor-not-allowed disabled:opacity-60"
            >
              <MessageSquarePlus aria-hidden="true" className="size-4" />
            </button>
          )}
        </header>

        {chat.missingThread ? (
          <div className="border-line bg-canvas shrink-0 border-b px-4 py-2 sm:px-6">
            <div className="mx-auto w-full max-w-3xl">
              <AgentMissingThreadNotice locale={locale} />
            </div>
          </div>
        ) : null}

        {isEmpty ? (
          <EmptyWorkspace locale={locale} chat={chat} listing={matchedListing} />
        ) : (
          <FloatingComposerLayout locale={locale} chat={chat} listing={matchedListing} />
        )}

        {historyDrawerOpen && !isDesktop && (
          <MobileHistoryDrawer
            locale={locale}
            chat={chat}
            onClose={() => setHistoryDrawerOpen(false)}
            onNavigate={() => setHistoryDrawerOpen(false)}
          />
        )}
      </div>
    </div>
  )
}

function FloatingComposerLayout({
  locale,
  chat,
  listing,
}: {
  locale: Locale
  chat: AgentChatViewState
  listing: AgentListingInfo | null
}) {
  const columnRef = useRef<HTMLDivElement | null>(null)
  const dockRef = useRef<HTMLDivElement | null>(null)
  const { scrollRef, isFollowingLatest } = chat

  useEffect(() => {
    const column = columnRef.current
    const dock = dockRef.current
    if (!column || !dock) return
    const update = () => {
      column.style.setProperty('--agent-composer-h', `${dock.offsetHeight}px`)
      // Keep the latest message visible when the composer grows, but only
      // while the reader is following the latest message.
      const scroller = scrollRef.current
      if (scroller && isFollowingLatest()) scroller.scrollTop = scroller.scrollHeight
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(dock)
    return () => observer.disconnect()
  }, [scrollRef, isFollowingLatest])

  return (
    <div ref={columnRef} className="relative flex min-h-0 flex-1 flex-col">
      <AgentTranscript locale={locale} chat={chat} variant="full" floatingComposer />
      <div
        ref={dockRef}
        className="from-canvas via-canvas/90 pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t to-transparent px-3 pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6"
      >
        <div className="pointer-events-auto mx-auto flex w-full max-w-3xl flex-col gap-2">
          {chat.chatError && <AgentChatErrorAlert message={chat.chatError} />}
          {chat.context && (
            <div className="flex">
              <AgentContextChip
                locale={locale}
                context={chat.context}
                listing={listing}
                onRemove={chat.removeContext}
                className="shadow-card"
              />
            </div>
          )}
          <AgentComposer locale={locale} variant="docked" chat={chat} context={chat.context} />
        </div>
      </div>
    </div>
  )
}

function EmptyWorkspace({
  locale,
  chat,
  listing,
}: {
  locale: Locale
  chat: AgentChatViewState
  listing: AgentListingInfo | null
}) {
  const mk = locale === 'mk'
  const adPrompts = agentListingPrompts(locale, chat.context?.adId, listing)
  const prompts: AgentPromptSuggestion[] =
    adPrompts ??
    AGENT_EXAMPLE_PROMPTS.map((prompt) => ({
      id: prompt.id,
      icon: prompt.icon,
      tone: prompt.tone,
      text: mk ? prompt.text.mk : prompt.text.en,
    }))
  return (
    <div
      ref={chat.scrollRef}
      onScroll={chat.handleConversationScroll}
      className="min-h-0 flex-1 overflow-y-auto"
    >
      <div className="relative flex min-h-full w-full flex-col items-center justify-center px-4 py-8 sm:px-6 sm:py-10">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute top-[-18%] right-[-12%] size-[320px] rounded-full opacity-60 [background:radial-gradient(circle_at_center,var(--color-skyblock)_0%,transparent_68%)]" />
          <div className="absolute bottom-[-24%] left-[20%] size-[260px] rounded-full opacity-45 [background:radial-gradient(circle_at_center,var(--color-butter)_0%,transparent_70%)]" />
        </div>
        <div className="relative mx-auto flex w-full max-w-2xl flex-col items-center text-center">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <span className="border-ink bg-butter shadow-tag grid size-12 -rotate-2 place-items-center rounded-2xl border-2">
              <Bot aria-hidden="true" className="size-5" />
            </span>
            <span className="border-line bg-surface shadow-card text-ink inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold tracking-[0.08em] uppercase">
              <Sparkles aria-hidden="true" className="text-cobalt size-3.5" />
              {mk ? 'AI асистент' : 'AI assistant'}
            </span>
          </div>
          <h1 className="font-display mt-5 text-[clamp(2rem,5vw,3.3rem)] leading-[1.04] font-extrabold tracking-[-0.05em] text-balance">
            {mk ? 'Прашај, споредувај, најди.' : 'Ask, compare, find.'}
          </h1>
          <p className="text-muted mt-3 max-w-[60ch] text-sm leading-relaxed sm:text-base">
            {mk
              ? 'Опиши што бараш со свои зборови. Асистентот пребарува огласи, проверува детали и цени, а резултатите можеш веднаш да ги зачуваш или споредиш.'
              : 'Describe what you need in your own words. The assistant searches listings, checks details and prices, and lets you save or compare results right away.'}
          </p>
          {chat.context && (
            <div className="mt-4 flex justify-center">
              <AgentContextChip
                locale={locale}
                context={chat.context}
                listing={listing}
                onRemove={chat.removeContext}
              />
            </div>
          )}

          <div className="mt-8 w-full">
            <h2 className="font-display text-lg font-extrabold tracking-[-0.03em] sm:text-xl">
              {mk ? 'Што бараш денес?' : 'What are you looking for today?'}
            </h2>
            <p className="text-muted mt-1 text-xs font-semibold sm:text-sm">
              {mk
                ? 'Пробај еден од овие предлози или напиши свое барање.'
                : 'Try one of these prompts or write your own request.'}
            </p>
            {chat.chatError && (
              <div className="mx-auto mt-4 max-w-xl text-left">
                <AgentChatErrorAlert message={chat.chatError} />
              </div>
            )}
            <div className="mx-auto mt-4 max-w-2xl text-left">
              <AgentComposer locale={locale} variant="hero" chat={chat} context={chat.context} />
            </div>
          </div>

          <ul className="mt-4 grid w-full gap-2.5 text-left sm:grid-cols-2">
            {prompts.map((prompt) => {
              const Icon = prompt.icon
              return (
                <li key={prompt.id}>
                  <button
                    type="button"
                    disabled={!chat.ready}
                    onClick={() => {
                      void chat.submitText(prompt.text)
                    }}
                    className="group border-line bg-surface text-ink hover:border-ink hover:bg-butter/35 flex h-full w-full items-start gap-3 rounded-xl border p-3 text-left text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span
                      className={cn(
                        'border-ink/10 grid size-8 shrink-0 place-items-center rounded-lg border',
                        prompt.tone,
                      )}
                    >
                      <Icon aria-hidden="true" className="size-4" />
                    </span>
                    <span className="min-w-0 pt-1 leading-snug">{prompt.text}</span>
                  </button>
                </li>
              )
            })}
          </ul>

          <div className="mt-5 w-full">
            <AgentComposerFooter locale={locale} />
          </div>
        </div>
      </div>
    </div>
  )
}

function NewChatButton({
  locale,
  hydrated,
  requestConversationAction,
  onAfterAction,
  fullWidth = false,
}: {
  locale: Locale
  hydrated: boolean
  requestConversationAction: AgentChatViewState['requestConversationAction']
  onAfterAction?: () => void
  fullWidth?: boolean
}) {
  const mk = locale === 'mk'
  return (
    <button
      type="button"
      onClick={() => {
        requestConversationAction({ type: 'new' })
        onAfterAction?.()
      }}
      disabled={!hydrated}
      className={cn(
        'border-ink bg-butter text-ink hover:bg-butter/80 shadow-tag-sm inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 px-3 text-sm font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        fullWidth && 'w-full',
      )}
    >
      <MessageSquarePlus aria-hidden="true" className="size-4 shrink-0" />
      {mk ? 'Нов разговор' : 'New chat'}
    </button>
  )
}

function ConversationList({
  locale,
  chat,
  onSelect,
}: {
  locale: Locale
  chat: AgentChatViewState
  onSelect?: () => void
}) {
  const mk = locale === 'mk'
  return (
    <ul className="space-y-1">
      {chat.savedConversations.map((conversation) => {
        const title = conversation.title || (mk ? 'Разговор без наслов' : 'Untitled conversation')
        const isActive = conversation.id === chat.conversationId
        return (
          <li
            key={conversation.id}
            className={cn(
              'flex items-center gap-0.5 rounded-xl border pr-0.5 transition-colors',
              isActive ? 'border-ink/15 bg-butter/35' : 'hover:bg-canvas/70 border-transparent',
            )}
          >
            <button
              type="button"
              onClick={() => {
                chat.requestConversationAction({ type: 'select', id: conversation.id })
                onSelect?.()
              }}
              disabled={!chat.hydrated}
              aria-current={isActive ? 'true' : undefined}
              className={cn(
                'flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm disabled:cursor-not-allowed disabled:opacity-60',
                isActive ? 'text-ink font-extrabold' : 'text-ink/80 hover:text-ink font-semibold',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'size-1.5 shrink-0 rounded-full',
                  isActive ? 'bg-cobalt' : 'bg-transparent',
                )}
              />
              <span className="min-w-0 truncate">{title}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                chat.requestConversationAction({ type: 'delete', id: conversation.id })
              }}
              disabled={!chat.hydrated}
              aria-label={mk ? `Избриши разговор: ${title}` : `Delete conversation: ${title}`}
              className="text-muted hover:text-danger hover:bg-peachblock/60 grid size-11 shrink-0 place-items-center rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function HistoryEmptyNote({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'
  return (
    <p className="text-muted px-2 py-3 text-xs leading-relaxed font-semibold">
      {mk
        ? 'Разговорите што ќе ги водиш ќе се појават тука.'
        : 'Your conversations will show up here.'}
    </p>
  )
}

function SidebarBrand({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="border-ink bg-butter shadow-tag-sm grid size-9 shrink-0 -rotate-1 place-items-center rounded-xl border-2">
        <Bot aria-hidden="true" className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="font-display truncate text-sm font-extrabold tracking-[-0.03em]">
          {mk ? 'AI асистент' : 'AI assistant'}
        </p>
        <p className="text-muted truncate text-[11px] font-bold">reklama55</p>
      </div>
    </div>
  )
}

function ExpandedHistorySidebar({
  locale,
  chat,
  onCollapse,
}: {
  locale: Locale
  chat: AgentChatViewState
  onCollapse: () => void
}) {
  const mk = locale === 'mk'
  const headingId = useId()
  return (
    <aside className="border-line bg-surface hidden h-full w-[280px] shrink-0 flex-col border-r lg:flex">
      <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-3">
        <SidebarBrand locale={locale} />
        <button
          type="button"
          onClick={onCollapse}
          aria-label={mk ? 'Скриј разговори' : 'Hide conversations'}
          title={mk ? 'Скриј разговори' : 'Hide conversations'}
          className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 grid size-11 shrink-0 place-items-center rounded-xl border transition-colors"
        >
          <PanelLeftClose aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div className="px-3 pb-3">
        <NewChatButton
          locale={locale}
          hydrated={chat.hydrated}
          requestConversationAction={chat.requestConversationAction}
          fullWidth
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {chat.savedConversations.length > 0 ? (
          <>
            <h2
              id={headingId}
              className="text-muted flex items-center gap-1.5 px-2 pb-2 text-[11px] font-bold tracking-[0.08em] uppercase"
            >
              <MessagesSquare aria-hidden="true" className="size-3.5" />
              {mk ? 'Разговори' : 'Conversations'}
            </h2>
            <ConversationList locale={locale} chat={chat} />
          </>
        ) : (
          <HistoryEmptyNote locale={locale} />
        )}
      </div>
      <div className="border-line border-t px-4 py-3">
        <p className="text-muted flex items-center gap-1.5 text-[11px] font-semibold">
          <Archive aria-hidden="true" className="size-3.5 shrink-0" />
          {mk
            ? 'Разговорите се зачувуваат на овој уред.'
            : 'Conversations are saved on this device.'}
        </p>
      </div>
    </aside>
  )
}

function CollapsedHistoryRail({
  locale,
  chat,
  onExpand,
}: {
  locale: Locale
  chat: AgentChatViewState
  onExpand: () => void
}) {
  const mk = locale === 'mk'
  return (
    <aside className="border-line bg-surface hidden h-full w-16 shrink-0 flex-col items-center gap-2 border-r px-2 py-3.5 lg:flex">
      <span className="border-ink bg-butter shadow-tag-sm grid size-10 shrink-0 place-items-center rounded-xl border-2">
        <Bot aria-hidden="true" className="size-4" />
      </span>
      <button
        type="button"
        onClick={onExpand}
        aria-label={mk ? 'Прикажи разговори' : 'Show conversations'}
        title={mk ? 'Прикажи разговори' : 'Show conversations'}
        className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 mt-1 grid size-11 shrink-0 place-items-center rounded-xl border transition-colors"
      >
        <PanelLeftOpen aria-hidden="true" className="size-4" />
      </button>
      <button
        type="button"
        onClick={() => chat.requestConversationAction({ type: 'new' })}
        disabled={!chat.hydrated}
        aria-label={mk ? 'Нов разговор' : 'New chat'}
        title={mk ? 'Нов разговор' : 'New chat'}
        className="border-ink bg-butter text-ink hover:bg-butter/80 shadow-tag-sm grid size-11 shrink-0 place-items-center rounded-xl border-2 transition-colors disabled:cursor-not-allowed disabled:opacity-60"
      >
        <MessageSquarePlus aria-hidden="true" className="size-4" />
      </button>
    </aside>
  )
}

function MobileHistoryDrawer({
  locale,
  chat,
  onClose,
  onNavigate,
}: {
  locale: Locale
  chat: AgentChatViewState
  onClose: () => void
  onNavigate: () => void
}) {
  const mk = locale === 'mk'
  const headingId = useId()
  const containerRef = useModalBehavior(true, onClose)
  if (typeof document === 'undefined') return null
  return createPortal(
    <div
      role="presentation"
      className="bg-ink/45 fixed inset-0 z-[70] flex backdrop-blur-[1px] lg:hidden"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={mk ? 'Разговори' : 'Conversations'}
        tabIndex={-1}
        className="bg-surface shadow-lift relative flex h-full w-[min(86vw,320px)] flex-col overflow-hidden focus:outline-none"
      >
        <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-3">
          <SidebarBrand locale={locale} />
          <button
            data-autofocus
            type="button"
            onClick={onClose}
            aria-label={mk ? 'Затвори разговори' : 'Close conversations'}
            title={mk ? 'Затвори разговори' : 'Close conversations'}
            className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 grid size-11 shrink-0 place-items-center rounded-xl border transition-colors"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
        <div className="px-3 pb-3">
          <NewChatButton
            locale={locale}
            hydrated={chat.hydrated}
            requestConversationAction={chat.requestConversationAction}
            onAfterAction={onNavigate}
            fullWidth
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          {chat.savedConversations.length > 0 ? (
            <>
              <h2
                id={headingId}
                className="text-muted flex items-center gap-1.5 px-2 pb-2 text-[11px] font-bold tracking-[0.08em] uppercase"
              >
                <MessagesSquare aria-hidden="true" className="size-3.5" />
                {mk ? 'Разговори' : 'Conversations'}
              </h2>
              <ConversationList locale={locale} chat={chat} onSelect={onNavigate} />
            </>
          ) : (
            <HistoryEmptyNote locale={locale} />
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
