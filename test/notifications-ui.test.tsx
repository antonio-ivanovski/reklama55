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
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement, ReactNode } from 'react'

import { SiteHeader } from '#/components/SiteHeader'
import { AccountNotificationsPanel } from '#/features/account/AccountNotificationsPanel'
import { AccountPage } from '#/features/account/AccountPage'
import {
  AdPriceAlertBell,
  AdPriceAlertControl,
  SavedSearchAlertControl,
} from '#/features/account/AlertControls'
import { AdSaveAlertOffer } from '#/features/account/AlertOffers'
import { useNotificationsQuery } from '#/features/account/use-account'
import { SavedSearchesTab } from '#/features/saved/SavedSearchesTab'
import type { AccountSessionState } from '#/lib/account'
import { accountKeys } from '#/lib/account-client'
import { canonicalSavedSearchQuery } from '#/lib/account-sync'
import type { Locale, Taxonomy } from '#/lib/domain'
import {
  ensureLocalStoreHydrated,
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

const GUEST: AccountSessionState = { authenticated: false, user: null }

const taxonomy: Taxonomy = {
  categories: [
    { id: 1, parentId: null, title: 'Возила', rank: 1, level: 1, hasChildren: true },
    { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: false },
  ],
  cities: [],
}

function makeState(overrides: Partial<AlertState> = {}): AlertState {
  return {
    preferences: { emailEnabled: true, inAppEnabled: true, immediate: false },
    subscriptions: [],
    events: [],
    emailAvailable: true,
    ...overrides,
  }
}

function searchSubscription(query = 'q=bmw'): AlertSubscription {
  return {
    id: 'sub-search-1',
    kind: 'search',
    target: query,
    label: 'BMW',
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

/** Stateful fake for the account notifications endpoint plus optional extra GET routes. */
function notificationBackend(initial: AlertState, extra?: (call: CapturedCall) => Response | null) {
  let state = structuredClone(initial)
  const calls = mockFetch((call) => {
    const extraResponse = extra?.(call)
    if (extraResponse) return extraResponse
    if (call.url === '/api/v1/account/notifications') {
      if (call.method === 'GET') return jsonResponse(state)
      if (call.method === 'POST') {
        const body = JSON.parse(call.body ?? '{}') as Record<string, unknown>
        if (body.action === 'subscribe') {
          const input = body.input as AlertSubscription & { id?: string }
          const existing = state.subscriptions.find(
            (item) => item.kind === input.kind && item.target === input.target,
          )
          const next: AlertSubscription = {
            ...input,
            id: existing?.id ?? `sub-${state.subscriptions.length + 1}`,
            emailEnabled: state.emailAvailable && state.preferences.emailEnabled,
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
        if (body.action === 'preferences') {
          state = {
            ...state,
            preferences: body.preferences as AlertState['preferences'],
          }
          return jsonResponse({ ok: true })
        }
        if (body.action === 'read') {
          state = {
            ...state,
            events: state.events.map((event) =>
              body.id === undefined || event.id === body.id ? { ...event, read: true } : event,
            ),
          }
          return jsonResponse({ ok: true })
        }
      }
    }
    return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404)
  })
  return {
    calls,
    getState: () => state,
    postCalls: () => calls.filter((call) => call.method === 'POST'),
  }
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
  const placeholder = (label: string) =>
    createRoute({
      getParentRoute: () => localeRoute,
      path: `/${label}`,
      component: () => <p>{label}</p>,
    })
  const accountRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/account',
    component: () => <>{element}</>,
  })
  const adRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/ad/$adId',
    component: () => <p>ad</p>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([
        accountRoute,
        adRoute,
        placeholder('saved'),
        placeholder('search'),
        placeholder('compare'),
        placeholder('agent'),
        placeholder('post'),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [options.initialEntry ?? `/${locale}/account`],
    }),
  })
  await router.load()
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], authenticated ? SESSION : GUEST)
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

function renderWithQuery(element: ReactElement, authenticated = true) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], authenticated ? SESSION : GUEST)
  return render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>)
}

beforeEach(async () => {
  await resetLocalStoreForTests()
  window.localStorage.clear()
  await ensureLocalStoreHydrated()
})

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('Notification opt-in controls', () => {
  test('stay hidden and make no requests while signed out', async () => {
    const calls = mockFetch(() => {
      throw new Error('signed-out controls must not call the API')
    })
    renderWithQuery(
      <div>
        <AdPriceAlertControl
          adId={501}
          title="BMW 320d"
          priceKind="fixed"
          currency="EUR"
          locale="mk"
        />
        <SavedSearchAlertControl queryString="q=bmw" label="bmw" locale="mk" />
      </div>,
      false,
    )
    expect(screen.queryByRole('button', { name: /Извести ме/ })).toBeNull()
    expect(calls).toHaveLength(0)
  })

  test('ad control waits for explicit opt-in, subscribes with a target price and turns off', async () => {
    const backend = notificationBackend(makeState())
    const user = userEvent.setup()
    renderWithQuery(
      <AdPriceAlertControl
        adId={501}
        title="BMW 320d"
        priceKind="fixed"
        currency="EUR"
        locale="mk"
      />,
    )

    const trigger = await screen.findByRole('button', { name: 'Извести ме за цена' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(backend.postCalls()).toHaveLength(0)

    await user.click(trigger)
    expect((screen.getByRole('radio', { name: 'Пад на цена' }) as HTMLInputElement).checked).toBe(
      true,
    )
    await user.click(screen.getByRole('radio', { name: 'Целна цена' }))
    const threshold = screen.getByLabelText('Целна цена (€)')
    await user.type(threshold, '15000')
    await user.click(screen.getByRole('button', { name: 'Вклучи известување' }))

    await screen.findByRole('button', { name: 'Исклучи известување за цената: BMW 320d' })
    const subscribeCall = backend.postCalls()[0]
    expect(subscribeCall?.url).toBe('/api/v1/account/notifications')
    expect(subscribeCall?.headers['x-r5-csrf']).toBe('1')
    expect(subscribeCall?.credentials).toBe('same-origin')
    expect(JSON.parse(subscribeCall?.body ?? '{}')).toEqual({
      action: 'subscribe',
      input: {
        kind: 'ad',
        target: '501',
        label: 'BMW 320d',
        mode: 'target',
        threshold: 15000,
        currency: 'EUR',
      },
      locale: 'mk',
    })

    await user.click(
      screen.getByRole('button', { name: 'Исклучи известување за цената: BMW 320d' }),
    )
    await screen.findByRole('button', { name: 'Извести ме за цена' })
    expect(JSON.parse(backend.postCalls()[1]?.body ?? '{}')).toEqual({
      action: 'remove',
      id: 'sub-1',
    })
    expect(backend.getState().subscriptions).toHaveLength(0)
  })

  test('ad control validates target price locally before calling the API', async () => {
    const backend = notificationBackend(makeState())
    const user = userEvent.setup()
    renderWithQuery(
      <AdPriceAlertControl
        adId={501}
        title="BMW 320d"
        priceKind="fixed"
        currency="EUR"
        locale="mk"
      />,
    )
    await user.click(await screen.findByRole('button', { name: 'Извести ме за цена' }))
    await user.click(screen.getByRole('radio', { name: 'Целна цена' }))
    await user.click(screen.getByRole('button', { name: 'Вклучи известување' }))
    expect(await screen.findByText('Внеси валидна целна цена.')).toBeTruthy()
    expect(backend.postCalls()).toHaveLength(0)
  })

  test('offers price-added mode by default for negotiable ads', async () => {
    const backend = notificationBackend(makeState())
    const user = userEvent.setup()
    renderWithQuery(
      <AdPriceAlertControl
        adId={601}
        title="Renovation labour"
        priceKind="negotiable"
        currency="EUR"
        locale="mk"
      />,
    )
    await user.click(await screen.findByRole('button', { name: 'Извести ме за цена' }))
    const added = screen.getByRole('radio', { name: 'Додадена цена' })
    expect((added as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText('Ќе те известиме кога огласот ќе добие фиксна цена.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Вклучи известување' }))
    await screen.findByRole('button', {
      name: 'Исклучи известување за цената: Renovation labour',
    })
    expect(JSON.parse(backend.postCalls()[0]?.body ?? '{}')).toEqual({
      action: 'subscribe',
      input: {
        kind: 'ad',
        target: '601',
        label: 'Renovation labour',
        mode: 'added',
        threshold: null,
        currency: 'EUR',
      },
      locale: 'mk',
    })
  })

  test('does not offer target price without a usable currency', async () => {
    const backend = notificationBackend(makeState())
    const user = userEvent.setup()
    renderWithQuery(
      <AdPriceAlertControl
        adId={602}
        title="Vintage chair"
        priceKind="negotiable"
        currency="UNKNOWN"
        locale="en"
      />,
    )
    await user.click(await screen.findByRole('button', { name: 'Alert me on price' }))
    expect(screen.queryByRole('radio', { name: 'Target price' })).toBeNull()
    expect((screen.getByRole('radio', { name: 'Price added' }) as HTMLInputElement).checked).toBe(
      true,
    )
    expect(screen.getByRole('radio', { name: 'Price drop' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Any change' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Turn on alert' }))
    await screen.findByRole('button', { name: 'Turn off price alert: Vintage chair' })
    expect(JSON.parse(backend.postCalls()[0]?.body ?? '{}')).toEqual({
      action: 'subscribe',
      input: {
        kind: 'ad',
        target: '602',
        label: 'Vintage chair',
        mode: 'added',
        threshold: null,
        currency: null,
      },
      locale: 'en',
    })
  })

  test('saved search control uses the canonical query and toggles subscription off', async () => {
    await ensureLocalStoreHydrated()
    saveSearch('BMW', { q: 'bmw', cat: 24, view: 'grid', page: 3 })
    const savedSearches = getLocalSnapshot().savedSearches
    const canonical = canonicalSavedSearchQuery({ q: 'bmw', cat: 24 })
    expect(canonical).not.toContain('page')
    expect(canonical).not.toContain('view')

    const backend = notificationBackend(makeState())
    const user = userEvent.setup()
    await renderWithRouter(
      <SavedSearchesTab locale="mk" savedSearches={savedSearches} taxonomy={taxonomy} />,
    )

    const toggle = await screen.findByRole('button', {
      name: 'Известувања за нови резултати: BMW',
    })
    await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false))
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(backend.postCalls()).toHaveLength(0)

    await user.click(toggle)
    await waitFor(() => expect(toggle.getAttribute('aria-pressed')).toBe('true'))
    expect(JSON.parse(backend.postCalls()[0]?.body ?? '{}')).toEqual({
      action: 'subscribe',
      input: { kind: 'search', target: canonical, label: 'BMW', mode: 'search' },
      locale: 'mk',
    })

    await user.click(toggle)
    await waitFor(() => expect(toggle.getAttribute('aria-pressed')).toBe('false'))
    expect(JSON.parse(backend.postCalls()[1]?.body ?? '{}')).toEqual({
      action: 'remove',
      id: 'sub-1',
    })
  })
})

describe('Alert control failure and accessibility states', () => {
  test('saved-search alert control shows a busy loading state before syncing', async () => {
    let resolveFetch: ((response: Response) => void) | undefined
    const pending = new Promise<Response>((resolve) => {
      resolveFetch = resolve
    })
    mockFetch((call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') return pending
      return jsonResponse({})
    })
    renderWithQuery(
      <SavedSearchAlertControl queryString="q=bmw" label="bmw" locale="mk" iconOnly />,
    )
    const loading = screen.getByRole('button', {
      name: 'Известувања за нови резултати: bmw',
    }) as HTMLButtonElement
    expect(loading.disabled).toBe(true)
    expect(loading.getAttribute('aria-busy')).toBe('true')
    expect(loading.getAttribute('aria-pressed')).toBeNull()
    expect(loading.className).toContain('h-11')

    await act(async () => {
      resolveFetch?.(jsonResponse(makeState({ subscriptions: [searchSubscription('q=bmw')] })))
    })
    await screen.findByRole('button', { name: 'Известувања за нови резултати: bmw' })
    await waitFor(() => {
      const active = screen.getByRole('button', {
        name: 'Известувања за нови резултати: bmw',
      })
      expect(active.getAttribute('aria-pressed')).toBe('true')
    })
  })

  test('saved-search alert control exposes a visible retryable load error without treating alerts as off', async () => {
    let failFirst = true
    const stateWithAlert = makeState({ subscriptions: [searchSubscription('q=bmw')] })
    const calls = mockFetch((call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        if (failFirst) {
          failFirst = false
          return jsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'boom', retryable: true } },
            500,
          )
        }
        return jsonResponse(stateWithAlert)
      }
      if (call.url === '/api/v1/account/notifications' && call.method === 'POST') {
        return jsonResponse({ ok: true })
      }
      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'not found', retryable: false } },
        404,
      )
    })
    const user = userEvent.setup()
    renderWithQuery(
      <SavedSearchAlertControl queryString="q=bmw" label="bmw" locale="mk" iconOnly />,
    )

    const failure = await screen.findByRole('alert')
    expect(failure.textContent).toContain('Известувањата не може да се вчитаат')
    expect(failure.className).not.toContain('sr-only')
    const toggle = screen.getByRole('button', {
      name: 'Известувања за нови резултати: bmw',
    }) as HTMLButtonElement
    expect(toggle.disabled).toBe(true)
    expect(toggle.getAttribute('aria-pressed')).toBeNull()
    expect(toggle.className).toContain('w-11')

    const retry = screen.getByRole('button', { name: /Пробај повторно/ })
    expect(retry.className).toContain('h-11')
    await user.click(retry)
    await waitFor(() => {
      const active = screen.getByRole('button', {
        name: 'Известувања за нови резултати: bmw',
      })
      expect(active.getAttribute('aria-pressed')).toBe('true')
    })
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0)
  })

  test('saved-search alert control shows mutation failures visibly for icon-only controls', async () => {
    notificationBackend(makeState(), (call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'POST') {
        return jsonResponse(
          { error: { code: 'ALERT_LIMIT_REACHED', message: 'limit', retryable: false } },
          400,
        )
      }
      return null
    })
    const user = userEvent.setup()
    renderWithQuery(
      <SavedSearchAlertControl queryString="q=bmw" label="bmw" locale="mk" iconOnly />,
    )
    const toggle = screen.getByRole('button', {
      name: 'Известувања за нови резултати: bmw',
    }) as HTMLButtonElement
    await waitFor(() => {
      expect(toggle.disabled).toBe(false)
    })
    await user.click(toggle)

    const failure = await screen.findByRole('alert')
    expect(failure.textContent).toContain('Го достигна дозволениот број')
    expect(failure.className).not.toContain('sr-only')
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
  })

  test('hides saved-search alert controls with an empty or non-filter query', async () => {
    const calls = mockFetch(() => {
      throw new Error('empty query controls must not call the API')
    })
    renderWithQuery(
      <div>
        <SavedSearchAlertControl queryString="" label="empty" locale="mk" />
        <SavedSearchAlertControl queryString="view=grid&page=2" label="view" locale="en" />
      </div>,
    )
    expect(screen.queryByRole('button', { name: /Известувања|Alert me/ })).toBeNull()
    expect(calls).toHaveLength(0)
  })

  test('price-alert bell blocks opening and submitting when notifications fail, with visible retry', async () => {
    let failFirst = true
    let getCount = 0
    const calls = mockFetch((call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        getCount += 1
        if (failFirst) {
          failFirst = false
          return jsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'boom', retryable: true } },
            500,
          )
        }
        return jsonResponse(
          makeState({
            subscriptions: [
              {
                id: 'sub-ad-1',
                kind: 'ad',
                target: '503',
                label: 'BMW 503',
                mode: 'drop',
                threshold: null,
                currency: 'EUR',
                emailEnabled: true,
              },
            ],
          }),
        )
      }
      if (call.url === '/api/v1/account/notifications' && call.method === 'POST') {
        return jsonResponse({ ok: true })
      }
      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'not found', retryable: false } },
        404,
      )
    })
    const user = userEvent.setup()
    renderWithQuery(
      <AdPriceAlertBell adId={503} title="BMW 503" priceKind="fixed" currency="EUR" locale="mk" />,
    )

    const failure = await screen.findByRole('alert')
    expect(failure.textContent).toContain('Известувањата не може да се вчитаат')
    expect(failure.className).not.toContain('sr-only')
    const unavailable = screen.getByRole('button', {
      name: 'Известувањата за цената не се достапни: BMW 503',
    }) as HTMLButtonElement
    expect(unavailable.disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Извести ме за цена: BMW 503' })).toBeNull()

    await user.click(unavailable)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0)

    const retry = screen.getByRole('button', { name: /Пробај повторно/ })
    expect(retry.className).toContain('h-11')
    await user.click(retry)
    const active = await screen.findByRole('button', {
      name: 'Известување за цената: BMW 503',
    })
    expect(active.className).toContain('size-11')
    expect(getCount).toBe(2)
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0)
  })

  test('price-alert controls and offers do not treat stale cached data with a load error as off', async () => {
    mockFetch((call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'POST') {
        return jsonResponse({ ok: true })
      }
      return jsonResponse(
        { error: { code: 'INTERNAL_ERROR', message: 'offline', retryable: true } },
        500,
      )
    })
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    })
    queryClient.setQueryData(['account', 'session'], SESSION)
    queryClient.setQueryData(accountKeys.notifications(7), makeState())
    const query = queryClient.getQueryCache().find({ queryKey: accountKeys.notifications(7) })
    if (query) {
      query.setState({
        ...query.state,
        status: 'error',
        error: new Error('offline'),
        fetchStatus: 'idle',
      })
    }
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={queryClient}>
        <div>
          <SavedSearchAlertControl queryString="q=bmw" label="bmw" locale="mk" iconOnly />
          <AdPriceAlertBell
            adId={503}
            title="BMW 503"
            priceKind="fixed"
            currency="EUR"
            locale="mk"
          />
          <AdSaveAlertOffer
            adId={503}
            title="BMW 503"
            priceKind="fixed"
            currency="EUR"
            locale="mk"
            onClose={() => {}}
            onNotice={() => {}}
          />
        </div>
      </QueryClientProvider>,
    )

    const failures = await screen.findAllByRole('alert')
    expect(failures.length).toBeGreaterThanOrEqual(3)
    for (const failure of failures) {
      expect(failure.textContent).toContain('Известувањата не може да се вчитаат')
      expect(failure.className).not.toContain('sr-only')
    }
    expect(screen.queryByRole('button', { name: 'Извести ме за цена: BMW 503' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Извести ме' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Вклучи известување' })).toBeNull()

    const searchToggle = screen.getByRole('button', {
      name: 'Известувања за нови резултати: bmw',
    }) as HTMLButtonElement
    expect(searchToggle.disabled).toBe(true)
    const bell = screen.getByRole('button', {
      name: 'Известувањата за цената не се достапни: BMW 503',
    }) as HTMLButtonElement
    await user.click(bell)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('associates target-price validation errors with the input and exposes 44px controls', async () => {
    notificationBackend(makeState())
    const user = userEvent.setup()
    renderWithQuery(
      <AdPriceAlertControl
        adId={501}
        title="BMW 320d"
        priceKind="fixed"
        currency="EUR"
        locale="mk"
      />,
    )
    await user.click(await screen.findByRole('button', { name: 'Извести ме за цена' }))
    const targetChip = screen.getByRole('radio', { name: 'Целна цена' }).closest('label')
    expect(targetChip?.className).toContain('h-11')
    await user.click(screen.getByRole('radio', { name: 'Целна цена' }))
    const submit = screen.getByRole('button', { name: 'Вклучи известување' })
    expect(submit.className).toContain('h-11')
    await user.click(submit)

    const input = screen.getByLabelText('Целна цена (€)')
    await waitFor(() => {
      expect(input.getAttribute('aria-invalid')).toBe('true')
    })
    const describedBy = input.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    const errorBanner = document.getElementById(describedBy ?? '')
    expect(errorBanner?.textContent).toContain('Внеси валидна целна цена.')
    await waitFor(() => {
      expect(document.activeElement).toBe(input)
    })
  })

  test('shows a visible retryable error in the full price alert control when notifications fail', async () => {
    let failFirst = true
    notificationBackend(makeState(), (call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET' && failFirst) {
        failFirst = false
        return jsonResponse(
          { error: { code: 'INTERNAL_ERROR', message: 'boom', retryable: true } },
          500,
        )
      }
      return null
    })
    const user = userEvent.setup()
    renderWithQuery(
      <AdPriceAlertControl
        adId={501}
        title="BMW 320d"
        priceKind="fixed"
        currency="EUR"
        locale="mk"
      />,
    )
    const failure = await screen.findByRole('alert')
    expect(failure.textContent).toContain('Известувањата не може да се вчитаат')
    expect(screen.queryByRole('button', { name: 'Извести ме за цена' })).toBeNull()
    const retry = screen.getByRole('button', { name: /Пробај повторно/ })
    expect(retry.className).toContain('h-11')
    await user.click(retry)
    expect(await screen.findByRole('button', { name: 'Извести ме за цена' })).toBeTruthy()
  })
})

describe('AccountNotificationsPanel', () => {
  const subscriptions: AlertSubscription[] = [
    {
      id: 'sub-ad',
      kind: 'ad',
      target: '77',
      label: 'VW Golf',
      mode: 'drop',
      threshold: null,
      currency: 'EUR',
      emailEnabled: true,
    },
    {
      id: 'sub-search',
      kind: 'search',
      target: 'q=bmw',
      label: 'BMW',
      mode: 'search',
      emailEnabled: false,
    },
  ]

  const events: AlertState['events'] = [
    {
      id: 'ev-1',
      adId: 77,
      type: 'drop',
      payload: {
        title: 'VW Golf 2.0',
        imageUrl: null,
        amount: 9000,
        previous: 10000,
        currency: 'EUR',
      },
      createdAt: Date.UTC(2026, 11, 16, 8, 0),
      read: false,
      subscriptionId: 'sub-ad',
    },
    {
      id: 'ev-2',
      adId: 78,
      type: 'new',
      payload: {
        title: 'BMW 320d',
        imageUrl: null,
        amount: 12000,
        previous: null,
        currency: 'EUR',
      },
      createdAt: Date.UTC(2026, 11, 15, 8, 0),
      read: true,
      subscriptionId: 'sub-search',
    },
  ]

  test('shows preferences, events, subscriptions and saves read/remove actions', async () => {
    const backend = notificationBackend(
      makeState({
        preferences: { emailEnabled: true, inAppEnabled: true, immediate: false },
        subscriptions,
        events,
      }),
    )
    const user = userEvent.setup()
    await renderWithRouter(<AccountNotificationsPanel locale="mk" />)

    await screen.findByRole('heading', { name: 'Известувања' })
    const emailSwitch = screen.getByRole('switch', { name: 'Известувања по е-пошта' })
    const inAppSwitch = screen.getByRole('switch', { name: 'Во апликацијата' })
    const immediateSwitch = screen.getByRole('switch', { name: 'Веднаш известување' })
    expect(emailSwitch.getAttribute('aria-checked')).toBe('true')
    expect(inAppSwitch.getAttribute('aria-checked')).toBe('true')
    expect(immediateSwitch.getAttribute('aria-checked')).toBe('false')

    await user.click(immediateSwitch)
    await waitFor(() => expect(immediateSwitch.getAttribute('aria-checked')).toBe('true'))
    expect(JSON.parse(backend.postCalls()[0]?.body ?? '{}')).toEqual({
      action: 'preferences',
      preferences: { emailEnabled: true, inAppEnabled: true, immediate: true },
      locale: 'mk',
    })

    expect(screen.getByText('Цената падна')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'VW Golf 2.0' }).getAttribute('href')).toBe('/mk/ad/77')
    expect(screen.getByRole('button', { name: 'Означи како прочитано' })).toBeTruthy()
    expect(screen.getByText('1 непрочитани')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Означи сите како прочитани' }))
    await waitFor(() => expect(screen.queryByText('1 непрочитани')).toBeNull())
    expect(JSON.parse(backend.postCalls()[1]?.body ?? '{}')).toEqual({ action: 'read' })
    expect(screen.queryByRole('button', { name: 'Означи како прочитано' })).toBeNull()

    expect(screen.getByRole('link', { name: 'VW Golf' }).getAttribute('href')).toBe('/mk/ad/77')
    expect(screen.getByRole('link', { name: 'BMW' }).getAttribute('href')).toContain('/mk/search')
    const offAd = screen.getByRole('button', { name: 'Исклучи известување: VW Golf' })
    await user.click(offAd)
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Исклучи известување: VW Golf' })).toBeNull(),
    )
    expect(JSON.parse(backend.postCalls()[2]?.body ?? '{}')).toEqual({
      action: 'remove',
      id: 'sub-ad',
    })
  })

  test('shows individual email opt-outs and re-enables them through subscribe', async () => {
    const backend = notificationBackend(
      makeState({
        preferences: { emailEnabled: true, inAppEnabled: true, immediate: false },
        emailAvailable: true,
        subscriptions: [
          { ...subscriptions[0]!, emailEnabled: false },
          { ...subscriptions[1]!, emailEnabled: true },
        ],
      }),
    )
    const user = userEvent.setup()
    await renderWithRouter(<AccountNotificationsPanel locale="en" />)

    expect(await screen.findByText('Email off')).toBeTruthy()
    expect(screen.getByText('Email on')).toBeTruthy()
    const reenable = screen.getByRole('button', {
      name: 'Turn email back on for alert: VW Golf',
    })
    await user.click(reenable)
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Turn email back on for alert: VW Golf' }),
      ).toBeNull(),
    )
    expect(JSON.parse(backend.postCalls()[0]?.body ?? '{}')).toEqual({
      action: 'subscribe',
      input: {
        kind: 'ad',
        target: '77',
        label: 'VW Golf',
        mode: 'drop',
        threshold: null,
        currency: 'EUR',
      },
      locale: 'en',
    })
    expect(screen.queryByText('Email off')).toBeNull()
    expect(screen.getAllByText('Email on')).toHaveLength(2)
  })

  test('disables the email channel when unavailable and marks a single event read', async () => {
    const backend = notificationBackend(
      makeState({
        emailAvailable: false,
        preferences: { emailEnabled: false, inAppEnabled: true, immediate: false },
        events: [events[0]!],
      }),
    )
    const user = userEvent.setup()
    await renderWithRouter(<AccountNotificationsPanel locale="en" />)

    const emailSwitch = await screen.findByRole('switch', { name: 'Email alerts' })
    expect((emailSwitch as HTMLButtonElement).disabled).toBe(true)
    expect(emailSwitch.getAttribute('aria-checked')).toBe('false')
    expect(
      screen.getByText('Email is not available for this account. Alerts stay in the app.'),
    ).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Mark as read' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Mark as read' })).toBeNull())
    expect(JSON.parse(backend.postCalls()[0]?.body ?? '{}')).toEqual({
      action: 'read',
      id: 'ev-1',
    })
    expect(backend.getState().events[0]?.read).toBe(true)
  })
})

describe('Notifications discovery', () => {
  test('AccountPage exposes the notifications tab with an unread badge', async () => {
    notificationBackend(makeState({ events: [eventsFixture()] }), (call) => {
      if (call.url === '/api/v1/account/messages' && call.method === 'GET') {
        return jsonResponse({
          received: [],
          posted: [],
          counts: { received: 0, posted: 0, total: 0 },
        })
      }
      return null
    })
    await renderWithRouter(
      <AccountPage locale="mk" taxonomy={taxonomy} tab="notifications" onTabChange={() => {}} />,
    )

    const tab = await screen.findByRole('button', { name: /Известувања/ })
    expect(tab.getAttribute('aria-current')).toBe('page')
    expect(within(tab).getByText('1')).toBeTruthy()
    expect(await screen.findByText(/Последни известувања \(1\)/)).toBeTruthy()
  })

  test('SiteHeader links signed-in users to notifications with an unread count', async () => {
    notificationBackend(
      makeState({
        events: [eventsFixture(), { ...eventsFixture(), id: 'ev-other', read: false, adId: 99 }],
      }),
    )
    await renderWithRouter(<SiteHeader locale="mk" />)

    const link = await screen.findByRole('link', {
      name: 'Известувања, 2 непрочитани',
    })
    const href = link.getAttribute('href') ?? ''
    expect(href.startsWith('/mk/account')).toBe(true)
    expect(decodeURIComponent(href)).toContain('notifications')
  })

  test('SiteHeader hides the notifications link when signed out', async () => {
    const calls = mockFetch(() => jsonResponse({}))
    await renderWithRouter(<SiteHeader locale="mk" />, { authenticated: false })
    expect(screen.queryByRole('link', { name: /Известувања/ })).toBeNull()
    expect(calls.filter((call) => call.url.includes('notifications'))).toHaveLength(0)
  })
})

function NotificationsProbe() {
  const query = useNotificationsQuery(true)
  if (query.isPending) return <p>loading</p>
  if (query.isError) return <p>error</p>
  return <p>{query.data?.events[0]?.payload.title ?? 'empty'}</p>
}

function sessionFor(id: number | null): AccountSessionState {
  return {
    authenticated: true,
    user: {
      id,
      name: `User ${id ?? 'none'}`,
      email: 'test@example.com',
    } as unknown as AccountSessionState['user'],
  }
}

function eventFor(title: string): AlertState['events'][number] {
  return {
    id: `ev-${title}`,
    adId: 1,
    type: 'new',
    payload: { title, imageUrl: null, amount: null, previous: null, currency: 'EUR' },
    createdAt: Date.UTC(2026, 11, 16, 8, 0),
    read: false,
    subscriptionId: 'sub-1',
  }
}

describe('Notifications cache isolation', () => {
  test('scopes notifications by signed-in account id and refetches on account switch', async () => {
    const responses = [
      makeState({ events: [eventFor('Account Seven')] }),
      makeState({ events: [eventFor('Account Eight')] }),
    ]
    let getCount = 0
    mockFetch((call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        const response = responses[Math.min(getCount, responses.length - 1)]!
        getCount += 1
        return jsonResponse(response)
      }
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    })
    queryClient.setQueryData(['account', 'session'], sessionFor(7))
    render(
      <QueryClientProvider client={queryClient}>
        <NotificationsProbe />
      </QueryClientProvider>,
    )
    await screen.findByText('Account Seven')
    expect(getCount).toBe(1)

    act(() => {
      queryClient.setQueryData(['account', 'session'], sessionFor(8))
    })
    await screen.findByText('Account Eight')
    expect(getCount).toBe(2)
    expect(queryClient.getQueryData(accountKeys.notifications(7))).toBeTruthy()
    expect(queryClient.getQueryData(accountKeys.notifications(8))).toBeTruthy()

    act(() => {
      queryClient.setQueryData(['account', 'session'], sessionFor(7))
    })
    await screen.findByText('Account Seven')
    expect(getCount).toBe(2)
  })

  test('handles a null user id safely in the notifications cache key', async () => {
    let getCount = 0
    mockFetch((call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        getCount += 1
        return jsonResponse(makeState({ events: [eventFor('Anonymous account')] }))
      }
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    })
    queryClient.setQueryData(['account', 'session'], sessionFor(null))
    render(
      <QueryClientProvider client={queryClient}>
        <NotificationsProbe />
      </QueryClientProvider>,
    )
    await screen.findByText('Anonymous account')
    expect(getCount).toBe(1)
    expect(queryClient.getQueryData(accountKeys.notifications(null))).toBeTruthy()
  })
})

function eventsFixture() {
  return {
    id: 'ev-header',
    adId: 88,
    type: 'drop' as const,
    payload: {
      title: 'Audi A4',
      imageUrl: null,
      amount: 5000,
      previous: 6000,
      currency: 'EUR',
    },
    createdAt: Date.UTC(2026, 11, 16, 8, 0),
    read: false,
    subscriptionId: 'sub-header',
  }
}
