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
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement, ReactNode } from 'react'

import { AdActions, SaveButton } from '#/components/AdActions'
import { SaveSearchButton } from '#/components/SaveSearchButton'
import { SavedSearchesTab } from '#/features/saved/SavedSearchesTab'
import { SavedSearchStrip } from '#/features/saved/SavedSearchStrip'
import type { AccountSessionState } from '#/lib/account'
import { accountSignInHref, safeAccountReturnPath } from '#/lib/account-return'
import type { AdSummary, Locale, Taxonomy } from '#/lib/domain'
import {
  addSavedAd,
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  resetLocalStoreForTests,
  saveSearch,
} from '#/lib/local-store'
import type { AlertState, AlertSubscription } from '#/lib/notifications'

const SESSION: AccountSessionState = {
  authenticated: true,
  user: {
    id: 7,
    name: 'Test User',
    email: 'test@example.com',
  } as unknown as AccountSessionState['user'],
}

const EMPTY_TAXONOMY: Taxonomy = { categories: [], cities: [] }

function emptyState(): AlertState {
  return {
    preferences: { emailEnabled: true, inAppEnabled: true, immediate: false },
    subscriptions: [],
    events: [],
    emailAvailable: true,
  }
}

function makeAd(id: number): AdSummary {
  return {
    id,
    title: `BMW ${id}`,
    price: { kind: 'fixed', amount: 10000 + id, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: '2026-01-01T00:00:00.000Z',
    dateLabel: 'Денес',
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
  }
}

function adSubscription(adId: number): AlertSubscription {
  return {
    id: 'sub-ad-1',
    kind: 'ad',
    target: String(adId),
    label: `BMW ${adId}`,
    mode: 'drop',
    threshold: null,
    currency: 'EUR',
    emailEnabled: true,
  }
}

function searchSubscription(query = 'q=bmw'): AlertSubscription {
  return {
    id: 'sub-search-1',
    kind: 'search',
    target: query,
    label: 'BMW во Скопје',
    mode: 'search',
    emailEnabled: true,
  }
}

interface CapturedCall {
  url: string
  method: string
  headers: Record<string, string>
  body: string | null
  credentials: RequestCredentials | undefined
}

const originalFetch = globalThis.fetch

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockFetch(handler: (call: CapturedCall) => Response | Promise<Response>) {
  const calls: CapturedCall[] = []
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const headers: Record<string, string> = {}
      new Headers(init?.headers).forEach((value, key) => {
        headers[key] = value
      })
      const call: CapturedCall = {
        url,
        method: init?.method ?? 'GET',
        headers,
        body: typeof init?.body === 'string' ? init.body : null,
        credentials: init?.credentials,
      }
      calls.push(call)
      return handler(call)
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
  return calls
}

function accountBackend(
  initial: AlertState,
  options: { savedSearches?: Array<{ id: number; queryString: string }> } = {},
) {
  let state = structuredClone(initial)
  let savedSearches = options.savedSearches ? [...options.savedSearches] : []
  let nextSearchId = savedSearches.reduce((max, item) => Math.max(max, item.id), 0) + 1

  const calls = mockFetch((call) => {
    if (call.url === '/api/v1/account/notifications') {
      if (call.method === 'GET') return jsonResponse(state)
      if (call.method === 'POST') {
        const body = JSON.parse(call.body ?? '{}') as Record<string, unknown>
        if (body.action === 'subscribe') {
          const input = body.input as AlertSubscription
          const existing = state.subscriptions.find(
            (item) => item.kind === input.kind && item.target === input.target,
          )
          const next: AlertSubscription = {
            ...input,
            id: existing?.id ?? `sub-${state.subscriptions.length + 1}`,
            emailEnabled: Boolean(state.emailAvailable && state.preferences.emailEnabled),
          }
          state = {
            ...state,
            subscriptions: existing
              ? state.subscriptions.map((item) => (item.id === existing.id ? next : item))
              : [...state.subscriptions, next],
          }
          return jsonResponse({ ok: true })
        }
        if (body.action === 'remove') {
          state = {
            ...state,
            subscriptions: state.subscriptions.filter((item) => item.id !== body.id),
          }
          return jsonResponse({ ok: true })
        }
      }
    }
    if (call.url === '/api/v1/account/favorites' && call.method === 'POST') {
      return jsonResponse({ ok: true, adId: JSON.parse(call.body ?? '{}').adId })
    }
    if (call.url.startsWith('/api/v1/account/favorites/') && call.method === 'DELETE') {
      return jsonResponse({ ok: true, adId: Number(call.url.split('/').pop()) })
    }
    if (call.url === '/api/v1/account/saved-searches') {
      if (call.method === 'GET') return jsonResponse({ items: savedSearches })
      if (call.method === 'POST') {
        const body = JSON.parse(call.body ?? '{}') as { queryString?: string }
        savedSearches = [
          ...savedSearches,
          { id: nextSearchId, queryString: String(body.queryString ?? '') },
        ]
        nextSearchId += 1
        return jsonResponse({ items: savedSearches })
      }
    }
    if (call.url.startsWith('/api/v1/account/saved-searches/') && call.method === 'DELETE') {
      const id = Number(call.url.split('/').pop())
      savedSearches = savedSearches.filter((item) => item.id !== id)
      return jsonResponse({ ok: true, id })
    }
    return jsonResponse(
      { error: { code: 'NOT_FOUND', message: 'not found', retryable: false } },
      404,
    )
  })

  return {
    calls,
    getState: () => state,
    getSavedSearches: () => savedSearches,
    postBodies: () =>
      calls
        .filter((call) => call.method === 'POST' && call.url === '/api/v1/account/notifications')
        .map((call) => JSON.parse(call.body ?? '{}') as Record<string, unknown>),
  }
}

function renderWithQuery(element: ReactElement, authenticated = true) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(
    ['account', 'session'],
    authenticated ? SESSION : { authenticated: false, user: null },
  )
  return render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>)
}

async function renderWithRouter(
  element: ReactNode,
  options: { authenticated?: boolean; locale?: Locale; initialEntry?: string } = {},
) {
  const locale = options.locale ?? 'mk'
  const authenticated = options.authenticated ?? true
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => <>{element}</>,
  })
  const savedRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/saved',
    component: () => <p>saved</p>,
  })
  const adRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/ad/$adId',
    component: () => <p>ad</p>,
  })
  const accountRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/account',
    component: () => <p>account</p>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([searchRoute, savedRoute, adRoute, accountRoute]),
    ]),
    history: createMemoryHistory({
      initialEntries: [options.initialEntry ?? `/${locale}/search`],
    }),
  })
  await router.load()
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(
    ['account', 'session'],
    authenticated ? SESSION : { authenticated: false, user: null },
  )
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(async () => {
  await resetLocalStoreForTests()
  window.localStorage.clear()
  await ensureLocalStoreHydrated()
})

afterEach(async () => {
  globalThis.fetch = originalFetch
  await flushLocalStoreWrites()
})

describe('Alert offers and unsaved alerts', () => {
  test('saving a listing offers a price alert on the spot without auto-subscribing', async () => {
    const backend = accountBackend(emptyState())
    const user = userEvent.setup()
    renderWithQuery(<SaveButton ad={makeAd(501)} locale="mk" variant="row" />)

    const save = screen.getByRole('button', { name: 'Зачувај оглас: BMW 501' })
    await waitFor(() => {
      expect((save as HTMLButtonElement).disabled).toBe(false)
    })
    await user.click(save)

    expect(getLocalSnapshot().savedAds['501']).toBeTruthy()
    expect(backend.getState().subscriptions).toHaveLength(0)
    const notify = await screen.findByRole('button', { name: 'Извести ме' })
    expect(backend.getState().subscriptions).toHaveLength(0)

    await user.click(notify)
    await waitFor(() => {
      expect(backend.getState().subscriptions).toHaveLength(1)
    })
    expect(backend.getState().subscriptions[0]).toMatchObject({
      kind: 'ad',
      target: '501',
      label: 'BMW 501',
      mode: 'drop',
      threshold: null,
      currency: 'EUR',
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  test('unsaving a listing turns off its active price alert', async () => {
    const ad = makeAd(502)
    addSavedAd(ad)
    const backend = accountBackend({ ...emptyState(), subscriptions: [adSubscription(502)] })
    const user = userEvent.setup()
    renderWithQuery(<SaveButton ad={ad} locale="mk" variant="row" />)

    const remove = screen.getByRole('button', { name: 'Отстрани од зачувани: BMW 502' })
    await waitFor(() => {
      expect((remove as HTMLButtonElement).disabled).toBe(false)
    })
    await user.click(remove)

    await waitFor(() => {
      expect(backend.getState().subscriptions).toHaveLength(0)
    })
    expect(getLocalSnapshot().savedAds['502']).toBeUndefined()
    expect(
      backend.calls.some(
        (call) => call.method === 'DELETE' && call.url === '/api/v1/account/favorites/502',
      ),
    ).toBe(true)
    expect(backend.postBodies()).toEqual([{ action: 'remove', id: 'sub-ad-1' }])
  })

  test('the price alert bell works without saving the listing', async () => {
    const backend = accountBackend(emptyState())
    const user = userEvent.setup()
    renderWithQuery(<AdActions ad={makeAd(503)} locale="mk" variant="row" />)

    await user.click(screen.getByRole('button', { name: 'Повеќе дејства: BMW 503' }))
    const bell = await screen.findByRole('button', { name: 'Извести ме за цена: BMW 503' })
    await waitFor(() => {
      expect((bell as HTMLButtonElement).disabled).toBe(false)
    })
    await user.click(bell)
    await user.click(await screen.findByRole('button', { name: 'Вклучи известување' }))

    await waitFor(() => {
      expect(backend.getState().subscriptions).toHaveLength(1)
    })
    expect(getLocalSnapshot().savedAds['503']).toBeUndefined()
    expect(backend.getState().subscriptions[0]).toMatchObject({
      kind: 'ad',
      target: '503',
      mode: 'drop',
    })
    expect(
      await screen.findByRole('button', { name: 'Известување за цената: BMW 503' }),
    ).toBeTruthy()
  })
})

describe('Search alerts without saving', () => {
  test('saving a search offers new-match alerts on the spot', async () => {
    const backend = accountBackend(emptyState())
    const user = userEvent.setup()
    renderWithQuery(
      <SaveSearchButton locale="mk" search={{ q: 'bmw', view: 'grid' }} label="„bmw“" />,
    )

    const save = screen.getByRole('button', { name: 'Зачувај пребарување' })
    await waitFor(() => {
      expect((save as HTMLButtonElement).disabled).toBe(false)
    })
    await user.click(save)

    expect(Object.keys(getLocalSnapshot().savedSearches)).toHaveLength(1)
    expect(backend.getState().subscriptions).toHaveLength(0)
    await user.click(await screen.findByRole('button', { name: 'Извести ме' }))

    await waitFor(() => {
      expect(backend.getState().subscriptions).toHaveLength(1)
    })
    expect(backend.getState().subscriptions[0]).toMatchObject({
      kind: 'search',
      target: 'q=bmw',
      label: '„bmw“',
      mode: 'search',
    })
    const savedSearchPosts = backend.calls.filter(
      (call) => call.url === '/api/v1/account/saved-searches' && call.method === 'POST',
    )
    expect(savedSearchPosts).toHaveLength(1)
    expect(JSON.parse(savedSearchPosts[0]?.body ?? '{}')).toEqual({ queryString: 'q=bmw' })
  })

  test('the search bell turns alerts on without saving the search', async () => {
    const backend = accountBackend(emptyState())
    const user = userEvent.setup()
    renderWithQuery(<SaveSearchButton locale="mk" search={{ q: 'bmw' }} label="„bmw“" />)

    const bell = await screen.findByRole('button', {
      name: 'Известувања за нови резултати: „bmw“',
    })
    await waitFor(() => {
      expect((bell as HTMLButtonElement).disabled).toBe(false)
    })
    await user.click(bell)

    await waitFor(() => {
      expect(backend.getState().subscriptions).toHaveLength(1)
    })
    expect(Object.keys(getLocalSnapshot().savedSearches)).toHaveLength(0)
    expect(backend.getState().subscriptions[0]).toMatchObject({
      kind: 'search',
      target: 'q=bmw',
      mode: 'search',
    })
  })

  test('unsaving a search turns off its alert and removes the remote saved search', async () => {
    saveSearch('BMW во Скопје', { q: 'bmw' })
    const backend = accountBackend(
      { ...emptyState(), subscriptions: [searchSubscription()] },
      { savedSearches: [{ id: 91, queryString: 'q=bmw' }] },
    )
    const user = userEvent.setup()
    renderWithQuery(<SaveSearchButton locale="mk" search={{ q: 'bmw' }} label="BMW во Скопје" />)

    const save = screen.getByRole('button', { name: 'Зачувано' })
    await waitFor(() => {
      expect((save as HTMLButtonElement).disabled).toBe(false)
    })
    await user.click(save)

    await waitFor(() => {
      expect(backend.getState().subscriptions).toHaveLength(0)
    })
    expect(backend.getSavedSearches()).toHaveLength(0)
    expect(Object.keys(getLocalSnapshot().savedSearches)).toHaveLength(0)
    expect(backend.postBodies()).toEqual([{ action: 'remove', id: 'sub-search-1' }])
    expect(
      backend.calls.some(
        (call) => call.method === 'DELETE' && call.url === '/api/v1/account/saved-searches/91',
      ),
    ).toBe(true)
  })
})

describe('Saved search alert affordances and return context', () => {
  test('hides save-search and alert actions when no active filters remain', async () => {
    await ensureLocalStoreHydrated()
    const calls = mockFetch(() => jsonResponse({}))
    renderWithQuery(
      <SaveSearchButton
        locale="mk"
        search={{ view: 'grid', sort: 'price_asc' }}
        label="all listings"
      />,
    )
    expect(screen.queryByRole('button', { name: 'Зачувај пребарување' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Известувања за нови резултати/ })).toBeNull()
    expect(calls).toHaveLength(0)
  })

  test('shows save-search sync failures visibly instead of only in a live region', async () => {
    mockFetch((call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        return jsonResponse(emptyState())
      }
      if (call.url === '/api/v1/account/saved-searches' && call.method === 'POST') {
        return jsonResponse(
          { error: { code: 'SAVED_SEARCH_FAILED', message: 'failed', retryable: true } },
          502,
        )
      }
      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'not found', retryable: false } },
        404,
      )
    })
    const user = userEvent.setup()
    renderWithQuery(<SaveSearchButton locale="mk" search={{ q: 'bmw' }} label="„bmw“" />)
    const save = screen.getByRole('button', { name: 'Зачувај пребарување' })
    await waitFor(() => {
      expect((save as HTMLButtonElement).disabled).toBe(false)
    })
    await user.click(save)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Не може да се синхронизира со сметката. Пробај повторно.')
    expect(alert.className).not.toContain('sr-only')
    expect(save.getAttribute('aria-pressed')).toBe('false')
    expect(Object.keys(getLocalSnapshot().savedSearches)).toHaveLength(0)
  })

  test('opens the alert offer with neutral close focus and a validated return link', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<SaveSearchButton locale="mk" search={{ q: 'bmw' }} label="„bmw“" />, {
      authenticated: false,
      initialEntry: '/mk/search?q=bmw',
    })
    const save = screen.getByRole('button', { name: 'Зачувај пребарување' })
    await waitFor(() => {
      expect((save as HTMLButtonElement).disabled).toBe(false)
    })
    await user.click(save)

    const close = await screen.findByRole('button', { name: 'Затвори' })
    await waitFor(() => {
      expect(document.activeElement).toBe(close)
    })
    expect(close.className).toContain('size-11')

    const signIn = screen.getByRole('link', { name: 'Најави се за известување' })
    expect(signIn.getAttribute('href')).toBe(accountSignInHref('mk', '/mk/search?q=bmw'))
    expect(signIn.getAttribute('href')).toContain('returnTo=')
    expect(signIn.className).toContain('h-11')
  })

  test('validates same-origin return paths and builds localized sign-in links', () => {
    expect(safeAccountReturnPath('/mk/search?q=bmw', 'mk')).toBe('/mk/search?q=bmw')
    expect(safeAccountReturnPath('/en/ad/5', 'en')).toBe('/en/ad/5')
    expect(safeAccountReturnPath('/en/ad/5', 'mk')).toBeNull()
    expect(safeAccountReturnPath('//evil.example/mk', 'mk')).toBeNull()
    expect(safeAccountReturnPath('https://evil.example/mk', 'mk')).toBeNull()
    expect(safeAccountReturnPath('javascript:alert(1)', 'mk')).toBeNull()
    expect(safeAccountReturnPath('/mk\\search', 'mk')).toBeNull()
    expect(safeAccountReturnPath('/mk\nsearch', 'mk')).toBeNull()
    expect(safeAccountReturnPath('/api/v1/account/notifications', 'mk')).toBeNull()
    expect(accountSignInHref('mk', '/mk/search?q=bmw')).toBe(
      '/mk/account?returnTo=%2Fmk%2Fsearch%3Fq%3Dbmw',
    )
    expect(accountSignInHref('en', 'https://evil.example')).toBe('/en/account')
  })
})

describe('Saved searches surface', () => {
  test('the search strip links to saved searches, routes to all saved and toggles alerts', async () => {
    saveSearch('BMW во Скопје', { q: 'bmw', cat: 24 })
    const backend = accountBackend(emptyState())
    const user = userEvent.setup()
    await renderWithRouter(<SavedSearchStrip locale="mk" />)

    await screen.findByRole('navigation', { name: 'Зачувани пребарувања' })
    const chip = screen.getByRole('link', { name: 'BMW во Скопје' })
    expect(chip.getAttribute('href')).toContain('/mk/search?')
    expect(chip.getAttribute('href')).toContain('q=bmw')
    expect(chip.getAttribute('href')).toContain('cat=24')
    const allSaved = screen.getByRole('link', { name: 'Сите зачувани' })
    expect(allSaved.getAttribute('href')).toContain('/mk/saved')
    expect(allSaved.getAttribute('href')).toContain('tab=searches')

    const bell = screen.getByRole('button', {
      name: 'Известувања за нови резултати: BMW во Скопје',
    })
    await waitFor(() => {
      expect((bell as HTMLButtonElement).disabled).toBe(false)
    })
    await user.click(bell)
    await waitFor(() => {
      expect(backend.getState().subscriptions).toHaveLength(1)
    })
    expect(backend.getState().subscriptions[0]).toMatchObject({
      kind: 'search',
      target: 'q=bmw&cat=24',
      mode: 'search',
    })
  })

  test('deleting a saved search turns off its matching alert', async () => {
    saveSearch('BMW во Скопје', { q: 'bmw' })
    const backend = accountBackend(
      { ...emptyState(), subscriptions: [searchSubscription()] },
      { savedSearches: [{ id: 91, queryString: 'q=bmw' }] },
    )
    const user = userEvent.setup()
    await renderWithRouter(
      <SavedSearchesTab
        locale="mk"
        savedSearches={getLocalSnapshot().savedSearches}
        taxonomy={EMPTY_TAXONOMY}
      />,
    )

    const remove = await screen.findByRole('button', {
      name: 'Избриши зачувано пребарување: BMW во Скопје',
    })
    await user.click(remove)

    await waitFor(() => {
      expect(backend.getState().subscriptions).toHaveLength(0)
    })
    expect(backend.getSavedSearches()).toHaveLength(0)
    expect(Object.keys(getLocalSnapshot().savedSearches)).toHaveLength(0)
    expect(backend.postBodies()).toEqual([{ action: 'remove', id: 'sub-search-1' }])
    expect(await screen.findByText(/известувањето за нови резултати е исклучено/)).toBeTruthy()
  })
})
