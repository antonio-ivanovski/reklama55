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

import { PostAdPage } from '#/features/account/PostAdPage'
import type { AccountSessionState } from '#/lib/account'
import { accountKeys } from '#/lib/account-client'
import type { Locale, Taxonomy } from '#/lib/domain'
import {
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  resetLocalStoreForTests,
} from '#/lib/local-store'

const taxonomy: Taxonomy = {
  categories: [{ id: 24, parentId: null, title: 'Cars', rank: 1, level: 1, hasChildren: false }],
  cities: [
    { id: 1, parentId: null, name: 'Skopje', latitude: 42, longitude: 21, hasChildren: false },
  ],
}

const session: AccountSessionState = {
  authenticated: true,
  user: { id: 7, name: 'Test User', email: 'test@example.com' } as NonNullable<
    AccountSessionState['user']
  >,
}

const draftPayload = {
  categoryId: 24,
  values: {
    adTitle: '2018 Toyota Corolla',
    adDescription: 'Reliable family car with full service history and new tyres.',
    adPrice: '8500',
    adCurrency: 'EUR',
    adType: 'sell',
    adCity: 1,
    opstina: 1,
    properties: {},
  },
  photoFields: ['adTitle', 'adDescription', 'adPrice'],
}

interface CapturedCall {
  url: string
  method: string
}

let originalFetch: typeof fetch
let calls: CapturedCall[] = []
let currentSession: AccountSessionState

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockAccountFetch() {
  calls = []
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      calls.push({ url, method })
      if (url === '/api/v1/account/ads/draft' && method === 'POST') {
        if (init?.body instanceof FormData && init.body.has('append'))
          return jsonResponse({
            ...draftPayload,
            values: { adDescription: 'Two keys are included.' },
          })
        return new Response(
          `${JSON.stringify({ stage: 'identify' })}\n${JSON.stringify({ suggestion: draftPayload })}\n`,
          { headers: { 'Content-Type': 'application/x-ndjson' } },
        )
      }
      if (url === '/api/v1/account/ads/form?catId=24') {
        return jsonResponse({ schema: { categoryId: 24, controls: [] } })
      }
      if (url === '/api/v1/account/me') return jsonResponse(currentSession)
      if (url === '/api/v1/account/ads' && method === 'POST') {
        return jsonResponse({ error: { code: 'AD_VERIFICATION_REQUIRED' } }, 422)
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404)
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
}

async function renderPostPage(locale: Locale = 'en') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(accountKeys.session, currentSession)
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const postRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/post',
    component: () => (
      <QueryClientProvider client={queryClient}>
        <PostAdPage locale={locale} taxonomy={taxonomy} />
      </QueryClientProvider>
    ),
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([postRoute])]),
    history: createMemoryHistory({ initialEntries: [`/${locale}/post`] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

beforeEach(async () => {
  originalFetch = globalThis.fetch
  currentSession = session
  mockAccountFetch()
  await resetLocalStoreForTests()
  window.localStorage.clear()
  await ensureLocalStoreHydrated()
})

afterEach(async () => {
  globalThis.fetch = originalFetch
  await flushLocalStoreWrites()
})

describe('post ad start-to-review integration', () => {
  test('checks verification before composing and resumes without publishing after activation', async () => {
    const user = userEvent.setup()
    if (!session.user) throw new Error('Expected signed-in fixture')
    currentSession = {
      authenticated: true,
      user: { ...session.user, canAddItem: false, isVerified: false },
    }
    await renderPostPage()
    const link = await screen.findByRole('link', { name: 'Open Reklama5' })
    expect(link.getAttribute('href')).toBe('https://m.reklama5.mk/Profile/Verifikacija')
    expect(screen.queryByLabelText('What are you selling?')).toBeNull()
    currentSession = {
      authenticated: true,
      user: { ...session.user, canAddItem: true, isVerified: true },
    }
    await user.click(await screen.findByRole('button', { name: 'Check again' }))
    await screen.findByLabelText('What are you selling?')
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
  })

  test('starts photo-first without a category, applies the real draft response, keeps focus while editing and flushes the draft for review', async () => {
    const user = userEvent.setup()
    await renderPostPage('en')

    const note = await screen.findByLabelText('What are you selling?')
    const addPhotos = screen.getByRole('button', { name: 'Add photos' })
    const photosHeading = screen.getByRole('heading', { name: 'Photos' })
    expect(photosHeading.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(4)
    expect(addPhotos.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(4)
    expect(
      (screen.getByRole('checkbox', { name: 'Use photos to autofill the ad' }) as HTMLInputElement)
        .checked,
    ).toBe(true)
    expect(screen.queryByRole('button', { name: 'Publish ad' })).toBeNull()

    await user.type(note, 'Selling a 2018 Toyota Corolla, full service history, Skopje')

    // Wait for the note-only draft to be autosaved before drafting.
    await waitFor(
      () => {
        const draft = getLocalSnapshot().drafts['post-ad:en']
        expect(draft).toBeTruthy()
      },
      { timeout: 2500 },
    )

    await user.click(screen.getByRole('button', { name: 'Create with AI' }))
    const titleInput = (await screen.findByLabelText(/^Title/)) as HTMLInputElement
    await waitFor(() => expect(titleInput.value).toBe('2018 Toyota Corolla'))
    expect(screen.getAllByText(/from photos/).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Publish ad' })).toBeNull()

    // Editing a suggested field clears its highlight; the stable wrapper keeps focus.
    await user.clear(titleInput)
    await user.type(titleInput, '2018 Toyota Corolla manual')
    expect(titleInput.value).toBe('2018 Toyota Corolla manual')
    expect(document.activeElement).toBe(titleInput)

    const description = screen.getByLabelText<HTMLTextAreaElement>(/^Description/)
    await user.type(description, ' Original owner.')
    const previous = description.value
    await user.click(screen.getByRole('button', { name: /Add details/ }))
    await user.type(screen.getByLabelText('What else should the buyer know?'), 'two keys')
    await user.click(screen.getByRole('button', { name: 'Add to description with AI' }))
    await waitFor(() => expect(description.value).toBe(`${previous}\n\nTwo keys are included.`))
    expect(titleInput.value).toBe('2018 Toyota Corolla manual')

    const callsBeforeReview = calls.length
    await user.click(screen.getByRole('button', { name: 'Review' }))
    await screen.findByRole('heading', { name: 'Check before publishing' })

    // The latest edit was flushed before the debounce timer was cancelled.
    const stored = getLocalSnapshot().drafts['post-ad:en'] as
      | { values?: { adTitle?: string } }
      | undefined
    expect(stored?.values?.adTitle).toBe('2018 Toyota Corolla manual')

    expect(screen.getByRole('button', { name: 'Publish ad' })).toBeTruthy()
    expect(calls.some((call) => call.url === '/api/v1/account/ads' && call.method === 'POST')).toBe(
      false,
    )
    expect(calls.slice(callsBeforeReview).some((call) => call.method === 'POST')).toBe(false)

    await user.click(screen.getByRole('button', { name: 'Publish ad' }))
    await screen.findByRole('heading', { name: 'Verify your profile on Reklama5' })
    expect(getLocalSnapshot().drafts['post-ad:en']).toEqual(stored)
    await user.click(screen.getByRole('button', { name: 'Check again' }))
    await screen.findByRole('heading', { name: 'Check before publishing' })
    expect(calls.filter((call) => call.url === '/api/v1/account/ads')).toHaveLength(1)
  })
})
