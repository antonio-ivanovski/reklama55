import { beforeEach, describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'

import { AgentChatPage } from '#/features/agent/AgentChatPage'
import { AgentMarkdown } from '#/features/agent/AgentMarkdown'
import { isAgentPriceWithinBounds, redactAgentContactDetails } from '#/lib/agent/chat'
import { resetLocalStoreForTests } from '#/lib/local-store'
import {
  AGENT_MAX_TOOL_STEPS,
  handleAgentChatRequest,
  parseAgentChatRequest,
} from '#/server/agent/chat.server'
import { buildAgentSystemPrompt } from '#/server/agent/prompt.server'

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

describe('AgentChatPage', () => {
  beforeEach(async () => {
    await resetLocalStoreForTests()
    window.localStorage.clear()
  })

  test('renders the assistant shell, example prompts, and composer', async () => {
    const rootRoute = createRootRoute({ component: () => <Outlet /> })
    const localeRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/$locale',
      component: () => <Outlet />,
    })
    const agentRoute = createRoute({
      getParentRoute: () => localeRoute,
      path: '/agent',
      component: () => <AgentChatPage locale="en" context={{ adId: 482193 }} />,
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([localeRoute.addChildren([agentRoute])]),
      history: createMemoryHistory({ initialEntries: ['/en/agent'] }),
    })
    await router.load()
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    })
    queryClient.setQueryData(['account', 'session'], { authenticated: false, user: null })
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    expect(screen.getByRole('heading', { name: 'Ask, compare, find.' })).toBeTruthy()
    expect(screen.getByText(/Context: Listing #482193/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Find a Volkswagen Passat under/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'WebMCP playground' }).getAttribute('href')).toBe(
      '/en/agent/playground',
    )
    const input = screen.getByLabelText('Message to the assistant')
    await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false))
  })
})
