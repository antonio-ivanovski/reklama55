import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { UIMessage } from 'ai'

import { AgentChatPage } from '#/features/agent/AgentChatPage'
import { AgentMarkdown } from '#/features/agent/AgentMarkdown'
import {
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
import {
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
    expect(prompt).toContain('Do not repeat every title, price and location')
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

function readRequestConversationId(init: RequestInit | undefined): string | undefined {
  const body = init?.body
  if (typeof body !== 'string') return undefined
  const parsed: unknown = JSON.parse(body)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
  if (!('conversationId' in parsed)) return undefined
  const value = parsed.conversationId
  return typeof value === 'string' ? value : undefined
}

async function renderAgentChatPage({
  locale = 'en',
  context,
}: {
  locale?: 'mk' | 'en'
  context?: AgentRequestContext
} = {}) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const agentRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/agent',
    component: () => <AgentChatPage locale={locale} context={context} />,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([agentRoute])]),
    history: createMemoryHistory({ initialEntries: [`/${locale}/agent`] }),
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
  return router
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
    await renderAgentChatPage({ context: { adId: 482193 } })
    expect(screen.getByRole('heading', { name: 'Ask, compare, find.' })).toBeTruthy()
    expect(screen.getByText(/Context: Listing #482193/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Find a Volkswagen Passat under/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'WebMCP playground' }).getAttribute('href')).toBe(
      '/en/agent/playground',
    )
    const input = screen.getByLabelText('Message to the assistant')
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
  })

  test('migrates the legacy v1 draft on load and removes the old key', async () => {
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
    await renderAgentChatPage()
    expect(await screen.findByText('Migrated answer')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Migrated question' })).toBeTruthy()
    await waitFor(() => {
      const stored = readStoredConversations()
      expect(stored?.version).toBe(2)
      expect(stored?.activeId).toBe('migrated-conversation')
      expect(stored?.conversations[0]?.title).toBe('Migrated question')
      expect(stored?.conversations[0]?.updatedAt).toBe('2026-12-15T09:30:00.000Z')
      expect(getLocalSnapshot().drafts[AGENT_LEGACY_CHAT_STORAGE_KEY]).toBeUndefined()
    })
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
    await renderAgentChatPage()
    expect(await screen.findByText('Answer A')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Conversations' })).toBeTruthy()
    const buttonA = screen.getByRole('button', { name: 'Question A' })
    const buttonB = screen.getByRole('button', { name: 'Question B' })
    expect(buttonA.getAttribute('aria-current')).toBe('true')
    expect(buttonB.getAttribute('aria-current')).toBeNull()

    fireEvent.click(buttonB)
    await waitFor(() => expect(screen.getByText('Answer B')).toBeTruthy())
    expect(screen.queryByText('Answer A')).toBeNull()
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
    await renderAgentChatPage()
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

  test('new chat preserves saved conversations and keeps the context initial prompt', async () => {
    seedConversations('conversation-a', [
      makeConversation(
        'conversation-a',
        'Question A',
        'Question A',
        'Answer A',
        '2026-12-16T10:02:00.000Z',
      ),
    ])
    await renderAgentChatPage({ context: { adId: 482193 } })
    expect(await screen.findByText('Answer A')).toBeTruthy()
    const input = screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
    fireEvent.change(input, { target: { value: 'Unsaved draft text' } })
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'What are you looking for today?' })).toBeTruthy(),
    )
    expect(screen.queryByText('Answer A')).toBeNull()
    expect(input.value).toBe('What can you tell me about this listing?')
    expect(screen.getByRole('button', { name: 'Question A' })).toBeTruthy()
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
    await renderAgentChatPage()
    expect(await screen.findByText('Answer A')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete conversation: Question A' }))
    await waitFor(() => expect(screen.getByText('Answer B')).toBeTruthy())
    expect(screen.queryByText('Answer A')).toBeNull()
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
    await waitFor(() => expect(readStoredConversations()).toBeUndefined())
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
    await renderAgentChatPage({ locale: 'mk' })
    expect(await screen.findByText('Одговор А')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Разговори' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Нов разговор' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Избриши разговор: Прашање А' })).toBeTruthy()
  })
})
