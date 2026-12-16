import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, waitFor } from '@testing-library/react'

import {
  AccountSavedSync,
  SAVED_SYNC_POLL_MS,
  SAVED_SYNC_THROTTLE_MS,
} from '#/features/account/AccountSavedSync'
import { syncSavedItems } from '#/features/account/sync'
import type { AccountSessionState } from '#/lib/account'
import type { AccountSavedSearch } from '#/lib/account'
import { accountKeys } from '#/lib/account-client'
import type { AdSummary } from '#/lib/domain'
import {
  addSavedAd,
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
