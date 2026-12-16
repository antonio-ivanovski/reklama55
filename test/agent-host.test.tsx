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

import { AgentHost } from '#/features/agent/AgentHost'
import { validateAgentSearch } from '#/lib/agent/route-context'
import {
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  resetLocalStoreForTests,
} from '#/lib/local-store'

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

async function renderAgentHost() {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/en/ad/482193'] }),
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

describe('AgentHost integration', () => {
  beforeEach(async () => {
    await resetLocalStoreForTests()
    window.localStorage.clear()
    await ensureLocalStoreHydrated()
  })

  afterEach(async () => {
    await flushLocalStoreWrites()
  })

  test('keeps the mini draft and listing context across minimize, reopen and expand to full chat', async () => {
    const router = await renderAgentHost()
    expect(screen.getByText('Listing page')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }))
    const input = await screen.findByLabelText<HTMLTextAreaElement>('Message to the assistant')
    await waitFor(() => expect(input.disabled).toBe(false))
    expect(screen.getByText(/Context: Listing #482193/)).toBeTruthy()

    const draft = 'Compare this listing with similar cars'
    fireEvent.change(input, { target: { value: draft } })
    expect(input.value).toBe(draft)

    fireEvent.click(screen.getByRole('button', { name: 'Minimize chat' }))
    await waitFor(() => expect(screen.queryByLabelText('Message to the assistant')).toBeNull())
    expect(
      screen.getByRole('button', { name: 'Open assistant' }).getAttribute('aria-expanded'),
    ).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }))
    const reopened = await screen.findByLabelText<HTMLTextAreaElement>('Message to the assistant')
    await waitFor(() => expect(reopened.disabled).toBe(false))
    expect(reopened.value).toBe(draft)
    expect(screen.getByText(/Context: Listing #482193/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Open full chat' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/en/agent')
      expect(router.state.location.searchStr).toBe('?ad=482193')
      expect(screen.getByRole('heading', { name: 'Ask, compare, find.' })).toBeTruthy()
    })
    const fullInput = await screen.findByLabelText<HTMLTextAreaElement>('Message to the assistant')
    await waitFor(() => expect(fullInput.disabled).toBe(false))
    expect(fullInput.value).toBe(draft)
    expect(screen.getByText(/Context: Listing #482193/)).toBeTruthy()
  })
})
