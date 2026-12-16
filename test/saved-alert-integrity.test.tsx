import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'

import { useSavedItemActions } from '#/features/account/saved-actions'
import type { AccountSessionState } from '#/lib/account'
import { accountKeys } from '#/lib/account-client'
import type { AdSummary } from '#/lib/domain'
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
  user: { id: 7, name: 'Test User', email: 'test@example.com' } as unknown as NonNullable<
    AccountSessionState['user']
  >,
}

const originalFetch = globalThis.fetch

interface CapturedCall {
  url: string
  method: string
  body: string | null
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function errorResponse(code: string, status: number): Response {
  return jsonResponse({ error: { code, message: code, retryable: status >= 500 } }, status)
}

function installFetch(
  handler: (call: CapturedCall) => Response | Promise<Response>,
): CapturedCall[] {
  const calls: CapturedCall[] = []
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const call: CapturedCall = {
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? init.body : null,
      }
      calls.push(call)
      return handler(call)
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
  return calls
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

function alertState(subscriptions: AlertSubscription[] = []): AlertState {
  return {
    preferences: { emailEnabled: true, inAppEnabled: true, immediate: false },
    subscriptions,
    events: [],
    emailAvailable: true,
  }
}

function adAlert(target: string, overrides: Partial<AlertSubscription> = {}): AlertSubscription {
  return {
    id: `sub-ad-${target}`,
    kind: 'ad',
    target,
    label: `BMW ${target}`,
    mode: 'target',
    threshold: 12000,
    currency: 'EUR',
    emailEnabled: false,
    ...overrides,
  }
}

function searchAlert(target = 'q=bmw'): AlertSubscription {
  return {
    id: 'sub-search-1',
    kind: 'search',
    target,
    label: 'BMW',
    mode: 'search',
    threshold: null,
    currency: null,
    emailEnabled: false,
  }
}

function renderActions() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
      mutations: { retry: false },
    },
  })
  queryClient.setQueryData(accountKeys.session, SESSION)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return renderHook(() => useSavedItemActions('en'), { wrapper })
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

describe('saved item and alert cleanup integrity', () => {
  test('notifications GET failure does not block unsaving a listing', async () => {
    addSavedAd(makeAd(601))
    const calls = installFetch((call) => {
      if (call.url === '/api/v1/account/favorites/601' && call.method === 'DELETE') {
        return jsonResponse({ ok: true, adId: 601 })
      }
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        return errorResponse('UPSTREAM_UNAVAILABLE', 500)
      }
      return errorResponse('INTERNAL_ERROR', 500)
    })
    const { result } = renderActions()

    const outcome = await act(() => result.current.removeFavorite(601))

    expect(outcome).toEqual({ ok: true, alertRemoved: false, alertCleanupFailed: true })
    expect(getLocalSnapshot().savedAds['601']).toBeUndefined()
    expect(
      calls.some(
        (call) => call.url === '/api/v1/account/favorites/601' && call.method === 'DELETE',
      ),
    ).toBe(true)
    expect(
      calls.some((call) => call.method === 'POST' && call.url.endsWith('/notifications')),
    ).toBe(false)
  })

  test('notifications GET failure does not block deleting a saved search', async () => {
    saveSearch('BMW', { q: 'bmw' })
    const saved = Object.values(getLocalSnapshot().savedSearches)[0]!
    const calls = installFetch((call) => {
      if (call.url === '/api/v1/account/saved-searches' && call.method === 'GET') {
        return jsonResponse({ items: [{ id: 91, queryString: 'q=bmw' }] })
      }
      if (call.url === '/api/v1/account/saved-searches/91' && call.method === 'DELETE') {
        return jsonResponse({ ok: true, id: 91 })
      }
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        return errorResponse('UPSTREAM_UNAVAILABLE', 500)
      }
      return errorResponse('INTERNAL_ERROR', 500)
    })
    const { result } = renderActions()

    const outcome = await act(() => result.current.removeSearch(saved))

    expect(outcome).toEqual({ ok: true, alertRemoved: false, alertCleanupFailed: true })
    expect(getLocalSnapshot().savedSearches[saved.id]).toBeUndefined()
    const deleteIndex = calls.findIndex(
      (call) => call.url === '/api/v1/account/saved-searches/91' && call.method === 'DELETE',
    )
    const notificationsIndex = calls.findIndex(
      (call) => call.url === '/api/v1/account/notifications',
    )
    expect(deleteIndex).toBeGreaterThanOrEqual(0)
    expect(notificationsIndex).toBeGreaterThan(deleteIndex)
    expect(
      calls.some((call) => call.method === 'POST' && call.url.endsWith('/notifications')),
    ).toBe(false)
  })

  test('alert cleanup treats ALERT_NOT_FOUND as success after favorite deletion', async () => {
    addSavedAd(makeAd(602))
    const state = alertState([adAlert('602', { id: 'sub-target-602' })])
    const calls = installFetch((call) => {
      if (call.url === '/api/v1/account/favorites/602' && call.method === 'DELETE') {
        return jsonResponse({ ok: true, adId: 602 })
      }
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        return jsonResponse(state)
      }
      if (call.url === '/api/v1/account/notifications' && call.method === 'POST') {
        const body = JSON.parse(call.body ?? '{}') as { action?: string; id?: string }
        if (body.action === 'remove') {
          return errorResponse('ALERT_NOT_FOUND', 404)
        }
        return errorResponse('UNEXPECTED_ACTION', 400)
      }
      return errorResponse('INTERNAL_ERROR', 500)
    })
    const { result } = renderActions()

    const outcome = await act(() => result.current.removeFavorite(602))

    expect(outcome).toEqual({ ok: true, alertRemoved: true })
    expect(getLocalSnapshot().savedAds['602']).toBeUndefined()
    const deleteIndex = calls.findIndex(
      (call) => call.url === '/api/v1/account/favorites/602' && call.method === 'DELETE',
    )
    const removeIndex = calls.findIndex(
      (call) =>
        call.url === '/api/v1/account/notifications' &&
        call.method === 'POST' &&
        JSON.parse(call.body ?? '{}').action === 'remove',
    )
    expect(deleteIndex).toBeGreaterThanOrEqual(0)
    expect(removeIndex).toBeGreaterThan(deleteIndex)
    expect(
      calls.some(
        (call) =>
          call.url === '/api/v1/account/notifications' &&
          call.method === 'POST' &&
          JSON.parse(call.body ?? '{}').action === 'subscribe',
      ),
    ).toBe(false)
  })

  test('favorite deletion failure leaves the alert intact and does not recreate it', async () => {
    addSavedAd(makeAd(603))
    const initial = alertState([adAlert('603', { id: 'sub-target-603', emailEnabled: false })])
    const calls = installFetch((call) => {
      if (call.url === '/api/v1/account/favorites/603' && call.method === 'DELETE') {
        return errorResponse('FAVORITE_FAILED', 502)
      }
      if (call.url === '/api/v1/account/notifications') {
        return jsonResponse(initial)
      }
      return errorResponse('INTERNAL_ERROR', 500)
    })
    const { result } = renderActions()

    const outcome = await act(() => result.current.removeFavorite(603))

    expect(outcome).toEqual({ ok: false, errorCode: 'FAVORITE_FAILED' })
    expect(getLocalSnapshot().savedAds['603']).toBeTruthy()
    expect(calls.some((call) => call.url === '/api/v1/account/notifications')).toBe(false)
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
    expect(initial.subscriptions).toHaveLength(1)
    expect(initial.subscriptions[0]).toMatchObject({
      id: 'sub-target-603',
      mode: 'target',
      threshold: 12000,
      currency: 'EUR',
      emailEnabled: false,
    })
  })

  test('saved search deletion failure leaves the alert intact and restores local state', async () => {
    saveSearch('BMW', { q: 'bmw' })
    const saved = Object.values(getLocalSnapshot().savedSearches)[0]!
    const calls = installFetch((call) => {
      if (call.url === '/api/v1/account/saved-searches' && call.method === 'GET') {
        return jsonResponse({ items: [{ id: 91, queryString: 'q=bmw' }] })
      }
      if (call.url === '/api/v1/account/saved-searches/91' && call.method === 'DELETE') {
        return errorResponse('SAVED_SEARCH_FAILED', 502)
      }
      if (call.url === '/api/v1/account/notifications') {
        return jsonResponse(alertState([searchAlert()]))
      }
      return errorResponse('INTERNAL_ERROR', 500)
    })
    const { result } = renderActions()

    const outcome = await act(() => result.current.removeSearch(saved))

    expect(outcome).toEqual({ ok: false, errorCode: 'SAVED_SEARCH_FAILED' })
    expect(getLocalSnapshot().savedSearches[saved.id]).toBeTruthy()
    expect(calls.some((call) => call.url === '/api/v1/account/notifications')).toBe(false)
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
  })

  test('saved search alert cleanup treats ALERT_NOT_FOUND as success', async () => {
    saveSearch('BMW', { q: 'bmw' })
    const saved = Object.values(getLocalSnapshot().savedSearches)[0]!
    const calls = installFetch((call) => {
      if (call.url === '/api/v1/account/saved-searches' && call.method === 'GET') {
        return jsonResponse({ items: [{ id: 91, queryString: 'q=bmw' }] })
      }
      if (call.url === '/api/v1/account/saved-searches/91' && call.method === 'DELETE') {
        return jsonResponse({ ok: true, id: 91 })
      }
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        return jsonResponse(alertState([searchAlert()]))
      }
      if (call.url === '/api/v1/account/notifications' && call.method === 'POST') {
        return errorResponse('ALERT_NOT_FOUND', 404)
      }
      return errorResponse('INTERNAL_ERROR', 500)
    })
    const { result } = renderActions()

    const outcome = await act(() => result.current.removeSearch(saved))

    expect(outcome).toEqual({ ok: true, alertRemoved: true })
    expect(getLocalSnapshot().savedSearches[saved.id]).toBeUndefined()
    expect(
      calls.some((call) => call.method === 'POST' && call.url.endsWith('/notifications')),
    ).toBe(true)
  })
})
