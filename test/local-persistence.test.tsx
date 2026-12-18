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
import type { ReactNode } from 'react'

import { LocalStoreNotice } from '#/components/LocalStoreNotice'
import { PostAdPage } from '#/features/account/PostAdPage'
import { SavedAdsTab } from '#/features/saved/SavedAdsTab'
import type { AccountSessionState } from '#/lib/account'
import { accountKeys } from '#/lib/account-client'
import type { AdSummary, Taxonomy } from '#/lib/domain'
import {
  addSavedAd,
  addRecentSearch,
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalPersistenceSnapshot,
  getLocalSnapshot,
  recordViewedAd,
  removeSavedAd,
  resetLocalStoreForTests,
  retryLocalStorePersistence,
  setSavedAdNote,
  waitForLocalStorePersistence,
} from '#/lib/local-store'
import { useLocalStore } from '#/lib/use-local-store'

const STORAGE_KEY = 'reklama55:data:v1'

function makeAd(id: number, overrides: Partial<AdSummary> = {}): AdSummary {
  return {
    id,
    title: `Ad ${id}`,
    price: { kind: 'fixed', amount: 1000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Skopje',
    categoryId: 2,
    categoryName: 'Cars',
    publishedAt: '2026-01-01T00:00:00.000Z',
    dateLabel: 'today',
    specs: ['2015'],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

function quotaError(): Error {
  const error = new Error('quota exceeded')
  error.name = 'QuotaExceededError'
  return error
}

function installControllableStorage() {
  const real = window.localStorage
  const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage')
  let shouldFail: ((value: string) => boolean) | null = null
  const fake: Storage = {
    get length() {
      return real.length
    },
    clear: () => {
      real.clear()
    },
    getItem: (key) => real.getItem(key),
    key: (index) => real.key(index),
    removeItem: (key) => {
      real.removeItem(key)
    },
    setItem: (key, value) => {
      if (key === STORAGE_KEY && shouldFail?.(value)) throw quotaError()
      real.setItem(key, value)
    },
  }
  Object.defineProperty(window, 'localStorage', {
    value: fake,
    configurable: true,
    writable: true,
  })
  let restored = false
  return {
    setFailure: (predicate: ((value: string) => boolean) | null) => {
      shouldFail = predicate
    },
    restore: () => {
      if (restored) return
      restored = true
      shouldFail = null
      if (descriptor) Object.defineProperty(window, 'localStorage', descriptor)
    },
  }
}

function remoteBlob(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 3,
    savedAds: {},
    collections: {},
    savedSearches: {},
    compare: [],
    recentSearches: [],
    recentlyViewed: [],
    displayCurrency: 'EUR',
    drafts: {},
    linkedAccountId: null,
    pendingSavedAds: {},
    pendingSavedSearches: {},
    ...overrides,
  })
}

function dispatchStorageChange(raw: string): void {
  window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: raw }))
}

type Listener = () => void

class FakeRequest {
  result: unknown = undefined
  private readonly listeners = new Map<string, Listener[]>()

  addEventListener(type: string, listener: Listener): void {
    const existing = this.listeners.get(type) ?? []
    existing.push(listener)
    this.listeners.set(type, existing)
  }

  emit(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener()
  }
}

class FakeIndexedDbFactory {
  readonly data = new Map<string, string>()
  failWrites = false

  open(): IDBOpenDBRequest {
    const request = new FakeRequest()
    const db = new FakeDatabase(this)
    queueMicrotask(() => {
      request.result = db
      request.emit('success')
    })
    return request as unknown as IDBOpenDBRequest
  }
}

class FakeDatabase {
  readonly objectStoreNames = { contains: () => true }

  constructor(private readonly factory: FakeIndexedDbFactory) {}

  createObjectStore(): void {}

  transaction(): IDBTransaction {
    const listeners = new Map<string, Listener[]>()
    const tx = {
      objectStore: () => ({
        get: () => {
          const request = new FakeRequest()
          queueMicrotask(() => {
            request.result = this.factory.data.get('data')
            request.emit('success')
          })
          return request
        },
        put: (value: unknown) => {
          if (this.factory.failWrites) {
            queueMicrotask(() => {
              for (const listener of listeners.get('error') ?? []) listener()
            })
            return
          }
          this.factory.data.set('data', String(value))
          queueMicrotask(() => {
            for (const listener of listeners.get('complete') ?? []) listener()
          })
        },
      }),
      addEventListener: (type: string, listener: Listener) => {
        const existing = listeners.get(type) ?? []
        existing.push(listener)
        listeners.set(type, existing)
      },
    }
    return tx as unknown as IDBTransaction
  }
}

function installFakeIndexedDb(factory: FakeIndexedDbFactory): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  Object.defineProperty(globalThis, 'indexedDB', {
    value: factory,
    configurable: true,
    writable: true,
  })
  return () => {
    if (descriptor) Object.defineProperty(globalThis, 'indexedDB', descriptor)
    else delete (globalThis as { indexedDB?: unknown }).indexedDB
  }
}

const GUEST_SESSION: AccountSessionState = { authenticated: false, user: null }
const AUTH_SESSION: AccountSessionState = {
  authenticated: true,
  user: { id: 7, name: 'Test User', email: 'test@example.com' } as unknown as NonNullable<
    AccountSessionState['user']
  >,
}
const POST_TAXONOMY: Taxonomy = {
  categories: [{ id: 1, parentId: null, title: 'Cars', rank: 1, level: 1, hasChildren: false }],
  cities: [],
}

function SavedAdsHarness() {
  const store = useLocalStore()
  return <SavedAdsTab locale="en" savedAds={store.savedAds} collections={store.collections} />
}

async function renderHarness(element: ReactNode) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const savedRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale/saved',
    component: () => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
      })
      queryClient.setQueryData(accountKeys.session, GUEST_SESSION)
      return <QueryClientProvider client={queryClient}>{element}</QueryClientProvider>
    },
  })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const indexRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/',
    component: () => <div>home</div>,
  })
  const adRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/ad/$adId',
    component: () => <div>ad</div>,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => <div>search</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      savedRoute,
      localeRoute.addChildren([indexRoute, adRoute, searchRoute]),
    ]),
    history: createMemoryHistory({ initialEntries: ['/en/saved'] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

async function renderPostPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(accountKeys.session, AUTH_SESSION)
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const indexRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/',
    component: () => <div>home</div>,
  })
  const postRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/post',
    component: () => (
      <QueryClientProvider client={queryClient}>
        <PostAdPage locale="en" taxonomy={POST_TAXONOMY} initialCategoryId={1} />
        <LocalStoreNotice locale="en" />
      </QueryClientProvider>
    ),
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([indexRoute, postRoute])]),
    history: createMemoryHistory({ initialEntries: ['/en/post'] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

let originalFetch: typeof fetch

beforeEach(async () => {
  originalFetch = globalThis.fetch
  globalThis.fetch = Object.assign(async () => new Response(JSON.stringify({}), { status: 200 }), {
    preconnect: () => undefined,
  }) as unknown as typeof fetch
  await resetLocalStoreForTests()
  window.localStorage.clear()
  await ensureLocalStoreHydrated()
})

afterEach(async () => {
  globalThis.fetch = originalFetch
  await flushLocalStoreWrites()
})

describe('local persistence status, errors and retry', () => {
  test('write failure is reported instead of silently losing saves, and retry succeeds', async () => {
    const storage = installControllableStorage()
    storage.setFailure(() => true)
    try {
      addSavedAd(makeAd(1))
      expect(getLocalPersistenceSnapshot().status).toBe('saving')
      const failed = await waitForLocalStorePersistence()
      expect(failed.status).toBe('error')
      expect(failed.errorCode).toBe('quota')
      expect(failed.error).toBeTruthy()
      expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull()
      expect(getLocalSnapshot().savedAds['1']?.ad.id).toBe(1)

      storage.restore()
      expect(await retryLocalStorePersistence()).toBe(true)
      const saved = getLocalPersistenceSnapshot()
      expect(saved.status).toBe('saved')
      expect(saved.error).toBeNull()
      expect(saved.backend).toBe('localStorage')
      const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as {
        version?: number
        savedAds?: Record<string, unknown>
      }
      expect(stored.version).toBe(3)
      expect(stored.savedAds?.['1']).toBeTruthy()
    } finally {
      storage.restore()
    }
  })

  test('quota failure prunes ephemeral history but preserves saved items', async () => {
    addSavedAd(makeAd(10, { title: 'Small saved ad' }))
    await flushLocalStoreWrites()
    const storage = installControllableStorage()
    // Add history that pushes the blob past a small simulated quota.
    for (let i = 20; i < 32; i += 1) {
      recordViewedAd(makeAd(i, { title: 'x'.repeat(500) }))
    }
    addRecentSearch('big query', { q: 'big' })
    storage.setFailure((value) => value.length > 3000)
    try {
      const result = await waitForLocalStorePersistence()
      expect(result.status).toBe('saved')
      expect(getLocalSnapshot().savedAds['10']?.ad.id).toBe(10)
      expect(getLocalSnapshot().recentlyViewed).toEqual([])
      expect(getLocalSnapshot().recentSearches).toEqual([])
      const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as {
        version?: number
        savedAds?: Record<string, unknown>
        recentlyViewed?: unknown[]
      }
      expect(stored.version).toBe(3)
      expect(stored.savedAds?.['10']).toBeTruthy()
      expect(stored.recentlyViewed).toEqual([])
    } finally {
      storage.restore()
    }
  })

  test('global notice shows the failure and recovers with retry', async () => {
    const storage = installControllableStorage()
    storage.setFailure(() => true)
    try {
      addSavedAd(makeAd(3))
      await waitForLocalStorePersistence()
      const user = userEvent.setup()
      render(<LocalStoreNotice locale="en" />)
      expect(screen.getByText(/Local storage is full/)).toBeTruthy()
      storage.restore()
      await user.click(screen.getByRole('button', { name: 'Retry' }))
      await waitFor(() => {
        expect(getLocalPersistenceSnapshot().status).toBe('saved')
      })
      expect(screen.queryByText(/Local storage is full/)).toBeNull()
    } finally {
      storage.restore()
    }
  })
})

describe('IndexedDB and localStorage fallback consistency', () => {
  test('newer localStorage fallback is chosen over stale IndexedDB on reload and repairs it', async () => {
    const factory = new FakeIndexedDbFactory()
    const restored = installFakeIndexedDb(factory)
    try {
      factory.data.set(
        'data',
        JSON.stringify({
          version: 3,
          savedAds: {
            '1': {
              ad: makeAd(1),
              note: '',
              collectionIds: [],
              savedAt: '2026-01-01T00:00:00.000Z',
            },
          },
        }),
      )
      await resetLocalStoreForTests()
      window.localStorage.clear()
      await ensureLocalStoreHydrated()
      expect(getLocalSnapshot().savedAds['1']).toBeTruthy()

      factory.failWrites = true
      addSavedAd(makeAd(2))
      await flushLocalStoreWrites()
      expect(getLocalPersistenceSnapshot().status).toBe('saved')
      expect(getLocalPersistenceSnapshot().backend).toBe('localStorage')
      expect(window.localStorage.getItem(STORAGE_KEY)).toContain('"2"')
      // Stale IndexedDB still only has ad 1.
      expect(factory.data.get('data')).not.toContain('"2"')

      factory.failWrites = false
      await resetLocalStoreForTests()
      await ensureLocalStoreHydrated()
      expect(getLocalSnapshot().savedAds['1']).toBeTruthy()
      expect(getLocalSnapshot().savedAds['2']).toBeTruthy()
      // Hydration repaired IndexedDB from the newer fallback.
      expect(factory.data.get('data')).toContain('"2"')
    } finally {
      await resetLocalStoreForTests()
      restored()
    }
  })
})

describe('cross-tab merge behavior', () => {
  test('remote storage change merges disjoint changes and preserves pending markers', async () => {
    addSavedAd(makeAd(1))
    await flushLocalStoreWrites()

    const raw = remoteBlob({
      recentlyViewed: [{ ad: makeAd(2), viewedAt: Date.now() + 1000 }],
    })
    window.localStorage.setItem(STORAGE_KEY, raw)
    dispatchStorageChange(raw)

    await waitFor(() => {
      expect(getLocalSnapshot().recentlyViewed.some((entry) => entry.ad.id === 2)).toBe(true)
    })
    await flushLocalStoreWrites()
    const snapshot = getLocalSnapshot()
    expect(snapshot.savedAds['1']).toBeTruthy()
    expect(snapshot.pendingSavedAds['1']).toBe(true)
    expect(snapshot.recentlyViewed[0]?.ad.id).toBe(2)

    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as {
      version?: number
      savedAds?: Record<string, unknown>
      recentlyViewed?: { ad: { id: number } }[]
    }
    expect(stored.version).toBe(3)
    expect(stored.savedAds?.['1']).toBeTruthy()
    expect(stored.recentlyViewed?.[0]?.ad.id).toBe(2)
  })

  test('queued local mutation survives a concurrent whole-blob write from another tab', async () => {
    addSavedAd(makeAd(10))
    // Another tab writes before this tab's queued persistence task runs.
    window.localStorage.setItem(
      STORAGE_KEY,
      remoteBlob({
        recentSearches: [
          {
            id: 'remote-search',
            label: 'Remote BMW',
            search: { q: 'remote-bmw' },
            searchedAt: '2026-12-01T00:00:00.000Z',
          },
        ],
      }),
    )
    await flushLocalStoreWrites()
    const snapshot = getLocalSnapshot()
    expect(snapshot.savedAds['10']).toBeTruthy()
    expect(snapshot.pendingSavedAds['10']).toBe(true)
    expect(snapshot.recentSearches.some((entry) => entry.label === 'Remote BMW')).toBe(true)
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as {
      savedAds?: Record<string, unknown>
      recentSearches?: { label: string }[]
    }
    expect(stored.savedAds?.['10']).toBeTruthy()
    expect(stored.recentSearches?.some((entry) => entry.label === 'Remote BMW')).toBe(true)
  })

  test('stale remote blob cannot resurrect a locally deleted saved ad', async () => {
    addSavedAd(makeAd(21))
    addSavedAd(makeAd(22))
    await flushLocalStoreWrites()
    removeSavedAd(21)
    await flushLocalStoreWrites()

    const staleRaw = remoteBlob({
      savedAds: {
        '21': {
          ad: makeAd(21),
          note: '',
          collectionIds: [],
          savedAt: '2026-01-01T00:00:00.000Z',
        },
      },
    })
    window.localStorage.setItem(STORAGE_KEY, staleRaw)
    dispatchStorageChange(staleRaw)
    await waitFor(() => {
      expect(getLocalPersistenceSnapshot().status).not.toBe('saving')
    })
    await flushLocalStoreWrites()
    const snapshot = getLocalSnapshot()
    expect(snapshot.savedAds['21']).toBeUndefined()
    expect(snapshot.savedAds['22']).toBeTruthy()
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as {
      savedAds?: Record<string, unknown>
    }
    expect(stored.savedAds?.['21']).toBeUndefined()
    expect(stored.savedAds?.['22']).toBeTruthy()
  })

  test('remote reload keeps local unsaved changes and still sanitizes v3 data', async () => {
    addSavedAd(makeAd(11))
    const raw = remoteBlob({
      version: 1,
      recentlyViewed: [{ ad: { id: 'bad', title: 3 }, viewedAt: 10 }],
      savedAds: { broken: { ad: { id: 'x' } } },
    })
    window.localStorage.setItem(STORAGE_KEY, raw)
    dispatchStorageChange(raw)
    await waitFor(() => {
      expect(getLocalPersistenceSnapshot().status).not.toBe('saving')
    })
    await flushLocalStoreWrites()
    const snapshot = getLocalSnapshot()
    expect(snapshot.version).toBe(3)
    expect(snapshot.savedAds['11']).toBeTruthy()
    expect(snapshot.savedAds.broken).toBeUndefined()
    expect(snapshot.recentlyViewed).toEqual([])
  })
})

describe('note persistence UI feedback', () => {
  test('shows unsaved error when the note write fails and saved only after success', async () => {
    addSavedAd(makeAd(401), 'old note')
    await flushLocalStoreWrites()
    const storage = installControllableStorage()
    storage.setFailure(() => true)
    try {
      const user = userEvent.setup()
      await renderHarness(<SavedAdsHarness />)
      const note = screen.getByLabelText('Note')
      await user.clear(note)
      await user.type(note, 'new note')
      await user.tab()
      expect(getLocalSnapshot().savedAds['401']?.note).toBe('new note')
      await waitFor(() => {
        expect(screen.getByText('Not saved on this device')).toBeTruthy()
      })

      storage.restore()
      await user.type(note, '!')
      await user.tab()
      await waitFor(() => {
        expect(screen.getByText('Saved')).toBeTruthy()
      })
      await flushLocalStoreWrites()
      expect(window.localStorage.getItem(STORAGE_KEY)).toContain('new note!')
    } finally {
      storage.restore()
    }
  })

  test('draft notice only reports saved after persistence succeeds and recovers on retry', async () => {
    globalThis.fetch = Object.assign(
      async (input: RequestInfo | URL) =>
        new Response(
          JSON.stringify(
            input === '/api/v1/account/me'
              ? AUTH_SESSION
              : { schema: { categoryId: 1, controls: [] } },
          ),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      { preconnect: () => undefined },
    ) as unknown as typeof fetch
    const storage = installControllableStorage()
    storage.setFailure(() => true)
    try {
      const user = userEvent.setup()
      await renderPostPage()
      await waitFor(
        () => {
          expect(screen.getByRole('heading', { name: 'Post an ad' })).toBeTruthy()
        },
        { timeout: 2500 },
      )
      await waitFor(
        () => {
          expect(screen.getByText('Changes not saved. Try again.')).toBeTruthy()
        },
        { timeout: 2500 },
      )
      expect(screen.queryByText('Saved')).toBeNull()
      expect(getLocalSnapshot().drafts['post-ad:en']).toBeTruthy()

      storage.restore()
      await user.click(screen.getByRole('button', { name: 'Retry' }))
      await waitFor(
        () => {
          expect(screen.getByText('Saved')).toBeTruthy()
        },
        { timeout: 2500 },
      )
      expect(screen.queryByText('Changes not saved. Try again.')).toBeNull()
      await flushLocalStoreWrites()
      expect(window.localStorage.getItem(STORAGE_KEY)).toContain('post-ad:en')
    } finally {
      storage.restore()
    }
  })

  test('store note updates wait for persistence status when writes fail', async () => {
    addSavedAd(makeAd(402), 'initial')
    await flushLocalStoreWrites()
    const storage = installControllableStorage()
    storage.setFailure(() => true)
    try {
      setSavedAdNote(402, 'changed')
      const snapshot = await waitForLocalStorePersistence()
      expect(snapshot.status).toBe('error')
      expect(getLocalSnapshot().savedAds['402']?.note).toBe('changed')
    } finally {
      storage.restore()
    }
  })
})
