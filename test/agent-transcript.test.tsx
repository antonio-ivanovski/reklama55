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
import { fireEvent, render, screen } from '@testing-library/react'
import type { UIMessage } from 'ai'
import { createRef, type ReactNode } from 'react'

import { AgentTranscript } from '#/features/agent/AgentChatParts'
import { AgentToolResult } from '#/features/agent/AgentToolViews'
import type { AgentAdResult, AgentListing } from '#/lib/agent/chat'
import { ensureLocalStoreHydrated, resetLocalStoreForTests } from '#/lib/local-store'

beforeEach(async () => {
  await resetLocalStoreForTests()
  await ensureLocalStoreHydrated()
})

function parseFlatSearch(searchStr: string): Record<string, unknown> {
  const params = new URLSearchParams(searchStr.startsWith('?') ? searchStr.slice(1) : searchStr)
  return Object.fromEntries(params)
}

function stringifyFlatSearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null || value === '') continue
    if (typeof value === 'object') params.set(key, JSON.stringify(value))
    else if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      typeof value === 'bigint'
    ) {
      params.set(key, String(value))
    }
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

async function renderInRouter(element: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => element,
  })
  const adRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale/ad/$adId',
    component: () => <p>Ad</p>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, adRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
    parseSearch: parseFlatSearch,
    stringifySearch: stringifyFlatSearch,
  })
  await router.load()
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

function renderTranscript(messages: UIMessage[], busy: boolean, locale: 'mk' | 'en' = 'en') {
  const scrollRef = createRef<HTMLDivElement | null>()
  return renderInRouter(
    <AgentTranscript
      locale={locale}
      variant="full"
      chat={{
        messages,
        busy,
        displayCurrency: 'EUR',
        scrollRef,
        handleConversationScroll: () => undefined,
        showScrollButton: false,
        scrollToBottom: () => undefined,
      }}
    />,
  )
}

const listing: AgentListing = {
  id: 42,
  title: 'BMW X6',
  price: { kind: 'fixed', amount: 17500, currency: 'EUR', previousAmount: null },
  priceText: '17.500 €',
  location: 'Ohrid',
  category: 'Cars',
  specs: ['2009'],
  imageUrl: null,
  url: '/en/ad/42',
}

const adResult: AgentAdResult = {
  ad: listing,
  description: 'Clean car.',
  sellerName: null,
  postedAt: null,
}

function userMessage(text: string): UIMessage {
  return { id: 'user-1', role: 'user', parts: [{ type: 'text', text }] }
}

describe('AgentTranscript', () => {
  test('keeps a responding indicator visible after tool results render', async () => {
    const messages: UIMessage[] = [
      userMessage('Is this car ok?'),
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          {
            type: 'tool-get_ad',
            toolCallId: 'call-1',
            state: 'output-available',
            input: { id: 42 },
            output: adResult,
          },
        ] as UIMessage['parts'],
      },
    ]
    await renderTranscript(messages, true)
    expect(screen.getByText('Responding…')).toBeTruthy()
    expect(screen.queryByText('Thinking…')).toBeNull()
  })

  test('shows thinking before assistant content arrives', async () => {
    await renderTranscript([userMessage('Find a car')], true)
    expect(screen.getByText('Thinking…')).toBeTruthy()
    expect(screen.queryByText('Responding…')).toBeNull()
  })

  test('leaves the active tool status pill as the busy indicator', async () => {
    const messages: UIMessage[] = [
      userMessage('Check this listing'),
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          {
            type: 'tool-get_ad',
            toolCallId: 'call-1',
            state: 'input-available',
            input: { id: 42 },
          },
        ] as UIMessage['parts'],
      },
    ]
    await renderTranscript(messages, true)
    expect(screen.getByText('Reading listing…')).toBeTruthy()
    expect(screen.queryByText('Thinking…')).toBeNull()
    expect(screen.queryByText('Responding…')).toBeNull()
  })

  test('renders no busy indicator when idle', async () => {
    const messages: UIMessage[] = [
      userMessage('Is this car ok?'),
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Looks solid.' }],
      },
    ]
    await renderTranscript(messages, false)
    expect(screen.queryByText('Thinking…')).toBeNull()
    expect(screen.queryByText('Responding…')).toBeNull()
  })

  test('get_ad description renders on a surface card', async () => {
    await renderInRouter(
      <AgentToolResult toolName="get_ad" output={adResult} locale="en" displayCurrency="EUR" />,
    )
    const description = screen.getByText('Clean car.')
    expect(description.parentElement?.className).toContain('bg-surface')
    expect(description.className).not.toContain('bg-canvas/50')
  })

  test('search results render as a compact strip that expands to a list', async () => {
    await renderInRouter(
      <AgentToolResult
        toolName="search_ads"
        output={{ items: [listing], total: 1, url: '/en/search?q=bmw' }}
        locale="en"
        displayCurrency="EUR"
      />,
    )
    expect(screen.getByRole('list', { name: 'Listings found' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Open listing/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show all 1 as a list' }))
    expect(screen.getByRole('link', { name: /Open listing/ })).toBeTruthy()
  })

  test('weaves known listing refs into the answer and never renders invented ones', async () => {
    const messages: UIMessage[] = [
      userMessage('Find an SUV'),
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          {
            type: 'tool-search_ads',
            toolCallId: 'call-1',
            state: 'output-available',
            input: { query: 'bmw' },
            output: { items: [listing], total: 1 },
          },
          {
            type: 'text',
            text: 'Best picks:\n- [[ad:42]] — Low price for the year.\n- [[ad:999]] — Not from tools.\n\nAlso see [[ad:42]] and [[ad:7',
          },
        ] as UIMessage['parts'],
      },
    ]
    await renderTranscript(messages, false)
    expect(screen.getByText('Low price for the year.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '#999' }).getAttribute('href')).toBe('/en/ad/999')
    expect(screen.getByRole('link', { name: /BMW X6.*17/ })).toBeTruthy()
    expect(document.body.textContent).not.toContain('[[ad:')
  })
})
