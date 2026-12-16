import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'

import {
  AccountSavedSync,
  SAVED_SYNC_POLL_MS,
  SAVED_SYNC_THROTTLE_MS,
} from '#/features/account/AccountSavedSync'
import { setActiveSavedSyncAccount, syncSavedItems } from '#/features/account/sync'
import { SavedPage } from '#/features/saved/SavedPage'
import type { AccountSessionState } from '#/lib/account'
import type { AccountSavedSearch } from '#/lib/account'
import { accountKeys } from '#/lib/account-client'
import type { AdSummary, Taxonomy } from '#/lib/domain'
import {
  addSavedAd,
  detachAccountSavedState,
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  resetLocalStoreForTests,
  saveSearch,
  setLinkedAccountId,
} from '#/lib/local-store'

function makeAd(id: number, title = `BMW ${id}`): AdSummary {
  return {
    id,
    title,
    price: { kind: 'fixed', amount: 1000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Skopje',
    categoryId: 24,
    categoryName: 'Cars',
    publishedAt: null,
    dateLabel: null,
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
  }
}

const SESSION: AccountSessionState = {
  authenticated: true,
  user: { id: 7, name: 'Test User', email: 'test@example.com' } as unknown as NonNullable<
    AccountSessionState['user']
  >,
}

const GUEST: AccountSessionState = { authenticated: false, user: null }

const SESSION_B: AccountSessionState = {
  authenticated: true,
  user: { id: 8, name: 'Other User', email: 'other@example.com' } as unknown as NonNullable<
    AccountSessionState['user']
  >,
}

const EMPTY_TAXONOMY: Taxonomy = { categories: [], cities: [] }

interface CapturedCall {
  url: string
  method: string
  body: string | null
}

const originalFetch = globalThis.fetch

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installBackend(initial?: { favorites?: AdSummary[]; searches?: AccountSavedSearch[] }) {
  const state = {
    favorites: initial?.favorites ?? [],
    searches: initial?.searches ?? [],
    nextSearchId: 1000,
  }
  const calls: CapturedCall[] = []

  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? init.body : null
      calls.push({ url, method, body })

      if (url === '/api/v1/account/favorites' && method === 'GET') {
        return jsonResponse({ items: state.favorites })
      }
      if (url === '/api/v1/account/favorites' && method === 'POST') {
        const adId = (JSON.parse(body ?? '{}') as { adId: number }).adId
        if (!state.favorites.some((ad) => ad.id === adId)) {
          state.favorites.push(makeAd(adId))
        }
        return jsonResponse({ ok: true, adId })
      }
      if (url.startsWith('/api/v1/account/favorites/') && method === 'DELETE') {
        const adId = Number(url.split('/').at(-1))
        state.favorites = state.favorites.filter((ad) => ad.id !== adId)
        return jsonResponse({ ok: true, adId })
      }
      if (url === '/api/v1/account/saved-searches' && method === 'GET') {
        return jsonResponse({ items: state.searches })
      }
      if (url === '/api/v1/account/saved-searches' && method === 'POST') {
        const queryString = (JSON.parse(body ?? '{}') as { queryString: string }).queryString
        if (!state.searches.some((item) => item.queryString === queryString)) {
          state.searches.push({ id: state.nextSearchId++, queryString })
        }
        return jsonResponse({ items: state.searches })
      }
      return new Response(JSON.stringify({ error: { code: 'INTERNAL_ERROR' } }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch

  return {
    state,
    calls,
    getCalls: () => calls.filter((call) => call.method === 'GET').length,
  }
}

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

async function renderWithProviders(ui: ReactNode, queryClient: QueryClient) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const hostRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/tray',
    component: () => <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const localeIndexRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/',
    component: () => <div>home</div>,
  })
  const compareRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/compare',
    component: () => <div>compare</div>,
  })
  const savedRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/saved',
    component: () => <div>saved</div>,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => <div>search</div>,
  })
  const adRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/ad/$adId',
    component: () => <div>ad</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      hostRoute,
      localeRoute.addChildren([localeIndexRoute, compareRoute, savedRoute, searchRoute, adRoute]),
    ]),
    history: createMemoryHistory({ initialEntries: ['/tray'] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

function createQueryClient(session: AccountSessionState): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(accountKeys.session, session)
  return queryClient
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

describe('background saved sync', () => {
  test('first link pushes local items, then the account becomes authoritative', async () => {
    addSavedAd(makeAd(10))
    saveSearch('bmw', { q: 'bmw' })
    const backend = installBackend({
      favorites: [makeAd(20)],
      searches: [{ id: 100, queryString: 'q=audi' }],
    })

    expect(await syncSavedItems('mk', 7)).toBe(true)
    expect(getLocalSnapshot().linkedAccountId).toBe(7)
    expect(Object.keys(getLocalSnapshot().savedAds).toSorted()).toEqual(['10', '20'])
    expect(Object.values(getLocalSnapshot().savedSearches).map((item) => item.search.q)).toEqual([
      'bmw',
      'audi',
    ])
    expect(
      backend.calls.filter((call) => call.method === 'POST' && call.url.includes('favorites')),
    ).toHaveLength(1)
    expect(
      backend.calls.filter((call) => call.method === 'POST' && call.url.includes('saved-searches')),
    ).toHaveLength(1)

    const callsAfterFirst = backend.calls.length
    backend.state.favorites = backend.state.favorites.filter((ad) => ad.id !== 20)
    backend.state.searches = backend.state.searches.filter((item) => item.queryString !== 'q=audi')

    expect(await syncSavedItems('mk', 7)).toBe(true)
    expect(Object.keys(getLocalSnapshot().savedAds)).toEqual(['10'])
    expect(Object.values(getLocalSnapshot().savedSearches).map((item) => item.search.q)).toEqual([
      'bmw',
    ])
    expect(backend.calls.slice(callsAfterFirst).every((call) => call.method === 'GET')).toBe(true)
  })

  test('failed sync is silent and leaves the account unlinked for retry', async () => {
    addSavedAd(makeAd(10))
    globalThis.fetch = Object.assign(
      async () =>
        new Response(JSON.stringify({ error: { code: 'INTERNAL_ERROR' } }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      { preconnect: () => undefined },
    ) as unknown as typeof fetch

    expect(await syncSavedItems('mk', 7)).toBe(false)
    expect(getLocalSnapshot().linkedAccountId).toBeNull()
    expect(getLocalSnapshot().savedAds['10']).toBeTruthy()
  })
})

describe('AccountSavedSync scheduler', () => {
  test('syncs on authenticated open, focus, route change and visible polling', async () => {
    const backend = installBackend()
    let intervalHandler: (() => void) | null = null
    let intervalDelay = 0
    const realSetInterval = window.setInterval.bind(window)
    const intervalSpy = spyOn(window, 'setInterval').mockImplementation(((
      handler: TimerHandler,
      delay?: number,
    ) => {
      if (Number(delay) === SAVED_SYNC_POLL_MS) {
        intervalHandler = typeof handler === 'function' ? (handler as () => void) : null
        intervalDelay = Number(delay)
        return 99 as unknown as number
      }
      return realSetInterval(handler, delay)
    }) as typeof window.setInterval)
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    })
    queryClient.setQueryData(accountKeys.session, SESSION)

    const view = render(
      <QueryClientProvider client={queryClient}>
        <AccountSavedSync locale="mk" pathname="/mk/saved" />
      </QueryClientProvider>,
    )
    try {
      await waitFor(() => expect(backend.getCalls()).toBe(2))
      expect(intervalDelay).toBe(SAVED_SYNC_POLL_MS)
      expect(intervalHandler).not.toBeNull()

      const base = Date.now()
      const at = (time: number, run: () => void) => {
        const spy = spyOn(Date, 'now').mockReturnValue(time)
        try {
          run()
        } finally {
          spy.mockRestore()
        }
      }

      // Route changes within the throttle window do not refetch.
      at(base + 1000, () => {
        view.rerender(
          <QueryClientProvider client={queryClient}>
            <AccountSavedSync locale="mk" pathname="/mk/account" />
          </QueryClientProvider>,
        )
      })
      expect(backend.getCalls()).toBe(2)

      // Focus after the throttle triggers a sync.
      const focusAt = base + SAVED_SYNC_THROTTLE_MS + 1000
      await act(async () => {
        at(focusAt, () => {
          window.dispatchEvent(new Event('focus'))
        })
        await Promise.resolve()
      })
      await waitFor(() => expect(backend.getCalls()).toBe(4))

      // Visible polling tick triggers another sync.
      await act(async () => {
        at(focusAt + SAVED_SYNC_POLL_MS, () => {
          intervalHandler?.()
        })
        await Promise.resolve()
      })
      await waitFor(() => expect(backend.getCalls()).toBe(6))
    } finally {
      view.unmount()
      intervalSpy.mockRestore()
    }
  })

  test('does not sync guests and clears any stale account linkage', async () => {
    setLinkedAccountId(7)
    const backend = installBackend()
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    })
    queryClient.setQueryData(accountKeys.session, GUEST)

    const view = render(
      <QueryClientProvider client={queryClient}>
        <AccountSavedSync locale="mk" pathname="/mk/saved" />
      </QueryClientProvider>,
    )
    try {
      await waitFor(() => expect(getLocalSnapshot().linkedAccountId).toBeNull())
      await act(async () => {
        window.dispatchEvent(new Event('focus'))
        await Promise.resolve()
      })
      expect(backend.calls).toHaveLength(0)
    } finally {
      view.unmount()
    }
  })
})

describe('saved sync account isolation', () => {
  test('logout clears account A saved items and account B never receives them', async () => {
    const backendA = installBackend({
      favorites: [makeAd(20)],
      searches: [{ id: 100, queryString: 'q=audi' }],
    })
    const queryClient = createQueryClient(SESSION)
    const view = render(
      <QueryClientProvider client={queryClient}>
        <AccountSavedSync locale="mk" pathname="/mk/saved" />
      </QueryClientProvider>,
    )
    try {
      await waitFor(() => expect(getLocalSnapshot().linkedAccountId).toBe(7))
      expect(Object.keys(getLocalSnapshot().savedAds)).toEqual(['20'])
      expect(Object.keys(getLocalSnapshot().savedSearches)).toHaveLength(1)
      expect(backendA.calls.filter((call) => call.method === 'POST')).toHaveLength(0)

      await act(async () => {
        queryClient.setQueryData(accountKeys.session, GUEST)
        await Promise.resolve()
      })
      await waitFor(() => expect(getLocalSnapshot().linkedAccountId).toBeNull())
      expect(getLocalSnapshot().savedAds).toEqual({})
      expect(getLocalSnapshot().savedSearches).toEqual({})

      const backendB = installBackend({
        favorites: [makeAd(30)],
        searches: [{ id: 101, queryString: 'q=bmw' }],
      })
      await act(async () => {
        queryClient.setQueryData(accountKeys.session, SESSION_B)
        await Promise.resolve()
      })
      await waitFor(() => expect(getLocalSnapshot().linkedAccountId).toBe(8))
      expect(Object.keys(getLocalSnapshot().savedAds)).toEqual(['30'])
      expect(
        backendB.calls.filter((call) => call.method === 'POST' && call.url.includes('favorites')),
      ).toHaveLength(0)
      expect(
        backendB.calls.filter(
          (call) => call.method === 'POST' && call.url.includes('saved-searches'),
        ),
      ).toHaveLength(0)
    } finally {
      view.unmount()
    }
  })

  test('switching directly to another account detaches prior account saved state', async () => {
    setActiveSavedSyncAccount(7)
    installBackend({ favorites: [makeAd(20)] })
    expect(await syncSavedItems('mk', 7)).toBe(true)
    expect(Object.keys(getLocalSnapshot().savedAds)).toEqual(['20'])

    const backendB = installBackend({ favorites: [makeAd(30)] })
    setActiveSavedSyncAccount(8)
    expect(await syncSavedItems('mk', 8)).toBe(true)
    expect(getLocalSnapshot().linkedAccountId).toBe(8)
    expect(Object.keys(getLocalSnapshot().savedAds)).toEqual(['30'])
    expect(
      backendB.calls.filter((call) => call.method === 'POST' && call.url.includes('favorites')),
    ).toHaveLength(0)
  })

  test('in-flight sync result is ignored after logout and guest saves are preserved', async () => {
    addSavedAd(makeAd(10))
    setActiveSavedSyncAccount(7)
    const pendingFavorites = deferred<Response>()
    let started = false
    const calls: string[] = []
    globalThis.fetch = Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const method = init?.method ?? 'GET'
        calls.push(`${method} ${url}`)
        if (url === '/api/v1/account/favorites' && method === 'GET') {
          started = true
          return pendingFavorites.promise
        }
        if (url === '/api/v1/account/saved-searches' && method === 'GET') {
          return jsonResponse({ items: [] })
        }
        return jsonResponse({ ok: true })
      },
      { preconnect: () => undefined },
    ) as unknown as typeof fetch

    const pending = syncSavedItems('mk', 7)
    await waitFor(() => expect(started).toBe(true))
    setActiveSavedSyncAccount(null)
    detachAccountSavedState()
    pendingFavorites.resolve(jsonResponse({ items: [makeAd(20)] }))
    expect(await pending).toBe(false)
    expect(getLocalSnapshot().linkedAccountId).toBeNull()
    expect(Object.keys(getLocalSnapshot().savedAds)).toEqual(['10'])
    expect(getLocalSnapshot().pendingSavedAds['10']).toBe(true)
    expect(calls).toEqual(['GET /api/v1/account/favorites'])
  })

  test('in-flight account A sync cannot overwrite account B after switch', async () => {
    setActiveSavedSyncAccount(7)
    const aFavorites = deferred<Response>()
    let aStarted = false
    const calls: string[] = []
    globalThis.fetch = Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const method = init?.method ?? 'GET'
        calls.push(`${method} ${url}`)
        if (url === '/api/v1/account/favorites' && method === 'GET') {
          if (!aStarted) {
            aStarted = true
            return aFavorites.promise
          }
          return jsonResponse({ items: [makeAd(30)] })
        }
        if (url === '/api/v1/account/saved-searches' && method === 'GET') {
          return jsonResponse({ items: [] })
        }
        return jsonResponse({ ok: true })
      },
      { preconnect: () => undefined },
    ) as unknown as typeof fetch

    const pendingA = syncSavedItems('mk', 7)
    await waitFor(() => expect(aStarted).toBe(true))
    setActiveSavedSyncAccount(8)
    const pendingB = syncSavedItems('mk', 8)
    expect(await pendingB).toBe(true)
    expect(getLocalSnapshot().linkedAccountId).toBe(8)
    expect(Object.keys(getLocalSnapshot().savedAds)).toEqual(['30'])

    aFavorites.resolve(jsonResponse({ items: [makeAd(20)] }))
    expect(await pendingA).toBe(false)
    expect(getLocalSnapshot().linkedAccountId).toBe(8)
    expect(Object.keys(getLocalSnapshot().savedAds)).toEqual(['30'])
    expect(calls.filter((call) => call === 'GET /api/v1/account/favorites')).toHaveLength(2)
    expect(calls.filter((call) => call === 'GET /api/v1/account/saved-searches')).toHaveLength(1)
  })

  test('local additions made before session resolution survive reconcile while remote deletion stays deleted', async () => {
    const backend = installBackend({
      favorites: [makeAd(10)],
      searches: [],
    })
    setActiveSavedSyncAccount(7)
    expect(await syncSavedItems('mk', 7)).toBe(true)
    expect(Object.keys(getLocalSnapshot().savedAds)).toEqual(['10'])
    expect(Object.keys(getLocalSnapshot().savedSearches)).toEqual([])

    // Simulates a local save/search made before the session query resolved.
    addSavedAd(makeAd(99))
    saveSearch('bmw', { q: 'bmw' })
    // The account remotely deleted favorite 10 before this sync.
    backend.state.favorites = []

    expect(await syncSavedItems('mk', 7)).toBe(true)
    const favoritePosts = backend.calls.filter(
      (call) => call.method === 'POST' && call.url === '/api/v1/account/favorites',
    )
    expect(favoritePosts).toHaveLength(1)
    expect(JSON.parse(favoritePosts[0]?.body ?? '{}')).toEqual({ adId: 99 })
    const searchPosts = backend.calls.filter(
      (call) => call.method === 'POST' && call.url === '/api/v1/account/saved-searches',
    )
    expect(searchPosts).toHaveLength(1)
    expect(JSON.parse(searchPosts[0]?.body ?? '{}')).toEqual({ queryString: 'q=bmw' })

    expect(Object.keys(getLocalSnapshot().savedAds)).toEqual(['99'])
    expect(Object.values(getLocalSnapshot().savedSearches).map((item) => item.search.q)).toEqual([
      'bmw',
    ])
    expect(getLocalSnapshot().pendingSavedAds).toEqual({})
    expect(getLocalSnapshot().pendingSavedSearches).toEqual({})
    expect(backend.state.favorites.map((ad) => ad.id)).toEqual([99])
  })
})

describe('SavedPage sync status', () => {
  test('shows failure status and recovers only after a successful retry', async () => {
    const queryClient = createQueryClient(SESSION)
    globalThis.fetch = Object.assign(
      async () =>
        new Response(JSON.stringify({ error: { code: 'UNAVAILABLE' } }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      { preconnect: () => undefined },
    ) as unknown as typeof fetch

    const view = await renderWithProviders(
      <>
        <AccountSavedSync locale="mk" pathname="/mk/saved" />
        <SavedPage locale="mk" taxonomy={EMPTY_TAXONOMY} tab="ads" />
      </>,
      queryClient,
    )
    try {
      await waitFor(() =>
        expect(screen.getByText('Не може да се синхронизира со сметката')).toBeTruthy(),
      )
      expect(screen.queryByText('Синхронизирано со сметката')).toBeNull()

      installBackend({ favorites: [makeAd(40)] })
      const user = userEvent.setup()
      await user.click(screen.getByRole('button', { name: 'Обиди се повторно' }))
      await waitFor(() => expect(screen.getByText('Синхронизирано со сметката')).toBeTruthy())
      expect(screen.queryByText('Не може да се синхронизира со сметката')).toBeNull()
      expect(getLocalSnapshot().linkedAccountId).toBe(7)
      expect(Object.keys(getLocalSnapshot().savedAds)).toEqual(['40'])
    } finally {
      view.unmount()
    }
  })
})
