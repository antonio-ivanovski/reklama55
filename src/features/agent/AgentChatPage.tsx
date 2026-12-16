import { useChat } from '@ai-sdk/react'
import { useQueryClient } from '@tanstack/react-query'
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
  Search,
  Send,
  Sparkles,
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

import { adDetailToSummary } from '#/components/AdActions'
import { useAccountSession } from '#/features/account/use-account'
import { accountKeys, addFavoriteRequest, removeFavoriteRequest } from '#/lib/account-client'
import {
  AGENT_CHAT_API,
  AGENT_CHAT_STORAGE_KEY,
  AGENT_MAX_COMPARE_IDS,
  AGENT_MAX_MESSAGES,
  agentAdIdInputSchema,
  agentApplySearchInputSchema,
  agentCompareAdsInputSchema,
  isAgentClientToolName,
  type AgentClientToolName,
  type AgentRequestContext,
} from '#/lib/agent/chat'
import { useDisplayCurrency } from '#/lib/currency'
import type { AdDetail, AdSummary, Locale } from '#/lib/domain'
import {
  addSavedAd,
  clearCompare,
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  removeDraft,
  removeSavedAd,
  setDraft,
  setSavedAdCollections,
  setSavedAdNote,
  toggleCompare,
  toggleSavedAd,
} from '#/lib/local-store'
import { buildSearchQueryString, cleanSearchState, type SearchUrlState } from '#/lib/search-params'
import { useLocalStore } from '#/lib/use-local-store'

import { AgentMarkdown } from './AgentMarkdown'
import { AgentToolError, AgentToolResult, AgentToolStatus } from './AgentToolViews'

const CONVERSATION_ID_PATTERN = /^[a-zA-Z0-9-]{8,64}$/
const MAX_STORED_CHAT_CHARS = 100_000
const NAVIGATION_DELAY_MS = 350

interface StoredChatDraft {
  version: 1
  conversationId: string
  messages: UIMessage[]
  updatedAt: string
}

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

function newConversationId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    // Fall back to a non-cryptographic id below.
  }
  return `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function parseStoredChat(value: unknown): StoredChatDraft | null {
  if (!isRecord(value)) return null
  const conversationId = value.conversationId
  if (typeof conversationId !== 'string' || !CONVERSATION_ID_PATTERN.test(conversationId)) {
    return null
  }
  if (!Array.isArray(value.messages)) return null
  const messages: UIMessage[] = []
  for (const rawMessage of value.messages.slice(-AGENT_MAX_MESSAGES)) {
    if (!isRecord(rawMessage)) continue
    if (rawMessage.role !== 'user' && rawMessage.role !== 'assistant') continue
    if (typeof rawMessage.id !== 'string' || !Array.isArray(rawMessage.parts)) continue
    const parts = rawMessage.parts.filter((part) => {
      if (!isRecord(part) || typeof part.type !== 'string') return false
      if (part.type === 'text' || part.type === 'reasoning') return typeof part.text === 'string'
      if (part.type.startsWith('tool-') || part.type === 'dynamic-tool') {
        return typeof part.toolCallId === 'string' && typeof part.state === 'string'
      }
      return false
    })
    if (parts.length === 0) continue
    messages.push({
      id: rawMessage.id,
      role: rawMessage.role,
      parts,
    } as UIMessage)
  }
  if (messages.length === 0) return null
  return {
    version: 1,
    conversationId,
    messages,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : new Date(0).toISOString(),
  }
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

function mapChatError(error: Error, locale: Locale): string {
  const message = error.message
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

function isAgentListingLike(value: unknown): value is AdSummary {
  return (
    isRecord(value) &&
    typeof value.id === 'number' &&
    typeof value.title === 'string' &&
    isRecord(value.price)
  )
}

async function fetchAdSummary(adId: number): Promise<AdSummary> {
  const response = await fetch(`/api/v1/ads/${adId}`, {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  })
  if (!response.ok) {
    throw new Error(`Listing ${adId} could not be loaded.`)
  }
  const body: unknown = await response.json().catch(() => null)
  if (!isRecord(body) || !isRecord(body.ad)) {
    throw new Error(`Listing ${adId} was not found.`)
  }
  const ad = body.ad
  if (!isAgentListingLike(ad)) {
    throw new Error(`Listing ${adId} was not found.`)
  }
  return adDetailToSummary(ad as unknown as AdDetail)
}

function findLocalSummary(adId: number): AdSummary | null {
  const snapshot = getLocalSnapshot()
  const saved = snapshot.savedAds[String(adId)]
  if (saved) return saved.ad
  const compared = snapshot.compare.find((entry) => entry.id === adId)
  if (compared) return compared.ad
  const recent = snapshot.recentlyViewed.find((entry) => entry.ad.id === adId)
  if (recent) return recent.ad
  return null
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
  })
}

export function AgentChatPage({ locale, context }: AgentChatPageProps) {
  const mk = locale === 'mk'
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const store = useLocalStore()
  const displayCurrency = useDisplayCurrency()
  const session = useAccountSession()
  const authRef = useRef(Boolean(session.data?.authenticated && session.data.user))
  const authenticated = Boolean(session.data?.authenticated && session.data.user)

  const conversationIdRef = useRef<string | null>(null)
  const hydratedRef = useRef(false)
  const restoredRef = useRef(false)
  const lastPersistedRef = useRef('')
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [hydrated, setHydrated] = useState(false)
  const [input, setInput] = useState(() => initialPromptFor(locale, context))
  const [chatError, setChatError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const stickToBottomRef = useRef(true)
  const suppressAutoSendRef = useRef(false)
  const messagesRef = useRef<UIMessage[]>([])
  const navigationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    authRef.current = authenticated
  }, [authenticated])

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
    sendAutomaticallyWhen: ({ messages: nextMessages }) =>
      !suppressAutoSendRef.current &&
      lastAssistantMessageIsCompleteWithToolCalls({ messages: nextMessages }),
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
  const ready = hydrated && !busy

  function scheduleNavigation(run: () => void) {
    if (navigationTimerRef.current !== null) clearTimeout(navigationTimerRef.current)
    navigationTimerRef.current = setTimeout(() => {
      navigationTimerRef.current = null
      run()
    }, NAVIGATION_DELAY_MS)
  }

  async function executeClientTool(
    toolName: AgentClientToolName,
    rawInput: unknown,
  ): Promise<unknown> {
    if (toolName === 'apply_search') {
      const parsed = agentApplySearchInputSchema.safeParse(rawInput)
      if (!parsed.success) throw new Error('Invalid search criteria.')
      const state: SearchUrlState = {}
      if (parsed.data.query) state.q = parsed.data.query
      if (parsed.data.categoryId !== undefined) state.cat = parsed.data.categoryId
      if (parsed.data.cityId !== undefined) state.city = parsed.data.cityId
      if (parsed.data.priceFrom !== undefined) state.priceFrom = parsed.data.priceFrom
      if (parsed.data.priceTo !== undefined) state.priceTo = parsed.data.priceTo
      if (parsed.data.sort === 'price_asc') state.sort = 'price_asc'
      if (parsed.data.filters) {
        for (const [key, value] of Object.entries(parsed.data.filters)) {
          const text = String(value).trim()
          if (text) Reflect.set(state, key, text)
        }
      }
      const clean = cleanSearchState(state)
      const url = `/${locale}/search${buildSearchQueryString(clean)}`
      scheduleNavigation(() => {
        void navigate({ to: '/$locale/search', params: { locale }, search: clean })
      })
      return { applied: true, url }
    }
    if (toolName === 'open_ad') {
      const parsed = agentAdIdInputSchema.safeParse(rawInput)
      if (!parsed.success) throw new Error('Invalid listing id.')
      const url = `/${locale}/ad/${parsed.data.adId}`
      scheduleNavigation(() => {
        void navigate({
          to: '/$locale/ad/$adId',
          params: { locale, adId: String(parsed.data.adId) },
        })
      })
      return { opened: true, url }
    }
    if (toolName === 'toggle_saved_ad') {
      const parsed = agentAdIdInputSchema.safeParse(rawInput)
      if (!parsed.success) throw new Error('Invalid listing id.')
      const adId = parsed.data.adId
      await ensureLocalStoreHydrated()
      const snapshot = getLocalSnapshot()
      if (!snapshot.hydrated) throw new Error('Saved listings are not ready yet. Try again.')
      const previousEntry = snapshot.savedAds[String(adId)]
      const summary = previousEntry?.ad ?? (await fetchAdSummary(adId))
      const saved = toggleSavedAd(summary)
      if (authRef.current) {
        try {
          if (previousEntry) await removeFavoriteRequest(adId)
          else await addFavoriteRequest(adId)
          void queryClient.invalidateQueries({ queryKey: accountKeys.favorites, exact: true })
        } catch {
          if (previousEntry) {
            addSavedAd(summary)
            if (previousEntry.note) setSavedAdNote(adId, previousEntry.note)
            if (previousEntry.collectionIds.length > 0) {
              setSavedAdCollections(adId, previousEntry.collectionIds)
            }
          } else {
            removeSavedAd(adId)
          }
          throw new Error('Could not sync with your account. Change reverted.')
        }
      }
      await flushLocalStoreWrites()
      return { adId, saved }
    }
    const parsed = agentCompareAdsInputSchema.safeParse(rawInput)
    if (!parsed.success) throw new Error('Choose 1-4 listing ids to compare.')
    const uniqueIds: number[] = []
    for (const id of parsed.data.adIds) {
      if (!uniqueIds.includes(id)) uniqueIds.push(id)
    }
    if (uniqueIds.length > AGENT_MAX_COMPARE_IDS) {
      throw new Error(`Comparison holds at most ${AGENT_MAX_COMPARE_IDS} listings.`)
    }
    await ensureLocalStoreHydrated()
    const snapshot = getLocalSnapshot()
    if (!snapshot.hydrated) throw new Error('Comparison is not ready yet. Try again.')
    const summaries = await Promise.all(
      uniqueIds.map(async (adId) => findLocalSummary(adId) ?? (await fetchAdSummary(adId))),
    )
    clearCompare()
    for (const summary of summaries) {
      const result = toggleCompare(summary)
      if (result.full) {
        throw new Error(`Comparison holds at most ${AGENT_MAX_COMPARE_IDS} listings.`)
      }
    }
    await flushLocalStoreWrites()
    return {
      adIds: uniqueIds,
      url: `/${locale}/compare?ids=${uniqueIds.join(',')}`,
    }
  }

  function handleClientToolCall(toolCallId: string, toolName: string, rawInput: unknown) {
    if (!isAgentClientToolName(toolName)) return
    void (async () => {
      try {
        const output = await executeClientTool(toolName, rawInput)
        if (toolName === 'apply_search' || toolName === 'open_ad') {
          suppressAutoSendRef.current = true
        }
        addToolOutput({ tool: toolName, toolCallId, output })
      } catch (error) {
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
      const stored = parseStoredChat(store.drafts[AGENT_CHAT_STORAGE_KEY])
      if (stored) {
        conversationIdRef.current = stored.conversationId
        setConversationId(stored.conversationId)
        lastPersistedRef.current = JSON.stringify(stored.messages)
        setMessages(stored.messages)
      } else {
        const newId = newConversationId()
        conversationIdRef.current = newId
        setConversationId(newId)
      }
      hydratedRef.current = true
      setHydrated(true)
    }
    void restore()
    return () => {
      cancelled = true
    }
  }, [store.hydrated, store.drafts, setMessages])

  useEffect(() => {
    if (!hydrated || (status !== 'ready' && status !== 'error')) return
    persistChat(messages)
  }, [hydrated, status, messages])

  useEffect(
    () => () => {
      if (navigationTimerRef.current !== null) clearTimeout(navigationTimerRef.current)
      if (hydratedRef.current) persistChat(messagesRef.current)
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

  function persistChat(chatMessages: UIMessage[]) {
    const currentConversationId = conversationIdRef.current
    if (!currentConversationId || !hydratedRef.current) return
    let trimmed = chatMessages.slice(-AGENT_MAX_MESSAGES)
    try {
      let serialized = JSON.stringify(trimmed)
      while (trimmed.length > 1 && serialized.length > MAX_STORED_CHAT_CHARS) {
        trimmed = trimmed.slice(1)
        serialized = JSON.stringify(trimmed)
      }
      if (serialized.length > MAX_STORED_CHAT_CHARS || serialized === lastPersistedRef.current)
        return
      lastPersistedRef.current = serialized
      setDraft(AGENT_CHAT_STORAGE_KEY, {
        version: 1,
        conversationId: currentConversationId,
        messages: trimmed,
        updatedAt: new Date().toISOString(),
      } satisfies StoredChatDraft)
    } catch {
      // Persistence is best-effort; never break the chat over storage errors.
    }
  }

  async function submitText(raw: string) {
    const text = raw.trim()
    if (!text || !hydrated || busy) return
    if (text.length > 2000) return
    suppressAutoSendRef.current = false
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

  function startNewChat() {
    if (busy) void stop()
    const newId = newConversationId()
    conversationIdRef.current = newId
    setConversationId(newId)
    lastPersistedRef.current = ''
    suppressAutoSendRef.current = false
    stickToBottomRef.current = true
    removeDraft(AGENT_CHAT_STORAGE_KEY)
    setMessages([])
    setInput(initialPromptFor(locale, context))
    setChatError(null)
    clearError()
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
              onClick={startNewChat}
              disabled={!hydrated}
              className="border-ink bg-surface text-ink hover:bg-butter inline-flex h-10 items-center gap-1.5 rounded-full border-2 px-3.5 text-xs font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
            >
              <MessageSquarePlus aria-hidden="true" className="size-4 shrink-0" />
              {mk ? 'Нов разговор' : 'New chat'}
            </button>
          </div>
        </div>
      </section>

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
