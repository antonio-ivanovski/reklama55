import { Link } from '@tanstack/react-router'
import { getToolName, isReasoningUIPart, isTextUIPart, isToolUIPart, type UIMessage } from 'ai'
import {
  ArrowDown,
  ArrowRight,
  Bot,
  Building2,
  CircleStop,
  GitCompareArrows,
  Info,
  LoaderCircle,
  Search,
  Send,
  Sparkles,
  TriangleAlert,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useMemo } from 'react'

import type { AgentRequestContext } from '#/lib/agent/chat'
import { cn } from '#/lib/cn'
import type { DisplayCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'

import { AgentMarkdown } from './AgentMarkdown'
import {
  AGENT_TOOL_LABELS,
  AgentToolError,
  AgentToolResult,
  AgentToolStatus,
} from './AgentToolViews'
import { resizeComposerTextarea } from './composer-size'
import { matchingListing, type AgentListingInfo } from './listing-context'
import { AgentListingRefsContext, buildAgentListingIndex } from './listing-refs'
import { ShoppingQuestion } from './ShoppingQuestion'
import type { useAgentChat } from './use-agent-chat'

export type AgentChatViewState = ReturnType<typeof useAgentChat>
export type AgentConversationAction = Parameters<AgentChatViewState['requestConversationAction']>[0]

export interface AgentExamplePrompt {
  id: string
  icon: LucideIcon
  tone: string
  text: { mk: string; en: string }
}

export const AGENT_EXAMPLE_PROMPTS: AgentExamplePrompt[] = [
  {
    id: 'car',
    icon: Search,
    tone: 'bg-skyblock/70',
    text: {
      mk: 'Барам Volkswagen Passat до 10.000 € во Скопје',
      en: 'Find a Volkswagen Passat under €10,000 in Skopje',
    },
  },
  {
    id: 'apartment',
    icon: Building2,
    tone: 'bg-mintblock/70',
    text: {
      mk: 'Прикажи станови во Скопје со барем 2 соби',
      en: 'Show apartments in Skopje with at least 2 rooms',
    },
  },
  {
    id: 'phone',
    icon: Sparkles,
    tone: 'bg-butter/70',
    text: {
      mk: 'Најди ми телефон до 300 €',
      en: 'Find me a phone under €300',
    },
  },
  {
    id: 'compare',
    icon: GitCompareArrows,
    tone: 'bg-peachblock/70',
    text: {
      mk: 'Најди два автомобили до 15.000 € и спореди ги',
      en: 'Find two cars under €15,000 and compare them',
    },
  },
]

export function contextualPromptFor(
  locale: Locale,
  context: AgentRequestContext | null | undefined,
): string {
  if (context?.adId !== undefined) {
    return locale === 'mk'
      ? 'Што можеш да ми кажеш за овој оглас?'
      : 'What can you tell me about this listing?'
  }
  if (context?.search?.q) {
    return locale === 'mk'
      ? `Помогни ми да најдам: ${context.search.q}`
      : `Help me find: ${context.search.q}`
  }
  return ''
}

export function AgentContextChip({
  locale,
  context,
  listing,
  onRemove,
  className,
}: {
  locale: Locale
  context: AgentRequestContext | null | undefined
  listing?: AgentListingInfo | null
  onRemove?: () => void
  className?: string
}) {
  if (!context) return null
  const mk = locale === 'mk'
  const searchParts: string[] = []
  if (context.search) {
    if (context.search.q) searchParts.push(`„${context.search.q}“`)
    if (
      context.search.cat !== undefined ||
      context.search.city !== undefined ||
      context.search.priceFrom !== undefined ||
      context.search.priceTo !== undefined
    ) {
      searchParts.push(mk ? 'со филтри' : 'with filters')
    }
  }
  const matchedListing = matchingListing(listing, context.adId)
  const parts: string[] = []
  if (context.adId !== undefined) {
    parts.push(mk ? `Оглас #${context.adId}` : `Listing #${context.adId}`)
  }
  if (searchParts.length > 0) parts.push(searchParts.join(' '))
  if (parts.length === 0 && !matchedListing) return null

  const removeButton = onRemove ? (
    <button
      type="button"
      onClick={onRemove}
      aria-label={mk ? 'Отстрани контекст' : 'Remove context'}
      title={mk ? 'Отстрани контекст' : 'Remove context'}
      className="text-muted hover:text-ink hover:bg-canvas relative -my-1 grid size-7 shrink-0 place-items-center rounded-full transition-colors after:absolute after:-inset-2 after:content-['']"
    >
      <X aria-hidden="true" className="size-3.5" />
    </button>
  ) : null

  return (
    <div
      className={cn(
        'border-line bg-surface text-ink/85 inline-flex max-w-full items-center gap-1.5 rounded-full border py-1.5 pr-2 pl-3 text-xs font-bold',
        className,
      )}
    >
      <Sparkles aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
      {matchedListing && context.adId !== undefined ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0">{mk ? 'Контекст: ' : 'Context: '}</span>
          <Link
            to="/$locale/ad/$adId"
            params={{ locale, adId: String(context.adId) }}
            title={matchedListing.title}
            className="text-cobalt hover:text-cobalt-deep block max-w-[min(58vw,22rem)] min-w-0 truncate underline underline-offset-2"
          >
            {matchedListing.title}
          </Link>
        </span>
      ) : (
        <span className="min-w-0 break-words">
          {mk ? 'Контекст: ' : 'Context: '}
          {parts.join(' · ')}
        </span>
      )}
      {!matchedListing && context.adId !== undefined && (
        <Link
          to="/$locale/ad/$adId"
          params={{ locale, adId: String(context.adId) }}
          className="text-cobalt hover:text-cobalt-deep relative underline underline-offset-2 after:absolute after:-inset-1.5 after:content-['']"
        >
          {mk ? 'Отвори' : 'Open'}
        </Link>
      )}
      {removeButton}
    </div>
  )
}

export function AgentChatErrorAlert({
  message,
  compact = false,
}: {
  message: string
  compact?: boolean
}) {
  return (
    <div
      role="alert"
      className={cn(
        'border-danger/30 bg-peachblock/50 text-ink flex items-start gap-2 rounded-xl border font-bold',
        compact ? 'px-2.5 py-2 text-[11px]' : 'px-3.5 py-2.5 text-xs',
      )}
    >
      <TriangleAlert aria-hidden="true" className="text-danger mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 flex-1">{message}</span>
    </div>
  )
}

export function AgentMissingThreadNotice({
  locale,
  compact = false,
}: {
  locale: Locale
  compact?: boolean
}) {
  const mk = locale === 'mk'
  return (
    <output
      className={cn(
        'border-ink/15 bg-butter/45 text-ink flex items-start gap-2 rounded-xl border font-bold',
        compact ? 'px-2.5 py-2 text-[11px]' : 'px-3.5 py-2.5 text-xs',
      )}
    >
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 flex-1">
        {mk
          ? 'Разговорот од врската не е пронајден — отворен е нов разговор.'
          : 'The linked conversation was not found — a new chat is open.'}
      </span>
    </output>
  )
}

export function AgentComposer({
  locale,
  variant,
  chat,
  context,
}: {
  locale: Locale
  variant: 'hero' | 'docked' | 'mini'
  chat: Pick<
    AgentChatViewState,
    | 'input'
    | 'setInput'
    | 'handleFormSubmit'
    | 'handleComposerKeyDown'
    | 'inputRef'
    | 'hydrated'
    | 'ready'
    | 'busy'
    | 'stop'
  >
  context?: AgentRequestContext | null
}) {
  const mk = locale === 'mk'
  const inputId = useId()
  const hintId = useId()
  const hero = variant === 'hero'
  const adPlaceholder = context?.adId !== undefined ? contextualPromptFor(locale, context) : ''
  const placeholder = adPlaceholder || (mk ? 'Напиши што бараш…' : 'Describe what you need…')

  const actionButton = chat.busy ? (
    <button
      type="button"
      onClick={() => {
        void chat.stop()
      }}
      aria-label={mk ? 'Запри одговор' : 'Stop response'}
      className={cn(
        'border-ink bg-surface text-ink hover:bg-peachblock grid shrink-0 place-items-center rounded-full border-2 transition-colors',
        hero ? 'size-11' : 'size-10',
      )}
    >
      <CircleStop aria-hidden="true" className="size-4" />
    </button>
  ) : (
    <button
      type="submit"
      disabled={!chat.ready || chat.input.trim().length === 0}
      aria-label={mk ? 'Испрати порака' : 'Send message'}
      className={cn(
        'bg-cobalt text-surface hover:bg-cobalt-deep disabled:bg-ink/15 disabled:text-muted grid shrink-0 place-items-center rounded-full transition-colors disabled:cursor-not-allowed',
        hero ? 'size-11' : 'size-10',
      )}
    >
      <Send aria-hidden="true" className="size-4" />
    </button>
  )

  return (
    <form onSubmit={chat.handleFormSubmit} className="w-full">
      <label htmlFor={inputId} className="sr-only">
        {mk ? 'Порака до асистентот' : 'Message to the assistant'}
      </label>
      <span id={hintId} className="sr-only">
        {mk
          ? 'Enter за испраќање, Shift+Enter за нов ред.'
          : 'Enter to send, Shift+Enter for a new line.'}
      </span>
      <div
        className={cn(
          'group/composer bg-surface focus-within:border-cobalt focus-within:ring-cobalt/15 border-2 transition-[border-color,box-shadow] focus-within:ring-2',
          hero
            ? 'border-ink shadow-tag-sm focus-within:shadow-tag flex flex-col rounded-[22px] p-2'
            : cn(
                'border-ink/15 flex items-end gap-1.5 rounded-[24px] py-1 pr-1 pl-2',
                variant === 'docked' && 'shadow-lift',
              ),
        )}
      >
        <textarea
          ref={chat.inputRef}
          id={inputId}
          name="message"
          autoComplete="off"
          aria-describedby={hintId}
          value={chat.input}
          onChange={(event) => chat.setInput(event.target.value)}
          onKeyDown={chat.handleComposerKeyDown}
          onFocus={(event) => resizeComposerTextarea(event.currentTarget)}
          rows={1}
          maxLength={2000}
          disabled={!chat.hydrated}
          placeholder={placeholder}
          className={cn(
            'text-ink placeholder:text-muted/75 w-full resize-none overflow-y-auto bg-transparent focus-visible:outline-none disabled:opacity-60',
            hero
              ? 'max-h-36 min-h-14 px-3.5 py-3 text-base leading-relaxed'
              : // Up to 3 rows at rest, ~6 while the composer has focus.
                'group-focus-within/composer:max-h-36 max-h-[5.5rem] min-h-10 min-w-0 flex-1 px-2 py-2 text-[15px] leading-6',
          )}
        />
        {hero ? (
          <div className="flex items-center justify-end gap-2 px-1 pb-0.5">{actionButton}</div>
        ) : (
          actionButton
        )}
      </div>
    </form>
  )
}

export function AgentComposerFooter({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'
  return (
    <div className="text-muted flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-semibold">
      <span className="min-w-0">
        {mk
          ? 'Асистентот може да греши — провери ги деталите пред контакт.'
          : 'The assistant can make mistakes — verify details before contacting.'}
      </span>
      <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
        <a
          href={`/${locale}/agent/playground`}
          className="hover:text-ink relative inline-flex items-center gap-1 underline underline-offset-2 after:absolute after:-inset-1.5 after:content-['']"
        >
          <Wrench aria-hidden="true" className="size-3" />
          WebMCP playground
        </a>
        <a
          href="/mcp"
          className="hover:text-ink relative inline-flex items-center gap-1 underline underline-offset-2 after:absolute after:-inset-1.5 after:content-['']"
        >
          MCP
          <ArrowRight aria-hidden="true" className="size-3" />
        </a>
      </span>
    </div>
  )
}

function lastAssistantMessage(messages: UIMessage[]): UIMessage | undefined {
  const last = messages.at(-1)
  return last?.role === 'assistant' ? last : undefined
}

function assistantHasActiveToolStatus(message: UIMessage | undefined): boolean {
  if (!message || message.role !== 'assistant') return false
  return message.parts.some(
    (part) =>
      isToolUIPart(part) &&
      (part.state === 'input-streaming' || part.state === 'input-available') &&
      Boolean(AGENT_TOOL_LABELS[getToolName(part)]),
  )
}

function assistantHasVisibleContent(message: UIMessage | undefined): boolean {
  if (!message || message.role !== 'assistant') return false
  return message.parts.some((part) => {
    if (isTextUIPart(part)) return part.text.trim().length > 0
    if (!isToolUIPart(part)) return false
    if (part.state === 'output-error' || part.state === 'output-denied') return true
    if (part.state === 'output-available') {
      const toolName = getToolName(part)
      return toolName !== 'list_categories' && toolName !== 'list_cities'
    }
    return false
  })
}

function renderToolPart(
  part: UIMessage['parts'][number],
  key: string,
  locale: Locale,
  displayCurrency: DisplayCurrency,
  compact: boolean,
  answer?: AgentChatViewState['submitText'],
  disabled = false,
) {
  if (!isToolUIPart(part)) return null
  const toolName = getToolName(part)
  const state = part.state
  const wrapperClass = compact
    ? 'min-w-0 max-w-full overflow-x-auto pt-0.5 [scrollbar-width:thin]'
    : 'min-w-0 max-w-full pt-0.5'
  if (state === 'output-error' || state === 'output-denied') {
    return (
      <div key={key} className={wrapperClass}>
        <AgentToolError locale={locale} />
      </div>
    )
  }
  if (state === 'output-available') {
    if (toolName === 'ask_question')
      return (
        <ShoppingQuestion
          key={key}
          input={part.input}
          locale={locale}
          answer={answer}
          disabled={disabled}
        />
      )
    const output = 'output' in part ? (part as { output?: unknown }).output : undefined
    const rendered = (
      <AgentToolResult
        toolName={toolName}
        output={output}
        locale={locale}
        displayCurrency={displayCurrency}
      />
    )
    if (!rendered) return null
    return (
      <div key={key} className={wrapperClass}>
        {rendered}
      </div>
    )
  }
  if (state === 'input-streaming' || state === 'input-available') {
    return (
      <div key={key} className={wrapperClass}>
        <AgentToolStatus toolName={toolName} state={state} locale={locale} />
      </div>
    )
  }
  return null
}

function renderMessage(
  message: UIMessage,
  locale: Locale,
  displayCurrency: DisplayCurrency,
  compact: boolean,
  answer?: AgentChatViewState['submitText'],
  disabled = false,
) {
  if (message.role === 'user') {
    const text = message.parts
      .filter(isTextUIPart)
      .map((part) => part.text)
      .join('\n')
      .trim()
    if (!text) return null
    return (
      <div key={message.id} className="flex justify-end">
        <div className="bg-ink text-surface max-w-[88%] rounded-[20px] rounded-br-md px-4 py-2.5 text-sm leading-relaxed font-semibold whitespace-pre-line sm:max-w-[78%]">
          {text}
        </div>
      </div>
    )
  }
  if (message.role !== 'assistant') return null
  const renderedParts = message.parts.flatMap((part, index) => {
    const key = `${message.id}-${index}`
    if (isTextUIPart(part)) {
      if (!part.text.trim()) return []
      return [
        <AgentMarkdown
          key={key}
          text={part.text}
          className={
            compact
              ? 'text-ink space-y-2.5 text-sm leading-relaxed'
              : 'text-ink space-y-2.5 text-sm leading-relaxed sm:text-[15px]'
          }
        />,
      ]
    }
    if (isReasoningUIPart(part)) return []
    if (isToolUIPart(part)) {
      if (
        part.type === 'tool-ask_question' &&
        message.parts.findIndex((p) => p.type === 'tool-ask_question') !== index
      )
        return []
      const rendered = renderToolPart(part, key, locale, displayCurrency, compact, answer, disabled)
      return rendered ? [rendered] : []
    }
    return []
  })
  if (renderedParts.length === 0) return null
  return (
    <div key={message.id} className="flex min-w-0 items-start gap-2.5 sm:gap-3">
      <span className="border-ink bg-butter shadow-tag-sm mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl border-2">
        <Bot aria-hidden="true" className="size-4" />
      </span>
      <div className="min-w-0 flex-1 space-y-2.5 pt-0.5">{renderedParts}</div>
    </div>
  )
}

export function AgentTranscript({
  locale,
  chat,
  variant,
  floatingComposer = false,
}: {
  locale: Locale
  chat: Pick<
    AgentChatViewState,
    | 'messages'
    | 'busy'
    | 'displayCurrency'
    | 'scrollRef'
    | 'handleConversationScroll'
    | 'showScrollButton'
    | 'scrollToBottom'
  > &
    Partial<Pick<AgentChatViewState, 'submitText' | 'ready' | 'releaseStickToBottom'>>
  variant: 'full' | 'mini'
  /** Reserve room for a floating composer measured into `--agent-composer-h`. */
  floatingComposer?: boolean
}) {
  const mk = locale === 'mk'
  const compact = variant === 'mini'
  const { messages, displayCurrency } = chat
  const listingRefs = useMemo(
    () => ({ index: buildAgentListingIndex(messages), locale, displayCurrency }),
    [messages, locale, displayCurrency],
  )
  const { scrollRef, releaseStickToBottom } = chat

  // Register scroll intent before the next streamed chunk can re-pin the view.
  useEffect(() => {
    const container = scrollRef.current
    if (!container || !releaseStickToBottom) return
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) releaseStickToBottom()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'PageUp' || event.key === 'ArrowUp' || event.key === 'Home') {
        releaseStickToBottom()
      }
    }
    container.addEventListener('wheel', onWheel, { passive: true })
    container.addEventListener('keydown', onKeyDown)
    return () => {
      container.removeEventListener('wheel', onWheel)
      container.removeEventListener('keydown', onKeyDown)
    }
  }, [scrollRef, releaseStickToBottom])

  const lastAssistant = lastAssistantMessage(chat.messages)
  const showBusyIndicator = chat.busy && !assistantHasActiveToolStatus(lastAssistant)
  const hasVisibleContent = assistantHasVisibleContent(lastAssistant)
  const busyLabel = hasVisibleContent
    ? mk
      ? 'Одговарам…'
      : 'Responding…'
    : mk
      ? 'Размислувам…'
      : 'Thinking…'
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={chat.scrollRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-busy={chat.busy}
        onScroll={chat.handleConversationScroll}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <AgentListingRefsContext.Provider value={listingRefs}>
          <div
            className={cn(
              'mx-auto flex w-full flex-col',
              compact ? 'gap-4 px-3 py-4' : 'max-w-3xl gap-6 px-4 pt-6 sm:px-6 sm:pt-8',
              !compact && !floatingComposer && 'pb-6 sm:pb-8',
              floatingComposer && 'pb-[calc(var(--agent-composer-h,7rem)+1rem)]',
            )}
          >
            {chat.messages.map((message) =>
              renderMessage(
                message,
                locale,
                chat.displayCurrency,
                compact,
                message === lastAssistant ? chat.submitText : undefined,
                chat.busy || chat.ready === false,
              ),
            )}
            {showBusyIndicator && (
              <output className="text-muted flex items-center gap-2.5 text-xs font-bold">
                <span className="border-ink bg-butter grid size-8 shrink-0 place-items-center rounded-xl border-2">
                  <Bot aria-hidden="true" className="size-4" />
                </span>
                <span className="callout inline-flex items-center gap-2">
                  <LoaderCircle
                    aria-hidden="true"
                    className="text-cobalt size-4 animate-spin motion-reduce:animate-none"
                  />
                  {busyLabel}
                </span>
              </output>
            )}
          </div>
        </AgentListingRefsContext.Provider>
      </div>
      {chat.showScrollButton && (
        <button
          type="button"
          onClick={chat.scrollToBottom}
          aria-label={mk ? 'Оди до најновото' : 'Scroll to latest'}
          className={cn(
            'border-ink bg-surface text-ink hover:bg-butter shadow-tag-sm absolute left-1/2 z-20 grid size-11 -translate-x-1/2 place-items-center rounded-full border-2 transition-colors',
            floatingComposer ? 'bottom-[calc(var(--agent-composer-h,7rem)+0.5rem)]' : 'bottom-4',
          )}
        >
          <ArrowDown aria-hidden="true" className="size-4" />
        </button>
      )}
    </div>
  )
}
