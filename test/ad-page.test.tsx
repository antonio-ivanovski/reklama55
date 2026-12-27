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
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AdPage } from '#/features/ads/AdPage'
import type { AdDetail, Locale } from '#/lib/domain'
import { ensureLocalStoreHydrated, resetLocalStoreForTests } from '#/lib/local-store'

class NoopIntersectionObserver {
  readonly root = null
  readonly rootMargin = ''
  readonly thresholds: readonly number[] = []
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

const originalIntersectionObserver = globalThis.IntersectionObserver

beforeEach(async () => {
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    writable: true,
    value: NoopIntersectionObserver,
  })
  await resetLocalStoreForTests()
  await ensureLocalStoreHydrated()
})

function makeAd(overrides: Partial<AdDetail> = {}): AdDetail {
  return {
    id: 42,
    title: 'Тест оглас',
    price: { kind: 'fixed', amount: 5200, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: '2026-12-15T10:00:00.000Z',
    dateLabel: null,
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    description: 'Опис на огласот',
    specs: [{ propertyId: 1, label: 'Гориво', value: 'Бензин' }],
    latitude: 41.9981,
    longitude: 21.4254,
    locationText: 'Скопје',
    categoryText: 'Автомобили',
    seller: {
      id: 7,
      name: 'Мурат С',
      city: 'Скопје',
      municipality: 'Бутел',
      address: null,
      description: null,
      slogan: null,
      phone: '+389 70 000 000',
      email: 'seller@example.com',
      website: null,
      facebook: null,
      youtube: null,
      instagram: null,
      tiktok: null,
      isVerified: true,
      isPremium: false,
      isCompany: false,
      logoUrl: null,
      onViber: false,
      onWhatsapp: false,
      activeAdsCount: 0,
      latestAds: [],
    },
    originalUrl: 'https://reklama5.mk/AdDetails?ad=42',
    videoUrl: null,
    adType: null,
    ...overrides,
  }
}

function closestSection(element: HTMLElement | null): HTMLElement {
  const section = element?.closest('section')
  if (!section) throw new Error('Expected element inside a section')
  return section
}

function requireElement<T extends Element>(element: T | null, message: string): T {
  if (!element) throw new Error(message)
  return element
}

async function renderAdPage(ad: AdDetail, locale: Locale = 'mk') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const indexRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/',
    component: () => (
      <QueryClientProvider client={queryClient}>
        <AdPage locale={locale} ad={ad} similar={[]} />
      </QueryClientProvider>
    ),
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => <p>search</p>,
  })
  const agentRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/agent',
    component: () => <p>agent</p>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([indexRoute, searchRoute, agentRoute]),
    ]),
    history: createMemoryHistory({ initialEntries: [`/${locale}`] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

describe('AdPage three-card detail layout', () => {
  test('merges specs then description into one card and links the header location to the map', async () => {
    await renderAdPage(makeAd())

    const specsHeading = screen.getByRole('heading', { name: 'Карактеристики' })
    const descriptionHeading = screen.getByRole('heading', { name: 'Опис' })
    const detailsCard = closestSection(specsHeading)
    expect(descriptionHeading.closest('section')).toBe(detailsCard)
    expect(
      within(detailsCard)
        .getAllByRole('heading')
        .map((heading) => heading.textContent?.trim()),
    ).toEqual(['Карактеристики', 'Опис'])
    expect(descriptionHeading.parentElement?.className).toContain('border-t')

    const mapLink = screen.getByRole('link', { name: 'Скопје' })
    expect(mapLink.getAttribute('href')).toContain('openstreetmap.org')
    expect(mapLink.getAttribute('href')).toContain('mlat=41.9981')
    expect(mapLink.getAttribute('target')).toBe('_blank')

    expect(screen.queryByRole('heading', { name: 'Локација' })).toBeNull()
    expect(screen.queryByText('Објавено')).toBeNull()
    expect(screen.queryByText('слики')).toBeNull()

    const sellerSection = closestSection(screen.getByText('Продавач'))
    expect(
      within(sellerSection).queryByRole('heading', { name: 'Паметно пред состанок' }),
    ).toBeNull()
    const reportLink = within(sellerSection).getByRole('link', {
      name: 'Пријави оглас на изворот',
    })
    expect(reportLink.getAttribute('href')).toBe('https://reklama5.mk/AdDetails?ad=42')
    const sourceLink = within(sellerSection).getByRole('link', {
      name: 'Види на изворот',
    })
    expect(sourceLink.getAttribute('href')).toBe('https://reklama5.mk/AdDetails?ad=42')
    const phoneLink = within(sellerSection).getByRole('link', {
      name: /\+389 70 000 000/,
    })
    expect(phoneLink.getAttribute('href')).toBe('tel:+38970000000')
    expect(
      within(sellerSection).getByRole('link', { name: 'Отвори во Viber' }).getAttribute('href'),
    ).toBe('viber://chat?number=%2B38970000000')
    expect(within(sellerSection).queryByRole('button', { name: 'Прикажи телефон' })).toBeNull()

    const priceContextButton = screen.getByRole('button', { name: 'Прикажи проценка' })
    expect(sellerSection.contains(priceContextButton)).toBe(false)
    expect(within(sellerSection).queryByText('Други огласи од продавачот')).toBeNull()
    expect(within(sellerSection).queryByRole('link', { name: /Види ги сите огласи/ })).toBeNull()
  })

  test('shows other premium-seller listings inside the seller card with a seller page link', async () => {
    const ad = makeAd()
    await renderAdPage({
      ...ad,
      seller: {
        ...ad.seller!,
        id: 890384,
        name: 'Auto Shop',
        isPremium: true,
        activeAdsCount: 154,
        latestAds: [
          {
            id: 101,
            title: 'Gumi 195/50/15',
            price: { kind: 'fixed', amount: 60, currency: 'EUR', previousAmount: null },
            imageUrl: null,
            cityName: 'Велес',
            categoryName: 'Гуми',
            dateLabel: 'Вчера',
            isCompany: false,
          },
        ],
      },
    })

    const sellerSection = closestSection(screen.getByText('Продавач'))
    expect(within(sellerSection).getByText('Други огласи од продавачот')).toBeTruthy()
    expect(
      within(sellerSection)
        .getByRole('link', { name: /Gumi 195\/50\/15/ })
        .getAttribute('href'),
    ).toBe('/mk/ad/101')
    expect(
      within(sellerSection)
        .getByRole('link', { name: /Види ги сите огласи \(154\)/ })
        .getAttribute('href'),
    ).toBe('/mk/seller/890384')
  })

  test('keeps a description-only card without an empty specs shell or stray divider', async () => {
    await renderAdPage(
      makeAd({
        specs: [],
        description: 'Само опис',
        latitude: null,
        longitude: null,
        locationText: 'Битола',
      }),
    )

    expect(screen.queryByRole('heading', { name: 'Карактеристики' })).toBeNull()
    const descriptionHeading = screen.getByRole('heading', { name: 'Опис' })
    expect(descriptionHeading.closest('section')).not.toBeNull()
    expect(descriptionHeading.parentElement?.className ?? '').not.toContain('border-t')
    expect(screen.queryByRole('link', { name: 'Битола' })).toBeNull()
    expect(screen.getByText('Битола')).toBeTruthy()
  })

  test('shows the header map link without location text and omits the empty details card', async () => {
    await renderAdPage(makeAd({ specs: [], description: '', locationText: null }), 'en')

    const mapLink = screen.getByRole('link', { name: 'Open on map' })
    expect(mapLink.getAttribute('href')).toContain('openstreetmap.org')
    expect(screen.queryByRole('heading', { name: 'Details' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Description' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Location' })).toBeNull()
  })

  test('groups a plain prominent price with sticky seller contact and keeps seller info expandable', async () => {
    const base = makeAd()
    await renderAdPage({
      ...base,
      seller: {
        ...base.seller!,
        slogan: 'Најдобри цени',
        description: 'Продавач со долго искуство.',
        address: 'ул. Тест 1',
        website: 'https://shop.example/catalog',
        isCompany: true,
      },
    })

    const sellerSection = closestSection(screen.getByText('Продавач'))
    const pricePanel = screen.getByText('Цена').parentElement
    expect(pricePanel).not.toBeNull()
    const priceText = pricePanel?.querySelectorAll('p')[1]?.textContent ?? ''
    expect(priceText).toMatch(/5\.200|319\.800/)
    expect(pricePanel?.textContent?.match(/5\.200|319\.800/g)).toHaveLength(1)
    expect(pricePanel?.className).toContain('rounded-card')
    expect(pricePanel?.className).not.toContain('bg-butter')
    expect(pricePanel?.className).not.toContain('rotate-1')

    const stickyAside = pricePanel?.closest('aside')
    expect(stickyAside).not.toBeNull()
    expect(stickyAside?.className).toContain('lg:sticky')
    expect(stickyAside?.contains(sellerSection)).toBe(true)

    const details = requireElement(
      sellerSection.querySelector('details'),
      'Expected expandable seller details',
    )
    expect(details.open).toBe(false)
    const summary = details.querySelector('summary')
    expect(summary?.textContent).toContain('Повеќе за продавачот')
    expect(within(details).getByText('Најдобри цени')).toBeTruthy()
    expect(
      details.contains(within(sellerSection).getByRole('link', { name: /shop\.example\/catalog/ })),
    ).toBe(true)

    const phoneLink = within(sellerSection).getByRole('link', { name: /\+389 70 000 000/ })
    const sourceLink = within(sellerSection).getByRole('link', { name: 'Види на изворот' })
    const reportLink = within(sellerSection).getByRole('link', {
      name: 'Пријави оглас на изворот',
    })
    expect(details.contains(phoneLink)).toBe(false)
    expect(details.contains(sourceLink)).toBe(false)
    expect(details.contains(reportLink)).toBe(false)

    const user = userEvent.setup()
    await user.click(requireElement(summary, 'Expected seller details summary'))
    expect(details.open).toBe(true)
  })

  test('keeps mobile contact sticky, Save visible and secondary actions in an accessible disclosure', async () => {
    const user = userEvent.setup()
    await renderAdPage(makeAd())

    const sellerSection = closestSection(screen.getByText('Продавач'))
    const stickyPhone = screen
      .getAllByRole('link', { name: /\+389 70 000 000/ })
      .find((link) => !sellerSection.contains(link))
    expect(stickyPhone).toBeTruthy()
    expect(stickyPhone?.getAttribute('href')).toBe('tel:+38970000000')

    let bar = stickyPhone?.parentElement ?? null
    while (bar && !bar.className.includes('fixed')) bar = bar.parentElement
    const actionBar = requireElement(bar, 'Expected mobile action bar')
    expect(actionBar.className).toContain('bottom-0')
    expect(actionBar.className).toContain('lg:static')
    expect(stickyPhone?.className).toContain('bg-cobalt')
    expect(stickyPhone?.className).toContain('lg:hidden')

    const saveButton = within(actionBar).getByRole('button', {
      name: /Зачувај оглас/,
    })
    expect(saveButton).toBeTruthy()

    const moreButton = within(actionBar).getByRole('button', { name: 'Повеќе дејства' })
    expect(moreButton.getAttribute('aria-expanded')).toBe('false')
    const panelId = moreButton.getAttribute('aria-controls')
    expect(panelId).toBeTruthy()
    const panel = requireElement(document.getElementById(panelId ?? ''), 'Expected actions panel')
    expect(panel.className).toContain('hidden')
    expect(panel.className).toContain('lg:contents')
    expect(within(panel).getByRole('button', { name: /Додај во споредба/ })).toBeTruthy()
    expect(within(panel).getByRole('link', { name: /Прашај асистент/ })).toBeTruthy()

    await user.click(moreButton)
    expect(moreButton.getAttribute('aria-expanded')).toBe('true')
    expect(panel.className).toContain('flex')
    expect(panel.className).not.toContain('hidden')
  })

  test('falls back to the seller email in the mobile contact bar when no phone exists', async () => {
    const base = makeAd()
    await renderAdPage({
      ...base,
      seller: { ...base.seller!, phone: null, email: 'seller@example.com' },
    })

    const sellerSection = closestSection(screen.getByText('Продавач'))
    const stickyEmail = screen
      .getAllByRole('link', { name: /seller@example\.com/ })
      .find((link) => !sellerSection.contains(link))
    expect(stickyEmail).toBeTruthy()
    expect(stickyEmail?.getAttribute('href')).toBe('mailto:seller@example.com')
  })

  test('renders crawlable related links for category, brand and matching price guide', async () => {
    await renderAdPage(
      makeAd({
        specs: [
          { propertyId: 31, label: 'Марка', value: 'BMW' },
          { propertyId: 32, label: 'Модел', value: '118' },
        ],
      }),
    )

    const related = closestSection(screen.getByRole('heading', { name: 'Истражи слично' }))
    expect(
      within(related)
        .getByRole('link', { name: /^Автомобили/ })
        .getAttribute('href'),
    ).toBe('/mk/browse/avtomobili')
    expect(
      within(related)
        .getByRole('link', { name: /BMW.*Сите активни огласи/ })
        .getAttribute('href'),
    ).toBe('/mk/b/bmw')
    expect(
      within(related)
        .getByRole('link', { name: /^Цени за BMW 118 по години/ })
        .getAttribute('href'),
    ).toBe('/mk/prices/bmw-118')
    expect(
      within(related)
        .getByRole('link', { name: /^Цени за автомобили по модел и години/ })
        .getAttribute('href'),
    ).toBe('/mk/prices')
  })

  test('omits brand and guide related links when the listing has no identity specs', async () => {
    await renderAdPage(makeAd())

    const related = closestSection(screen.getByRole('heading', { name: 'Истражи слично' }))
    const links = within(related).getAllByRole('link')
    expect(links.some((link) => (link.getAttribute('href') ?? '').startsWith('/mk/b/'))).toBe(false)
    expect(links.some((link) => (link.getAttribute('href') ?? '').startsWith('/mk/prices/'))).toBe(
      false,
    )
    expect(links.some((link) => link.getAttribute('href') === '/mk/prices')).toBe(true)
  })

  test('links description channels to nearby contacts with seller fallback', async () => {
    const base = makeAd()
    await renderAdPage({
      ...base,
      description: 'Viber: 070 111 222. WhatsApp и mail.',
      seller: { ...base.seller!, phone: '+389 70 000 000', email: 'seller@example.com' },
    })

    expect(screen.getByRole('link', { name: 'Viber' }).getAttribute('href')).toBe(
      'viber://chat?number=%2B38970111222',
    )
    expect(screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toBe(
      'https://wa.me/38970000000',
    )
    expect(screen.getByRole('link', { name: 'mail' }).getAttribute('href')).toBe(
      'mailto:seller@example.com',
    )
  })
})

afterEach(() => {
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
