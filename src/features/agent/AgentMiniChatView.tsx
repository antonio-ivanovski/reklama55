import { Bot, Maximize2, MessageSquarePlus, Minus, Sparkles } from 'lucide-react'

import type { AgentRequestContext } from '#/lib/agent/chat'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

import {
  AGENT_EXAMPLE_PROMPTS,
  AgentChatErrorAlert,
  AgentComposer,
  AgentComposerFooter,
  AgentContextChip,
  AgentMissingThreadNotice,
  AgentTranscript,
  contextualPromptFor,
  type AgentChatViewState,
} from './AgentChatParts'
import {
  agentListingPrompts,
  matchingListing,
  type AgentListingInfo,
  type AgentPromptSuggestion,
} from './listing-context'

function buildMiniSuggestions(
  locale: Locale,
  context: AgentRequestContext | null | undefined,
): AgentPromptSuggestion[] {
  const mk = locale === 'mk'
  const suggestions: AgentPromptSuggestion[] = []
  const contextual = contextualPromptFor(locale, context)
  if (contextual) {
    suggestions.push({ id: 'context', icon: Sparkles, tone: 'bg-butter/70', text: contextual })
  }
  for (const prompt of AGENT_EXAMPLE_PROMPTS) {
    const text = mk ? prompt.text.mk : prompt.text.en
    if (suggestions.some((item) => item.text === text)) continue
    suggestions.push({ id: prompt.id, icon: prompt.icon, tone: prompt.tone, text })
    if (suggestions.length >= 5) break
  }
  return suggestions
}

export function AgentMiniChatView({
  locale,
  chat,
  listing,
  onMinimize,
  onExpand,
}: {
  locale: Locale
  chat: AgentChatViewState
  listing?: AgentListingInfo | null
  onMinimize?: () => void
  onExpand?: (id: string | undefined, context: AgentRequestContext | undefined) => void
}) {
  const mk = locale === 'mk'
  const isEmpty = chat.messages.length === 0
  const activeConversation = chat.savedConversations.find(
    (conversation) => conversation.id === chat.conversationId,
  )
  const headerTitle = activeConversation?.title || (mk ? 'AI асистент' : 'AI assistant')
  const adContext = chat.context?.adId !== undefined
  const matchedListing = matchingListing(listing, chat.context?.adId)
  const adPrompts = agentListingPrompts(locale, chat.context?.adId, matchedListing)
  const suggestions = adPrompts ?? buildMiniSuggestions(locale, chat.context)

  return (
    <div className="bg-surface text-ink flex h-full min-h-0 w-full flex-col overflow-hidden">
      <header className="border-line bg-surface flex shrink-0 items-center gap-1 border-b px-2 py-1.5">
        <span className="border-ink bg-butter grid size-8 shrink-0 place-items-center rounded-lg border-2">
          <Bot aria-hidden="true" className="size-3.5" />
        </span>
        <p className="font-display min-w-0 flex-1 truncate px-1 text-sm font-extrabold tracking-[-0.03em]">
          {headerTitle}
        </p>
        <button
          type="button"
          onClick={() => chat.requestConversationAction({ type: 'new' })}
          disabled={!chat.hydrated}
          aria-label={mk ? 'Нов разговор' : 'New chat'}
          title={mk ? 'Нов разговор' : 'New chat'}
          className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 grid size-11 shrink-0 place-items-center rounded-xl border transition-colors disabled:cursor-not-allowed disabled:opacity-60"
        >
          <MessageSquarePlus aria-hidden="true" className="size-4" />
        </button>
        {onExpand && (
          <button
            type="button"
            onClick={() => {
              const id = chat.messages.length > 0 ? (chat.conversationId ?? undefined) : undefined
              onExpand(id, chat.context ?? undefined)
            }}
            aria-label={mk ? 'Отвори целосен разговор' : 'Open full chat'}
            title={mk ? 'Отвори целосен разговор' : 'Open full chat'}
            className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 grid size-11 shrink-0 place-items-center rounded-xl border transition-colors"
          >
            <Maximize2 aria-hidden="true" className="size-4" />
          </button>
        )}
        {onMinimize && (
          <button
            type="button"
            onClick={onMinimize}
            aria-label={mk ? 'Намали разговор' : 'Minimize chat'}
            title={mk ? 'Намали разговор' : 'Minimize chat'}
            className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 grid size-11 shrink-0 place-items-center rounded-xl border transition-colors"
          >
            <Minus aria-hidden="true" className="size-4" />
          </button>
        )}
      </header>

      {chat.missingThread ? (
        <div className="border-line bg-canvas shrink-0 border-b px-2.5 py-2">
          <AgentMissingThreadNotice locale={locale} compact />
        </div>
      ) : null}

      {isEmpty ? (
        <div
          ref={chat.scrollRef}
          onScroll={chat.handleConversationScroll}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div className="flex min-h-full flex-col justify-center gap-3 p-3">
            <div className="min-w-0">
              <h2 className="font-display text-sm font-extrabold tracking-[-0.03em]">
                {adContext
                  ? mk
                    ? 'Што те интересира за овој оглас?'
                    : 'What interests you about this listing?'
                  : mk
                    ? 'Што бараш денес?'
                    : 'What are you looking for today?'}
              </h2>
              {!adContext && (
                <p className="text-muted mt-0.5 text-[11px] leading-relaxed font-semibold">
                  {mk ? 'Избери предлог или напиши порака.' : 'Pick a prompt or type a message.'}
                </p>
              )}
            </div>
            {chat.context && (
              <div className="flex">
                <AgentContextChip
                  locale={locale}
                  context={chat.context}
                  listing={matchedListing}
                  onRemove={chat.removeContext}
                />
              </div>
            )}
            {suggestions.length > 0 && (
              <ul className="flex flex-col gap-1.5">
                {suggestions.map((suggestion) => {
                  const Icon = suggestion.icon
                  return (
                    <li key={suggestion.id}>
                      <button
                        type="button"
                        disabled={!chat.ready}
                        onClick={() => {
                          void chat.submitText(suggestion.text)
                        }}
                        className="border-line bg-canvas/60 text-ink hover:border-ink hover:bg-butter/35 flex w-full items-start gap-2 rounded-xl border p-2.5 text-left text-xs leading-snug font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <span
                          className={cn(
                            'border-ink/10 grid size-6 shrink-0 place-items-center rounded-md border',
                            suggestion.tone,
                          )}
                        >
                          <Icon aria-hidden="true" className="size-3.5" />
                        </span>
                        <span className="min-w-0 flex-1 pt-0.5">{suggestion.text}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <AgentTranscript locale={locale} chat={chat} variant="mini" />
      )}

      <div className="border-line bg-surface shrink-0 border-t p-2.5">
        <div className="flex flex-col gap-1.5">
          {chat.chatError && <AgentChatErrorAlert message={chat.chatError} compact />}
          {!isEmpty && chat.context && (
            <div className="flex">
              <AgentContextChip
                locale={locale}
                context={chat.context}
                listing={matchedListing}
                onRemove={chat.removeContext}
              />
            </div>
          )}
          <AgentComposer locale={locale} variant="mini" chat={chat} context={chat.context} />
          <AgentComposerFooter locale={locale} compact />
        </div>
      </div>
    </div>
  )
}
