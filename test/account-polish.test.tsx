import { afterEach, describe, expect, test } from 'bun:test'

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
import type { ReactElement } from 'react'

import { AuthPanel } from '#/features/account/AuthPanel'
import { ProfilePanel } from '#/features/account/ProfilePanel'
import type { AccountUser } from '#/lib/account'
import type { Taxonomy } from '#/lib/domain'

const taxonomy: Taxonomy = {
  categories: [{ id: 1, parentId: null, title: 'Возила', rank: 1, level: 1, hasChildren: false }],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: true },
    { id: 267, parentId: 1, name: 'Центар', latitude: null, longitude: null, hasChildren: false },
  ],
}

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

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

async function renderAuth() {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const accountRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/account',
    component: () => <AuthPanel locale="mk" taxonomy={taxonomy} />,
  })
  const savedRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/saved',
    component: () => <p>saved</p>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([accountRoute, savedRoute])]),
    history: createMemoryHistory({ initialEntries: ['/mk/account'] }),
  })
  await router.load()
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

function profileUi(user: AccountUser, onDirtyChange?: (dirty: boolean) => void): ReactElement {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return (
    <QueryClientProvider client={queryClient}>
      <ProfilePanel locale="mk" taxonomy={taxonomy} user={user} onDirtyChange={onDirtyChange} />
    </QueryClientProvider>
  )
}

function renderProfile(user: AccountUser, onDirtyChange?: (dirty: boolean) => void) {
  return render(profileUi(user, onDirtyChange))
}

describe('account UI polish', () => {
  test('AuthPanel supports keyboard mode tabs, shared password toggle and error wiring', async () => {
    const user = userEvent.setup()
    await renderAuth()

    await user.click(screen.getByRole('button', { name: 'Најави се' }))
    const email = screen.getByLabelText(/Е-пошта/)
    const password = screen.getByLabelText<HTMLInputElement>(/Лозинка/)
    expect(email.getAttribute('aria-invalid')).toBe('true')
    expect(email.getAttribute('aria-describedby')).toBe('login-email-error')
    expect(password.getAttribute('aria-invalid')).toBe('true')
    expect(password.getAttribute('aria-describedby')).toBe('login-password-error')

    expect(password.type).toBe('password')
    await user.click(screen.getByRole('button', { name: 'Прикажи ја лозинката' }))
    expect(password.type).toBe('text')
    expect(screen.getByRole('button', { name: 'Скрий ја лозинката' })).toBeTruthy()

    const loginTab = screen.getByRole('tab', { name: 'Најави се' })
    loginTab.focus()
    await user.keyboard('{ArrowRight}')
    const registerTab = screen.getByRole('tab', { name: 'Регистрирај се' })
    expect(registerTab.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(registerTab)
    expect(screen.getByLabelText(/Град/)).toBeTruthy()

    await user.keyboard('{ArrowLeft}')
    expect(loginTab.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(loginTab)
  })

  test('ProfilePanel guards dirty edits, discards them and syncs fresh user when clean', async () => {
    const user = userEvent.setup()
    const dirtyChanges: boolean[] = []
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    const recordDirty = (dirty: boolean) => dirtyChanges.push(dirty)
    const initialUser = makeUser({ name: 'Ана Стојанова' })
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <ProfilePanel
          locale="mk"
          taxonomy={taxonomy}
          user={initialUser}
          onDirtyChange={recordDirty}
        />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(dirtyChanges.at(-1)).toBe(false))
    const nameInput = screen.getByLabelText<HTMLInputElement>(/Име и презиме/)
    expect(nameInput.value).toBe('Ана Стојанова')

    await user.clear(nameInput)
    await user.type(nameInput, 'Ана Нова')
    await waitFor(() => expect(dirtyChanges.at(-1)).toBe(true))
    expect(screen.getByText('Незачувани промени')).toBeTruthy()

    const beforeUnload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(beforeUnload)
    expect(beforeUnload.defaultPrevented).toBe(true)

    const freshUser = makeUser({ name: 'Ана Освежена' })
    rerender(
      <QueryClientProvider client={queryClient}>
        <ProfilePanel
          locale="mk"
          taxonomy={taxonomy}
          user={freshUser}
          onDirtyChange={recordDirty}
        />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(dirtyChanges.at(-1)).toBe(true))
    expect(nameInput.value).toBe('Ана Нова')

    await user.click(screen.getByRole('button', { name: 'Откажи промени' }))
    await waitFor(() => expect(dirtyChanges.at(-1)).toBe(false))
    await waitFor(() => expect(nameInput.value).toBe('Ана Освежена'))
    expect(screen.queryByText('Незачувани промени')).toBeNull()
    const afterUnload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(afterUnload)
    expect(afterUnload.defaultPrevented).toBe(false)

    const anotherUser = makeUser({ name: 'Ана Уште' })
    rerender(
      <QueryClientProvider client={queryClient}>
        <ProfilePanel
          locale="mk"
          taxonomy={taxonomy}
          user={anotherUser}
          onDirtyChange={recordDirty}
        />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(nameInput.value).toBe('Ана Уште'))
    expect(dirtyChanges.at(-1)).toBe(false)
  })

  test('ProfilePanel saves with visible feedback and clears dirty state', async () => {
    const user = userEvent.setup()
    const dirtyChanges: boolean[] = []
    const submitted: { name?: string } = {}
    globalThis.fetch = Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (url === '/api/v1/account/profile' && init?.method === 'POST') {
          if (typeof init.body === 'string') {
            const body: unknown = JSON.parse(init.body)
            if (
              body &&
              typeof body === 'object' &&
              'name' in body &&
              typeof body.name === 'string'
            ) {
              submitted.name = body.name
            }
          }
          return new Response(JSON.stringify({ user: makeUser({ name: 'Ново Име' }) }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        throw new Error(`Unexpected fetch ${url}`)
      },
      { preconnect: () => undefined },
    )

    renderProfile(makeUser({ name: 'Старо Име' }), (dirty) => dirtyChanges.push(dirty))
    const nameInput = screen.getByLabelText<HTMLInputElement>(/Име и презиме/)
    await user.clear(nameInput)
    await user.type(nameInput, 'Ново Име')
    await waitFor(() => expect(dirtyChanges.at(-1)).toBe(true))
    await user.click(screen.getByRole('button', { name: 'Зачувај профил' }))
    await screen.findByText('Профилот е зачуван.')
    expect(submitted.name).toBe('Ново Име')
    await waitFor(() => expect(dirtyChanges.at(-1)).toBe(false))
    expect(nameInput.value).toBe('Ново Име')
  })
})
