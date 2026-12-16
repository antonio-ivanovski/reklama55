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
import { act, render, waitFor } from '@testing-library/react'
import { createElement, Fragment } from 'react'
import type { WebMCP } from 'webmcp-types'

import {
  assertGlobalAgentActionAllowed,
  globalAgentToolAvailability,
  isConfirmedGuest,
  isProtectedAgentRoute,
} from '#/features/agent/browser-policy'
import { GlobalAgentTools } from '#/features/agent/GlobalAgentTools'
import { accountKeys } from '#/lib/account-client'
import { ToolError } from '#/lib/agent/format'
import type { AdSummary, Locale } from '#/lib/domain'
import {
  addSavedAd,
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  resetLocalStoreForTests,
} from '#/lib/local-store'

interface RegisterCall {
  tool: WebMCP.ModelContextTool
  options: WebMCP.ModelContextRegisterToolOptions | undefined
}

interface ToolResponse {
  content: { text?: string }[]
  isError?: boolean
}

const originalModelContext = Object.getOwnPropertyDescriptor(document, 'modelContext')
const originalFetch = globalThis.fetch

function installFakeModelContext() {
  const calls: RegisterCall[] = []
  const context = {
    registerTool: (
      tool: WebMCP.ModelContextTool,
      options?: WebMCP.ModelContextRegisterToolOptions,
    ) => {
      calls.push({ tool, options })
      return Promise.resolve()
    },
    waitForToolsUntil: () => {},
    getTools: async () => [],
    executeTool: async () => 'ok',
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  Object.defineProperty(document, 'modelContext', {
    configurable: true,
    writable: true,
    value: context,
  })
  return calls
}

function installNoFetch(): string[] {
  const calls: string[] = []
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      calls.push(url)
      throw new Error(`Unexpected fetch: ${url}`)
    },
    { preconnect: () => undefined },
  )
  return calls
}

function activeCalls(calls: RegisterCall[]): RegisterCall[] {
  return calls.filter((call) => !call.options?.signal?.aborted)
}

function activeToolNames(calls: RegisterCall[]): string[] {
  return activeCalls(calls)
    .map((call) => call.tool.name)
    .toSorted()
}

function findActiveTool(calls: RegisterCall[], name: string): WebMCP.ModelContextTool {
  const call = activeCalls(calls).find((candidate) => candidate.tool.name === name)
  if (!call) throw new Error(`Expected active tool ${name}`)
  return call.tool
}

function isToolResponse(value: unknown): value is ToolResponse {
  if (typeof value !== 'object' || value === null || !('content' in value)) return false
  return Array.isArray(value.content)
}

function makeAd(id: number): AdSummary {
  return {
    id,
    title: `Ad ${id}`,
    price: { kind: 'fixed', amount: 1000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Skopje',
    categoryId: 24,
    categoryName: 'Cars',
    publishedAt: '2026-01-01T00:00:00.000Z',
    dateLabel: 'today',
    specs: ['2020'],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
  }
}

function TestLocaleLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const locale: Locale = pathname.startsWith('/en') ? 'en' : 'mk'
  return createElement(
    Fragment,
    null,
    createElement(Outlet),
    createElement(GlobalAgentTools, { locale }),
  )
}

async function mountTools(options: {
  initialPath: string
  session?: { authenticated: boolean; user: null }
}) {
  const rootRoute = createRootRoute({ component: () => createElement(Outlet) })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: TestLocaleLayout,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => createElement('div', null, 'search page'),
  })
  const postRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/post',
    component: () => createElement('div', null, 'post page'),
  })
  const editRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/post/$adId',
    component: () => createElement('div', null, 'edit page'),
  })
  const accountRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/account',
    component: () => createElement('div', null, 'account page'),
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([searchRoute, postRoute, editRoute, accountRoute]),
    ]),
    history: createMemoryHistory({ initialEntries: [options.initialPath] }),
  })
  await router.load()
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  if (options.session !== undefined) {
    queryClient.setQueryData(accountKeys.session, options.session)
  }
  const view = render(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(RouterProvider, { router }),
    ),
  )
  await act(async () => {
    await Promise.resolve()
  })
  return { router, queryClient, view }
}

beforeEach(async () => {
  await resetLocalStoreForTests()
  window.localStorage.clear()
})

afterEach(async () => {
  await flushLocalStoreWrites()
  globalThis.fetch = originalFetch
  if (originalModelContext) {
    Object.defineProperty(document, 'modelContext', originalModelContext)
  } else {
    Reflect.deleteProperty(document, 'modelContext')
  }
})

describe('WebMCP browser policy', () => {
  test('protects post/edit and account routes in any locale including nested paths', () => {
    for (const pathname of [
      '/mk/post',
      '/mk/post/',
      '/en/post/482193',
      '/mk/post/1/edit',
      '/en/account',
      '/mk/account/ads',
      '/account/messages',
      '/post/42?draft=1',
      '//en//account//profile',
      '/mk/%70ost/123',
    ]) {
      expect(isProtectedAgentRoute(pathname)).toBe(true)
    }
    for (const pathname of [
      '/',
      '/mk',
      '/en/search?q=post',
      '/mk/search/account',
      '/mk/ad/12',
      '/en/accounting',
      '/mk/posts',
      '/mk/saved',
      '/mk/compare',
      '/en/agent/playground',
    ]) {
      expect(isProtectedAgentRoute(pathname)).toBe(false)
    }
  })

  test('gates local tools on hydration and confirmed guest sessions', () => {
    const guest = { authenticated: false }
    const signedIn = { authenticated: true }
    expect(isConfirmedGuest(guest)).toBe(true)
    expect(isConfirmedGuest(signedIn)).toBe(false)
    expect(isConfirmedGuest(undefined)).toBe(false)
    expect(isConfirmedGuest(null)).toBe(false)

    expect(
      globalAgentToolAvailability({ pathname: '/mk/search', hydrated: true, session: guest }),
    ).toEqual({ searchAds: true, openAd: true, toggleSaved: true, compareAds: true })
    expect(
      globalAgentToolAvailability({ pathname: '/mk/search', hydrated: false, session: guest }),
    ).toEqual({ searchAds: true, openAd: true, toggleSaved: false, compareAds: false })
    for (const session of [signedIn, undefined, null]) {
      expect(
        globalAgentToolAvailability({ pathname: '/mk/search', hydrated: true, session }),
      ).toEqual({ searchAds: true, openAd: true, toggleSaved: false, compareAds: true })
    }
    for (const pathname of ['/mk/post', '/en/post/12', '/mk/account', '/en/account/ads']) {
      expect(globalAgentToolAvailability({ pathname, hydrated: true, session: guest })).toEqual({
        searchAds: false,
        openAd: false,
        toggleSaved: false,
        compareAds: false,
      })
    }
  })

  test('checks live route and guest state before actions with neutral errors', () => {
    const guest = { authenticated: false }
    const signedIn = { authenticated: true }
    expect(() =>
      assertGlobalAgentActionAllowed('navigation', { pathname: '/mk/search', session: guest }),
    ).not.toThrow()
    expect(() =>
      assertGlobalAgentActionAllowed('compare', { pathname: '/mk/search', session: signedIn }),
    ).not.toThrow()

    for (const action of ['navigation', 'save', 'compare'] as const) {
      let caught: unknown
      try {
        assertGlobalAgentActionAllowed(action, { pathname: '/mk/post/12', session: guest })
      } catch (error) {
        caught = error
      }
      expect(caught).toBeInstanceOf(ToolError)
      if (!(caught instanceof ToolError)) continue
      expect(caught.code).toBe('UNSAVED_CHANGES')
      expect(caught.message).toMatch(/unsaved form/i)
      expect(caught.message).not.toMatch(/signed[- ]?in|account|guest|authenticated/i)
    }

    for (const session of [signedIn, undefined, null]) {
      let caught: unknown
      try {
        assertGlobalAgentActionAllowed('save', { pathname: '/mk/search', session })
      } catch (error) {
        caught = error
      }
      expect(caught).toBeInstanceOf(ToolError)
      if (!(caught instanceof ToolError)) continue
      expect(caught.code).toBe('MANUAL_ACTION_REQUIRED')
      expect(caught.message).toMatch(/Save button/)
      expect(caught.message).not.toMatch(/signed[- ]?in|account|guest|authenticated/i)
    }
  })

  test('registers local tools for a confirmed guest and saves locally without fetches', async () => {
    const calls = installFakeModelContext()
    const fetchCalls = installNoFetch()
    await ensureLocalStoreHydrated()
    addSavedAd(makeAd(101))
    await mountTools({
      initialPath: '/mk/search',
      session: { authenticated: false, user: null },
    })

    await waitFor(() =>
      expect(activeToolNames(calls)).toEqual([
        'compare_ads',
        'open_ad',
        'search_ads',
        'toggle_saved_ad',
      ]),
    )
    expect(getLocalSnapshot().savedAds['101']).toBeTruthy()

    const toggle = findActiveTool(calls, 'toggle_saved_ad')
    const response = await toggle.execute({ ad_id: 101 }, { signal: new AbortController().signal })
    expect(isToolResponse(response)).toBe(true)
    if (isToolResponse(response)) expect(response.isError).toBeFalsy()
    expect(getLocalSnapshot().savedAds['101']).toBeUndefined()
    expect(fetchCalls).toEqual([])
  })

  test('registers toggle_saved_ad only for confirmed guests and reacts to session changes', async () => {
    const calls = installFakeModelContext()
    const fetchCalls = installNoFetch()
    await ensureLocalStoreHydrated()
    const { queryClient } = await mountTools({
      initialPath: '/mk/search',
      session: { authenticated: true, user: null },
    })

    await waitFor(() =>
      expect(activeToolNames(calls)).toEqual(['compare_ads', 'open_ad', 'search_ads']),
    )
    expect(fetchCalls).toEqual([])

    act(() => {
      queryClient.setQueryData(accountKeys.session, { authenticated: false, user: null })
    })
    await waitFor(() =>
      expect(activeToolNames(calls)).toEqual([
        'compare_ads',
        'open_ad',
        'search_ads',
        'toggle_saved_ad',
      ]),
    )

    act(() => {
      queryClient.setQueryData(accountKeys.session, { authenticated: true, user: null })
    })
    await waitFor(() =>
      expect(activeToolNames(calls)).toEqual(['compare_ads', 'open_ad', 'search_ads']),
    )
    expect(fetchCalls).toEqual([])
  })

  test('keeps toggle_saved_ad unregistered while the session is unresolved without fetching', async () => {
    const calls = installFakeModelContext()
    const fetchCalls = installNoFetch()
    await ensureLocalStoreHydrated()
    await mountTools({ initialPath: '/mk/search' })

    await waitFor(() =>
      expect(activeToolNames(calls)).toEqual(['compare_ads', 'open_ad', 'search_ads']),
    )
    expect(fetchCalls).toEqual([])
  })

  test('unregisters all global tools on edit and account routes and restores them after leaving', async () => {
    const calls = installFakeModelContext()
    installNoFetch()
    await ensureLocalStoreHydrated()
    const { router } = await mountTools({
      initialPath: '/mk/search',
      session: { authenticated: false, user: null },
    })

    await waitFor(() =>
      expect(activeToolNames(calls)).toEqual([
        'compare_ads',
        'open_ad',
        'search_ads',
        'toggle_saved_ad',
      ]),
    )

    await act(async () => {
      await router.navigate({
        to: '/$locale/post/$adId',
        params: { locale: 'mk', adId: '123' },
      })
    })
    await waitFor(() => expect(activeToolNames(calls)).toEqual([]))

    await act(async () => {
      await router.navigate({ to: '/$locale/account', params: { locale: 'en' } })
    })
    await waitFor(() => expect(activeToolNames(calls)).toEqual([]))

    await act(async () => {
      await router.navigate({ to: '/$locale/search', params: { locale: 'en' } })
    })
    await waitFor(() =>
      expect(activeToolNames(calls)).toEqual([
        'compare_ads',
        'open_ad',
        'search_ads',
        'toggle_saved_ad',
      ]),
    )
  })

  test('blocks stale compare and save calls after route or session changes', async () => {
    const calls = installFakeModelContext()
    const fetchCalls = installNoFetch()
    await ensureLocalStoreHydrated()
    addSavedAd(makeAd(101))
    addSavedAd(makeAd(102))
    const { router, queryClient } = await mountTools({
      initialPath: '/mk/search',
      session: { authenticated: false, user: null },
    })

    await waitFor(() =>
      expect(activeToolNames(calls)).toEqual([
        'compare_ads',
        'open_ad',
        'search_ads',
        'toggle_saved_ad',
      ]),
    )
    const compareTool = findActiveTool(calls, 'compare_ads')
    const toggleTool = findActiveTool(calls, 'toggle_saved_ad')

    await act(async () => {
      await router.navigate({
        to: '/$locale/post/$adId',
        params: { locale: 'mk', adId: '123' },
      })
    })
    await waitFor(() => expect(activeToolNames(calls)).toEqual([]))

    const compareResponse = await compareTool.execute(
      { ad_ids: [101, 102] },
      { signal: new AbortController().signal },
    )
    expect(isToolResponse(compareResponse)).toBe(true)
    if (isToolResponse(compareResponse)) {
      expect(compareResponse.isError).toBe(true)
      expect(compareResponse.content[0]?.text).toMatch(/unsaved form/i)
    }
    expect(getLocalSnapshot().compare).toEqual([])
    expect(Object.keys(getLocalSnapshot().savedAds).toSorted()).toEqual(['101', '102'])
    expect(router.state.location.pathname).toBe('/mk/post/123')

    await act(async () => {
      await router.navigate({ to: '/$locale/search', params: { locale: 'mk' } })
    })
    await waitFor(() => expect(activeToolNames(calls)).toHaveLength(4))

    act(() => {
      queryClient.setQueryData(accountKeys.session, { authenticated: true, user: null })
    })
    await waitFor(() => expect(activeToolNames(calls)).not.toContain('toggle_saved_ad'))

    const saveResponse = await toggleTool.execute(
      { ad_id: 101 },
      { signal: new AbortController().signal },
    )
    expect(isToolResponse(saveResponse)).toBe(true)
    if (isToolResponse(saveResponse)) {
      expect(saveResponse.isError).toBe(true)
      const text = saveResponse.content[0]?.text ?? ''
      expect(text).toMatch(/Save button/)
      expect(text).not.toMatch(/signed[- ]?in|account|guest|authenticated|session/i)
    }
    expect(getLocalSnapshot().savedAds['101']).toBeTruthy()
    expect(fetchCalls).toEqual([])
  })
})
