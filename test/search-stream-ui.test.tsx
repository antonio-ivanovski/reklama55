import { beforeEach, describe, expect, test } from 'bun:test'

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

import { SearchPage } from '#/features/search/SearchPage'
import type {
  AdSummary,
  Locale,
  RowEnrichment,
  SearchPageResult,
  SearchTimelineEntry,
  Taxonomy,
} from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
import type { SearchUrlState } from '#/lib/search-params'
import type { LoadHiddenSearchResponse, LoadMoreSearchResponse } from '#/lib/search-stream'

const taxonomy: Taxonomy = {
  categories: [
    { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
    { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: false },
  ],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: false },
  ],
}

const emptySchema: FilterSchema = { categoryId: 0, controls: [] }

function makeAd(id: number, overrides: Partial<AdSummary> = {}): AdSummary {
  return {
    id,
    title: `Ad ${id}`,
    price: { kind: 'fixed', amount: 1000 + id, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: '2026-01-01T00:00:00.000Z',
    dateLabel: null,
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

function adEntry(ad: AdSummary): SearchTimelineEntry {
  return { kind: 'ad', ad }
}

function hiddenEntry(count: number, cursor: string): SearchTimelineEntry {
  return { kind: 'hidden', count, cursor }
}

const enrichment: RowEnrichment = { descriptionExcerpt: null, specs: [] }

function enrichmentsFor(ids: number[]): Record<string, RowEnrichment> {
  return Object.fromEntries(ids.map((id) => [String(id), enrichment]))
}

function titleCount(text: string, container: HTMLElement = document.body): number {
  return Array.from(container.querySelectorAll('.line-clamp-2')).filter(
    (node) => node.textContent === text,
  ).length
}

function hasTitle(text: string, container: HTMLElement = document.body): boolean {
  return titleCount(text, container) > 0
}

function resultOf(
  timeline: SearchTimelineEntry[],
  overrides: Partial<SearchPageResult> = {},
): SearchPageResult {
  return {
    timeline,
    nextCursor: null,
    total: timeline.reduce((count, entry) => count + (entry.kind === 'ad' ? 1 : entry.count), 0),
    windowCapped: false,
    ...overrides,
  }
}

async function renderSearchPage(options: {
  locale?: Locale
  state?: SearchUrlState
  result: SearchPageResult
  filterSchema?: FilterSchema
  loadMore?: (input: { state: SearchUrlState; cursor: string }) => Promise<LoadMoreSearchResponse>
  loadHidden?: (input: {
    state: SearchUrlState
    cursor: string
  }) => Promise<LoadHiddenSearchResponse>
  enrichmentIds?: number[]
}) {
  const element = (
    <SearchPage
      locale={options.locale ?? 'en'}
      state={options.state ?? {}}
      result={options.result}
      taxonomy={taxonomy}
      filterSchema={options.filterSchema ?? emptySchema}
      enrichments={enrichmentsFor(options.enrichmentIds ?? [])}
      loadMore={options.loadMore}
      loadHidden={options.loadHidden}
    />
  )
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], { authenticated: false, user: null })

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
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => element,
  })
  const savedRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/saved',
    component: () => <div>saved</div>,
  })
  const adRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/ad/$adId',
    component: () => <div>ad</div>,
  })
  const compareRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/compare',
    component: () => <div>compare</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([indexRoute, searchRoute, savedRoute, adRoute, compareRoute]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/${options.locale ?? 'en'}/search`],
    }),
  })
  await router.load()
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return layoutWithQuery(router, view)
}

function layoutWithQuery(
  _router: unknown,
  view: ReturnType<typeof render>,
): ReturnType<typeof render> {
  return view
}

beforeEach(() => {
  window.localStorage.clear()
})

describe('SearchPage cursor stream UI', () => {
  test('renders the initial batch, source/loaded toolbar counts, and no numbered pagination', async () => {
    await renderSearchPage({
      result: resultOf([adEntry(makeAd(1)), adEntry(makeAd(2))], { total: 100 }),
      enrichmentIds: [1, 2],
    })

    expect(hasTitle('Ad 1')).toBe(true)
    expect(hasTitle('Ad 2')).toBe(true)
    const toolbarText = screen.getByText(/100 results/).textContent ?? ''
    expect(toolbarText).toContain('2 shown')
    expect(screen.queryByRole('navigation', { name: /Result pages/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Previous|Next|Page/ })).toBeNull()
    expect(screen.getByText('All available results are shown.')).toBeTruthy()
  })

  test('renders one compact header without the duplicated category rail or body row', async () => {
    const carSchema: FilterSchema = {
      categoryId: 24,
      controls: [
        {
          kind: 'select',
          key: 'f38',
          propertyId: 38,
          label: 'Каросерија',
          labelEn: 'Body',
          multiple: false,
          display: 'chips',
          group: 'more',
          options: [{ value: '311', label: 'Седани', labelEn: 'Sedan' }],
        },
      ],
    }
    await renderSearchPage({
      locale: 'en',
      state: { cat: 24 },
      filterSchema: carSchema,
      result: resultOf([adEntry(makeAd(1))], { total: 1 }),
      enrichmentIds: [1],
    })

    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.queryByRole('region', { name: 'Browse categories' })).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Related categories' })).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Subcategories' })).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Каросерија' })).toBeNull()
    expect(screen.getByRole('button', { name: /Автомобили/ })).toBeTruthy()
  })

  test('loads more with loading state, appends deduped entries, and reaches the end', async () => {
    const user = userEvent.setup()
    let resolveMore: ((value: LoadMoreSearchResponse) => void) | undefined
    const calls: Array<{ state: SearchUrlState; cursor: string }> = []
    const loadMore = (input: { state: SearchUrlState; cursor: string }) => {
      calls.push(input)
      return new Promise<LoadMoreSearchResponse>((resolve) => {
        resolveMore = resolve
      })
    }
    await renderSearchPage({
      result: resultOf([adEntry(makeAd(1)), adEntry(makeAd(101))], {
        nextCursor: 'cursor-1',
        total: 4,
      }),
      loadMore,
      enrichmentIds: [1, 101, 2, 102],
    })

    const button = screen.getByRole('button', { name: 'Load more' })
    await user.click(button)
    expect(calls).toEqual([{ state: {}, cursor: 'cursor-1' }])
    expect((button as HTMLButtonElement).disabled).toBe(true)
    expect(button.textContent).toContain('Loading more…')

    await act(async () => {
      resolveMore?.({
        ok: true,
        result: resultOf([adEntry(makeAd(101)), adEntry(makeAd(2)), adEntry(makeAd(102))], {
          total: 4,
        }),
      })
    })

    await waitFor(() => {
      expect(hasTitle('Ad 102')).toBe(true)
    })
    expect(hasTitle('Ad 1')).toBe(true)
    expect(hasTitle('Ad 2')).toBe(true)
    expect(titleCount('Ad 101')).toBe(1)
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
    expect(screen.getByText('All available results are shown.')).toBeTruthy()
  })

  test('keeps loaded entries and offers inline retry when load-more fails', async () => {
    const user = userEvent.setup()
    let attempts = 0
    const loadMore = async (): Promise<LoadMoreSearchResponse> => {
      attempts += 1
      if (attempts === 1) throw new Error('network')
      return {
        ok: true,
        result: resultOf([adEntry(makeAd(3)), adEntry(makeAd(4))], { total: 4 }),
      }
    }
    await renderSearchPage({
      result: resultOf([adEntry(makeAd(1)), adEntry(makeAd(2))], {
        nextCursor: 'cursor-1',
        total: 4,
      }),
      loadMore,
      enrichmentIds: [1, 2, 3, 4],
    })

    await user.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('Could not load more results')
    expect(hasTitle('Ad 1')).toBe(true)
    expect(hasTitle('Ad 2')).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(hasTitle('Ad 4')).toBe(true)
    })
    expect(attempts).toBe(2)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('All available results are shown.')).toBeTruthy()
  })

  test('renders a collapsed hidden invalid-price segment, lazily expands it, collapses, and restores cache', async () => {
    const user = userEvent.setup()
    const loadHiddenCalls: Array<{ state: SearchUrlState; cursor: string }> = []
    const hiddenAds = [makeAd(201), makeAd(202)]
    const loadHidden = async (input: { state: SearchUrlState; cursor: string }) => {
      loadHiddenCalls.push(input)
      return {
        ok: true as const,
        items: hiddenAds,
        nextCursor: null,
        windowCapped: false,
      }
    }
    await renderSearchPage({
      locale: 'mk',
      state: { sort: 'price_asc' },
      result: resultOf([hiddenEntry(2, 'hidden-start'), adEntry(makeAd(10)), adEntry(makeAd(11))], {
        total: 100,
      }),
      loadHidden,
      enrichmentIds: [10, 11, 201, 202],
    })

    expect(hasTitle('Ad 201')).toBe(false)
    const toggle = screen.getByRole('button', { name: /2 огласи со невалидна цена/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.textContent).toContain('Прикажи')

    await user.click(toggle)
    await waitFor(() => expect(hasTitle('Ad 201')).toBe(true))
    expect(hasTitle('Ad 202')).toBe(true)
    expect(loadHiddenCalls).toEqual([{ state: { sort: 'price_asc' }, cursor: 'hidden-start' }])
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.textContent).toContain('Скриј')

    await user.click(toggle)
    expect(hasTitle('Ad 201')).toBe(false)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await user.click(toggle)
    await waitFor(() => expect(hasTitle('Ad 201')).toBe(true))
    expect(loadHiddenCalls).toHaveLength(1)
  })

  test('shows EN invalid-price wording and bounded Load more hidden continuation chunks', async () => {
    const user = userEvent.setup()
    const hiddenItems = Array.from({ length: 46 }, (_, index) => makeAd(1001 + index))
    const cursors: string[] = []
    const loadHidden = async (input: { state: SearchUrlState; cursor: string }) => {
      cursors.push(input.cursor)
      if (input.cursor === 'h1') {
        return {
          ok: true as const,
          items: [hiddenItems[45]!],
          nextCursor: null,
          windowCapped: false,
        }
      }
      return {
        ok: true as const,
        items: hiddenItems.slice(0, 45),
        nextCursor: 'h1',
        windowCapped: false,
      }
    }
    await renderSearchPage({
      locale: 'en',
      state: { sort: 'price_asc' },
      result: resultOf([hiddenEntry(46, 'h0'), adEntry(makeAd(1))], { total: 50 }),
      loadHidden,
      enrichmentIds: [1, ...hiddenItems.map((ad) => ad.id)],
    })

    const toggle = screen.getByRole('button', { name: /46 listings with invalid price/ })
    expect(toggle.textContent).toContain('Show')
    await user.click(toggle)
    await waitFor(() => expect(hasTitle('Ad 1001')).toBe(true))
    expect(hasTitle('Ad 1046')).toBe(false)
    const loadMoreHidden = await screen.findByRole('button', { name: 'Load more hidden' })
    await user.click(loadMoreHidden)
    await waitFor(() => expect(hasTitle('Ad 1046')).toBe(true))
    expect(cursors).toEqual(['h0', 'h1'])
    expect(screen.queryByRole('button', { name: 'Load more hidden' })).toBeNull()
  })

  test('keeps adjacent hidden descriptors truthful and separate', async () => {
    const user = userEvent.setup()
    const calls: string[] = []
    const loadHidden = async (input: { state: SearchUrlState; cursor: string }) => {
      calls.push(input.cursor)
      return {
        ok: true as const,
        items: input.cursor === 'h-a' ? [makeAd(301)] : [makeAd(302)],
        nextCursor: null,
        windowCapped: false,
      }
    }
    await renderSearchPage({
      result: resultOf([hiddenEntry(1, 'h-a'), hiddenEntry(1, 'h-b'), adEntry(makeAd(1))], {
        total: 10,
      }),
      loadHidden,
      enrichmentIds: [1, 301, 302],
    })

    const adjacent = screen.getAllByRole('button', { name: /1 listing with invalid price/ })
    expect(adjacent).toHaveLength(2)
    const first = adjacent[0]!
    const second = adjacent[1]!
    await user.click(first)
    await waitFor(() => expect(hasTitle('Ad 301')).toBe(true))
    expect(calls).toEqual(['h-a'])
    expect(hasTitle('Ad 302')).toBe(false)
    await user.click(second)
    await waitFor(() => expect(hasTitle('Ad 302')).toBe(true))
    expect(calls).toEqual(['h-a', 'h-b'])
  })

  test('preserves promoted/organic separation, dedupe, and hidden slot placement', async () => {
    const promoted = makeAd(30, {
      title: 'Promoted Ad 30',
      badges: { promoted: true, highlighted: false, company: false, isNew: false, urgent: false },
    })
    const organic = makeAd(20, { title: 'Organic Ad 20' })
    const duplicateOrganic = makeAd(20, { title: 'Organic Ad 20 duplicate' })
    await renderSearchPage({
      locale: 'mk',
      result: resultOf(
        [
          adEntry(promoted),
          hiddenEntry(3, 'hidden-slot'),
          adEntry(organic),
          adEntry(duplicateOrganic),
          adEntry({ ...promoted, title: 'Promoted Ad 30 duplicate' }),
        ],
        { total: 10 },
      ),
      enrichmentIds: [20, 30],
    })

    const promotedRegion = screen.getByRole('region', { name: 'Промотивни' })
    const organicRegion = screen.getByRole('region', { name: 'Органски резултати' })
    expect(hasTitle('Promoted Ad 30', promotedRegion)).toBe(true)
    expect(hasTitle('Organic Ad 20', organicRegion)).toBe(true)
    expect(titleCount('Promoted Ad 30')).toBe(1)
    expect(titleCount('Organic Ad 20')).toBe(1)
    expect(within(promotedRegion).queryByText(/невалидна цена/)).toBeNull()
    expect(within(organicRegion).getByText(/3 огласи со невалидна цена/)).toBeTruthy()
  })

  test('handles an empty first batch with a remaining cursor gracefully', async () => {
    const user = userEvent.setup()
    const loadMore = async (): Promise<LoadMoreSearchResponse> => ({
      ok: true,
      result: resultOf([adEntry(makeAd(7))], { total: 5 }),
    })
    await renderSearchPage({
      locale: 'en',
      result: resultOf([], { total: 5, nextCursor: 'cursor-empty' }),
      loadMore,
      enrichmentIds: [7],
    })

    expect(screen.queryByText('No results for this combination.')).toBeNull()
    const button = screen.getByRole('button', { name: 'Load more' })
    await user.click(button)
    await waitFor(() => expect(hasTitle('Ad 7')).toBe(true))
    expect(screen.getByText('All available results are shown.')).toBeTruthy()
  })
})
