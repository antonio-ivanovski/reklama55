import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Link,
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

import { AccountNotificationsPanel } from '#/features/account/AccountNotificationsPanel'
import { AccountPage, type AccountTab } from '#/features/account/AccountPage'
import { confirmDiscardProfileChanges } from '#/features/account/dashboard-guards'
import { MessagesPanel } from '#/features/account/MessagesPanel'
import { MyAdsPanel } from '#/features/account/MyAdsPanel'
import type {
  AccountAdsData,
  AccountConversation,
  AccountMessagesData,
  AccountSessionState,
  AccountUser,
} from '#/lib/account'
import { createEmptyAdFormValues } from '#/lib/ad-form'
import type { Locale, Taxonomy } from '#/lib/domain'
import { ensureLocalStoreHydrated, resetLocalStoreForTests, setDraft } from '#/lib/local-store'
import type { AlertPreferences, AlertState } from '#/lib/notifications'

const taxonomy: Taxonomy = {
  categories: [
    { id: 24, parentId: null, title: 'Автомобили', rank: 1, level: 1, hasChildren: false },
  ],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: false },
  ],
}

function makeUser(overrides: Partial<AccountUser> = {}): AccountUser {
  return {
    id: 7,
    name: 'Ана Стојанова',
    email: 'ana@example.com',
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
    ...overrides,
  }
}

function sessionFor(user: AccountUser = makeUser()): AccountSessionState {
  return { authenticated: true, user }
}

const adsData: AccountAdsData = {
  items: [
    {
      id: 501,
      title: 'BMW 320d',
      price: 1000,
      priceWithoutDiscount: 1200,
      currency: 'EUR',
      mainImageUrl: null,
      imageCount: 3,
      isApproved: true,
      createdAtLabel: 'денес',
      messagesNumber: 2,
      showPriceDropIcon: true,
      showMessageIcon: true,
      showStatisticIcon: false,
    },
    {
      id: 502,
      title: 'VW Golf',
      price: null,
      priceWithoutDiscount: null,
      currency: 'EUR',
      mainImageUrl: null,
      imageCount: 0,
      isApproved: false,
      createdAtLabel: 'вчера',
      messagesNumber: 0,
      showPriceDropIcon: false,
      showMessageIcon: false,
      showStatisticIcon: false,
    },
  ],
  page: 1,
  totalPages: 1,
  totalAds: 2,
  stats: {
    total: '1.500,00 мкд',
    spendToday: '0,00 мкд',
    spendThisMonth: '250,00 мкд',
    bonus: '0,00 мкд',
    activeAds: 1,
    addedAds: 10,
    addedAdsThisYear: 4,
    renewedToday: 0,
    renewedThisWeek: 0,
    renewedThisMonth: 0,
    renewedLeft: 0,
  },
}

function conversation(
  overrides: Partial<AccountConversation> & { conversationId: string; adTitle: string },
): AccountConversation {
  const { conversationId, adTitle, ...rest } = overrides
  return {
    conversationId,
    adId: 501,
    adTitle,
    adPriceLabel: '9.000 €',
    adImageUrl: null,
    adCity: 'Скопје',
    adPublishedDate: null,
    adUserName: 'Марко',
    dateLabel: 'денес',
    previewText: `Порака за ${adTitle}`,
    haveUnread: false,
    unreadCount: 0,
    messages: [
      {
        id: 1,
        conversationId,
        text: `Здраво за ${adTitle}`,
        contactName: 'Марко',
        contactPhone: '',
        dateLabel: 'денес',
        isOwner: false,
        isUnread: false,
        isSuggestPrice: false,
        suggestPriceText: '',
        containsAttachments: false,
        attachmentLinks: [],
      },
    ],
    ...rest,
  }
}

const messagesData: AccountMessagesData = {
  received: [
    conversation({ conversationId: 'c-1', adTitle: 'BMW 320d' }),
    conversation({ conversationId: 'c-2', adId: 502, adTitle: 'VW Golf' }),
  ],
  posted: [conversation({ conversationId: 'p-1', adId: 503, adTitle: 'Audi A4' })],
  counts: { received: 0, posted: 0, total: 0 },
}

function emptyAlerts(overrides: Partial<AlertState> = {}): AlertState {
  return {
    preferences: { emailEnabled: true, inAppEnabled: true, immediate: false },
    subscriptions: [],
    events: [],
    emailAvailable: true,
    ...overrides,
  }
}

interface CapturedCall {
  url: string
  method: string
  body: string | null
}

const originalFetch = globalThis.fetch

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function readJsonBody(body: string | null): Record<string, unknown> {
  const parsed: unknown = JSON.parse(body ?? '{}')
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
  const record: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(parsed)) record[key] = value
  return record
}

function isAlertPreferences(value: unknown): value is AlertPreferences {
  if (typeof value !== 'object' || value === null) return false
  if (!('emailEnabled' in value) || typeof value.emailEnabled !== 'boolean') return false
  if (!('inAppEnabled' in value) || typeof value.inAppEnabled !== 'boolean') return false
  if (!('immediate' in value) || typeof value.immediate !== 'boolean') return false
  return true
}

function mockFetch(handler: (call: CapturedCall) => Response | Promise<Response>) {
  const calls: CapturedCall[] = []
  const mocked = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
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
  )
  globalThis.fetch = mocked
  return calls
}

async function renderWithRouter(
  element: ReactNode,
  options: { locale?: Locale; user?: AccountUser } = {},
) {
  const locale = options.locale ?? 'mk'
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const placeholder = (path: string, label: string) =>
    createRoute({
      getParentRoute: () => localeRoute,
      path,
      component: () => <p>{label}</p>,
    })
  const root = rootRoute.addChildren([
    localeRoute.addChildren([
      createRoute({
        getParentRoute: () => localeRoute,
        path: '/account',
        component: () => <>{element}</>,
      }),
      placeholder('/saved', 'saved-page'),
      placeholder('/search', 'search-page'),
      placeholder('/compare', 'compare-page'),
      placeholder('/agent', 'agent-page'),
      placeholder('/post', 'post-page'),
      placeholder('/ad/$adId', 'ad-page'),
      placeholder('/post/$adId', 'post-edit-page'),
    ]),
  ])
  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: [`/${locale}/account`] }),
  })
  await router.load()
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], sessionFor(options.user))
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { ...view, queryClient }
}

async function renderLiveAccountRouter(
  options: { user?: AccountUser; initialTab?: AccountTab } = {},
) {
  const locale: Locale = 'mk'
  const initialTab = options.initialTab ?? 'profile'
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <nav aria-label="Глобална навигација">
          <Link to="/$locale/search" params={{ locale }}>
            Глобални огласи
          </Link>
        </nav>
        <Outlet />
      </>
    ),
  })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const placeholder = (path: string, label: string) =>
    createRoute({
      getParentRoute: () => localeRoute,
      path,
      component: () => <p>{label}</p>,
    })
  const accountRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/account',
    validateSearch: (search: Record<string, unknown>) => ({
      tab: typeof search.tab === 'string' ? search.tab : initialTab,
    }),
    component: AccountRouteView,
  })
  function AccountRouteView() {
    const search = accountRoute.useSearch()
    const navigate = accountRoute.useNavigate()
    const rawTab = search.tab
    const tab: AccountTab =
      rawTab === 'ads' ||
      rawTab === 'messages' ||
      rawTab === 'notifications' ||
      rawTab === 'profile'
        ? rawTab
        : 'profile'
    return (
      <AccountPage
        locale={locale}
        taxonomy={taxonomy}
        tab={tab}
        onTabChange={(next) => {
          void navigate({
            search: (previous) => ({ ...previous, tab: next }),
            replace: true,
            resetScroll: false,
          })
        }}
      />
    )
  }
  const root = rootRoute.addChildren([
    localeRoute.addChildren([
      accountRoute,
      placeholder('/saved', 'saved-page'),
      placeholder('/search', 'search-page'),
      placeholder('/compare', 'compare-page'),
      placeholder('/agent', 'agent-page'),
      placeholder('/post', 'post-page'),
      placeholder('/ad/$adId', 'ad-page'),
      placeholder('/post/$adId', 'post-edit-page'),
    ]),
  ])
  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: [`/${locale}/account?tab=${initialTab}`] }),
  })
  await router.load()
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], sessionFor(options.user))
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { ...view, queryClient, router }
}

beforeEach(async () => {
  await resetLocalStoreForTests()
  window.localStorage.clear()
  await ensureLocalStoreHydrated()
})

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('account dashboard polish', () => {
  test('AccountPage renders one posting CTA, compact stats and listing-first rows with site price tags', async () => {
    mockFetch((call) => {
      if (call.url === '/api/v1/account/ads?page=1') return jsonResponse(adsData)
      if (call.url === '/api/v1/account/messages') return jsonResponse(messagesData)
      if (call.url === '/api/v1/account/notifications') return jsonResponse(emptyAlerts())
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    await renderWithRouter(
      <AccountPage locale="mk" taxonomy={taxonomy} tab="ads" onTabChange={() => {}} />,
    )

    expect(await screen.findByText('BMW 320d')).toBeTruthy()
    expect(screen.getByText('Салдо')).toBeTruthy()
    expect(screen.getByText('1.500,00 мкд')).toBeTruthy()
    expect(screen.getByText('Одобрен')).toBeTruthy()
    expect(screen.getByText('На преглед')).toBeTruthy()
    expect(screen.getByText('По договор')).toBeTruthy()
    expect(screen.getAllByText(/1\.000/).length).toBeGreaterThan(0)

    const postLinks = screen.getAllByRole('link', { name: 'Објави оглас' })
    expect(postLinks).toHaveLength(1)
    expect(postLinks[0]?.getAttribute('href')).toBe('/mk/post')
    expect(screen.queryByRole('link', { name: 'Нов оглас' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Објави нов оглас' })).toBeNull()

    const savedTab = screen.getByRole('link', { name: /Зачувани/ })
    expect(savedTab.getAttribute('href')).toBe('/mk/saved')
    expect(savedTab.className).toContain('rounded-full')
    expect(savedTab.className).toContain('border-line')
  })

  test('MyAdsPanel resumes the local post-ad draft for the active locale', async () => {
    setDraft('post-ad:mk', {
      categoryId: 24,
      values: { ...createEmptyAdFormValues(24), adTitle: 'Мој нацрт за BMW', adPrice: '100' },
      images: [],
      headfile: null,
    })
    mockFetch((call) => {
      if (call.url === '/api/v1/account/ads?page=1') {
        return jsonResponse({ ...adsData, items: [], totalAds: 0, stats: null })
      }
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const user = userEvent.setup()
    await renderWithRouter(<MyAdsPanel locale="mk" />)

    expect(await screen.findByText('Недовршен оглас')).toBeTruthy()
    expect(screen.getByText('Мој нацрт за BMW')).toBeTruthy()
    expect(screen.queryByText('BMW 320d')).toBeNull()
    const resume = screen.getByRole('link', { name: 'Продолжи со уредување' })
    expect(resume.getAttribute('href')).toBe('/mk/post')
    await user.click(resume)
    expect(await screen.findByText('post-page')).toBeTruthy()
  })

  test('blocks dirty profile SPA navigation once and allows it after confirmation', async () => {
    const user = userEvent.setup()
    mockFetch((call) => {
      if (call.url === '/api/v1/account/messages') return jsonResponse(messagesData)
      if (call.url === '/api/v1/account/notifications') return jsonResponse(emptyAlerts())
      if (call.url === '/api/v1/account/ads?page=1') return jsonResponse(adsData)
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const originalConfirm = window.confirm
    let allowLeave = false
    const confirmMessages: string[] = []
    window.confirm = (message?: string) => {
      confirmMessages.push(message ?? '')
      return allowLeave
    }
    try {
      await renderLiveAccountRouter({ user: makeUser() })
      const nameInput = await screen.findByLabelText(/Име и презиме/)
      await user.type(nameInput, ' Нова')
      await screen.findByText('Незачувани промени')

      await user.click(screen.getByRole('button', { name: 'Пораки' }))
      expect(confirmMessages).toHaveLength(1)
      expect(screen.queryByRole('tab', { name: /За мои огласи/ })).toBeNull()
      expect(screen.getByLabelText(/Име и презиме/)).toBeTruthy()

      await user.click(screen.getByRole('link', { name: /Зачувани/ }))
      expect(confirmMessages).toHaveLength(2)
      expect(screen.queryByText('saved-page')).toBeNull()

      await user.click(screen.getByRole('link', { name: 'Објави оглас' }))
      expect(confirmMessages).toHaveLength(3)
      expect(screen.queryByText('post-page')).toBeNull()

      await user.click(screen.getByRole('link', { name: 'Глобални огласи' }))
      expect(confirmMessages).toHaveLength(4)
      expect(screen.queryByText('search-page')).toBeNull()

      await user.click(screen.getByRole('button', { name: /Одјави се/ }))
      expect(confirmMessages).toHaveLength(5)
      expect(screen.getByRole('button', { name: /Одјави се/ })).toBeTruthy()

      allowLeave = true
      await user.click(screen.getByRole('button', { name: 'Пораки' }))
      expect(confirmMessages).toHaveLength(6)
      expect(await screen.findByRole('tab', { name: /За мои огласи/ })).toBeTruthy()
      expect(screen.queryByLabelText(/Име и презиме/)).toBeNull()

      await user.click(screen.getByRole('button', { name: 'Профил' }))
      const secondNameInput = await screen.findByLabelText(/Име и презиме/)
      await user.type(secondNameInput, ' Втора')
      await screen.findByText('Незачувани промени')
      await user.click(screen.getByRole('link', { name: 'Глобални огласи' }))
      expect(confirmMessages).toHaveLength(7)
      expect(await screen.findByText('search-page')).toBeTruthy()
    } finally {
      window.confirm = originalConfirm
    }
  })

  test('remounts account panels when the signed-in account changes', async () => {
    mockFetch((call) => {
      if (call.url === '/api/v1/account/messages') return jsonResponse(messagesData)
      if (call.url === '/api/v1/account/notifications') return jsonResponse(emptyAlerts())
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const user = userEvent.setup()
    const { queryClient } = await renderWithRouter(
      <AccountPage locale="mk" taxonomy={taxonomy} tab="messages" onTabChange={() => {}} />,
      { user: makeUser({ id: 7, name: 'Ана Стојанова', email: 'ana@example.com' }) },
    )
    await user.click(await screen.findByRole('button', { name: /BMW 320d/ }))
    await user.type(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака'), 'Личен нацрт')
    expect(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака').value).toBe('Личен нацрт')

    act(() => {
      queryClient.setQueryData(
        ['account', 'session'],
        sessionFor(makeUser({ id: 8, name: 'Борис Петров', email: 'boris@example.com' })),
      )
    })
    await screen.findByRole('heading', { name: 'Борис Петров' })
    await waitFor(() => expect(screen.queryByLabelText('Твоја порака')).toBeNull())

    await user.click(screen.getByRole('button', { name: /BMW 320d/ }))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака').value).toBe('')
  })

  test('profile indexing switch saves through the account BFF and shows refreshed state', async () => {
    let enabled = false
    const state = () => ({
      indexing: {
        available: true,
        enabled,
        sellerId: 1174968,
        adsCount: 429,
        lastSyncedAt: enabled ? Date.UTC(2026, 11, 29, 10) : null,
      },
    })
    mockFetch((call) => {
      if (call.url === '/api/v1/account/profile/indexing' && call.method === 'GET') {
        return jsonResponse(state())
      }
      if (call.url === '/api/v1/account/profile/indexing' && call.method === 'POST') {
        const body = readJsonBody(call.body)
        enabled = body.enabled === true
        return jsonResponse(state())
      }
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const user = userEvent.setup()
    await renderLiveAccountRouter({ initialTab: 'profile' })

    const toggle = await screen.findByRole('switch', { name: /Вклучи го профилот/ })
    expect(toggle).toBeInstanceOf(HTMLInputElement)
    if (!(toggle instanceof HTMLInputElement)) return
    expect(toggle.checked).toBe(false)
    await user.click(toggle)
    expect(await screen.findByText(/Профилот е додаден во sitemap/)).toBeTruthy()
    expect(await screen.findByRole('switch', { name: /Вклучи го профилот/ })).toBe(toggle)
    expect(toggle.checked).toBe(true)
    expect(screen.getByText(/Вклучено · 429 огласи/)).toBeTruthy()
  })

  test('profile indexing can be switched off when the public profile is unavailable', async () => {
    let enabled = true
    const state = () => ({
      indexing: {
        available: false,
        enabled,
        sellerId: null,
        adsCount: 0,
        lastSyncedAt: Date.UTC(2026, 11, 29, 10),
      },
    })
    const calls: Array<{ url: string; method: string; body: string | null }> = []
    mockFetch((call) => {
      calls.push(call)
      if (call.url === '/api/v1/account/profile/indexing' && call.method === 'GET') {
        return jsonResponse(state())
      }
      if (call.url === '/api/v1/account/profile/indexing' && call.method === 'POST') {
        const body = readJsonBody(call.body)
        enabled = body.enabled === true
        return jsonResponse(state())
      }
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const user = userEvent.setup()
    await renderLiveAccountRouter({ initialTab: 'profile' })

    const toggle = await screen.findByRole('switch', { name: /Вклучи го профилот/ })
    expect(toggle).toBeInstanceOf(HTMLInputElement)
    if (!(toggle instanceof HTMLInputElement)) return
    expect(toggle.checked).toBe(true)
    expect(toggle.disabled).toBe(false)
    expect(screen.getByText(/повеќе не е достапен/)).toBeTruthy()
    await user.click(toggle)
    expect(await screen.findByText(/Профилот е отстранет од sitemap/)).toBeTruthy()
    expect(enabled).toBe(false)
    expect(toggle.checked).toBe(false)
    const post = calls.find((call) => call.method === 'POST')
    expect(readJsonBody(post?.body ?? null)).toEqual({ enabled: false })
  })

  test('discard guard defaults to allowing navigation without a confirm implementation', () => {
    const seen: string[] = []
    expect(
      confirmDiscardProfileChanges('en', (message) => {
        seen.push(message)
        return false
      }),
    ).toBe(false)
    expect(seen[0]).toContain('unsaved profile changes')
    expect(confirmDiscardProfileChanges('mk', () => true)).toBe(true)
  })
})

describe('Messages panel polish', () => {
  test('keeps per-thread reply drafts across conversation and folder switches', async () => {
    mockFetch((call) => {
      if (call.url === '/api/v1/account/messages') return jsonResponse(messagesData)
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const user = userEvent.setup()
    await renderWithRouter(<MessagesPanel locale="mk" />)

    await user.click(await screen.findByRole('button', { name: /BMW 320d/ }))
    const firstReply = screen.getByLabelText<HTMLTextAreaElement>('Твоја порака')
    await user.type(firstReply, 'Чекам понуда')
    expect(firstReply.value).toBe('Чекам понуда')

    await user.click(screen.getByRole('button', { name: /VW Golf/ }))
    const secondReply = screen.getByLabelText<HTMLTextAreaElement>('Твоја порака')
    expect(secondReply.value).toBe('')
    await user.type(secondReply, 'Дали е достапен?')

    await user.click(screen.getByRole('button', { name: /BMW 320d/ }))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака').value).toBe('Чекам понуда')

    await user.click(screen.getByRole('tab', { name: /Контактирани огласи/ }))
    await user.click(screen.getByRole('button', { name: /Audi A4/ }))
    await user.click(screen.getByRole('tab', { name: /За мои огласи/ }))
    await user.click(screen.getByRole('button', { name: /BMW 320d/ }))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака').value).toBe('Чекам понуда')

    await user.click(screen.getByRole('button', { name: /VW Golf/ }))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака').value).toBe(
      'Дали е достапен?',
    )
  })

  test('keeps reply drafts and local errors isolated per thread when sending fails', async () => {
    mockFetch((call) => {
      if (call.url === '/api/v1/account/messages') return jsonResponse(messagesData)
      if (call.url === '/api/v1/account/messages/reply' && call.method === 'POST') {
        return jsonResponse(
          { error: { code: 'MESSAGE_SEND_FAILED', message: 'failed', retryable: true } },
          502,
        )
      }
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const user = userEvent.setup()
    await renderWithRouter(<MessagesPanel locale="mk" />)

    await user.click(await screen.findByRole('button', { name: /BMW 320d/ }))
    const reply = screen.getByLabelText<HTMLTextAreaElement>('Твоја порака')
    await user.type(reply, 'Важна порака')
    await user.click(screen.getByRole('button', { name: 'Одговори' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Пораката не може да се обработи.')
    expect(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака').value).toBe('Важна порака')
    expect(
      screen.getByLabelText<HTMLTextAreaElement>('Твоја порака').getAttribute('aria-invalid'),
    ).toBe('true')

    await user.click(screen.getByRole('button', { name: /VW Golf/ }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: /BMW 320d/ }))
    expect(screen.getByRole('alert').textContent).toContain('Пораката не може да се обработи.')
    expect(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака').value).toBe('Важна порака')
  })

  test('clears only the sent thread draft after a successful reply', async () => {
    mockFetch((call) => {
      if (call.url === '/api/v1/account/messages') return jsonResponse(messagesData)
      if (call.url === '/api/v1/account/messages/reply' && call.method === 'POST') {
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const user = userEvent.setup()
    await renderWithRouter(<MessagesPanel locale="mk" />)

    await user.click(await screen.findByRole('button', { name: /BMW 320d/ }))
    await user.type(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака'), 'Прва')
    await user.click(screen.getByRole('button', { name: /VW Golf/ }))
    await user.type(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака'), 'Втора')
    await user.click(screen.getByRole('button', { name: /BMW 320d/ }))
    await user.click(screen.getByRole('button', { name: 'Одговори' }))

    await waitFor(() =>
      expect(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака').value).toBe(''),
    )
    await user.click(screen.getByRole('button', { name: /VW Golf/ }))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Твоја порака').value).toBe('Втора')
  })
})

describe('Notifications panel polish', () => {
  const events: AlertState['events'] = [
    {
      id: 'ev-old',
      adId: 77,
      type: 'drop',
      payload: {
        title: 'Older Golf',
        imageUrl: null,
        amount: 9000,
        previous: 10000,
        currency: 'EUR',
      },
      createdAt: Date.UTC(2026, 11, 14, 8, 0),
      read: false,
      subscriptionId: 'sub-ad',
    },
    {
      id: 'ev-new',
      adId: 78,
      type: 'new',
      payload: {
        title: 'Newest BMW',
        imageUrl: null,
        amount: 12000,
        previous: null,
        currency: 'EUR',
      },
      createdAt: Date.UTC(2026, 11, 16, 8, 0),
      read: false,
      subscriptionId: 'sub-search',
    },
  ]

  test('orders notifications recent first and gives per-row read feedback', async () => {
    let state = emptyAlerts({ events: structuredClone(events) })
    let resolveRead: ((response: Response) => void) | undefined
    mockFetch((call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        return jsonResponse(state)
      }
      if (call.url === '/api/v1/account/notifications' && call.method === 'POST') {
        const body = readJsonBody(call.body)
        const targetId = typeof body.id === 'string' ? body.id : undefined
        if (body.action === 'read') {
          const pending = new Promise<Response>((resolve) => {
            resolveRead = resolve
          })
          state = {
            ...state,
            events: state.events.map((event) =>
              targetId === undefined || event.id === targetId
                ? Object.assign({}, event, { read: true })
                : event,
            ),
          }
          return pending
        }
      }
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const user = userEvent.setup()
    await renderWithRouter(<AccountNotificationsPanel locale="mk" />)

    await screen.findByRole('heading', { name: 'Известувања' })
    const sectionHeadings = screen
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent ?? '')
    const recentIndex = sectionHeadings.findIndex((text) => text.includes('Последни известувања'))
    const activeIndex = sectionHeadings.findIndex((text) => text.includes('Активни известувања'))
    const preferencesIndex = sectionHeadings.findIndex((text) =>
      text.includes('Поставки за достава'),
    )
    expect(recentIndex).toBeGreaterThanOrEqual(0)
    expect(activeIndex).toBeGreaterThan(recentIndex)
    expect(preferencesIndex).toBeGreaterThan(activeIndex)

    const links = await screen.findAllByRole('link')
    const adLinks = links.filter((link) => (link.getAttribute('href') ?? '').startsWith('/mk/ad/'))
    expect(adLinks.map((link) => link.textContent)).toEqual(['Newest BMW', 'Older Golf'])

    const markButtons = screen.getAllByRole('button', { name: 'Означи како прочитано' })
    await user.click(markButtons[0]!)
    const pendingStatus = await screen.findByRole('status')
    expect(pendingStatus.textContent).toContain('Се означува')
    const remaining = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Означи како прочитано',
    })
    expect(remaining.disabled).toBe(true)

    await act(async () => {
      resolveRead?.(jsonResponse({ ok: true }))
    })
    await waitFor(() => expect(screen.queryByText('Се означува…')).toBeNull())
    expect(screen.getByRole('button', { name: 'Означи како прочитано' })).toBeTruthy()
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Означи како прочитано' }).disabled,
    ).toBe(false)
  })

  test('renders accessible compact preference switches with per-switch pending state', async () => {
    let state = emptyAlerts({
      preferences: { emailEnabled: true, inAppEnabled: false, immediate: false },
    })
    let resolvePreference: ((response: Response) => void) | undefined
    mockFetch((call) => {
      if (call.url === '/api/v1/account/notifications' && call.method === 'GET') {
        return jsonResponse(state)
      }
      if (call.url === '/api/v1/account/notifications' && call.method === 'POST') {
        const body = readJsonBody(call.body)
        if (body.action === 'preferences' && isAlertPreferences(body.preferences)) {
          const preferences = body.preferences
          state = { ...state, preferences }
          const pending = new Promise<Response>((resolve) => {
            resolvePreference = resolve
          })
          return pending
        }
      }
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    })
    const user = userEvent.setup()
    await renderWithRouter(<AccountNotificationsPanel locale="mk" />)

    const emailSwitch = await screen.findByRole('switch', { name: 'Известувања по е-пошта' })
    const describedBy = emailSwitch.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    expect(document.getElementById(describedBy ?? '')).toBeTruthy()
    expect(emailSwitch.className).toContain('size-12')

    const inApp = screen.getByRole('switch', { name: 'Во апликацијата' })
    await user.click(inApp)
    await waitFor(() => expect(inApp.getAttribute('aria-busy')).toBe('true'))
    await waitFor(() => expect(inApp.getAttribute('aria-checked')).toBe('true'))
    expect(emailSwitch).toBeTruthy()
    await act(async () => {
      resolvePreference?.(jsonResponse({ ok: true }))
    })
    await waitFor(() => expect(inApp.getAttribute('aria-busy')).toBeNull())
    const preferencesSection = screen
      .getByRole('heading', { name: 'Поставки за достава' })
      .closest('section')
    expect(preferencesSection?.textContent).toContain('Поставките за известувања се зачувани.')
  })
})
