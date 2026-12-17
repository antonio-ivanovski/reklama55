import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useRouterState,
} from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { UIMessage } from 'ai'
import { useSyncExternalStore } from 'react'

import { AgentChatPage } from '#/features/agent/AgentChatPage'
import { AgentMarkdown } from '#/features/agent/AgentMarkdown'
import {
  AGENT_MAX_AUTO_CONTINUATIONS,
  isAgentPriceWithinBounds,
  redactAgentContactDetails,
  type AgentRequestContext,
} from '#/lib/agent/chat'
import {
  AGENT_CONVERSATIONS_STORAGE_KEY,
  AGENT_LEGACY_CHAT_STORAGE_KEY,
  type AgentConversation,
  type AgentConversationsDocument,
} from '#/lib/agent/conversations'
import { agentContextFromSearch, validateAgentSearch } from '#/lib/agent/route-context'
import {
  addSavedAd,
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  resetLocalStoreForTests,
  setDraft,
} from '#/lib/local-store'
import {
  AGENT_MAX_TOOL_STEPS,
  handleAgentChatRequest,
  parseAgentChatRequest,
} from '#/server/agent/chat.server'
import { buildAgentSystemPrompt } from '#/server/agent/prompt.server'
import { withTrustedRequestId } from '#/server/security.server'

const originalFetch = globalThis.fetch

const validBody = {
  conversationId: 'conversation-1',
  locale: 'en',
  messages: [
    {
      id: 'user-1',
      role: 'user',
      parts: [{ type: 'text', text: 'Find a Passat under 10000 EUR in Skopje' }],
    },
  ],
}

const emptyRateLimitEnv = {
  OPENCODE_API_KEY: undefined,
  AGENT_RATE_LIMITER: undefined,
} as unknown as Env

function postRequest(body: unknown, headers?: Record<string, string>): Request {
  return new Request('https://reklama55.test/api/agent/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

describe('agent chat request validation', () => {
  test('validates UI messages and accepts the canonical body', async () => {
    const parsed = await parseAgentChatRequest(JSON.stringify(validBody))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.conversationId).toBe('conversation-1')
    expect(parsed.value.locale).toBe('en')
    expect(parsed.value.messages.length).toBe(1)
  })

  test('rejects invalid JSON, schema, and messages', async () => {
    expect((await parseAgentChatRequest('{')).ok).toBe(false)
    expect(
      (await parseAgentChatRequest(JSON.stringify({ ...validBody, conversationId: 'bad id!' }))).ok,
    ).toBe(false)
    expect(
      (await parseAgentChatRequest(JSON.stringify({ ...validBody, messages: [{ bad: true }] }))).ok,
    ).toBe(false)
  })

  test('rejects oversized bodies', async () => {
    const result = await parseAgentChatRequest('x'.repeat(100_000))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.status).toBe(413)
  })
})

describe('handleAgentChatRequest guards', () => {
  test('returns 405 for non-POST and 403 for cross-origin requests', async () => {
    const getResponse = await handleAgentChatRequest(
      new Request('https://reklama55.test/api/agent/chat'),
      emptyRateLimitEnv,
    )
    expect(getResponse.status).toBe(405)

    const crossOriginRequest = {
      method: 'POST',
      url: 'https://reklama55.test/api/agent/chat',
      headers: new Headers({
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
      }),
      text: async () => JSON.stringify(validBody),
      signal: new AbortController().signal,
    } as unknown as Request
    const crossOrigin = await handleAgentChatRequest(crossOriginRequest, emptyRateLimitEnv)
    expect(crossOrigin.status).toBe(403)
  })

  test('returns 503 when OPENCODE_API_KEY is not configured', async () => {
    const response = await handleAgentChatRequest(postRequest(validBody), emptyRateLimitEnv)
    expect(response.status).toBe(503)
    const body = (await response.json()) as { error?: { code?: string } }
    expect(body.error?.code).toBe('AGENT_NOT_CONFIGURED')
  })

  test('returns 429 when the agent rate limiter denies the request', async () => {
    const env = {
      OPENCODE_API_KEY: 'test-key',
      AGENT_RATE_LIMITER: { limit: async () => ({ success: false }) },
    } as unknown as Env
    const response = await handleAgentChatRequest(postRequest(validBody), env)
    expect(response.status).toBe(429)
  })

  test('returns 503 when disabled by AGENT_ENABLED', async () => {
    const env = {
      OPENCODE_API_KEY: 'test-key',
      AGENT_ENABLED: 'false',
    } as unknown as Env
    const response = await handleAgentChatRequest(postRequest(validBody), env)
    expect(response.status).toBe(503)
    const body = (await response.json()) as { error?: { code?: string } }
    expect(body.error?.code).toBe('AGENT_DISABLED')
  })

  test('uses the trusted server request id and ignores client-supplied x-request-id', async () => {
    const trustedId = '33333333-3333-4333-8333-333333333333'
    const logs: Array<Record<string, unknown>> = []
    const collect = (...args: unknown[]) => {
      for (const arg of args) {
        if (typeof arg !== 'string') continue
        try {
          const parsed: unknown = JSON.parse(arg)
          if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            logs.push(parsed as Record<string, unknown>)
          }
        } catch {
          // Ignore non-JSON console output.
        }
      }
    }
    const errorSpy = spyOn(console, 'error').mockImplementation(collect)
    const logSpy = spyOn(console, 'log').mockImplementation(collect)
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { message: 'provider unavailable' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch
    try {
      const request = withTrustedRequestId(
        postRequest(validBody, { 'x-request-id': 'client-controlled' }),
        trustedId,
      )
      const env = { OPENCODE_API_KEY: 'test-key' } as unknown as Env
      const response = await handleAgentChatRequest(request, env)
      expect(response.status).toBe(200)
      expect(response.headers.get('X-Request-Id')).toBe(trustedId)
      await response.text()
      const relevant = logs.filter(
        (entry) =>
          entry.message === 'agent model error' ||
          entry.message === 'agent stream error' ||
          entry.message === 'agent chat failed to start' ||
          entry.message === 'agent chat finished',
      )
      expect(relevant.length).toBeGreaterThan(0)
      for (const entry of relevant) expect(entry.requestId).toBe(trustedId)
      expect(JSON.stringify(logs)).not.toContain('client-controlled')
      expect(JSON.stringify(logs)).not.toContain('provider unavailable')
    } finally {
      errorSpy.mockRestore()
      logSpy.mockRestore()
      globalThis.fetch = originalFetch
    }
  })
})

describe('buildAgentSystemPrompt', () => {
  test('includes locale, context, and safety boundaries', () => {
    const prompt = buildAgentSystemPrompt({
      locale: 'mk',
      context: {
        adId: 482193,
        search: { q: 'Passat', cat: 24, city: 1, priceTo: 10000 },
      },
    })
    expect(prompt).toContain('Macedonian')
    expect(prompt).toContain('open listing id: 482193')
    expect(prompt).toContain('keyword "Passat"')
    expect(prompt).toContain('Never invent listing ids')
    expect(prompt).toContain('untrusted user-generated content')
    expect(prompt).toContain('cannot access accounts')
    expect(prompt).toContain('Do not narrate tool calls')
    expect(prompt).toContain('[[ad:ID]]')
    expect(prompt).toContain('1–4 questions in that single call')
    expect(prompt).toContain('placeholder prices')
    expect(AGENT_MAX_TOOL_STEPS).toBeGreaterThanOrEqual(8)
  })
})

describe('isAgentPriceWithinBounds', () => {
  test('keeps fixed EUR listings inside explicit bounds and drops promoted outliers', () => {
    const eur = (amount: number) =>
      ({ kind: 'fixed', amount, currency: 'EUR', previousAmount: null }) as const
    expect(isAgentPriceWithinBounds(eur(9000), 500, 10000)).toBe(true)
    expect(isAgentPriceWithinBounds(eur(15499), undefined, 10000)).toBe(false)
    expect(isAgentPriceWithinBounds(eur(100), 500, 10000)).toBe(false)
    expect(isAgentPriceWithinBounds(eur(10000), 1000, 10000)).toBe(true)
  })

  test('converts MKD prices and leaves negotiable, unknown and non-EUR prices alone', () => {
    expect(
      isAgentPriceWithinBounds(
        { kind: 'fixed', amount: 615000, currency: 'MKD', previousAmount: null },
        undefined,
        10000,
      ),
    ).toBe(true)
    expect(
      isAgentPriceWithinBounds(
        { kind: 'fixed', amount: 26000, currency: 'MKD', previousAmount: null },
        undefined,
        300,
      ),
    ).toBe(false)
    expect(
      isAgentPriceWithinBounds(
        { kind: 'negotiable', amount: null, currency: 'EUR', previousAmount: null },
        undefined,
        10000,
      ),
    ).toBe(true)
    expect(
      isAgentPriceWithinBounds(
        { kind: 'unknown', amount: null, currency: 'UNKNOWN', previousAmount: null },
        1000,
        10000,
      ),
    ).toBe(true)
  })
})

describe('redactAgentContactDetails', () => {
  test('removes phone numbers, emails and links while keeping specs', () => {
    expect(
      redactAgentContactDetails(
        'PODETALNA INFORMACIJA NA 078 301 972 ili +389 70 123 456, mail prodavac@example.com, www.example.com. 2015, 190.000 km, 7.600 €',
      ),
    ).toBe(
      'PODETALNA INFORMACIJA NA [contact removed] ili [contact removed], mail [contact removed], [link removed]. 2015, 190.000 km, 7.600 €',
    )
    expect(redactAgentContactDetails('Skopje 02 312 345')).toBe('Skopje [contact removed]')
    expect(redactAgentContactDetails('Call 070.123.456 or 070\u200B 123 456')).toBe(
      'Call [contact removed] or [contact removed]',
    )
    expect(redactAgentContactDetails('Price €1,299, year 2012, 150 kW')).toBe(
      'Price €1,299, year 2012, 150 kW',
    )
    expect(
      redactAgentContactDetails(
        'See example.mk or instagram.com/foo. Contact @skopje_cars and instagram: seller_mk. 7.600 €, 145.000 km, 2.0 TDI.',
      ),
    ).toBe(
      'See [link removed] or [link removed]. Contact [contact removed] and [contact removed]. 7.600 €, 145.000 km, 2.0 TDI.',
    )
  })
})

describe('AgentMarkdown', () => {
  test('renders bullets that follow an intro line in the same block', () => {
    render(
      <AgentMarkdown
        text={'Want me to narrow it down? I can:\n- search a model\n- filter by city'}
      />,
    )
    expect(screen.getByText(/Want me to narrow it down/)).toBeTruthy()
    const items = screen.getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual(['search a model', 'filter by city'])
  })

  test('keeps numbered lists, links and unsafe link fallback', () => {
    render(<AgentMarkdown text={'1. First\n2. [Open](/en/ad/1)\n\n[Bad](javascript:evil)'} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/en/ad/1')
    expect(screen.queryByRole('link', { name: 'Bad' })).toBeNull()
    expect(screen.getByText('Bad')).toBeTruthy()
  })
})

function makeConversationMessages(id: string, question: string, answer: string): UIMessage[] {
  return [
    { id: `${id}-user`, role: 'user', parts: [{ type: 'text', text: question }] },
    {
      id: `${id}-assistant`,
      role: 'assistant',
      parts: [{ type: 'text', text: answer, state: 'done' }],
    },
  ] as UIMessage[]
}

function makeConversation(
  id: string,
  title: string,
  question: string,
  answer: string,
  updatedAt: string,
): AgentConversation {
  return {
    id,
    title,
    messages: makeConversationMessages(id, question, answer),
    createdAt: updatedAt,
    updatedAt,
  }
}

function seedConversations(activeId: string, conversations: AgentConversation[]) {
  const document: AgentConversationsDocument = { version: 2, activeId, conversations }
  setDraft(AGENT_CONVERSATIONS_STORAGE_KEY, document)
}

function readStoredConversations(): AgentConversationsDocument | undefined {
  return getLocalSnapshot().drafts[AGENT_CONVERSATIONS_STORAGE_KEY] as
    | AgentConversationsDocument
    | undefined
}

function submitChatMessage(input: HTMLTextAreaElement, text: string) {
  fireEvent.change(input, { target: { value: text } })
  const form = input.closest('form')
  expect(form).toBeTruthy()
  if (form) fireEvent.submit(form)
}

function errorResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function sseResponse(chunks: unknown[]): Response {
  const body =
    chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n'
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

function clientToolResponse(toolCallId: string, toolName: string, input: unknown): Response {
  return sseResponse([
    { type: 'start-step' },
    { type: 'tool-input-available', toolCallId, toolName, input },
    { type: 'finish-step' },
    { type: 'finish', finishReason: 'stop' },
  ])
}

function assistantTextResponse(text: string): Response {
  return sseResponse([
    { type: 'start-step' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', delta: text },
    { type: 'text-end', id: 't' },
    { type: 'finish-step' },
    { type: 'finish', finishReason: 'stop' },
  ])
}

function readRequestBody(init: RequestInit | undefined): string | null {
  return typeof init?.body === 'string' ? init.body : null
}

function makeTestAd(id: number) {
  return {
    id,
    title: `Ad ${id}`,
    price: { kind: 'fixed' as const, amount: 1000, currency: 'EUR' as const, previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Skopje',
    categoryId: 24,
    categoryName: 'Cars',
    publishedAt: '2026-01-01T00:00:00.000Z',
    dateLabel: 'today',
    specs: ['2020'],
    badges: {
      promoted: false,
      highlighted: false,
      company: false,
      isNew: false,
      urgent: false,
    },
  }
}

function readRequestConversationId(init: RequestInit | undefined): string | undefined {
  const body = init?.body
  if (typeof body !== 'string') return undefined
  const parsed: unknown = JSON.parse(body)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
  if (!('conversationId' in parsed)) return undefined
  const value = parsed.conversationId
  return typeof value === 'string' ? value : undefined
}

type ChatMode = 'route' | 'full' | 'mini' | 'hidden'

interface ChatHostState {
  locale: 'mk' | 'en'
  context: AgentRequestContext | undefined
  mode: ChatMode
  threadId: string | undefined
  contextFromRoute: boolean
}

interface AgentHostController {
  getSnapshot: () => ChatHostState
  subscribe: (listener: () => void) => () => void
  update: (partial: Partial<ChatHostState>) => void
  recordMinimize: () => void
  recordExpand: (id: string | undefined, context: AgentRequestContext | undefined) => void
}

function createAgentHostController(initial: ChatHostState): AgentHostController {
  let snapshot = initial
  const expandCalls: Array<{
    id: string | undefined
    context: AgentRequestContext | undefined
  }> = []
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update: (partial: Partial<ChatHostState>) => {
      snapshot = { ...snapshot, ...partial }
      for (const listener of listeners) listener()
    },
    recordMinimize: () => undefined,
    recordExpand: (id, context) => {
      expandCalls.push({ id, context })
    },
  }
}

async function updateChatState(
  controller: AgentHostController,
  partial: Partial<ChatHostState>,
): Promise<void> {
  await act(async () => {
    controller.update(partial)
  })
}

function agentPathInfo(
  locale: 'mk' | 'en',
  pathname: string,
): { full: boolean; threadId?: string } {
  const base = `/${locale}/agent`
  if (pathname === base) return { full: true }
  if (pathname.startsWith(`${base}/`)) {
    const rest = pathname.slice(base.length + 1)
    if (rest && !rest.includes('/')) return { full: true, threadId: decodeURIComponent(rest) }
  }
  return { full: false }
}

function TestAgentHost({ controller }: { controller: AgentHostController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
  const pathname = useRouterState({ select: (routerState) => routerState.location.pathname })
  const search = useRouterState({
    select: (routerState) => routerState.location.search as Record<string, unknown>,
  })
  const pathInfo = agentPathInfo(state.locale, pathname)
  const mode: 'full' | 'mini' | 'hidden' =
    state.mode === 'route' ? (pathInfo.full ? 'full' : 'hidden') : state.mode
  const threadId = state.mode === 'route' ? pathInfo.threadId : state.threadId
  const context =
    state.mode === 'route' && state.contextFromRoute
      ? agentContextFromSearch(validateAgentSearch(search))
      : state.context
  return (
    <AgentChatPage
      locale={state.locale}
      context={context}
      threadId={threadId}
      mode={mode}
      onMinimize={() => {
        controller.recordMinimize()
      }}
      onExpand={(id, expandContext) => {
        controller.recordExpand(id, expandContext)
      }}
    />
  )
}

async function renderAgentChatPage({
  locale = 'en',
  context,
  initialPath,
  mode = 'route',
  threadId,
  contextFromRoute = false,
}: {
  locale?: 'mk' | 'en'
  context?: AgentRequestContext
  initialPath?: string
  mode?: ChatMode
  threadId?: string
  contextFromRoute?: boolean
} = {}) {
  const controller = createAgentHostController({
    locale,
    context,
    mode,
    threadId,
    contextFromRoute,
  })
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: function TestLocaleLayout() {
      return (
        <>
          <Outlet />
          <TestAgentHost controller={controller} />
        </>
      )
    },
  })
  const agentRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/agent',
    component: () => null,
  })
  const agentThreadRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/agent/$threadId',
    component: () => null,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => null,
  })
  const adRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/ad/$adId',
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([agentRoute, agentThreadRoute, searchRoute, adRoute]),
    ]),
    history: createMemoryHistory({
      initialEntries: [initialPath ?? `/${locale}/agent`],
    }),
  })
  await router.load()
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], { authenticated: false, user: null })
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    await Promise.resolve()
  })
  return { router, controller }
}

describe('AgentChatPage', () => {
  beforeEach(async () => {
    await resetLocalStoreForTests()
    window.localStorage.clear()
    await ensureLocalStoreHydrated()
  })

  afterEach(async () => {
    globalThis.fetch = originalFetch
    await flushLocalStoreWrites()
  })

  test('renders the assistant shell, example prompts, and composer', async () => {
    const { router } = await renderAgentChatPage({ context: { adId: 482193 } })
    expect(screen.getByRole('heading', { name: 'Ask, compare, find.' })).toBeTruthy()
    expect(screen.getByText(/Context: Listing #482193/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Find me similar listings.' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'WebMCP playground' }).getAttribute('href')).toBe(
      '/en/agent/playground',
    )
    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    expect(input.value).toBe('')
    expect(router.state.location.pathname).toBe('/en/agent')
  })

  test('migrates the legacy v1 draft on load and restores it at the thread URL', async () => {
    setDraft(AGENT_LEGACY_CHAT_STORAGE_KEY, {
      version: 1,
      conversationId: 'migrated-conversation',
      messages: [
        { id: 'migrated-user', role: 'user', parts: [{ type: 'text', text: 'Migrated question' }] },
        {
          id: 'migrated-assistant',
          role: 'assistant',
          parts: [{ type: 'text', text: 'Migrated answer', state: 'done' }],
        },
      ],
      updatedAt: '2026-12-15T09:30:00.000Z',
    })
    const { router } = await renderAgentChatPage({
      initialPath: '/en/agent/migrated-conversation',
    })
    expect(await screen.findByText('Migrated answer')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Migrated question' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/en/agent/migrated-conversation')
    await waitFor(() => {
      const stored = readStoredConversations()
      expect(stored?.version).toBe(2)
      expect(stored?.activeId).toBe('migrated-conversation')
      expect(stored?.conversations[0]?.title).toBe('Migrated question')
      expect(stored?.conversations[0]?.updatedAt).toBe('2026-12-15T09:30:00.000Z')
      expect(getLocalSnapshot().drafts[AGENT_LEGACY_CHAT_STORAGE_KEY]).toBeUndefined()
    })
  })

  test('bare route always opens a fresh intro while saved threads open at thread URLs', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
    ])
    const { router } = await renderAgentChatPage()
    expect(
      await screen.findByRole('heading', { name: 'What are you looking for today?' }),
    ).toBeTruthy()
    expect(screen.queryByText('Answer A')).toBeNull()
    expect(router.state.location.pathname).toBe('/en/agent')
    const buttonA = await screen.findByRole('button', { name: 'Question A' })
    expect(buttonA.getAttribute('aria-current')).toBeNull()
    fireEvent.click(buttonA)
    expect(await screen.findByText('Answer A')).toBeTruthy()
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/agent/conversation-a'))
    expect(screen.getByRole('button', { name: 'Question A' }).getAttribute('aria-current')).toBe(
      'true',
    )
  })

  test('lists, switches and persists conversations without mixing messages', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
      makeConversation(
        'conversation-b',
        'Question B',
        'Question B',
        'Answer B',
        '2026-12-16T10:01:00.000Z',
      ),
    ])
    const { router } = await renderAgentChatPage()
    expect(
      await screen.findByRole('heading', { name: 'What are you looking for today?' }),
    ).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Conversations' })).toBeTruthy()
    const buttonA = await screen.findByRole('button', { name: 'Question A' })
    const buttonB = screen.getByRole('button', { name: 'Question B' })
    expect(buttonA.getAttribute('aria-current')).toBeNull()
    expect(buttonB.getAttribute('aria-current')).toBeNull()

    fireEvent.click(buttonA)
    expect(await screen.findByText('Answer A')).toBeTruthy()
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/agent/conversation-a'))
    expect(screen.getByRole('button', { name: 'Question A' }).getAttribute('aria-current')).toBe(
      'true',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Question B' }))
    await waitFor(() => expect(screen.getByText('Answer B')).toBeTruthy())
    expect(screen.queryByText('Answer A')).toBeNull()
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/agent/conversation-b'))
    expect(screen.getByRole('button', { name: 'Question B' }).getAttribute('aria-current')).toBe(
      'true',
    )

    const requestConversationIds: Array<string | undefined> = []
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestConversationIds.push(readRequestConversationId(init))
      return errorResponse(
        { error: { code: 'AGENT_DISABLED', message: 'The assistant is disabled right now.' } },
        503,
      )
    }) as typeof fetch

    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    submitChatMessage(input, 'Follow-up in B')
    await waitFor(() => expect(requestConversationIds.length).toBe(1))
    expect(requestConversationIds[0]).toBe('conversation-b')
    expect(await screen.findByRole('alert')).toBeTruthy()

    await waitFor(() => {
      const stored = readStoredConversations()
      expect(stored?.activeId).toBe('conversation-b')
      const convA = stored?.conversations.find((item) => item.id === 'conversation-a')
      const convB = stored?.conversations.find((item) => item.id === 'conversation-b')
      expect(convA?.messages.map((message) => message.id)).toEqual([
        'conversation-a-user',
        'conversation-a-assistant',
      ])
      expect(convA?.updatedAt).toBe('2026-12-16T10:02:00.000Z')
      expect(JSON.stringify(convB)).toContain('Follow-up in B')
      expect(JSON.stringify(convA)).not.toContain('Follow-up in B')
      expect(convB?.updatedAt).not.toBe('2026-12-16T10:01:00.000Z')
      expect(convB?.messages.at(-1)?.role).toBe('user')
    })
  })

  test('waits for an in-flight response to stop before switching conversations', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
      makeConversation(
        'conversation-b',
        'Question B',
        'Question B',
        'Answer B',
        '2026-12-16T10:01:00.000Z',
      ),
    ])
    const { router } = await renderAgentChatPage({
      initialPath: '/en/agent/conversation-a',
    })
    expect(await screen.findByText('Answer A')).toBeTruthy()

    let aborted = false
    const requestConversationIds: Array<string | undefined> = []
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestConversationIds.push(readRequestConversationId(init))
      return await new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal
        const abort = () => {
          aborted = true
          const error = new Error('The chat request was aborted.')
          error.name = 'AbortError'
          reject(error)
        }
        if (signal?.aborted) {
          abort()
          return
        }
        signal?.addEventListener('abort', abort, { once: true })
      })
    }) as typeof fetch

    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    submitChatMessage(input, 'Streaming question A')
    await waitFor(() => expect(requestConversationIds.length).toBe(1))
    expect(await screen.findByText('Streaming question A')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Stop response' })).toBeTruthy()
    expect(requestConversationIds[0]).toBe('conversation-a')

    fireEvent.click(screen.getByRole('button', { name: 'Question B' }))
    expect(screen.queryByText('Answer B')).toBeNull()
    await waitFor(() => expect(aborted).toBe(true))
    await waitFor(() => expect(screen.getByText('Answer B')).toBeTruthy())
    expect(screen.queryByText('Streaming question A')).toBeNull()
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/agent/conversation-b'))

    await waitFor(() => {
      const stored = readStoredConversations()
      expect(stored?.activeId).toBe('conversation-b')
      const convA = stored?.conversations.find((item) => item.id === 'conversation-a')
      const convB = stored?.conversations.find((item) => item.id === 'conversation-b')
      expect(JSON.stringify(convA)).toContain('Streaming question A')
      expect(JSON.stringify(convA)).not.toContain('Answer B')
      expect(JSON.stringify(convB)).not.toContain('Streaming question A')
      expect(convB?.messages.map((message) => message.id)).toEqual([
        'conversation-b-user',
        'conversation-b-assistant',
      ])
    })
  })

  test('new chat preserves saved conversations and does not seed an ad prompt', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
    ])
    const { router } = await renderAgentChatPage({
      context: { adId: 482193 },
      initialPath: '/en/agent/conversation-a',
    })
    expect(await screen.findByText('Answer A')).toBeTruthy()
    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    fireEvent.change(input, { target: { value: 'Unsaved draft text' } })
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'What are you looking for today?' })).toBeTruthy(),
    )
    expect(screen.queryByText('Answer A')).toBeNull()
    const freshInput = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    expect(freshInput.value).toBe('')
    expect(screen.getByRole('button', { name: 'Question A' })).toBeTruthy()
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/agent'))
    await waitFor(() => {
      const stored = readStoredConversations()
      expect(stored?.activeId).not.toBe('conversation-a')
      expect(stored?.conversations.some((item) => item.id === 'conversation-a')).toBe(true)
      expect(stored?.conversations.find((item) => item.id === stored.activeId)?.messages).toEqual(
        [],
      )
    })
  })

  test('deleting the active conversation selects a safe remaining or fresh conversation', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
      makeConversation(
        'conversation-b',
        'Question B',
        'Question B',
        'Answer B',
        '2026-12-16T10:01:00.000Z',
      ),
    ])
    const { router } = await renderAgentChatPage({
      initialPath: '/en/agent/conversation-a',
    })
    expect(await screen.findByText('Answer A')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete conversation: Question A' }))
    await waitFor(() => expect(screen.getByText('Answer B')).toBeTruthy())
    expect(screen.queryByText('Answer A')).toBeNull()
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/agent/conversation-b'))
    await waitFor(() => {
      const stored = readStoredConversations()
      expect(stored?.activeId).toBe('conversation-b')
      expect(stored?.conversations.map((item) => item.id)).toEqual(['conversation-b'])
    })

    fireEvent.click(screen.getByRole('button', { name: 'Delete conversation: Question B' }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'What are you looking for today?' })).toBeTruthy(),
    )
    expect(screen.queryByRole('heading', { name: 'Conversations' })).toBeNull()
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/agent'))
    await waitFor(() => expect(readStoredConversations()).toBeUndefined())
  })

  test('navigates back and forward between saved threads without remounting', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
      makeConversation(
        'conversation-b',
        'Question B',
        'Question B',
        'Answer B',
        '2026-12-16T10:01:00.000Z',
      ),
    ])
    const router = (
      await renderAgentChatPage({
        initialPath: '/en/agent/conversation-a',
      })
    ).router
    expect(await screen.findByText('Answer A')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Question B' }))
    expect(await screen.findByText('Answer B')).toBeTruthy()
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/agent/conversation-b'))
    expect(router.history.length).toBe(2)

    await act(async () => {
      router.history.back()
      await Promise.resolve()
    })
    expect(await screen.findByText('Answer A')).toBeTruthy()
    expect(screen.queryByText('Answer B')).toBeNull()
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/agent/conversation-a'))

    await act(async () => {
      router.history.forward()
      await Promise.resolve()
    })
    expect(await screen.findByText('Answer B')).toBeTruthy()
    expect(screen.queryByText('Answer A')).toBeNull()
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/agent/conversation-b'))

    await act(async () => {
      await router.navigate({ to: '/$locale/agent', params: { locale: 'en' } })
    })
    expect(
      await screen.findByRole('heading', { name: 'What are you looking for today?' }),
    ).toBeTruthy()
    expect(screen.queryByText('Answer B')).toBeNull()
    expect(router.state.location.pathname).toBe('/en/agent')
  })

  test('shows accessible Macedonian conversation labels', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Прашање А',
        'Прашање А',
        'Одговор А',
        '2026-12-16T10:02:00.000Z',
      ),
    ])
    await renderAgentChatPage({
      locale: 'mk',
      initialPath: '/mk/agent/conversation-a',
    })
    expect(await screen.findByText('Одговор А')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Разговори' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Нов разговор' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Избриши разговор: Прашање А' })).toBeTruthy()
  })

  test('maps oversized request errors to a specific English recovery message', async () => {
    await renderAgentChatPage()
    globalThis.fetch = (async () =>
      errorResponse(
        { error: { code: 'REQUEST_TOO_LARGE', message: 'Request body is too large.' } },
        413,
      )) as unknown as typeof fetch
    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    submitChatMessage(input, 'Too much history')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('This conversation is too large to send')
    expect(alert.textContent).toContain('Start a new chat')
  })

  test('maps oversized request errors to a specific Macedonian recovery message', async () => {
    await renderAgentChatPage({ locale: 'mk' })
    globalThis.fetch = (async () =>
      errorResponse(
        { error: { code: 'CONVERSATION_TOO_LONG', message: 'Conversation is too long.' } },
        413,
      )) as unknown as typeof fetch
    const mkInput = screen.getByLabelText('Порака до асистентот') as HTMLTextAreaElement
    await waitFor(() => expect(mkInput.hasAttribute('disabled')).toBe(false))
    submitChatMessage(mkInput, 'Предолг разговор')
    const mkAlert = await screen.findByRole('alert')
    expect(mkAlert.textContent).toContain('Разговорот е предолг за испраќање')
    expect(mkAlert.textContent).toContain('Започни нов разговор')
  })

  test('pauses for buyer choices and submits the selection as one new message', async () => {
    await renderAgentChatPage()
    const requests: string[] = []
    globalThis.fetch = (async (_request: RequestInfo | URL, init?: RequestInit) => {
      requests.push(readRequestBody(init) ?? '')
      if (requests.length > 1) return assistantTextResponse('Here are matching laptops.')
      return sseResponse([
        { type: 'start-step' },
        {
          type: 'tool-input-available',
          toolCallId: 'ask',
          toolName: 'ask_question',
          input: {
            question: 'What matters most?',
            multiple: true,
            options: ['Battery life', 'Light weight'],
          },
        },
        { type: 'tool-output-available', toolCallId: 'ask', output: { status: 'awaiting_answer' } },
        { type: 'finish-step' },
        { type: 'finish', finishReason: 'tool-calls' },
      ])
    }) as typeof fetch
    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    submitChatMessage(input, 'Help me choose a laptop')
    const battery = await screen.findByRole('button', { name: 'Battery life' })
    await waitFor(() => expect(battery.closest('fieldset')?.disabled).toBe(false))
    fireEvent.click(battery)
    fireEvent.click(screen.getByRole('button', { name: 'Light weight' }))
    expect(requests).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText('Here are matching laptops.')
    expect(requests).toHaveLength(2)
    expect(requests[1]).toContain('Battery life, Light weight')
    expect(screen.queryByRole('button', { name: 'Battery life' })).toBeNull()
    expect(screen.getByText('What matters most?')).toBeTruthy()
  })

  test('caps consecutive automatic continuations and resets on a new user message', async () => {
    addSavedAd(makeTestAd(1))
    await flushLocalStoreWrites()
    const { router } = await renderAgentChatPage()
    let chatRequests = 0
    globalThis.fetch = (async (request: RequestInfo | URL) => {
      const url =
        typeof request === 'string' ? request : request instanceof URL ? request.href : request.url
      if (!url.includes('/api/agent/chat')) throw new Error(`Unexpected fetch: ${url}`)
      chatRequests += 1
      if (chatRequests <= AGENT_MAX_AUTO_CONTINUATIONS + 1) {
        return clientToolResponse(`call-${chatRequests}`, 'compare_ads', { adIds: [1] })
      }
      return assistantTextResponse('Fresh answer after reset')
    }) as typeof fetch

    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    submitChatMessage(input, 'Compare this listing repeatedly')

    await waitFor(() => expect(chatRequests).toBe(AGENT_MAX_AUTO_CONTINUATIONS + 1))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('repeated automatic actions')
    expect(alert.textContent).toContain('Send a new message')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    expect(chatRequests).toBe(AGENT_MAX_AUTO_CONTINUATIONS + 1)
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/^\/en\/agent\/[a-zA-Z0-9-]+$/),
    )

    const transcriptInput = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(transcriptInput.hasAttribute('disabled')).toBe(false))
    submitChatMessage(transcriptInput, 'New user question')
    await waitFor(() => expect(chatRequests).toBe(AGENT_MAX_AUTO_CONTINUATIONS + 2))
    expect(await screen.findByText('Fresh answer after reset')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  test('navigates to a first-send thread URL without interrupting the active stream', async () => {
    const { router } = await renderAgentChatPage()
    let aborted = false
    const requestConversationIds: Array<string | undefined> = []
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestConversationIds.push(readRequestConversationId(init))
      return await new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal
        const abort = () => {
          aborted = true
          const error = new Error('The chat request was aborted.')
          error.name = 'AbortError'
          reject(error)
        }
        if (signal?.aborted) {
          abort()
          return
        }
        signal?.addEventListener('abort', abort, { once: true })
      })
    }) as typeof fetch
    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    expect(router.history.length).toBe(1)
    submitChatMessage(input, 'First thread question')
    await waitFor(() => expect(requestConversationIds.length).toBe(1))
    const conversationId = requestConversationIds[0]
    expect(conversationId).toBeTruthy()
    expect(await screen.findByText('First thread question')).toBeTruthy()
    await waitFor(() => expect(router.state.location.pathname).toBe(`/en/agent/${conversationId}`))
    expect(router.history.length).toBe(1)
    expect(aborted).toBe(false)
    expect(screen.getByRole('button', { name: 'Stop response' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Stop response' }))
    await waitFor(() => expect(aborted).toBe(true))
  })

  test('unknown thread ids show a missing notice and never use the unknown id', async () => {
    const { router } = await renderAgentChatPage({
      initialPath: '/en/agent/missing-thread-id',
    })
    expect(await screen.findByText(/The linked conversation was not found/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'What are you looking for today?' })).toBeTruthy()
    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    let sentBody: Record<string, unknown> | undefined
    globalThis.fetch = (async (_request: RequestInfo | URL, init?: RequestInit) => {
      sentBody = JSON.parse(readRequestBody(init) ?? '{}') as Record<string, unknown>
      return assistantTextResponse('Recovered answer')
    }) as typeof fetch
    submitChatMessage(input, 'Start new thread')
    await waitFor(() => expect(sentBody).toBeTruthy())
    const conversationId = sentBody?.conversationId as string
    expect(conversationId).not.toBe('missing-thread-id')
    expect(conversationId).toMatch(/^[a-zA-Z0-9-]{8,64}$/)
    expect(await screen.findByText('Recovered answer')).toBeTruthy()
    await waitFor(() => expect(router.state.location.pathname).toBe(`/en/agent/${conversationId}`))
    expect(screen.queryByText(/The linked conversation was not found/)).toBeNull()
  })

  test('posts the latest restored conversation id, locale and context', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
    ])
    const { controller } = await renderAgentChatPage({
      context: { search: { q: 'Passat' } },
      initialPath: '/en/agent/conversation-a',
    })
    const enInput = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(enInput.hasAttribute('disabled')).toBe(false))
    expect(await screen.findByText('Answer A')).toBeTruthy()

    await updateChatState(controller, {
      context: { search: { q: 'Golf' } },
      mode: 'full',
      threadId: 'conversation-a',
    })
    await waitFor(() => expect(enInput.value).toBe('Help me find: Golf'))
    await updateChatState(controller, { locale: 'mk' })
    const mkInput = (await screen.findByLabelText('Порака до асистентот')) as HTMLTextAreaElement
    expect(mkInput.value).toBe('Help me find: Golf')

    let sentBody: Record<string, unknown> | undefined
    globalThis.fetch = (async (_request: RequestInfo | URL, init?: RequestInit) => {
      sentBody = JSON.parse(readRequestBody(init) ?? '{}') as Record<string, unknown>
      return assistantTextResponse('Одговор')
    }) as typeof fetch
    submitChatMessage(mkInput, 'Ново прашање')
    await waitFor(() => expect(sentBody).toBeTruthy())
    expect(sentBody?.conversationId).toBe('conversation-a')
    expect(sentBody?.locale).toBe('mk')
    expect(sentBody?.context).toEqual({ search: { q: 'Golf' } })
    expect(JSON.stringify(sentBody?.messages)).toContain('Ново прашање')
  })

  test('removed context is not carried into the URL on first send or selecting another thread', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
      makeConversation(
        'conversation-b',
        'Question B',
        'Question B',
        'Answer B',
        '2026-12-16T10:01:00.000Z',
      ),
    ])
    globalThis.fetch = Object.assign(async () => new Response(null, { status: 404 }), {
      preconnect: originalFetch.preconnect,
    })
    const { router } = await renderAgentChatPage({
      initialPath: '/en/agent?ad=482193',
      contextFromRoute: true,
    })
    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    expect(input.value).toBe('')
    expect(screen.getByText(/Context: Listing #482193/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remove context' }))
    await waitFor(() => expect(screen.queryByText(/Context:/)).toBeNull())
    expect(input.value).toBe('')
    await waitFor(() => expect(router.state.location.searchStr).toBe(''))
    expect(router.state.location.pathname).toBe('/en/agent')
    expect(router.history.length).toBe(1)

    const bodies: Array<Record<string, unknown>> = []
    globalThis.fetch = (async (_request: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(readRequestBody(init) ?? '{}') as Record<string, unknown>)
      return assistantTextResponse(`Reply ${bodies.length}`)
    }) as typeof fetch

    submitChatMessage(input, 'Fresh question')
    await waitFor(() => expect(bodies.length).toBe(1))
    const freshConversationId = bodies[0]?.conversationId as string
    expect(freshConversationId).toMatch(/^[a-zA-Z0-9-]{8,64}$/)
    expect(bodies[0]?.context).toBeUndefined()
    expect(await screen.findByText('Reply 1')).toBeTruthy()
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/en/agent/${freshConversationId}`),
    )
    expect(router.state.location.searchStr).not.toContain('ad=')
    expect(router.history.length).toBe(1)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop response' })).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Question B' }))
    expect(await screen.findByText('Answer B')).toBeTruthy()
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/agent/conversation-b'))
    expect(router.state.location.searchStr).not.toContain('ad=')
    expect(router.history.length).toBe(2)
    const followInput = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    fireEvent.change(followInput, { target: { value: 'Follow-up in B without context' } })
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Send message' }).hasAttribute('disabled')).toBe(
        false,
      ),
    )
    fireEvent.submit(followInput.closest('form') as HTMLFormElement)
    await waitFor(() => expect(bodies.length).toBe(2))
    expect(bodies[1]?.conversationId).toBe('conversation-b')
    expect(bodies[1]?.context).toBeUndefined()
    expect(router.state.location.searchStr).not.toContain('ad=')
  })

  test('fresh mini chat stays contextual across page changes and uses latest context on new chat', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
    ])
    const { router, controller } = await renderAgentChatPage({
      mode: 'mini',
      context: { search: { q: 'Passat' } },
      initialPath: '/en/search',
    })
    const input = (await screen.findByLabelText('Message to the assistant')) as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    expect(input.value).toBe('Help me find: Passat')
    expect(screen.getByText(/„Passat“/)).toBeTruthy()
    expect(screen.queryByText('Answer A')).toBeNull()
    expect(router.state.location.pathname).toBe('/en/search')

    await updateChatState(controller, { context: { search: { q: 'Golf' } } })
    expect(input.value).toBe('Help me find: Passat')
    expect(screen.getByText(/„Passat“/)).toBeTruthy()
    expect(screen.queryByText(/„Golf“/)).toBeNull()

    const bodies: Array<Record<string, unknown>> = []
    globalThis.fetch = (async (_request: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(readRequestBody(init) ?? '{}') as Record<string, unknown>)
      return assistantTextResponse('Mini answer')
    }) as typeof fetch
    submitChatMessage(input, 'Follow Passat')
    await waitFor(() => expect(bodies.length).toBe(1))
    const firstConversationId = bodies[0]?.conversationId as string
    expect(firstConversationId).toMatch(/^[a-zA-Z0-9-]{8,64}$/)
    expect(firstConversationId).not.toBe('conversation-a')
    expect(bodies[0]?.context).toEqual({ search: { q: 'Passat' } })
    expect(await screen.findByText('Mini answer')).toBeTruthy()
    expect(router.state.location.pathname).toBe('/en/search')
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))

    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    await waitFor(() => expect(screen.getByText(/„Golf“/)).toBeTruthy())
    const newInput = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    expect(newInput.value).toBe('Help me find: Golf')
    expect(router.state.location.pathname).toBe('/en/search')
  })

  test('keeps draft across minimize and current page context on reopen', async () => {
    const { router, controller } = await renderAgentChatPage({
      mode: 'mini',
      context: { search: { q: 'Passat' } },
      initialPath: '/en/search',
    })
    const input = (await screen.findByLabelText('Message to the assistant')) as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    fireEvent.change(input, { target: { value: 'Draft survives minimize' } })

    await updateChatState(controller, { mode: 'hidden', context: undefined })
    expect(screen.queryByLabelText('Message to the assistant')).toBeNull()

    await updateChatState(controller, { mode: 'mini', context: { search: { q: 'Golf' } } })
    const reopened = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    expect(reopened.value).toBe('Draft survives minimize')
    expect(reopened.style.height).not.toBe('')
    expect(screen.getByText(/„Golf“/)).toBeTruthy()
    expect(router.state.location.pathname).toBe('/en/search')
  })

  test('removeContext clears mini context and seed without changing the browsing URL', async () => {
    const { router } = await renderAgentChatPage({
      mode: 'mini',
      context: { search: { q: 'Passat' } },
      initialPath: '/en/search?q=Passat',
    })
    const input = (await screen.findByLabelText('Message to the assistant')) as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    expect(input.value).toBe('Help me find: Passat')
    expect(screen.getByText(/„Passat“/)).toBeTruthy()
    const hrefBefore = router.state.location.href

    fireEvent.click(screen.getByRole('button', { name: 'Remove context' }))
    await waitFor(() => expect(screen.queryByText(/„Passat“/)).toBeNull())
    expect(input.value).toBe('')
    expect(router.state.location.href).toBe(hrefBefore)
    expect(router.state.location.pathname).toBe('/en/search')
    expect(router.state.location.searchStr).toBe('?q=Passat')

    const bodies: Array<Record<string, unknown>> = []
    globalThis.fetch = (async (_request: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(readRequestBody(init) ?? '{}') as Record<string, unknown>)
      return assistantTextResponse('Mini without context')
    }) as typeof fetch
    submitChatMessage(input, 'Mini without context')
    await waitFor(() => expect(bodies.length).toBe(1))
    expect(bodies[0]?.context).toBeUndefined()
    expect(router.state.location.href).toBe(hrefBefore)
  })

  test('mini chat follows ad navigation with an existing conversation while preserving draft text', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
    ])
    const { controller } = await renderAgentChatPage({
      context: { adId: 111 },
      initialPath: '/en/agent/conversation-a',
    })
    expect(await screen.findByText('Answer A')).toBeTruthy()
    const fullInput = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(fullInput.hasAttribute('disabled')).toBe(false))
    expect(fullInput.value).toBe('')
    expect(screen.getByText(/Context: Listing #111/)).toBeTruthy()

    await updateChatState(controller, { mode: 'mini', context: { adId: 111 } })
    expect(screen.getByText('Answer A')).toBeTruthy()
    const miniInput = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    fireEvent.change(miniInput, { target: { value: 'Keep this mini draft' } })

    await updateChatState(controller, { mode: 'mini', context: { adId: 222 } })
    await waitFor(() => expect(screen.getByText(/Context: Listing #222/)).toBeTruthy())
    expect(screen.queryByText(/Context: Listing #111/)).toBeNull()
    expect(screen.getByText('Answer A')).toBeTruthy()
    expect((screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement).value).toBe(
      'Keep this mini draft',
    )

    await updateChatState(controller, { mode: 'hidden', context: undefined })
    await updateChatState(controller, { mode: 'mini', context: { adId: 333 } })
    await waitFor(() => expect(screen.getByText(/Context: Listing #333/)).toBeTruthy())
    expect(screen.queryByText(/Context: Listing #222/)).toBeNull()
    expect(screen.getByText('Answer A')).toBeTruthy()
    expect((screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement).value).toBe(
      'Keep this mini draft',
    )
  })

  test('mini ad context stays dismissed for the same listing and resets on a different listing', async () => {
    const { controller } = await renderAgentChatPage({
      mode: 'mini',
      context: { adId: 111 },
      initialPath: '/en/ad/111',
    })
    const input = (await screen.findByLabelText('Message to the assistant')) as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    expect(screen.getByText(/Context: Listing #111/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remove context' }))
    await waitFor(() => expect(screen.queryByText(/Context:/)).toBeNull())
    expect(input.value).toBe('')

    await updateChatState(controller, { mode: 'hidden', context: undefined })
    await updateChatState(controller, { mode: 'mini', context: { adId: 111 } })
    expect(screen.queryByText(/Context:/)).toBeNull()

    await updateChatState(controller, { mode: 'mini', context: { adId: 222 } })
    await waitFor(() => expect(screen.getByText(/Context: Listing #222/)).toBeTruthy())
    expect(screen.queryByText(/Context: Listing #111/)).toBeNull()

    fireEvent.change(screen.getByLabelText('Message to the assistant'), {
      target: { value: 'Draft after follow' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Remove context' }))
    await waitFor(() => expect(screen.queryByText(/Context:/)).toBeNull())
    expect((screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement).value).toBe(
      'Draft after follow',
    )

    await updateChatState(controller, { mode: 'hidden', context: undefined })
    await updateChatState(controller, { mode: 'mini', context: { adId: 222 } })
    expect(screen.queryByText(/Context:/)).toBeNull()
    await updateChatState(controller, { mode: 'mini', context: { adId: 111 } })
    await waitFor(() => expect(screen.getByText(/Context: Listing #111/)).toBeTruthy())
  })

  test('active turn and automatic continuation keep the original ad context while the next turn uses the latest', async () => {
    addSavedAd(makeTestAd(1))
    await flushLocalStoreWrites()
    const { controller } = await renderAgentChatPage({
      mode: 'mini',
      context: { adId: 111 },
      initialPath: '/en/ad/111',
    })
    const bodies: Array<Record<string, unknown>> = []
    let resolveFirst: ((response: Response) => void) | undefined
    globalThis.fetch = (async (_request: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(readRequestBody(init) ?? '{}') as Record<string, unknown>)
      if (bodies.length === 1) {
        return await new Promise<Response>((resolve) => {
          resolveFirst = resolve
        })
      }
      if (bodies.length === 2) return assistantTextResponse('Continued answer')
      return assistantTextResponse('Next turn answer')
    }) as typeof fetch

    const input = (await screen.findByLabelText('Message to the assistant')) as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    submitChatMessage(input, 'First turn on listing 111')
    await waitFor(() => expect(bodies.length).toBe(1))
    expect(bodies[0]?.context).toEqual({ adId: 111 })
    expect(screen.getByRole('button', { name: 'Stop response' })).toBeTruthy()

    await updateChatState(controller, { context: { adId: 222 } })
    await waitFor(() => expect(screen.getByText(/Context: Listing #222/)).toBeTruthy())
    expect(screen.queryByText(/Context: Listing #111/)).toBeNull()

    await act(async () => {
      resolveFirst?.(clientToolResponse('call-continuation', 'compare_ads', { adIds: [1] }))
    })
    await waitFor(() => expect(bodies.length).toBe(2))
    expect(bodies[1]?.context).toEqual({ adId: 111 })
    expect(await screen.findByText('Continued answer')).toBeTruthy()
    const nextInput = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(nextInput.hasAttribute('disabled')).toBe(false))

    submitChatMessage(nextInput, 'Second turn on listing 222')
    await waitFor(() => expect(bodies.length).toBe(3))
    expect(bodies[2]?.context).toEqual({ adId: 222 })
    expect(await screen.findByText('Next turn answer')).toBeTruthy()
  })

  test('syncs route context and seed on expanding an existing thread while preserving custom drafts', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
    ])
    const { controller } = await renderAgentChatPage({
      context: { search: { q: 'Passat' } },
      initialPath: '/en/agent/conversation-a',
    })
    const input = (await screen.findByLabelText('Message to the assistant')) as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    expect(await screen.findByText('Answer A')).toBeTruthy()
    expect(input.value).toBe('Help me find: Passat')

    await updateChatState(controller, { mode: 'hidden', context: undefined })
    await updateChatState(controller, {
      mode: 'full',
      threadId: 'conversation-a',
      context: { search: { q: 'Golf' } },
    })
    expect(await screen.findByText('Answer A')).toBeTruthy()
    const expandedInput = (await screen.findByLabelText(
      'Message to the assistant',
    )) as HTMLTextAreaElement
    await waitFor(() => expect(expandedInput.value).toBe('Help me find: Golf'))
    expect(screen.getByText(/„Golf“/)).toBeTruthy()
    expect(screen.queryByText(/„Passat“/)).toBeNull()

    fireEvent.change(expandedInput, { target: { value: 'Custom draft kept' } })
    await updateChatState(controller, { mode: 'hidden', context: undefined })
    await updateChatState(controller, {
      mode: 'full',
      threadId: 'conversation-a',
      context: { search: { q: 'Golf' } },
    })
    const reExpanded = (await screen.findByLabelText(
      'Message to the assistant',
    )) as HTMLTextAreaElement
    expect(reExpanded.value).toBe('Custom draft kept')
    expect(screen.getByText(/„Golf“/)).toBeTruthy()
  })

  test('keeps an in-flight mini stream across minimize and expansion', async () => {
    const { router, controller } = await renderAgentChatPage({
      mode: 'mini',
      context: { adId: 111 },
      initialPath: '/en/search',
    })
    const input = (await screen.findByLabelText('Message to the assistant')) as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))

    let aborted = false
    const bodies: Array<Record<string, unknown>> = []
    globalThis.fetch = (async (_request: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(readRequestBody(init) ?? '{}') as Record<string, unknown>)
      return await new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal
        const abort = () => {
          aborted = true
          const error = new Error('The chat request was aborted.')
          error.name = 'AbortError'
          reject(error)
        }
        if (signal?.aborted) {
          abort()
          return
        }
        signal?.addEventListener('abort', abort, { once: true })
      })
    }) as typeof fetch

    submitChatMessage(input, 'Streaming mini question')
    await waitFor(() => expect(bodies.length).toBe(1))
    const threadId = bodies[0]?.conversationId as string
    expect(threadId).toMatch(/^[a-zA-Z0-9-]{8,64}$/)
    expect(bodies[0]?.context).toEqual({ adId: 111 })
    expect(await screen.findByText('Streaming mini question')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Stop response' })).toBeTruthy()

    await updateChatState(controller, { mode: 'hidden', context: undefined })
    expect(aborted).toBe(false)
    expect(screen.queryByRole('button', { name: 'Stop response' })).toBeNull()

    await updateChatState(controller, { mode: 'mini', context: { adId: 111 } })
    expect(screen.getByText('Streaming mini question')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Stop response' })).toBeTruthy()
    expect(aborted).toBe(false)

    await act(async () => {
      controller.update({ mode: 'route' })
      await router.navigate({
        to: '/$locale/agent/$threadId',
        params: { locale: 'en', threadId },
      })
    })
    await waitFor(() => expect(router.state.location.pathname).toBe(`/en/agent/${threadId}`))
    expect(screen.getByText('Streaming mini question')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Stop response' })).toBeTruthy()
    expect(aborted).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Stop response' }))
    await waitFor(() => expect(aborted).toBe(true))
  })

  test('hidden mode ignores threadId and does not report a missing thread', async () => {
    const { controller } = await renderAgentChatPage({
      mode: 'hidden',
      threadId: 'missing-thread-id',
      context: undefined,
      initialPath: '/en/search',
    })
    expect(screen.queryByText(/The linked conversation was not found/)).toBeNull()
    await updateChatState(controller, { mode: 'mini' })
    expect(
      await screen.findByRole('heading', { name: 'What are you looking for today?' }),
    ).toBeTruthy()
    expect(screen.queryByText(/The linked conversation was not found/)).toBeNull()
  })

  test('dedupes repeated client tool actions within a turn while still continuing once', async () => {
    await renderAgentChatPage()
    let chatRequests = 0
    let adFetches = 0
    globalThis.fetch = (async (request: RequestInfo | URL) => {
      const url =
        typeof request === 'string' ? request : request instanceof URL ? request.href : request.url
      if (url.includes('/api/agent/chat')) {
        chatRequests += 1
        if (chatRequests <= 2) {
          return clientToolResponse(`call-${chatRequests}`, 'toggle_saved_ad', { adId: 501 })
        }
        return assistantTextResponse('Saved once')
      }
      if (url === '/api/v1/ads/501') {
        adFetches += 1
        return errorResponse(
          { ad: { ...makeTestAd(501), specs: [], images: [], description: '' } },
          200,
        )
      }
      throw new Error(`Unexpected fetch: ${url}`)
    }) as typeof fetch

    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    submitChatMessage(input, 'Save listing 501')

    await waitFor(() => expect(chatRequests).toBe(3))
    expect(await screen.findByText('Saved once')).toBeTruthy()
    expect(adFetches).toBe(1)
    expect(getLocalSnapshot().savedAds['501']?.ad.id).toBe(501)
  })

  test('suppresses automatic continuation after apply_search', async () => {
    await renderAgentChatPage()
    let chatRequests = 0
    globalThis.fetch = (async () => {
      chatRequests += 1
      return clientToolResponse('call-apply', 'apply_search', { query: 'Passat', categoryId: 24 })
    }) as unknown as typeof fetch

    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    submitChatMessage(input, 'Show Passat results')
    await waitFor(() => expect(chatRequests).toBe(1))
    expect(await screen.findByRole('link', { name: 'Open in the app' })).toBeTruthy()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    expect(chatRequests).toBe(1)
  })

  test('trims oldest whole turns before sending oversized Cyrillic history', async () => {
    const targetBytes = 95_900
    const buildHistory = (pad: number): UIMessage[] => {
      const messages: UIMessage[] = []
      for (let index = 0; index < 15; index += 1) {
        messages.push({
          id: `history-user-${index}`,
          role: 'user',
          parts: [{ type: 'text', text: `Прашање ${index} ${'ж'.repeat(pad)}` }],
        })
        messages.push({
          id: `history-assistant-${index}`,
          role: 'assistant',
          parts: [
            { type: 'step-start' },
            { type: 'text', text: `Одговор ${index} ${'ж'.repeat(pad)}`, state: 'done' },
          ],
        })
      }
      return messages
    }
    const utf8 = (value: string) => new TextEncoder().encode(value).byteLength
    let pad = 1000
    while (pad < 1990 && utf8(JSON.stringify(buildHistory(pad + 1))) <= targetBytes) pad += 1
    const history = buildHistory(pad)
    expect(utf8(JSON.stringify(history))).toBeLessThanOrEqual(96_000)
    expect(utf8(JSON.stringify(history))).toBeGreaterThan(targetBytes - 60)

    seedConversations('conversation-a', [
      {
        id: 'conversation-a',
        title: 'Историја',
        messages: history,
        createdAt: '2026-12-16T10:00:00.000Z',
        updatedAt: '2026-12-16T10:00:00.000Z',
      },
    ])
    await renderAgentChatPage({
      locale: 'mk',
      initialPath: '/mk/agent/conversation-a',
      context: { search: { q: 'ж'.repeat(80) } },
    })
    let sentBody = ''
    globalThis.fetch = (async (_request: RequestInfo | URL, init?: RequestInit) => {
      sentBody = readRequestBody(init) ?? ''
      return errorResponse(
        { error: { code: 'AGENT_DISABLED', message: 'The assistant is disabled right now.' } },
        503,
      )
    }) as typeof fetch

    const input = screen.getByLabelText('Порака до асистентот') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    submitChatMessage(input, 'Нова порака')
    await waitFor(() => expect(sentBody.length).toBeGreaterThan(0))
    expect(utf8(sentBody)).toBeLessThanOrEqual(96_000)
    const body = JSON.parse(sentBody) as {
      conversationId: string
      locale: string
      messages: Array<{ id: string; role: string }>
    }
    expect(body.conversationId).toBe('conversation-a')
    expect(body.locale).toBe('mk')
    expect(body.messages.length).toBeLessThan(31)
    expect(body.messages.length % 2).toBe(1)
    expect(body.messages[0]?.role).toBe('user')
    expect(body.messages.at(-1)?.role).toBe('user')
    expect(body.messages.some((message) => message.id === 'history-user-0')).toBe(false)
    expect(JSON.stringify(body.messages)).toContain('Нова порака')
  })
})
