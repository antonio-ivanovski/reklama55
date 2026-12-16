import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AdGallery } from '#/components/AdGallery'
import { AdThumbnail } from '#/components/gallery/AdThumbnail'
import { PriceContextCard } from '#/components/PriceContextCard'
import type { AdImageSet, AdSummary } from '#/lib/domain'
import {
  addSavedAd,
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  resetLocalStoreForTests,
  setDisplayCurrency,
  toggleCompare,
} from '#/lib/local-store'
import {
  useCompareEntries,
  useIsAdInCompare,
  useIsAdSaved,
  useLocalDisplayCurrency,
} from '#/lib/use-local-store'

const originalIntersectionObserver = globalThis.IntersectionObserver
const originalFetch = globalThis.fetch

class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = []
  readonly root = null
  readonly rootMargin = ''
  readonly thresholds: readonly number[] = []
  private readonly callback: IntersectionObserverCallback
  private readonly targets = new Set<Element>()

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback
    MockIntersectionObserver.instances.push(this)
  }

  observe(target: Element) {
    this.targets.add(target)
  }

  unobserve(target: Element) {
    this.targets.delete(target)
  }

  disconnect() {
    this.targets.clear()
  }

  takeRecords(): IntersectionObserverEntry[] {
    return []
  }

  trigger(isIntersecting = true) {
    const entries = Array.from(
      this.targets,
      (target) =>
        ({
          target,
          isIntersecting,
          intersectionRatio: isIntersecting ? 1 : 0,
          boundingClientRect: target.getBoundingClientRect(),
          intersectionRect: target.getBoundingClientRect(),
          rootBounds: null,
          time: 0,
        }) as IntersectionObserverEntry,
    )
    this.callback(entries, this as unknown as IntersectionObserver)
  }
}

function installIntersectionObserver() {
  MockIntersectionObserver.instances = []
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    writable: true,
    value: MockIntersectionObserver,
  })
}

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
    categoryId: 24,
    categoryName: 'Cars',
    publishedAt: null,
    dateLabel: null,
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

const images: AdImageSet[] = [
  {
    small: 'https://reklama5.mk/photos/small/a.jpg',
    big: 'https://reklama5.mk/photos/big/a.jpg',
  },
  {
    small: 'https://reklama5.mk/photos/small/b.jpg',
    big: 'https://reklama5.mk/photos/big/b.jpg',
  },
]

beforeEach(async () => {
  installIntersectionObserver()
  await resetLocalStoreForTests()
  window.localStorage.clear()
})

afterEach(async () => {
  await flushLocalStoreWrites()
  globalThis.fetch = originalFetch
  if (originalIntersectionObserver) {
    Object.defineProperty(globalThis, 'IntersectionObserver', {
      configurable: true,
      writable: true,
      value: originalIntersectionObserver,
    })
  } else {
    Reflect.deleteProperty(globalThis, 'IntersectionObserver')
  }
})

describe('PriceContextCard', () => {
  test('defers fetching until the card nears the viewport', async () => {
    const fetchCalls: string[] = []
    globalThis.fetch = Object.assign(
      (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        fetchCalls.push(url)
        return new Promise<Response>(() => {})
      },
      { preconnect: () => undefined },
    ) as typeof fetch

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={queryClient}>
        <PriceContextCard adId={777} locale="mk" />
      </QueryClientProvider>,
    )

    expect(screen.getByText('Прикажи проценка')).toBeTruthy()
    expect(screen.queryByText('Пресметувам споредливи цени…')).toBeNull()
    await act(async () => {
      await Promise.resolve()
    })
    const query = queryClient.getQueryCache().find({ queryKey: ['price-context', 777] })
    expect(query?.state.fetchStatus).toBe('idle')
    expect(query?.state.status).toBe('pending')
    expect(fetchCalls).toEqual([])

    await act(async () => {
      for (const observer of MockIntersectionObserver.instances) observer.trigger(true)
    })
    await waitFor(() => {
      expect(query?.state.status).not.toBe('pending')
    })
    expect(screen.queryByText('Прикажи проценка')).toBeNull()
  })

  test('fetches on explicit user interaction', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={queryClient}>
        <PriceContextCard adId={778} locale="en" />
      </QueryClientProvider>,
    )

    expect(screen.getByText('Show estimate')).toBeTruthy()
    const query = queryClient.getQueryCache().find({ queryKey: ['price-context', 778] })
    expect(query?.state.fetchStatus).toBe('idle')
    await user.click(screen.getByRole('button', { name: 'Show estimate' }))
    await waitFor(() => {
      expect(query?.state.status).not.toBe('pending')
    })
    expect(screen.queryByText('Show estimate')).toBeNull()
  })
})

describe('AdThumbnail', () => {
  test('serves one responsive source set with the measured variant widths', () => {
    render(<AdThumbnail image={images[0] ?? null} sizes="36px" />)
    const image = document.querySelector('img')
    expect(image).not.toBeNull()
    expect(image?.getAttribute('src')).toBe('https://reklama5.mk/photos/small/a.jpg')
    expect(image?.getAttribute('srcset')).toBe(
      'https://reklama5.mk/photos/small/a.jpg 100w, https://reklama5.mk/photos/medium/a.jpg 200w, https://reklama5.mk/photos/big/a.jpg 640w',
    )
    expect(image?.getAttribute('sizes')).toBe('36px')
    expect(image?.getAttribute('loading')).toBe('lazy')
  })
})

describe('GalleryThumbnails', () => {
  test('defers thumbnail image sources until the strip nears the viewport', async () => {
    render(<AdGallery locale="mk" title="Тест оглас" images={images} />)

    const thumb = screen.getByRole('button', { name: 'Слика 1' })
    const placeholder = thumb.querySelector('img')
    expect(placeholder).not.toBeNull()
    expect(placeholder?.getAttribute('src')).toBeNull()
    expect(placeholder?.getAttribute('loading')).toBe('lazy')

    await act(async () => {
      for (const observer of MockIntersectionObserver.instances) observer.trigger(true)
    })
    await waitFor(() => {
      expect(thumb.querySelector('img')?.getAttribute('src')).toContain('/photos/small/a.jpg')
    })
    expect(thumb.querySelector('img')?.getAttribute('srcset')).toContain('/photos/medium/a.jpg')
    expect(thumb.querySelector('img')?.getAttribute('srcset')).not.toContain('/photos/big/')
    expect(thumb.querySelector('img')?.getAttribute('srcset')).toContain('/photos/small/a.jpg 100w')
    expect(thumb.querySelector('img')?.getAttribute('srcset')).toContain(
      '/photos/medium/a.jpg 200w',
    )
  })
})

describe('narrow local-store selectors', () => {
  test('rerenders only the saved-id probe whose membership changed', async () => {
    await ensureLocalStoreHydrated()
    const renders = new Map<number, number>()
    function Probe({ id }: { id: number }) {
      const saved = useIsAdSaved(id)
      renders.set(id, (renders.get(id) ?? 0) + 1)
      return <span>{saved ? 'saved' : 'not-saved'}</span>
    }
    render(
      <div>
        <Probe id={1} />
        <Probe id={2} />
      </div>,
    )
    expect(renders.get(1)).toBe(1)
    expect(renders.get(2)).toBe(1)

    act(() => {
      addSavedAd(makeAd(1))
    })
    expect(renders.get(1)).toBe(2)
    expect(renders.get(2)).toBe(1)
  })

  test('isolates compare membership, compare queue entries and display currency', async () => {
    await ensureLocalStoreHydrated()
    const renders = { saved: 0, compareOne: 0, compareList: 0, currency: 0 }
    function SavedProbe() {
      const saved = useIsAdSaved(1)
      renders.saved += 1
      return <span>{saved ? 'saved' : 'not-saved'}</span>
    }
    function CompareProbe({ id }: { id: number }) {
      const queued = useIsAdInCompare(id)
      if (id === 1) renders.compareOne += 1
      return <span>{queued ? 'queued' : 'idle'}</span>
    }
    function CompareListProbe() {
      const compare = useCompareEntries()
      renders.compareList += 1
      return <span>{compare.length}</span>
    }
    function CurrencyProbe() {
      const currency = useLocalDisplayCurrency()
      renders.currency += 1
      return <span>{currency}</span>
    }
    render(
      <div>
        <SavedProbe />
        <CompareProbe id={1} />
        <CompareProbe id={2} />
        <CompareListProbe />
        <CurrencyProbe />
      </div>,
    )
    const initial = { ...renders }

    act(() => {
      addSavedAd(makeAd(2))
    })
    expect(renders.saved).toBe(initial.saved)
    expect(renders.compareOne).toBe(initial.compareOne)
    expect(renders.compareList).toBe(initial.compareList)
    expect(renders.currency).toBe(initial.currency)

    act(() => {
      toggleCompare(makeAd(2))
    })
    expect(renders.compareList).toBe(initial.compareList + 1)
    expect(renders.compareOne).toBe(initial.compareOne)
    expect(renders.saved).toBe(initial.saved)
    expect(renders.currency).toBe(initial.currency)

    act(() => {
      setDisplayCurrency('MKD')
    })
    expect(renders.currency).toBe(initial.currency + 1)
    expect(renders.saved).toBe(initial.saved)
    expect(renders.compareOne).toBe(initial.compareOne)
  })
})
