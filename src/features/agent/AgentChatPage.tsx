import { useChat } from '@ai-sdk/react'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  DefaultChatTransport,
  getToolName,
  isReasoningUIPart,
  isTextUIPart,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithToolCalls,
  type UIMessage,
} from 'ai'
import {
  ArrowRight,
  Bot,
  Bookmark,
  Building2,
  CircleStop,
  GitCompareArrows,
  LoaderCircle,
  MessageSquarePlus,
  MessagesSquare,
  Search,
  Send,
  Sparkles,
  Trash2,
  TriangleAlert,
  Wrench,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'

import { useAccountSession } from '#/features/account/use-account'
import {
  AGENT_CHAT_API,
  AGENT_MAX_AUTO_CONTINUATIONS,
  isAgentClientToolName,
  type AgentRequestContext,
} from '#/lib/agent/chat'
import {
  AGENT_CONVERSATIONS_STORAGE_KEY,
  AGENT_LEGACY_CHAT_STORAGE_KEY,
  buildAgentConversationsDocument,
  createAgentConversation,
  isValidAgentConversationId,
  loadAgentConversations,
  sortAgentConversations,
  trimAgentMessagesForRequest,
  upsertAgentConversation,
  type AgentConversation,
} from '#/lib/agent/conversations'
import { useDisplayCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'
import { removeDraft, setDraft } from '#/lib/local-store'
import { useLocalStore } from '#/lib/use-local-store'

import { AgentMarkdown } from './AgentMarkdown'
import { AgentToolError, AgentToolResult, AgentToolStatus } from './AgentToolViews'
import { executeAgentChatAction, type AgentChatActionResult } from './chat-actions'

const NAVIGATION_DELAY_MS = 350

type PendingConversationAction =
  | { type: 'select'; id: string }
  | { type: 'new' }
  | { type: 'delete'; id: string }

interface ExamplePrompt {
  id: string
  icon: typeof Search
  text: { mk: string; en: string }
}

const EXAMPLE_PROMPTS: ExamplePrompt[] = [
  {
    id: 'car',
    icon: Search,
    text: {
      mk: 'Барам Volkswagen Passat до 10.000 € во Скопје',
      en: 'Find a Volkswagen Passat under €10,000 in Skopje',
    },
  },
  {
    id: 'apartment',
    icon: Building2,
    text: {
      mk: 'Прикажи станови во Скопје со барем 2 соби',
      en: 'Show apartments in Skopje with at least 2 rooms',
    },
  },
  {
    id: 'phone',
    icon: Sparkles,
    text: {
      mk: 'Најди ми телефон до 300 €',
      en: 'Find me a phone under €300',
    },
  },
  {
    id: 'compare',
    icon: GitCompareArrows,
    text: {
      mk: 'Најди два автомобили до 15.000 € и спореди ги',
      en: 'Find two cars under €15,000 and compare them',
    },
  },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function initialPromptFor(locale: Locale, context: AgentRequestContext | undefined): string {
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

function isRequestTooLargeError(error: Error): boolean {
  const status = (error as { statusCode?: unknown }).statusCode
  if (status === 413) return true
  return /REQUEST_TOO_LARGE|CONVERSATION_TOO_LONG|\b413\b/.test(error.message)
}

function mapChatError(error: Error, locale: Locale): string {
  const message = error.message
  if (isRequestTooLargeError(error)) {
    return locale === 'mk'
      ? 'Разговорот е предолг за испраќање. Започни нов разговор за да продолжиш.'
      : 'This conversation is too large to send. Start a new chat to continue.'
  }
  if (/RATE_LIMITED|Too many requests|429/i.test(message)) {
    return locale === 'mk'
      ? 'Премногу барања. Почекај една минута и обиди се повторно.'
      : 'Too many requests. Wait a minute and try again.'
  }
  if (/AGENT_NOT_CONFIGURED|not configured/i.test(message)) {
    return locale === 'mk'
      ? 'Асистентот не е конфигуриран на ова распоредување.'
      : 'The assistant is not configured on this deployment.'
  }
  if (/AGENT_DISABLED|disabled/i.test(message)) {
    return locale === 'mk'
      ? 'Асистентот е привремено исклучен.'
      : 'The assistant is disabled right now.'
  }
  return locale === 'mk'
    ? 'Асистентот е привремено недостапен. Обиди се повторно.'
    : 'The assistant is temporarily unavailable. Try again.'
}

function autoContinuationLimitMessage(locale: Locale): string {
  return locale === 'mk'
    ? 'Асистентот запре по повеќе автоматски чекори. Напиши нова порака за да продолжиш.'
    : 'The assistant stopped after repeated automatic actions. Send a new message to continue.'
}

function canonicalToolInput(value: unknown): string {
  const seen = new WeakSet<object>()
  try {
    return (
      JSON.stringify(value, (_key, entry: unknown) => {
        if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return entry
        if (seen.has(entry)) return null
        seen.add(entry)
        const sorted: Record<string, unknown> = {}
        for (const key of Object.keys(entry).toSorted()) {
          sorted[key] = (entry as Record<string, unknown>)[key]
        }
        return sorted
      }) ?? ''
    )
  } catch {
    return ''
  }
}

function clientToolCacheKey(toolName: string, rawInput: unknown): string {
  return `${toolName}:${canonicalToolInput(rawInput)}`
}

function assistantHasVisibleContent(message: UIMessage | undefined): boolean {
  if (!message || message.role !== 'assistant') return false
  return message.parts.some((part) => {
    if (isTextUIPart(part)) return part.text.trim().length > 0
    if (!isToolUIPart(part)) return false
    if (part.state === 'input-streaming' || part.state === 'input-available') return true
    if (part.state === 'output-error' || part.state === 'output-denied') return true
    if (part.state === 'output-available') {
      const toolName = getToolName(part)
      return toolName !== 'list_categories' && toolName !== 'list_cities'
    }
    return false
  })
}

function clientToolErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message.slice(0, 300)
  return 'The action could not be completed. Try again.'
}

function ContextChip({
  locale,
  context,
}: {
  locale: Locale
  context: AgentRequestContext | undefined
}) {
  if (!context) return null
  const parts: string[] = []
  if (context.adId !== undefined) {
    parts.push(locale === 'mk' ? `Оглас #${context.adId}` : `Listing #${context.adId}`)
  }
  if (context.search) {
    const searchParts: string[] = []
    if (context.search.q) searchParts.push(`„${context.search.q}“`)
    if (
      context.search.cat !== undefined ||
      context.search.city !== undefined ||
      context.search.priceFrom !== undefined ||
      context.search.priceTo !== undefined
    ) {
      searchParts.push(locale === 'mk' ? 'со филтри' : 'with filters')
    }
    if (searchParts.length > 0) parts.push(searchParts.join(' '))
  }
  if (parts.length === 0) return null
  return (
    <div className="border-ink/15 bg-canvas/70 text-ink/80 mt-4 inline-flex max-w-full flex-wrap items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold">
      <Sparkles aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
      <span className="min-w-0 break-words">
        {locale === 'mk' ? 'Контекст: ' : 'Context: '}
        {parts.join(' · ')}
      </span>
      {context.adId !== undefined && (
        <Link
          to="/$locale/ad/$adId"
          params={{ locale, adId: String(context.adId) }}
          className="text-cobalt hover:text-cobalt-deep underline underline-offset-2"
        >
          {locale === 'mk' ? 'Отвори' : 'Open'}
        </Link>
      )}
    </div>
  )
}

interface AgentChatPageProps {
  locale: Locale
  context?: AgentRequestContext
}

interface AgentChatRequestBody {
  conversationId: string
  locale: Locale
  context?: AgentRequestContext
}

function createAgentTransport(requestBody: () => AgentChatRequestBody) {
  return new DefaultChatTransport<UIMessage>({
    api: AGENT_CHAT_API,
    credentials: 'same-origin',
    body: requestBody,
    prepareSendMessagesRequest: ({ messages, body }) => {
      const envelope = (body ?? {}) as Partial<AgentChatRequestBody>
      return {
        body: {
          ...envelope,
          messages: trimAgentMessagesForRequest(messages, envelope),
        },
      }
    },
  })
}

export function AgentChatPage({ locale, context }: AgentChatPageProps) {
  const mk = locale === 'mk'
  const navigate = useNavigate()
  const store = useLocalStore()
  const displayCurrency = useDisplayCurrency()
  const session = useAccountSession()
  const sessionAuthRef = useRef(session.data?.authenticated)
  const sessionAuthenticated = session.data?.authenticated

  const conversationIdRef = useRef<string | null>(null)
  const hydratedRef = useRef(false)
  const restoredRef = useRef(false)
  const lastPersistedRef = useRef('')
  const conversationGenerationRef = useRef(0)
  const conversationsRef = useRef<AgentConversation[]>([])
  const pendingConversationActionRef = useRef<PendingConversationAction | null>(null)
  const applyConversationActionRef = useRef<(action: PendingConversationAction) => void>(() => {})
  const stopPendingRef = useRef(false)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [conversations, setConversations] = useState<AgentConversation[]>([])
  const [pendingConversationAction, setPendingConversationAction] =
    useState<PendingConversationAction | null>(null)
  const [stopPending, setStopPending] = useState(false)
  const [hydrated, setHydrated] = useState(false)
  const [input, setInput] = useState(() => initialPromptFor(locale, context))
  const [chatError, setChatError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const stickToBottomRef = useRef(true)
  const suppressAutoSendRef = useRef(false)
  const autoContinuationCountRef = useRef(0)
  const clientToolResultCacheRef = useRef(new Map<string, AgentChatActionResult>())
  const messagesRef = useRef<UIMessage[]>([])
  const navigationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    sessionAuthRef.current = sessionAuthenticated
  }, [sessionAuthenticated])

  const requestBody = useCallback(
    (): AgentChatRequestBody => ({
      conversationId: conversationId ?? '',
      locale,
      ...(context ? { context } : {}),
    }),
    [conversationId, locale, context],
  )
  const transport = useMemo(() => createAgentTransport(requestBody), [requestBody])

  const { messages, sendMessage, status, stop, setMessages, addToolOutput, clearError } = useChat({
    transport,
    sendAutomaticallyWhen: ({ messages: nextMessages }) => {
      if (suppressAutoSendRef.current) return false
      if (!lastAssistantMessageIsCompleteWithToolCalls({ messages: nextMessages })) return false
      if (autoContinuationCountRef.current >= AGENT_MAX_AUTO_CONTINUATIONS) {
        setChatError(autoContinuationLimitMessage(locale))
        return false
      }
      autoContinuationCountRef.current += 1
      return true
    },
    onError: (error) => {
      setChatError(mapChatError(error, locale))
    },
    onToolCall: ({ toolCall }) => {
      const toolName = toolCall.toolName
      const inputValue = isRecord(toolCall) && 'input' in toolCall ? toolCall.input : undefined
      handleClientToolCall(toolCall.toolCallId, toolName, inputValue)
    },
  })

  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  const busy = status === 'submitted' || status === 'streaming'
  const conversationActionPending = stopPending || pendingConversationAction !== null
  const ready = hydrated && !busy && !conversationActionPending

  useEffect(() => {
    applyConversationActionRef.current = applyConversationAction
  })

  function scheduleNavigation(run: () => void) {
    if (navigationTimerRef.current !== null) clearTimeout(navigationTimerRef.current)
    const generation = conversationGenerationRef.current
    const activeConversationId = conversationIdRef.current
    navigationTimerRef.current = setTimeout(() => {
      navigationTimerRef.current = null
      if (
        conversationGenerationRef.current !== generation ||
        conversationIdRef.current !== activeConversationId
      ) {
        return
      }
      run()
    }, NAVIGATION_DELAY_MS)
  }

  function handleClientToolCall(toolCallId: string, toolName: string, rawInput: unknown) {
    if (!isAgentClientToolName(toolName)) return
    const callConversationId = conversationIdRef.current
    const callGeneration = conversationGenerationRef.current
    const isStale = () =>
      conversationGenerationRef.current !== callGeneration ||
      conversationIdRef.current !== callConversationId
    void (async () => {
      const cacheKey = clientToolCacheKey(toolName, rawInput)
      const cached = clientToolResultCacheRef.current.get(cacheKey)
      if (cached !== undefined) {
        if (isStale()) return
        if (toolName === 'apply_search' || toolName === 'open_ad') {
          suppressAutoSendRef.current = true
        }
        addToolOutput({ tool: toolName, toolCallId, output: cached })
        return
      }
      try {
        const output = await executeAgentChatAction(toolName, rawInput, {
          locale,
          authenticated: sessionAuthRef.current,
          scheduleNavigation: (run) => {
            if (isStale()) return
            scheduleNavigation(() => {
              if (isStale()) return
              run()
            })
          },
          navigateToSearch: (search) => {
            if (isStale()) return
            void navigate({ to: '/$locale/search', params: { locale }, search })
          },
          navigateToAd: (adId) => {
            if (isStale()) return
            void navigate({
              to: '/$locale/ad/$adId',
              params: { locale, adId: String(adId) },
            })
          },
        })
        if (isStale()) return
        if (toolName === 'apply_search' || toolName === 'open_ad') {
          suppressAutoSendRef.current = true
        }
        const cache = clientToolResultCacheRef.current
        if (cache.size >= 64) {
          const oldest = cache.keys().next().value
          if (oldest !== undefined) cache.delete(oldest)
        }
        cache.set(cacheKey, output)
        addToolOutput({ tool: toolName, toolCallId, output })
      } catch (error) {
        if (isStale()) return
        addToolOutput({
          tool: toolName,
          toolCallId,
          state: 'output-error',
          errorText: clientToolErrorMessage(error),
        })
      }
    })()
  }

  useEffect(() => {
    if (!store.hydrated || restoredRef.current) return undefined
    let cancelled = false
    async function restore() {
      await Promise.resolve()
      if (cancelled || restoredRef.current) return
      restoredRef.current = true
      const loaded = loadAgentConversations(store.drafts)
      if (loaded.document) {
        const { document } = loaded
        const active =
          document.conversations.find((conversation) => conversation.id === document.activeId) ??
          document.conversations[0]
        if (active) {
          const ordered = sortAgentConversations(document.conversations)
          conversationsRef.current = ordered
          setConversations(ordered)
          conversationIdRef.current = active.id
          setConversationId(active.id)
          messagesRef.current = active.messages
          setMessages(active.messages)
          if (loaded.migratedLegacy) {
            try {
              const built = buildAgentConversationsDocument(active.id, ordered)
              if (built) {
                setDraft(AGENT_CONVERSATIONS_STORAGE_KEY, built)
                lastPersistedRef.current = JSON.stringify(built)
                try {
                  removeDraft(AGENT_LEGACY_CHAT_STORAGE_KEY)
                } catch {
                  // Legacy key cleanup is best effort.
                }
              }
            } catch {
              // Migration persistence is best effort; the chat still loads in memory.
            }
          } else {
            lastPersistedRef.current = JSON.stringify(document)
            if (Object.hasOwn(store.drafts, AGENT_LEGACY_CHAT_STORAGE_KEY)) {
              try {
                removeDraft(AGENT_LEGACY_CHAT_STORAGE_KEY)
              } catch {
                // Stale legacy key cleanup is best effort.
              }
            }
          }
          hydratedRef.current = true
          setHydrated(true)
          return
        }
      }
      const fresh = createAgentConversation()
      conversationsRef.current = [fresh]
      setConversations([fresh])
      conversationIdRef.current = fresh.id
      setConversationId(fresh.id)
      messagesRef.current = []
      setMessages([])
      hydratedRef.current = true
      setHydrated(true)
    }
    void restore()
    return () => {
      cancelled = true
    }
  }, [store.hydrated, store.drafts, setMessages])

  useEffect(() => {
    if (!hydrated || busy) return
    const activeId = conversationIdRef.current
    if (!activeId || activeId !== conversationId) return
    const result = upsertAgentConversation(
      conversationsRef.current,
      activeId,
      messages,
      new Date().toISOString(),
    )
    if (!result.changed) return
    conversationsRef.current = result.conversations
    setConversations(result.conversations)
    persistConversations(result.conversations, activeId)
  }, [hydrated, busy, messages, conversationId])

  useEffect(() => {
    if (!hydrated || busy || stopPending) return
    const pending = pendingConversationActionRef.current
    if (!pending) return
    setPendingConversationAction(null)
    applyConversationActionRef.current(pending)
  }, [hydrated, busy, stopPending, pendingConversationAction])

  useEffect(
    () => () => {
      if (navigationTimerRef.current !== null) {
        clearTimeout(navigationTimerRef.current)
        navigationTimerRef.current = null
      }
      if (!hydratedRef.current) return
      const activeId = conversationIdRef.current
      if (!activeId) return
      try {
        const result = upsertAgentConversation(
          conversationsRef.current,
          activeId,
          messagesRef.current,
          new Date().toISOString(),
        )
        if (result.changed) {
          conversationsRef.current = result.conversations
          persistConversations(result.conversations, activeId)
        }
      } catch {
        // Persistence is best-effort; never break unmount.
      }
    },
    [],
  )

  useEffect(() => {
    const container = scrollRef.current
    if (!container) return
    const textarea = inputRef.current
    if (textarea) {
      textarea.style.height = 'auto'
      textarea.style.height = `${Math.min(textarea.scrollHeight, 144)}px`
    }
  }, [input])

  useEffect(() => {
    if (!stickToBottomRef.current) return
    const container = scrollRef.current
    if (!container) return
    container.scrollTop = container.scrollHeight
  }, [messages, status])

  function handleConversationScroll() {
    const container = scrollRef.current
    if (!container) return
    stickToBottomRef.current =
      container.scrollHeight - container.scrollTop - container.clientHeight < 96
  }

  function setPendingAction(action: PendingConversationAction | null) {
    pendingConversationActionRef.current = action
    setPendingConversationAction(action)
  }

  function updateConversations(next: AgentConversation[]) {
    conversationsRef.current = next
    setConversations(next)
  }

  function persistConversations(next: AgentConversation[], activeId: string | null) {
    if (!hydratedRef.current || !activeId) return
    try {
      const document = buildAgentConversationsDocument(activeId, next)
      if (!document) {
        if (lastPersistedRef.current !== '') {
          removeDraft(AGENT_CONVERSATIONS_STORAGE_KEY)
          lastPersistedRef.current = ''
        }
        return
      }
      const serialized = JSON.stringify(document)
      if (serialized === lastPersistedRef.current) return
      setDraft(AGENT_CONVERSATIONS_STORAGE_KEY, document)
      lastPersistedRef.current = serialized
    } catch {
      // Persistence is best-effort; never break the chat over storage errors.
    }
  }

  function commitActiveConversation(chatMessages: UIMessage[]): AgentConversation[] {
    const activeId = conversationIdRef.current
    if (!activeId) return conversationsRef.current
    const result = upsertAgentConversation(
      conversationsRef.current,
      activeId,
      chatMessages,
      new Date().toISOString(),
    )
    if (!result.changed) return conversationsRef.current
    conversationsRef.current = result.conversations
    setConversations(result.conversations)
    return result.conversations
  }

  function activateConversation(target: AgentConversation, nextConversations: AgentConversation[]) {
    conversationGenerationRef.current += 1
    if (navigationTimerRef.current !== null) {
      clearTimeout(navigationTimerRef.current)
      navigationTimerRef.current = null
    }
    const ordered = sortAgentConversations(nextConversations)
    conversationsRef.current = ordered
    setConversations(ordered)
    conversationIdRef.current = target.id
    setConversationId(target.id)
    messagesRef.current = target.messages
    setMessages(target.messages)
    suppressAutoSendRef.current = false
    stickToBottomRef.current = true
    setChatError(null)
    clearError()
    persistConversations(ordered, target.id)
  }

  function applyConversationAction(action: PendingConversationAction) {
    if (!hydratedRef.current) return
    if (action.type === 'select') {
      if (!isValidAgentConversationId(action.id) || action.id === conversationIdRef.current) return
      const target = conversationsRef.current.find((conversation) => conversation.id === action.id)
      if (!target) return
      commitActiveConversation(messagesRef.current)
      const next = sortAgentConversations(
        conversationsRef.current.filter(
          (conversation) => conversation.messages.length > 0 || conversation.id === target.id,
        ),
      )
      activateConversation(target, next)
      return
    }
    if (action.type === 'new') {
      commitActiveConversation(messagesRef.current)
      const fresh = createAgentConversation()
      const kept = conversationsRef.current.filter(
        (conversation) => conversation.messages.length > 0,
      )
      activateConversation(fresh, [...kept, fresh])
      setInput(initialPromptFor(locale, context))
      return
    }
    const targetId = action.id
    const target = conversationsRef.current.find((conversation) => conversation.id === targetId)
    if (!target) return
    commitActiveConversation(messagesRef.current)
    const remaining = conversationsRef.current.filter(
      (conversation) => conversation.id !== targetId,
    )
    if (targetId === conversationIdRef.current) {
      const candidates = sortAgentConversations(
        remaining.filter((conversation) => conversation.messages.length > 0),
      )
      const nextActive = candidates[0]
      if (nextActive) {
        activateConversation(nextActive, candidates)
      } else {
        const fresh = createAgentConversation()
        activateConversation(fresh, [fresh])
        setInput(initialPromptFor(locale, context))
      }
      return
    }
    const kept = remaining.filter(
      (conversation) =>
        conversation.messages.length > 0 || conversation.id === conversationIdRef.current,
    )
    const ordered = sortAgentConversations(kept)
    updateConversations(ordered)
    persistConversations(ordered, conversationIdRef.current)
  }

  function requestConversationAction(action: PendingConversationAction) {
    if (!hydratedRef.current) return
    if (busy || stopPending || stopPendingRef.current) {
      setPendingAction(action)
      if (busy && !stopPendingRef.current) {
        stopPendingRef.current = true
        setStopPending(true)
        void (async () => {
          try {
            await stop()
          } catch {
            // Stopping is best effort; the pending action waits for a non-busy state.
          } finally {
            stopPendingRef.current = false
            setStopPending(false)
          }
        })()
      }
      return
    }
    if (pendingConversationActionRef.current) {
      setPendingAction(action)
      return
    }
    applyConversationAction(action)
  }

  async function submitText(raw: string) {
    const text = raw.trim()
    if (!text || !ready) return
    if (text.length > 2000) return
    suppressAutoSendRef.current = false
    autoContinuationCountRef.current = 0
    clientToolResultCacheRef.current.clear()
    stickToBottomRef.current = true
    setChatError(null)
    clearError()
    setInput('')
    try {
      await sendMessage({ text })
    } catch (error) {
      setChatError(
        error instanceof Error ? mapChatError(error, locale) : mapChatError(new Error(''), locale),
      )
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submitText(input)
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    void submitText(input)
  }

  function renderToolPart(part: UIMessage['parts'][number], key: string) {
    if (!isToolUIPart(part)) return null
    const toolName = getToolName(part)
    const state = part.state
    if (state === 'output-error' || state === 'output-denied') {
      return (
        <div key={key} className="pt-1">
          <AgentToolError locale={locale} />
        </div>
      )
    }
    if (state === 'output-available') {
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
        <div key={key} className="pt-1">
          {rendered}
        </div>
      )
    }
    if (state === 'input-streaming' || state === 'input-available') {
      return (
        <div key={key} className="pt-1">
          <AgentToolStatus toolName={toolName} state={state} locale={locale} />
        </div>
      )
    }
    return null
  }

  function renderMessage(message: UIMessage) {
    if (message.role === 'user') {
      const text = message.parts
        .filter(isTextUIPart)
        .map((part) => part.text)
        .join('\n')
        .trim()
      if (!text) return null
      return (
        <div key={message.id} className="flex justify-end">
          <div className="bg-ink text-surface max-w-[88%] rounded-[22px] rounded-br-md px-4 py-3 text-sm leading-relaxed font-semibold whitespace-pre-line sm:max-w-[75%]">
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
            className="text-ink space-y-2.5 text-sm leading-relaxed sm:text-[15px]"
          />,
        ]
      }
      if (isReasoningUIPart(part)) return []
      if (isToolUIPart(part)) {
        const rendered = renderToolPart(part, key)
        return rendered ? [rendered] : []
      }
      return []
    })
    if (renderedParts.length === 0) return null
    return (
      <div key={message.id} className="flex items-start gap-2.5 sm:gap-3">
        <span className="border-ink bg-butter shadow-tag mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl border-2">
          <Bot aria-hidden="true" className="size-4" />
        </span>
        <div className="border-ink/10 bg-canvas/55 min-w-0 flex-1 space-y-2 rounded-[22px] rounded-tl-md border p-3.5 sm:p-4">
          {renderedParts}
        </div>
      </div>
    )
  }

  const isEmpty = messages.length === 0
  const showThinking =
    status === 'submitted' ||
    (status === 'streaming' && !assistantHasVisibleContent(messages.at(-1)))
  const savedConversations = useMemo(
    () =>
      sortAgentConversations(
        conversations.filter((conversation) => conversation.messages.length > 0),
      ),
    [conversations],
  )

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <section className="border-ink bg-surface shadow-card relative overflow-hidden rounded-[28px] border-2 p-5 sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[-35%] right-[-10%] size-[300px] rounded-full opacity-70 [background:radial-gradient(circle_at_center,var(--color-skyblock)_0%,transparent_68%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[-45%] left-[35%] size-[240px] rounded-full opacity-50 [background:radial-gradient(circle_at_center,var(--color-butter)_0%,transparent_70%)]"
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-3">
              <span className="border-ink bg-butter shadow-tag grid size-11 -rotate-2 place-items-center rounded-2xl border-2">
                <Bot aria-hidden="true" className="size-5" />
              </span>
              <span className="border-ink/15 bg-canvas text-ink inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold tracking-[0.08em] uppercase">
                <Sparkles aria-hidden="true" className="text-cobalt size-4" />
                {mk ? 'AI асистент' : 'AI assistant'}
              </span>
            </div>
            <h1 className="font-display mt-4 text-[clamp(1.9rem,4.4vw,3.2rem)] leading-[1.05] font-extrabold tracking-[-0.05em] text-balance">
              {mk ? 'Прашај, споредувај, најди.' : 'Ask, compare, find.'}
            </h1>
            <p className="text-muted mt-3 max-w-[64ch] text-sm leading-relaxed sm:text-base">
              {mk
                ? 'Опиши што бараш со свои зборови. Асистентот пребарува огласи, проверува детали и цени, а резултатите можеш веднаш да ги зачуваш или споредиш.'
                : 'Describe what you need in your own words. The assistant searches listings, checks details and prices, and lets you save or compare results right away.'}
            </p>
            <ContextChip locale={locale} context={context} />
          </div>
          <div className="relative flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => requestConversationAction({ type: 'new' })}
              disabled={!hydrated}
              className="border-ink bg-surface text-ink hover:bg-butter inline-flex h-10 items-center gap-1.5 rounded-full border-2 px-3.5 text-xs font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
            >
              <MessageSquarePlus aria-hidden="true" className="size-4 shrink-0" />
              {mk ? 'Нов разговор' : 'New chat'}
            </button>
          </div>
        </div>
      </section>

      {savedConversations.length > 0 && (
        <section
          aria-labelledby="agent-conversations-heading"
          className="border-ink/15 bg-surface/80 rounded-[22px] border px-3 py-2.5"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <h2
              id="agent-conversations-heading"
              className="text-muted inline-flex shrink-0 items-center gap-1.5 text-[11px] font-bold tracking-[0.08em] uppercase"
            >
              <MessagesSquare aria-hidden="true" className="size-3.5" />
              {mk ? 'Разговори' : 'Conversations'}
            </h2>
            <ul className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {savedConversations.map((conversation) => {
                const title =
                  conversation.title || (mk ? 'Разговор без наслов' : 'Untitled conversation')
                const isActive = conversation.id === conversationId
                return (
                  <li
                    key={conversation.id}
                    className={
                      isActive
                        ? 'border-ink bg-butter flex max-w-full items-center gap-0.5 rounded-full border-2 p-0.5'
                        : 'border-ink/10 bg-canvas/60 flex max-w-full items-center gap-0.5 rounded-full border-2 p-0.5'
                    }
                  >
                    <button
                      type="button"
                      onClick={() =>
                        requestConversationAction({ type: 'select', id: conversation.id })
                      }
                      disabled={!hydrated}
                      aria-current={isActive ? 'true' : undefined}
                      className="text-ink focus-visible:ring-cobalt/40 min-h-10 max-w-[15rem] truncate rounded-full px-3 py-2 text-left text-xs font-bold hover:underline focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {title}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        requestConversationAction({ type: 'delete', id: conversation.id })
                      }
                      disabled={!hydrated}
                      aria-label={
                        mk ? `Избриши разговор: ${title}` : `Delete conversation: ${title}`
                      }
                      className="text-muted hover:text-danger hover:bg-peachblock/60 focus-visible:ring-cobalt/40 grid size-10 shrink-0 place-items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </section>
      )}

      <section
        aria-label={mk ? 'Разговор со асистентот' : 'Assistant conversation'}
        className="border-ink bg-surface shadow-card flex flex-col overflow-hidden rounded-[28px] border-2"
      >
        <div
          ref={scrollRef}
          role="log"
          aria-live="polite"
          aria-relevant="additions text"
          aria-busy={busy}
          onScroll={handleConversationScroll}
          className="flex max-h-[min(64dvh,720px)] min-h-[340px] flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-6"
        >
          {isEmpty ? (
            <div className="m-auto flex w-full max-w-3xl flex-col items-center gap-4 py-2 text-center">
              <span className="border-ink bg-skyblock/60 grid size-12 place-items-center rounded-2xl border-2">
                <Sparkles aria-hidden="true" className="size-5" />
              </span>
              <div>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.03em] sm:text-2xl">
                  {mk ? 'Што бараш денес?' : 'What are you looking for today?'}
                </h2>
                <p className="text-muted mt-1.5 text-sm leading-relaxed">
                  {mk
                    ? 'Пробај еден од овие предлози или напиши свој барање.'
                    : 'Try one of these prompts or write your own request.'}
                </p>
              </div>
              <ul className="mt-1 grid w-full gap-2 sm:grid-cols-2">
                {EXAMPLE_PROMPTS.map((prompt) => {
                  const Icon = prompt.icon
                  return (
                    <li key={prompt.id}>
                      <button
                        type="button"
                        disabled={!ready}
                        onClick={() => {
                          void submitText(mk ? prompt.text.mk : prompt.text.en)
                        }}
                        className="border-ink/10 bg-canvas/60 text-ink hover:border-ink hover:bg-butter/50 flex h-full w-full items-start gap-2.5 rounded-2xl border p-3 text-left text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <span className="border-ink/10 bg-surface mt-0.5 grid size-7 shrink-0 place-items-center rounded-xl border">
                          <Icon aria-hidden="true" className="size-3.5" />
                        </span>
                        <span className="min-w-0 leading-snug">
                          {mk ? prompt.text.mk : prompt.text.en}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : (
            messages.map((message) => renderMessage(message))
          )}
          {showThinking && (
            <div className="text-muted flex items-center gap-2.5 text-xs font-bold">
              <span className="border-ink bg-butter grid size-8 place-items-center rounded-xl border-2">
                <Bot aria-hidden="true" className="size-4" />
              </span>
              <span className="callout inline-flex items-center gap-2">
                <LoaderCircle aria-hidden="true" className="text-cobalt size-4 animate-spin" />
                {mk ? 'Размислувам…' : 'Thinking…'}
              </span>
            </div>
          )}
        </div>

        {chatError && (
          <div
            role="alert"
            className="border-danger/30 bg-peachblock/50 text-ink mx-4 mb-3 flex items-start gap-2 rounded-2xl border-2 px-3.5 py-2.5 text-xs font-bold sm:mx-6"
          >
            <TriangleAlert aria-hidden="true" className="text-danger mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 flex-1">{chatError}</span>
            <button
              type="button"
              onClick={() => {
                setChatError(null)
                clearError()
              }}
              className="text-ink/70 hover:text-ink underline underline-offset-2"
            >
              {mk ? 'Затвори' : 'Dismiss'}
            </button>
          </div>
        )}

        <div className="border-ink/10 bg-canvas/45 border-t p-3 sm:p-4">
          <form onSubmit={handleFormSubmit} className="flex flex-col gap-2">
            <label htmlFor="agent-chat-input" className="sr-only">
              {mk ? 'Порака до асистентот' : 'Message to the assistant'}
            </label>
            <div className="border-ink/20 bg-surface focus-within:border-cobalt focus-within:ring-cobalt/20 flex items-end gap-2 rounded-[22px] border-2 p-2 transition-colors focus-within:ring-2">
              <textarea
                ref={inputRef}
                id="agent-chat-input"
                name="message"
                autoComplete="off"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleComposerKeyDown}
                rows={1}
                maxLength={2000}
                disabled={!hydrated}
                placeholder={
                  mk
                    ? 'Напиши што бараш… (Enter за испраќање, Shift+Enter за нов ред)'
                    : 'Describe what you need… (Enter to send, Shift+Enter for newline)'
                }
                className="text-ink placeholder:text-muted/75 focus-visible:ring-cobalt/40 max-h-36 min-h-10 w-full resize-none overflow-y-auto bg-transparent px-2.5 py-2 text-sm leading-relaxed focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
              />
              {busy ? (
                <button
                  type="button"
                  onClick={() => {
                    void stop()
                  }}
                  aria-label={mk ? 'Запри одговор' : 'Stop response'}
                  className="border-ink bg-surface text-ink hover:bg-peachblock grid size-10 shrink-0 place-items-center rounded-full border-2 transition-colors"
                >
                  <CircleStop aria-hidden="true" className="size-4" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!ready || input.trim().length === 0}
                  aria-label={mk ? 'Испрати порака' : 'Send message'}
                  className="bg-cobalt text-surface hover:bg-cobalt-deep disabled:bg-ink/20 grid size-10 shrink-0 place-items-center rounded-full transition-colors disabled:cursor-not-allowed"
                >
                  <Send aria-hidden="true" className="size-4" />
                </button>
              )}
            </div>
            <div className="text-muted flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] font-semibold">
              <span>
                {mk
                  ? 'Асистентот може да греши — провери ги деталите пред контакт.'
                  : 'The assistant can make mistakes — verify details before contacting.'}
              </span>
              <span className="inline-flex flex-wrap items-center gap-2">
                <a
                  href={`/${locale}/agent/playground`}
                  className="hover:text-ink inline-flex items-center gap-1 underline underline-offset-2"
                >
                  <Wrench aria-hidden="true" className="size-3" />
                  {mk ? 'WebMCP playground' : 'WebMCP playground'}
                </a>
                <a
                  href="/mcp"
                  className="hover:text-ink inline-flex items-center gap-1 underline underline-offset-2"
                >
                  MCP
                  <ArrowRight aria-hidden="true" className="size-3" />
                </a>
              </span>
            </div>
          </form>
        </div>
      </section>

      <p className="text-muted flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-xs font-semibold">
        <span className="inline-flex items-center gap-1.5">
          <Search aria-hidden="true" className="size-3.5" />
          {mk ? 'Пребарување' : 'Search'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <GitCompareArrows aria-hidden="true" className="size-3.5" />
          {mk ? 'Споредба' : 'Compare'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Bookmark aria-hidden="true" className="size-3.5" />
          {mk ? 'Зачувани' : 'Saved'}
        </span>
      </p>
    </div>
  )
}
