import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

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

import { openAssistant } from '#/features/agent/agent-launcher'
import { AgentHost } from '#/features/agent/AgentHost'
import { validateAgentSearch } from '#/lib/agent/route-context'
import {
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  resetLocalStoreForTests,
} from '#/lib/local-store'

const originalFetch = globalThis.fetch

interface MockRouteListing {
  ad: {
    id: number
    title: string
    categoryId: number
    categoryName: string
    categoryText: string
  }
  categoryPath: Array<{ id: number; title: string }>
}

const routeListings = new Map<number, MockRouteListing>()

function mockRouteListing(
  id: number,
  title: string,
  categoryId: number,
  categoryName: string,
  categoryPath: Array<{ id: number; title: string }>,
): MockRouteListing {
  return {
    ad: { id, title, categoryId, categoryName, categoryText: categoryName },
    categoryPath,
  }
}

function LocaleHost() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const locale = pathname === '/en' || pathname.startsWith('/en/') ? 'en' : 'mk'
  return (
    <>
      <Outlet />
      <AgentHost locale={locale} />
    </>
  )
}

const rootRoute = createRootRoute({ component: () => <Outlet /> })
const localeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/$locale',
  component: LocaleHost,
})
const adRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: '/ad/$adId',
  loader: ({ params }) => {
    const id = Number(params.adId)
    return routeListings.get(id) ?? { ad: null, categoryPath: [] }
  },
  component: () => <p>Listing page</p>,
})
const agentRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: '/agent',
  validateSearch: (search: Record<string, unknown>) => validateAgentSearch(search),
  component: () => null,
})
const agentThreadRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: '/agent/$threadId',
  validateSearch: (search: Record<string, unknown>) => validateAgentSearch(search),
  component: () => null,
})
const routeTree = rootRoute.addChildren([
  localeRoute.addChildren([adRoute, agentRoute, agentThreadRoute]),
])

async function renderAgentHost(initialEntry = '/en/ad/482193') {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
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

function sseResponse(text: string): Response {
  const body =
    [
      { type: 'start-step' },
      { type: 'text-start', id: 't' },
      { type: 'text-delta', id: 't', delta: text },
      { type: 'text-end', id: 't' },
      { type: 'finish-step' },
      { type: 'finish', finishReason: 'stop' },
    ]
      .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
      .join('') + 'data: [DONE]\n\n'
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

describe('AgentHost integration', () => {
  beforeEach(async () => {
    routeListings.clear()
    await resetLocalStoreForTests()
    window.localStorage.clear()
    await ensureLocalStoreHydrated()
  })

  afterEach(async () => {
    globalThis.fetch = originalFetch
    await flushLocalStoreWrites()
  })

  test('openAssistant opens the mini chat in place with a prefilled, unsent prompt', async () => {
    let requests = 0
    globalThis.fetch = (async (_request: RequestInfo | URL, _init?: RequestInit) => {
      requests += 1
      return sseResponse('unused')
    }) as typeof fetch
    await renderAgentHost()
    expect(screen.queryByRole('button', { name: 'Open assistant' })).toBeNull()
    let accepted = false
    act(() => {
      accepted = openAssistant({ prompt: 'Help me find alternatives' })
    })
    expect(accepted).toBe(true)
    const input = await screen.findByLabelText<HTMLTextAreaElement>('Message to the assistant')
    await waitFor(() => expect(input.value).toBe('Help me find alternatives'))
    expect(requests).toBe(0)
  })

  test('keeps the mini draft and linked listing title across minimize, reopen and expand to full chat', async () => {
    routeListings.set(
      482193,
      mockRouteListing(482193, 'BMW 320d 2018', 24, 'Автомобили', [
        { id: 1, title: 'Моторни возила' },
        { id: 24, title: 'Автомобили' },
      ]),
    )
    const router = await renderAgentHost()
    expect(screen.getByText('Listing page')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Open assistant' })).toBeNull()

    act(() => {
      expect(openAssistant()).toBe(true)
    })
    const input = await screen.findByLabelText<HTMLTextAreaElement>('Message to the assistant')
    await waitFor(() => expect(input.disabled).toBe(false))
    expect(input.getAttribute('placeholder')).toBe('What can you tell me about this listing?')
    expect(
      screen.getByRole('heading', { name: 'What interests you about this listing?' }),
    ).toBeTruthy()
    expect(screen.queryByText('Pick a prompt or type a message.')).toBeNull()
    const titleLink = screen.getByRole('link', { name: 'BMW 320d 2018' })
    expect(titleLink.getAttribute('href')).toBe('/en/ad/482193')
    expect(titleLink.getAttribute('title')).toBe('BMW 320d 2018')
    expect(screen.getByText(/Context:/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Is the price fair?' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'What should I check on this model?' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Find me similar cars.' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Find a Volkswagen Passat/ })).toBeNull()

    const draft = 'Compare this listing with similar cars'
    fireEvent.change(input, { target: { value: draft } })
    expect(input.value).toBe(draft)

    fireEvent.click(screen.getByRole('button', { name: 'Minimize chat' }))
    await waitFor(() => expect(screen.queryByLabelText('Message to the assistant')).toBeNull())
    expect(screen.queryByRole('button', { name: 'Open assistant' })).toBeNull()

    act(() => {
      expect(openAssistant()).toBe(true)
    })
    const reopened = await screen.findByLabelText<HTMLTextAreaElement>('Message to the assistant')
    await waitFor(() => expect(reopened.disabled).toBe(false))
    expect(reopened.value).toBe(draft)
    expect(screen.getByRole('link', { name: 'BMW 320d 2018' }).getAttribute('href')).toBe(
      '/en/ad/482193',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Open full chat' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/en/agent')
      expect(router.state.location.searchStr).toBe('?ad=482193')
      expect(screen.getByRole('heading', { name: 'Ask, compare, find.' })).toBeTruthy()
    })
    const fullInput = await screen.findByLabelText<HTMLTextAreaElement>('Message to the assistant')
    await waitFor(() => expect(fullInput.disabled).toBe(false))
    expect(fullInput.value).toBe(draft)
    expect(fullInput.getAttribute('placeholder')).toBe('What can you tell me about this listing?')
    expect(screen.getByRole('link', { name: 'BMW 320d 2018' }).getAttribute('href')).toBe(
      '/en/ad/482193',
    )
    expect(screen.getByRole('button', { name: 'Is the price fair?' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'What are you looking for today?' })).toBeTruthy()
    expect(router.state.location.searchStr).toBe('?ad=482193')
    expect(decodeURIComponent(router.state.location.href)).not.toContain('BMW')
  })

  test('updates the linked title and prompts on listing change and keeps route data on expand', async () => {
    routeListings.set(
      482193,
      mockRouteListing(482193, 'BMW 320d 2018', 24, 'Автомобили', [
        { id: 1, title: 'Моторни возила' },
        { id: 24, title: 'Автомобили' },
      ]),
    )
    routeListings.set(
      777,
      mockRouteListing(777, 'Стан 60м² Центар', 159, 'Станови', [
        { id: 157, title: 'Недвижности' },
        { id: 159, title: 'Станови' },
      ]),
    )
    const fetchCalls: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      fetchCalls.push(url)
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
      if (body) {
        expect(JSON.stringify(body)).not.toContain('Стан')
        expect(JSON.stringify(body)).not.toContain('BMW')
        expect(body.context).toEqual({ adId: 777 })
      }
      return sseResponse('Answer')
    }) as typeof fetch
    const router = await renderAgentHost('/en/ad/482193')
    act(() => {
      expect(openAssistant()).toBe(true)
    })
    const miniInput = await screen.findByLabelText<HTMLTextAreaElement>('Message to the assistant')
    await waitFor(() => expect(miniInput.disabled).toBe(false))
    expect(screen.getByRole('link', { name: 'BMW 320d 2018' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Is the price fair?' })).toBeTruthy()

    await act(async () => {
      await router.navigate({ to: '/$locale/ad/$adId', params: { locale: 'en', adId: '777' } })
    })
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/ad/777'))
    await waitFor(() => {
      const link = screen.getByRole('link', { name: 'Стан 60м² Центар' })
      expect(link.getAttribute('href')).toBe('/en/ad/777')
    })
    expect(screen.queryByRole('link', { name: 'BMW 320d 2018' })).toBeNull()
    expect(screen.getByRole('button', { name: 'How much is it per square metre?' })).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'How does it compare with similar properties?' }),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'What should I ask before viewing?' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Is the price fair?' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Open full chat' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/en/agent')
      expect(router.state.location.searchStr).toBe('?ad=777')
      expect(screen.getByRole('heading', { name: 'Ask, compare, find.' })).toBeTruthy()
    })
    expect(screen.getByRole('link', { name: 'Стан 60м² Центар' }).getAttribute('href')).toBe(
      '/en/ad/777',
    )
    expect(screen.getByRole('button', { name: 'How much is it per square metre?' })).toBeTruthy()
    expect(decodeURIComponent(router.state.location.href)).not.toContain('Стан')
    expect(fetchCalls).toEqual([])

    const fullInput = await screen.findByLabelText<HTMLTextAreaElement>('Message to the assistant')
    await waitFor(() => expect(fullInput.disabled).toBe(false))
    fireEvent.change(fullInput, { target: { value: 'Check the price' } })
    fireEvent.submit(fullInput.closest('form') as HTMLFormElement)
    await waitFor(() => expect(fetchCalls.length).toBe(1))
    expect(await screen.findByText('Answer')).toBeTruthy()
  })

  test('uses the cached public listing read for a direct full chat link and keeps the fallback when unavailable', async () => {
    const requests: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      requests.push(url)
      return new Response(
        JSON.stringify({
          ad: {
            id: 482193,
            title: 'Direct listing title',
            categoryId: 580,
            categoryName: 'Компјутери',
            categoryText: 'Компјутери',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch
    await renderAgentHost('/en/agent?ad=482193')
    expect(screen.getByRole('heading', { name: 'Ask, compare, find.' })).toBeTruthy()
    const link = await screen.findByRole('link', { name: 'Direct listing title' })
    expect(link.getAttribute('href')).toBe('/en/ad/482193')
    expect(requests).toEqual(['/api/v1/ads/482193'])
    expect(screen.getByRole('button', { name: 'Is it worth this price?' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'What should I check before buying?' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'What are the better alternatives?' })).toBeTruthy()
  })
})
