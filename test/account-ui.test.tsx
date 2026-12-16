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

import { SaveButton } from '#/components/AdActions'
import { AuthPanel } from '#/features/account/AuthPanel'
import type { AdSummary, Locale, Taxonomy } from '#/lib/domain'
import {
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  resetLocalStoreForTests,
} from '#/lib/local-store'

const taxonomy: Taxonomy = {
  categories: [{ id: 1, parentId: null, title: 'Возила', rank: 1, level: 1, hasChildren: false }],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: true },
    { id: 267, parentId: 1, name: 'Центар', latitude: null, longitude: null, hasChildren: false },
  ],
}

function makeAd(id: number): AdSummary {
  return {
    id,
    title: `BMW ${id}`,
    price: { kind: 'fixed', amount: 1000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: null,
    dateLabel: null,
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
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

afterEach(() => {
  globalThis.fetch = originalFetch
})

beforeEach(async () => {
  await resetLocalStoreForTests()
  window.localStorage.clear()
})

async function renderAuth(locale: Locale = 'mk', returnTo?: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const accountRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/account',
    component: () => <AuthPanel locale={locale} taxonomy={taxonomy} returnTo={returnTo} />,
  })
  const savedRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/saved',
    component: () => <p>saved</p>,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => <p>search</p>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([accountRoute, savedRoute, searchRoute]),
    ]),
    history: createMemoryHistory({ initialEntries: [`/${locale}/account`] }),
  })
  await router.load()
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], { authenticated: false, user: null })
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

function renderSaveButton(authenticated: boolean) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(
    ['account', 'session'],
    authenticated
      ? {
          authenticated: true,
          user: {
            id: 7,
            name: 'Test User',
            email: 'test@example.com',
            displayName: '',
            phone: '',
            isCompany: false,
            isVerified: false,
            isPremium: false,
            isEmailVerified: true,
            verifiedMessage: '',
            description: '',
            address: '',
            zipCode: '',
            website: null,
            facebook: null,
            instagram: null,
            tikTok: null,
            youtube: null,
            slogan: '',
            profilePicture: null,
            coverPicture: null,
            cityId: null,
            municipalityId: null,
            latitude: null,
            longitude: null,
            onViber: false,
            onWhatsapp: false,
            canAddItem: true,
            createdAt: null,
            lastLoginDate: null,
            premiumUntil: null,
          },
        }
      : { authenticated: false, user: null },
  )
  return render(
    <QueryClientProvider client={queryClient}>
      <SaveButton ad={makeAd(501)} locale="mk" variant="row" />
    </QueryClientProvider>,
  )
}

describe('AuthPanel', () => {
  test('validates login client-side and surfaces upstream credential errors', async () => {
    await resetLocalStoreForTests()
    const calls = mockFetch(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            error: { code: 'INVALID_CREDENTIALS', message: 'Wrong', retryable: false },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )
    const user = userEvent.setup()
    await renderAuth()

    await user.click(screen.getByRole('button', { name: 'Најави се' }))
    expect(screen.getByText('Внеси валидна е-пошта.')).toBeTruthy()
    expect(screen.getByText('Внеси ја лозинката.')).toBeTruthy()
    expect(calls).toHaveLength(0)

    await user.type(screen.getByLabelText(/Е-пошта/), 'test@example.com')
    await user.type(screen.getByLabelText(/Лозинка/), 'password123')
    await user.click(screen.getByRole('button', { name: /^Најави се/ }))
    await screen.findByText('Погрешна е-пошта или лозинка.')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe('/api/v1/account/login')
    expect(calls[0]?.method).toBe('POST')
    expect(calls[0]?.credentials).toBe('same-origin')
    expect(calls[0]?.headers['x-r5-csrf']).toBe('1')
    expect(calls[0]?.body).toBe(
      JSON.stringify({ email: 'test@example.com', password: 'password123' }),
    )
  })

  test('redirects to the validated return path after sign in', async () => {
    const calls = mockFetch(() =>
      Promise.resolve(
        new Response(JSON.stringify({ authenticated: true, user: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )
    const user = userEvent.setup()
    await renderAuth('mk', '/mk/search?q=bmw')
    await user.type(screen.getByLabelText(/Е-пошта/), 'test@example.com')
    await user.type(screen.getByLabelText(/Лозинка/), 'password123')
    await user.click(screen.getByRole('button', { name: /^Најави се/ }))
    expect(await screen.findByText('search')).toBeTruthy()
    expect(calls[0]?.url).toBe('/api/v1/account/login')
  })

  test('switches to register and password recovery modes', async () => {
    const calls = mockFetch(() =>
      Promise.resolve(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )
    const user = userEvent.setup()
    await renderAuth('mk')

    await user.click(screen.getByRole('tab', { name: 'Регистрирај се' }))
    const citySelect = screen.getByLabelText(/Град/)
    expect(citySelect.tagName).toBe('SELECT')
    expect(screen.getByRole('option', { name: 'Скопје' })).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: 'Најави се' }))
    await user.click(screen.getByRole('button', { name: 'Заборавена лозинка?' }))
    expect(screen.getByRole('heading', { name: 'Нова лозинка по е-пошта' })).toBeTruthy()
    await user.type(screen.getByLabelText(/Е-пошта/), 'test@example.com')
    await user.click(screen.getByRole('button', { name: /Испрати нова лозинка/ }))
    await screen.findByText(/Reklama5 испрати нова лозинка/)
    expect(calls[0]?.url).toBe('/api/v1/account/forgot-password')
    expect(calls[0]?.body).toBe(JSON.stringify({ email: 'test@example.com' }))
  })
})

describe('SaveButton account sync', () => {
  test('keeps local-only saves when signed out without calling the API', async () => {
    const calls = mockFetch(() => {
      throw new Error('should not call the API while signed out')
    })
    await ensureLocalStoreHydrated()
    const user = userEvent.setup()
    renderSaveButton(false)
    await waitFor(() => {
      expect(
        (screen.getByRole('button', { name: /Зачувај оглас/ }) as HTMLButtonElement).disabled,
      ).toBe(false)
    })
    await user.click(screen.getByRole('button', { name: /Зачувај оглас/ }))
    expect(getLocalSnapshot().savedAds['501']).toBeTruthy()
    expect(calls).toHaveLength(0)
  })

  test('optimistically syncs favorites and rolls back on API failure', async () => {
    const calls = mockFetch(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ error: { code: 'FAVORITE_FAILED', message: 'nope', retryable: true } }),
          { status: 502, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )
    await ensureLocalStoreHydrated()
    const user = userEvent.setup()
    renderSaveButton(true)
    const button = screen.getByRole('button', { name: /Зачувај оглас: BMW 501/ })
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))

    await user.click(button)
    await screen.findByText(/Не може да се синхронизира со сметката/)
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(getLocalSnapshot().savedAds['501']).toBeUndefined()
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe('/api/v1/account/favorites')
    expect(calls[0]?.method).toBe('POST')
    expect(calls[0]?.headers['x-r5-csrf']).toBe('1')
    expect(calls[0]?.body).toBe(JSON.stringify({ adId: 501 }))
    await flushLocalStoreWrites()
  })

  test('keeps the optimistic save when the account API accepts it', async () => {
    const emptyAlerts = {
      preferences: { emailEnabled: true, inAppEnabled: true, immediate: false },
      subscriptions: [],
      events: [],
      emailAvailable: true,
    }
    const calls = mockFetch((call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        return Promise.resolve(
          new Response(JSON.stringify(emptyAlerts), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, adId: 501 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    })
    await ensureLocalStoreHydrated()
    const user = userEvent.setup()
    renderSaveButton(true)
    const button = screen.getByRole('button', { name: /Зачувај оглас: BMW 501/ })
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))
    await user.click(button)
    await waitFor(() =>
      expect(
        calls.some((call) => call.url === '/api/v1/account/favorites' && call.method === 'POST'),
      ).toBe(true),
    )
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(getLocalSnapshot().savedAds['501']?.ad.title).toBe('BMW 501')
    await flushLocalStoreWrites()
  })
})
