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
import { resetLocalStoreForTests } from '#/lib/local-store'
import { handleAgentChatRequest, parseAgentChatRequest } from '#/server/agent/chat.server'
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
