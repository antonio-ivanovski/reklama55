import { useChat } from '@ai-sdk/react'
import { useNavigate } from '@tanstack/react-router'
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithToolCalls,
  type UIMessage,
} from 'ai'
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
import { agentSearchParamsFromContext } from '#/lib/agent/route-context'
import { useDisplayCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'
import { removeDraft, setDraft } from '#/lib/local-store'
import { useLocalStore } from '#/lib/use-local-store'

import { executeAgentChatAction, type AgentChatActionResult } from './chat-actions'
import { resizeComposerTextarea } from './composer-size'
import { scrollFollowDecision } from './scroll-follow'

const NAVIGATION_DELAY_MS = 350

/** Composer text queued by an in-page launcher; a new `id` applies it once. */
export interface AgentPrefill {
  id: number
  text: string
}

export type AgentChatPageProps = {
  locale: Locale
  context?: AgentRequestContext
  threadId?: string
  mode?: 'full' | 'mini' | 'hidden'
  prefill?: AgentPrefill
  onMinimize?: () => void
  onExpand?: (id: string | undefined, context: AgentRequestContext | undefined) => void
}

type PendingConversationAction =
  | { type: 'select'; id: string; navigate?: boolean }
  | {
      type: 'new'
      navigate?: boolean
      missing?: boolean
      contextOverride?: { value: AgentRequestContext | undefined }
    }
  | { type: 'delete'; id: string; navigate?: boolean }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sameSearchContext(
  a: AgentRequestContext['search'],
  b: AgentRequestContext['search'],
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.q === b.q &&
    a.cat === b.cat &&
    a.city === b.city &&
    a.priceFrom === b.priceFrom &&
    a.priceTo === b.priceTo
  )
}

function sameAgentContext(
  a: AgentRequestContext | undefined,
  b: AgentRequestContext | undefined,
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.adId === b.adId && sameSearchContext(a.search, b.search)
}

function initialPromptFor(locale: Locale, context: AgentRequestContext | undefined): string {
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

function clientToolErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message.slice(0, 300)
  return 'The action could not be completed. Try again.'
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

function createAgentRequestBodyStore(initial: AgentChatRequestBody) {
  let current = initial
  return {
    transport: createAgentTransport(() => ({ ...current })),
    update(next: AgentChatRequestBody) {
      current = next
    },
  }
}

export function useAgentChat(props: AgentChatPageProps) {
  const { locale, mode = 'full' } = props
  const navigate = useNavigate()
  const store = useLocalStore()
  const displayCurrency = useDisplayCurrency()
  const session = useAccountSession()
  const sessionAuthRef = useRef(session.data?.authenticated)
  const sessionAuthenticated = session.data?.authenticated

  const [context, setContext] = useState<AgentRequestContext | undefined>(() => props.context)
  const contextDismissedRef = useRef(false)
  const contextDismissedAdIdRef = useRef<number | undefined>(undefined)
  const latestContextPropRef = useRef(props.context)
  const contextPropRef = useRef(props.context)
  const contextModeRef = useRef(mode)
  const lastModeRef = useRef(mode)

  const conversationIdRef = useRef<string | null>(null)
  const hydratedRef = useRef(false)
  const restoredRef = useRef(false)
  const lastPersistedRef = useRef('')
  const conversationGenerationRef = useRef(0)
  const conversationsRef = useRef<AgentConversation[]>([])
  const pendingConversationActionRef = useRef<PendingConversationAction | null>(null)
  const applyConversationActionRef = useRef<(action: PendingConversationAction) => void>(() => {})
  const requestConversationActionRef = useRef<(action: PendingConversationAction) => void>(() => {})
  const handledModeRef = useRef(mode)
  const handledThreadRef = useRef<string | undefined>(undefined)
  const stopPendingRef = useRef(false)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [conversations, setConversations] = useState<AgentConversation[]>([])
  const [pendingConversationAction, setPendingConversationAction] =
    useState<PendingConversationAction | null>(null)
  const [stopPending, setStopPending] = useState(false)
  const [hydrated, setHydrated] = useState(false)
  const [missingThread, setMissingThread] = useState(false)
  const [input, setInput] = useState(() => initialPromptFor(locale, props.context))
  const [chatError, setChatError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const stickToBottomRef = useRef(true)
  const lastScrollRef = useRef({ top: 0, height: 0 })
  const [showScrollButton, setShowScrollButton] = useState(false)
  const suppressAutoSendRef = useRef(false)
  const autoContinuationCountRef = useRef(0)
  const clientToolResultCacheRef = useRef(new Map<string, AgentChatActionResult>())
  const messagesRef = useRef<UIMessage[]>([])
  const navigationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    sessionAuthRef.current = sessionAuthenticated
  }, [sessionAuthenticated])

  useEffect(() => {
    if (mode !== 'hidden' || props.context !== undefined) {
      latestContextPropRef.current = props.context
    }
  })

  const [requestBody] = useState(() =>
    createAgentRequestBodyStore({
      conversationId: '',
      locale,
      ...(context ? { context } : {}),
    }),
  )
  const transport = requestBody.transport

  const syncPageContext = useCallback(
    (nextContext: AgentRequestContext | undefined) => {
      if (sameAgentContext(context, nextContext)) return
      const oldSeed = initialPromptFor(locale, context)
      const nextSeed = initialPromptFor(locale, nextContext)
      setContext(nextContext)
      if (nextContext !== undefined) {
        contextDismissedRef.current = false
        contextDismissedAdIdRef.current = undefined
      }
      setInput((current) => (current === '' || current === oldSeed ? nextSeed : current))
    },
    [context, locale],
  )

  const { messages, sendMessage, status, stop, setMessages, addToolOutput, clearError } = useChat({
    transport,
    sendAutomaticallyWhen: ({ messages: nextMessages }) => {
      if (suppressAutoSendRef.current) return false
      // Questions end a turn. A choice or a typed reply starts the next one.
      if (nextMessages.at(-1)?.parts.some((part) => part.type === 'tool-ask_question')) return false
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
    requestConversationActionRef.current = requestConversationAction
  })

  function navigateToThread(targetId: string, replace = false) {
    if (mode !== 'full') return
    handledThreadRef.current = targetId
    setMissingThread(false)
    void navigate({
      to: '/$locale/agent/$threadId',
      params: { locale, threadId: targetId },
      search: agentSearchParamsFromContext(context),
      ...(replace ? { replace: true } : {}),
    })
  }

  function navigateToBare(replace = false) {
    if (mode !== 'full') return
    handledThreadRef.current = undefined
    setMissingThread(false)
    void navigate({
      to: '/$locale/agent',
      params: { locale },
      search: agentSearchParamsFromContext(context),
      ...(replace ? { replace: true } : {}),
    })
  }

  function replaceFullRouteWithClearedSearch() {
    if (mode !== 'full') return
    const threadId = props.threadId
    handledThreadRef.current = threadId
    if (threadId !== undefined) {
      void navigate({
        to: '/$locale/agent/$threadId',
        params: { locale, threadId },
        search: {},
        replace: true,
      })
      return
    }
    void navigate({
      to: '/$locale/agent',
      params: { locale },
      search: {},
      replace: true,
    })
  }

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
      const ordered = loaded.document ? sortAgentConversations(loaded.document.conversations) : []
      let selected: AgentConversation | undefined
      let missing = false

      if (loaded.document) {
        const { document } = loaded
        if (loaded.migratedLegacy) {
          try {
            const built = buildAgentConversationsDocument(document.activeId, ordered)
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

        if (mode === 'full' && props.threadId !== undefined) {
          if (isValidAgentConversationId(props.threadId)) {
            selected = ordered.find((conversation) => conversation.id === props.threadId)
          }
          if (!selected) missing = true
        }
      } else if (mode === 'full' && props.threadId !== undefined) {
        missing = true
      }

      if (selected) {
        conversationsRef.current = ordered
        setConversations(ordered)
        conversationIdRef.current = selected.id
        setConversationId(selected.id)
        messagesRef.current = selected.messages
        setMessages(selected.messages)
      } else {
        const fresh = createAgentConversation()
        const next = [...ordered, fresh]
        conversationsRef.current = next
        setConversations(next)
        conversationIdRef.current = fresh.id
        setConversationId(fresh.id)
        messagesRef.current = []
        setMessages([])
      }
      setMissingThread(missing)
      handledModeRef.current = mode
      handledThreadRef.current = props.threadId
      hydratedRef.current = true
      setHydrated(true)
    }
    void restore()
    return () => {
      cancelled = true
    }
  }, [store.hydrated, store.drafts, setMessages, mode, props.threadId])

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
    resizeComposerTextarea(inputRef.current)
  }, [input, mode])

  useEffect(() => {
    if (!stickToBottomRef.current) return
    const container = scrollRef.current
    if (!container) return
    container.scrollTop = container.scrollHeight
    lastScrollRef.current = { top: container.scrollTop, height: container.scrollHeight }
    setShowScrollButton(false)
  }, [messages, status, mode])

  useEffect(() => {
    const previousMode = contextModeRef.current
    const previousProp = contextPropRef.current
    contextPropRef.current = props.context
    contextModeRef.current = mode
    if (mode !== 'full' || previousMode !== 'full') return
    if (sameAgentContext(previousProp, props.context)) return
    syncPageContext(props.context)
  }, [mode, props.context, syncPageContext])

  useEffect(() => {
    const previousMode = lastModeRef.current
    lastModeRef.current = mode
    if (mode !== 'mini') return
    if (props.context?.adId !== undefined) {
      if (contextDismissedAdIdRef.current === props.context.adId) return
    } else {
      // Non-listing context is adopted only when reopening a fresh chat.
      if (previousMode !== 'hidden' || contextDismissedRef.current) return
      if (messagesRef.current.length > 0 || busy) return
    }
    syncPageContext(props.context)
  }, [mode, props.context, busy, syncPageContext])

  // Applied after the page-context sync above so a launcher prompt wins over
  // the context seed; it is only prefilled, never sent automatically.
  const handledPrefillRef = useRef(0)
  const prefill = props.prefill
  useEffect(() => {
    if (!prefill || !hydrated || mode === 'hidden') return
    if (handledPrefillRef.current === prefill.id) return
    handledPrefillRef.current = prefill.id
    setInput(prefill.text.slice(0, 2000))
    inputRef.current?.focus()
  }, [prefill, hydrated, mode])

  useEffect(() => {
    if (!hydrated || !restoredRef.current) return
    const previousMode = handledModeRef.current
    const previousThread = handledThreadRef.current

    if (mode !== 'full') {
      if (previousMode === 'full') setMissingThread(false)
      handledModeRef.current = mode
      handledThreadRef.current = props.threadId
      return
    }

    if (previousMode !== 'full') {
      handledModeRef.current = 'full'
      setMissingThread(false)
      if (props.threadId !== undefined) {
        handledThreadRef.current = props.threadId
        if (props.threadId === conversationIdRef.current) {
          syncPageContext(props.context)
          return
        }
        if (isValidAgentConversationId(props.threadId)) {
          const target = conversationsRef.current.find(
            (conversation) => conversation.id === props.threadId,
          )
          if (target) {
            requestConversationActionRef.current({
              type: 'select',
              id: props.threadId,
              navigate: false,
            })
            syncPageContext(props.context)
            return
          }
        }
        setMissingThread(true)
        requestConversationActionRef.current({
          type: 'new',
          navigate: false,
          missing: true,
          contextOverride: { value: props.context },
        })
        return
      }
      handledThreadRef.current = undefined
      if (messagesRef.current.length > 0) {
        requestConversationActionRef.current({
          type: 'new',
          navigate: false,
          contextOverride: { value: props.context },
        })
        return
      }
      syncPageContext(props.context)
      return
    }

    if (props.threadId === previousThread) return
    handledThreadRef.current = props.threadId
    if (props.threadId === undefined) {
      // oxlint-disable-next-line react/set-state-in-effect -- navigating back to the bare chat clears the missing-thread notice
      setMissingThread(false)
      requestConversationActionRef.current({
        type: 'new',
        navigate: false,
        contextOverride: { value: props.context },
      })
      return
    }
    if (isValidAgentConversationId(props.threadId)) {
      const target = conversationsRef.current.find(
        (conversation) => conversation.id === props.threadId,
      )
      if (target) {
        if (props.threadId === conversationIdRef.current) {
          const pending = pendingConversationActionRef.current
          if (pending && pending.navigate === false) {
            pendingConversationActionRef.current = null
            setPendingConversationAction(null)
          }
          setMissingThread(false)
          return
        }
        setMissingThread(false)
        requestConversationActionRef.current({
          type: 'select',
          id: props.threadId,
          navigate: false,
        })
        return
      }
    }
    setMissingThread(true)
    requestConversationActionRef.current({
      type: 'new',
      navigate: false,
      missing: true,
      contextOverride: { value: props.context },
    })
  }, [hydrated, mode, props.threadId, props.context, context, locale, syncPageContext])

  const releaseStickToBottom = useCallback(() => {
    if (!stickToBottomRef.current) return
    stickToBottomRef.current = false
    setShowScrollButton(true)
  }, [])

  const isFollowingLatest = useCallback(() => stickToBottomRef.current, [])

  function handleConversationScroll() {
    const container = scrollRef.current
    if (!container) return
    const current = {
      top: container.scrollTop,
      height: container.scrollHeight,
      client: container.clientHeight,
    }
    const decision = scrollFollowDecision(lastScrollRef.current, current)
    lastScrollRef.current = { top: current.top, height: current.height }
    if (decision === 'stick') {
      stickToBottomRef.current = true
      setShowScrollButton(false)
    } else if (decision === 'release') {
      releaseStickToBottom()
    } else if (!stickToBottomRef.current) {
      setShowScrollButton(true)
    }
  }

  function scrollToBottom() {
    stickToBottomRef.current = true
    setShowScrollButton(false)
    const container = scrollRef.current
    if (!container) return
    container.scrollTop = container.scrollHeight
    lastScrollRef.current = { top: container.scrollTop, height: container.scrollHeight }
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
    setShowScrollButton(false)
    setChatError(null)
    clearError()
    persistConversations(ordered, target.id)
  }

  function freshChatContext(action?: PendingConversationAction): AgentRequestContext | undefined {
    if (mode === 'full') {
      if (action?.type === 'new' && action.contextOverride) return action.contextOverride.value
      return context
    }
    return latestContextPropRef.current
  }

  function resetInputForFreshChat(nextContext: AgentRequestContext | undefined) {
    contextDismissedRef.current = false
    contextDismissedAdIdRef.current = undefined
    if (!sameAgentContext(context, nextContext)) setContext(nextContext)
    setInput(initialPromptFor(locale, nextContext))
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
      setMissingThread(false)
      if (mode === 'full' && action.navigate !== false) navigateToThread(target.id)
      return
    }
    if (action.type === 'new') {
      commitActiveConversation(messagesRef.current)
      const fresh = createAgentConversation()
      const kept = conversationsRef.current.filter(
        (conversation) => conversation.messages.length > 0,
      )
      activateConversation(fresh, [...kept, fresh])
      resetInputForFreshChat(freshChatContext(action))
      setMissingThread(action.missing === true)
      if (mode === 'full' && action.navigate !== false && props.threadId !== undefined) {
        navigateToBare()
      }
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
        setMissingThread(false)
        if (mode === 'full' && action.navigate !== false) {
          navigateToThread(nextActive.id, true)
        }
      } else {
        const fresh = createAgentConversation()
        activateConversation(fresh, [fresh])
        resetInputForFreshChat(freshChatContext())
        setMissingThread(false)
        if (mode === 'full' && action.navigate !== false && props.threadId !== undefined) {
          navigateToBare(true)
        }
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

  function removeContext() {
    if (!context) return
    const previous = context
    contextDismissedRef.current = true
    contextDismissedAdIdRef.current = previous.adId
    setContext(undefined)
    const seed = initialPromptFor(locale, previous)
    if (seed) setInput((current) => (current === seed ? '' : current))
    replaceFullRouteWithClearedSearch()
  }

  async function submitText(raw: string) {
    const text = raw.trim()
    if (!text || !ready) return
    if (text.length > 2000) return
    const firstSendThreadId =
      mode === 'full' &&
      conversationIdRef.current !== null &&
      messagesRef.current.length === 0 &&
      props.threadId !== conversationIdRef.current
        ? conversationIdRef.current
        : null
    suppressAutoSendRef.current = false
    autoContinuationCountRef.current = 0
    clientToolResultCacheRef.current.clear()
    stickToBottomRef.current = true
    setShowScrollButton(false)
    setChatError(null)
    clearError()
    setInput('')
    requestBody.update({
      conversationId: conversationIdRef.current ?? conversationId ?? '',
      locale,
      ...(context ? { context } : {}),
    })
    if (firstSendThreadId !== null) navigateToThread(firstSendThreadId, true)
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

  const savedConversations = useMemo(
    () =>
      sortAgentConversations(
        conversations.filter((conversation) => conversation.messages.length > 0),
      ),
    [conversations],
  )

  return {
    messages,
    input,
    setInput,
    submitText,
    handleFormSubmit,
    handleComposerKeyDown,
    ready,
    busy,
    stop,
    chatError,
    hydrated,
    conversationId,
    savedConversations,
    requestConversationAction,
    context,
    removeContext,
    missingThread,
    displayCurrency,
    scrollRef,
    inputRef,
    handleConversationScroll,
    releaseStickToBottom,
    isFollowingLatest,
    showScrollButton,
    scrollToBottom,
  }
}
