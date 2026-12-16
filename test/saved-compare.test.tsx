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
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement, ReactNode } from 'react'

import { CompareButton, SaveButton } from '#/components/AdActions'
import { CompareTray } from '#/components/CompareTray'
import { SaveSearchButton } from '#/components/SaveSearchButton'
import { ComparePage } from '#/features/compare/ComparePage'
import { SavedPage } from '#/features/saved/SavedPage'
import type { AdDetail, AdSummary, Locale, Taxonomy } from '#/lib/domain'
import {
  addSavedAd,
  clearAllData,
  createCollection,
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  resetLocalStoreForTests,
  saveSearch,
  toggleCompare,
} from '#/lib/local-store'

const taxonomy: Taxonomy = {
  categories: [
    { id: 1, parentId: null, title: 'Возила', rank: 1, level: 1, hasChildren: true },
    { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: false },
  ],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: false },
  ],
}

function makeAd(id: number, overrides: Partial<AdSummary> = {}): AdSummary {
  return {
    id,
    title: `BMW ${id}`,
    price: { kind: 'fixed', amount: 10000 + id, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 1,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: '2026-01-01T00:00:00.000Z',
    dateLabel: 'Денес',
    specs: ['2020'],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

function withQuery(ui: ReactNode): ReactElement {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], { authenticated: false, user: null })
  return <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
}

async function renderWithRouter(element: ReactNode) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const trayRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/tray',
    component: () => <>{element}</>,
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
      trayRoute,
      localeRoute.addChildren([localeIndexRoute, compareRoute, savedRoute, searchRoute, adRoute]),
    ]),
    history: createMemoryHistory({ initialEntries: ['/tray'] }),
  })
  await router.load()
  return render(withQuery(<RouterProvider router={router} />))
}

function makeDetail(id: number, overrides: Partial<AdDetail> = {}): AdDetail {
  return {
    ...makeAd(id),
    images: [],
    description: '',
    specs: [],
    latitude: null,
    longitude: null,
    locationText: null,
    categoryText: null,
    seller: null,
    originalUrl: `https://reklama5.mk/ad/${id}`,
    videoUrl: null,
    adType: null,
    ...overrides,
  }
}

async function renderComparePage(ads: AdDetail[], locale: Locale = 'mk') {
  const ids = ads.map((ad) => ad.id)
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['compare', ids.join(',')], { ads })
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const compareRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/compare',
    component: () => <ComparePage locale={locale} urlIds={ids} />,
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
      localeRoute.addChildren([compareRoute, savedRoute, searchRoute, adRoute]),
    ]),
    history: createMemoryHistory({ initialEntries: [`/${locale}/compare`] }),
  })
  await router.load()
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

function compareRowLabels(): string[] {
  return screen
    .getAllByRole('rowheader')
    .map((header) => header.textContent?.replace(/\s+/g, ' ').trim() ?? '')
}

beforeEach(async () => {
  await resetLocalStoreForTests()
  window.localStorage.clear()
  await ensureLocalStoreHydrated()
})

afterEach(async () => {
  await flushLocalStoreWrites()
})

describe('AdActions', () => {
  test('save, compare and save-search buttons stay disabled until the store hydrates', async () => {
    await resetLocalStoreForTests()
    const user = userEvent.setup()
    render(
      withQuery(
        <div>
          <SaveButton ad={makeAd(601)} locale="mk" />
          <CompareButton ad={makeAd(601)} locale="mk" />
          <SaveSearchButton locale="mk" search={{ q: 'bmw' }} label="bmw" />
        </div>,
      ),
    )
    const save = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Зачувај оглас: BMW 601',
    })
    const compare = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Додај во споредба: BMW 601',
    })
    const saveSearchButton = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Зачувај пребарување',
    })
    expect(save.disabled).toBe(true)
    expect(compare.disabled).toBe(true)
    expect(saveSearchButton.disabled).toBe(true)

    await waitFor(() => {
      expect(save.disabled).toBe(false)
      expect(compare.disabled).toBe(false)
      expect(saveSearchButton.disabled).toBe(false)
    })
    await user.click(save)
    expect(getLocalSnapshot().savedAds['601']).toBeTruthy()
  })

  test('SaveButton toggles the saved ad in the store and updates aria-pressed', async () => {
    const user = userEvent.setup()
    const ad = makeAd(101)
    render(withQuery(<SaveButton ad={ad} locale="mk" variant="row" />))

    const button = screen.getByRole('button', { name: 'Зачувај оглас: BMW 101' })
    expect(button.getAttribute('aria-pressed')).toBe('false')

    await user.click(button)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(getLocalSnapshot().savedAds['101']?.ad.title).toBe('BMW 101')

    await user.click(screen.getByRole('button', { name: 'Отстрани од зачувани: BMW 101' }))
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(getLocalSnapshot().savedAds['101']).toBeUndefined()
  })

  test('CompareButton caps compare at four ads, shows limit feedback and removes on toggle', async () => {
    const user = userEvent.setup()
    render(
      withQuery(
        <div>
          {[201, 202, 203, 204, 205].map((id) => (
            <CompareButton key={id} ad={makeAd(id)} locale="mk" />
          ))}
        </div>,
      ),
    )

    await user.click(screen.getByRole('button', { name: 'Додај во споредба: BMW 201' }))
    await user.click(screen.getByRole('button', { name: 'Додај во споредба: BMW 202' }))
    await user.click(screen.getByRole('button', { name: 'Додај во споредба: BMW 203' }))
    await user.click(screen.getByRole('button', { name: 'Додај во споредба: BMW 204' }))
    expect(getLocalSnapshot().compare.map((entry) => entry.id)).toEqual([201, 202, 203, 204])

    const fifth = screen.getByRole('button', { name: 'Додај во споредба: BMW 205' })
    await user.click(fifth)
    expect(fifth.getAttribute('aria-pressed')).toBe('false')
    expect(getLocalSnapshot().compare).toHaveLength(4)
    expect(screen.getByText('Максимум 4 огласи за споредба.')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Отстрани од споредба: BMW 202' }))
    expect(getLocalSnapshot().compare.map((entry) => entry.id)).toEqual([201, 203, 204])
  })

  test('SaveSearchButton saves the canonical search and toggles it off', async () => {
    const user = userEvent.setup()
    render(
      withQuery(
        <SaveSearchButton locale="mk" search={{ q: 'bmw', cat: 24, view: 'grid' }} label="„bmw“" />,
      ),
    )

    const button = screen.getByRole('button', { name: 'Зачувај пребарување' })
    expect(button.getAttribute('aria-pressed')).toBe('false')

    await user.click(button)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    const saved = Object.values(getLocalSnapshot().savedSearches)
    expect(saved).toHaveLength(1)
    expect(saved[0]?.search).toEqual({ q: 'bmw', cat: 24 })

    await user.click(button)
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(Object.keys(getLocalSnapshot().savedSearches)).toHaveLength(0)
  })
})

describe('CompareTray', () => {
  test('shows queued ads, links to the compare page with ids and clears the queue', async () => {
    const user = userEvent.setup()
    toggleCompare(makeAd(301, { imageUrl: 'https://reklama5.mk/photos/medium/a.jpg' }))
    toggleCompare(makeAd(302))
    await renderWithRouter(<CompareTray locale="mk" />)

    const region = screen.getByRole('region', { name: 'Споредба на огласи' })
    expect(within(region).getByText('2 / 4')).toBeTruthy()
    const link = within(region).getByRole('link', { name: /Спореди \(2\)/ })
    const href = link.getAttribute('href') ?? ''
    expect(href).toContain('/mk/compare')
    expect(href).toContain('ids=')
    expect(href).toContain('301')
    expect(href).toContain('302')

    await user.click(within(region).getByRole('button', { name: 'Исчисти споредба' }))
    expect(getLocalSnapshot().compare).toEqual([])
    expect(screen.queryByRole('region', { name: 'Споредба на огласи' })).toBeNull()
  })
})

describe('ComparePage', () => {
  test('orders the spec union by the shared full profile for same-category ads', async () => {
    await renderComparePage([
      makeDetail(601, {
        specs: [
          { propertyId: 1, label: 'Боја', value: 'Црна' },
          { propertyId: 2, label: 'Мистерија 1', value: 'А' },
          { propertyId: 3, label: 'Година', value: '2018' },
          { propertyId: 4, label: 'Бренд', value: 'BMW' },
          { propertyId: 5, label: 'Каросерија', value: 'Седан' },
        ],
      }),
      makeDetail(602, {
        specs: [
          { propertyId: 1, label: 'Мистерија 2', value: 'Б' },
          { propertyId: 2, label: 'Регистрација', value: 'Да' },
          { propertyId: 3, label: 'Модел', value: '320d' },
          { propertyId: 4, label: 'Сила на мотор', value: '140 kW' },
          { propertyId: 5, label: 'Емисија', value: 'Еуро 6' },
          { propertyId: 6, label: 'Километри', value: '120000' },
          { propertyId: 7, label: 'Регистрирана до', value: '05.2026' },
          { propertyId: 8, label: 'Гориво', value: 'Дизел' },
        ],
      }),
    ])

    expect(compareRowLabels()).toEqual([
      'Цена',
      'Локација',
      'Категорија',
      'Објавено',
      'Бренд',
      'Модел',
      'Година',
      'Километри',
      'Каросерија',
      'Гориво',
      'Сила на мотор',
      'Емисија',
      'Регистрација',
      'Регистрирана до',
      'Боја',
      'Мистерија 1',
      'Мистерија 2',
    ])
  })

  test('keeps fixed rows and first-seen order when category ids conflict with the same name', async () => {
    await renderComparePage([
      makeDetail(701, {
        specs: [
          { propertyId: 1, label: 'Боја', value: 'Црна' },
          { propertyId: 2, label: 'Година', value: '2018' },
        ],
      }),
      makeDetail(702, {
        categoryId: 159,
        categoryName: 'Автомобили',
        specs: [
          { propertyId: 1, label: 'Соби', value: '3' },
          { propertyId: 2, label: 'Квадратура', value: '78' },
        ],
      }),
    ])

    expect(compareRowLabels()).toEqual([
      'Цена',
      'Локација',
      'Категорија',
      'Објавено',
      'Боја',
      'Година',
      'Соби',
      'Квадратура',
    ])
  })
})

describe('SavedPage', () => {
  test('ads tab toggles collections, saves notes and removes saved ads', async () => {
    const user = userEvent.setup()
    addSavedAd(makeAd(401, { title: 'Golf 7' }))
    const collection = createCollection('Охрид')
    await renderWithRouter(<SavedPage locale="mk" taxonomy={taxonomy} tab="ads" />)

    expect(screen.getByRole('heading', { name: 'Зачувано' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Отвори оглас: Golf 7' })).toBeTruthy()

    const chip = screen.getByRole('button', { name: 'Охрид' })
    expect(chip.getAttribute('aria-pressed')).toBe('false')
    await user.click(chip)
    expect(chip.getAttribute('aria-pressed')).toBe('true')
    expect(getLocalSnapshot().savedAds['401']?.collectionIds).toEqual([collection.id])

    const note = screen.getByLabelText('Белешка')
    await user.type(note, 'Провери сервис')
    await user.tab()
    expect(getLocalSnapshot().savedAds['401']?.note).toBe('Провери сервис')

    await user.click(screen.getByRole('button', { name: 'Избриши од зачувани: Golf 7' }))
    expect(getLocalSnapshot().savedAds['401']).toBeUndefined()
    expect(screen.getByText('Сè уште нема зачувани огласи.')).toBeTruthy()
  })

  test('searches tab lists saved searches with taxonomy labels and removes them', async () => {
    const user = userEvent.setup()
    saveSearch('BMW во Скопје', { q: 'bmw', cat: 24, city: 1, priceTo: 15000 })
    await renderWithRouter(<SavedPage locale="mk" taxonomy={taxonomy} tab="searches" />)

    expect(screen.getByRole('heading', { name: 'BMW во Скопје' })).toBeTruthy()
    expect(screen.getByText('Автомобили')).toBeTruthy()
    expect(screen.getByText('Скопје')).toBeTruthy()
    const openLink = screen.getByRole('link', {
      name: 'Отвори зачувано пребарување: BMW во Скопје',
    })
    expect(openLink.getAttribute('href')).toContain('/mk/search?')

    await user.click(
      screen.getByRole('button', { name: 'Избриши зачувано пребарување: BMW во Скопје' }),
    )
    expect(Object.keys(getLocalSnapshot().savedSearches)).toHaveLength(0)
    expect(screen.getByText('Нема зачувани пребарувања.')).toBeTruthy()
  })

  test('searches tab falls back to id labels when taxonomy is empty', async () => {
    saveSearch('BMW во Скопје', { q: 'bmw', cat: 24, city: 1 })
    await renderWithRouter(
      <SavedPage locale="mk" taxonomy={{ categories: [], cities: [] }} tab="searches" />,
    )

    expect(screen.getByRole('heading', { name: 'BMW во Скопје' })).toBeTruthy()
    expect(screen.getByText('Категорија #24')).toBeTruthy()
    expect(screen.getByText('Град #1')).toBeTruthy()
  })

  test('collections tab creates a collection, validates names and deletes with confirm', async () => {
    const user = userEvent.setup()
    addSavedAd(makeAd(402))
    await renderWithRouter(<SavedPage locale="mk" taxonomy={taxonomy} tab="collections" />)

    const input = screen.getByLabelText('Нова колекција')
    await user.type(input, 'А')
    await user.click(screen.getByRole('button', { name: 'Создај колекција' }))
    expect(screen.getByText('Името мора да има меѓу 2 и 60 знаци.')).toBeTruthy()
    expect(Object.keys(getLocalSnapshot().collections)).toHaveLength(0)

    await user.clear(input)
    await user.type(input, 'Викенд во Охрид')
    await user.click(screen.getByRole('button', { name: 'Создај колекција' }))
    expect(screen.getByRole('heading', { name: 'Викенд во Охрид' })).toBeTruthy()
    expect(Object.values(getLocalSnapshot().collections).map((item) => item.name)).toEqual([
      'Викенд во Охрид',
    ])

    await user.click(screen.getByRole('button', { name: 'Избриши колекција: Викенд во Охрид' }))
    await user.click(screen.getByRole('button', { name: 'Избриши' }))
    expect(Object.keys(getLocalSnapshot().collections)).toHaveLength(0)
    expect(screen.getByText('Нема колекции.')).toBeTruthy()
  })
})

describe('clearAllData integration', () => {
  test('clearing all data empties the snapshot used by saved and compare UI', async () => {
    addSavedAd(makeAd(501))
    toggleCompare(makeAd(502))
    saveSearch('Тест', { q: 'test' })
    expect(getLocalSnapshot().savedAds['501']).toBeTruthy()
    clearAllData()
    expect(getLocalSnapshot().savedAds).toEqual({})
    expect(getLocalSnapshot().compare).toEqual([])
    expect(getLocalSnapshot().savedSearches).toEqual({})
  })
})
