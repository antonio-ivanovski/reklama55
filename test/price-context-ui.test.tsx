import { describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'

import { PriceContextCardContent } from '#/components/PriceContextCard'
import { AgentToolResult } from '#/features/agent/AgentToolViews'
import type { AgentPriceContextResult } from '#/lib/agent/chat'
import type { AdPriceContext } from '#/lib/price-context'

const carContext: AdPriceContext = {
  categoryId: 24,
  comparable: {
    category: 'Автомобили',
    brand: 'BMW',
    model: '118',
    year: 2010,
    yearRange: { from: 2008, to: 2012 },
    level: 'model',
    criteria: [
      { key: 'f31', label: 'Марка', labelEn: 'Brand', value: 'BMW' },
      { key: 'f32', label: 'Модел', labelEn: 'Model', value: '118' },
      { key: 'f33_from', label: 'Година', labelEn: 'Year', value: '2008 – 2012' },
    ],
    filters: { f31: '84', f32: '321', f33_from: '2008', f33_to: '2012' },
    cityId: 1,
    cityName: 'Скопје',
  },
  sampleSize: 12,
  min: 4000,
  median: 5500,
  max: 7000,
  typicalLow: 4750,
  typicalHigh: 6250,
  currency: 'EUR',
  adPrice: 5200,
  position: 'around',
  reliability: 'ok',
  basis: 'cohort',
}

function parseFlatSearch(searchStr: string): Record<string, unknown> {
  const params = new URLSearchParams(searchStr.startsWith('?') ? searchStr.slice(1) : searchStr)
  return Object.fromEntries(params)
}

function stringifyFlatSearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null || value === '') continue
    if (typeof value === 'object') params.set(key, JSON.stringify(value))
    else if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      typeof value === 'bigint'
    ) {
      params.set(key, String(value))
    }
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

async function renderCard(context: AdPriceContext | null, locale: 'mk' | 'en' = 'mk') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <PriceContextCardContent context={context} locale={locale} />,
  })
  const searchRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale/search',
    component: () => <p>Search</p>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, searchRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
    parseSearch: parseFlatSearch,
    stringifySearch: stringifyFlatSearch,
  })
  await router.load()
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

describe('PriceContextCardContent', () => {
  test('shows criteria, typical range, position and exact structured search link', async () => {
    await renderCard(carContext, 'en')
    expect(screen.getByText('Based on 12 similar listings')).toBeTruthy()
    expect(screen.getByText('Brand: BMW')).toBeTruthy()
    expect(screen.getByText('Model: 118')).toBeTruthy()
    expect(screen.getByText('Year: 2008 – 2012')).toBeTruthy()
    expect(screen.getByText('Typical low')).toBeTruthy()
    expect(screen.getByText('Typical high')).toBeTruthy()
    expect(screen.getByText('Around median')).toBeTruthy()
    expect(screen.getByText(/Estimate from comparable active listings/)).toBeTruthy()
    const link = screen.getByRole('link', { name: /See similar listings/ })
    const url = new URL(link.getAttribute('href') ?? '', 'https://reklama55.test')
    expect(url.pathname).toBe('/en/search')
    expect(url.searchParams.get('cat')).toBe('24')
    expect(url.searchParams.get('f31')).toBe('84')
    expect(url.searchParams.get('f32')).toBe('321')
    expect(url.searchParams.get('f33_from')).toBe('2008')
    expect(url.searchParams.get('f33_to')).toBe('2012')
    expect(url.searchParams.get('city')).toBe('1')
    expect(url.searchParams.has('q')).toBe(false)

    const guideLink = screen.getByRole('link', { name: /See prices by year/ })
    expect(guideLink.getAttribute('href')).toBe('/en/prices/bmw-118')
  })

  test('uses model-regression caveat when basis is model-regression', async () => {
    await renderCard(
      {
        ...carContext,
        basis: 'model-regression',
        comparable: {
          ...carContext.comparable,
          criteria: [
            { key: 'f31', label: 'Марка', labelEn: 'Brand', value: 'BMW' },
            { key: 'f32', label: 'Модел', labelEn: 'Model', value: '118' },
            { key: 'feature:mileage', label: 'Километри', labelEn: 'Mileage', value: '190000 km' },
          ],
        },
      },
      'en',
    )
    expect(screen.getByText(/Model estimate from comparable listings/)).toBeTruthy()
    expect(screen.getByText('Mileage: 190000 km')).toBeTruthy()
  })

  test('hides the card for null or suspicious reliability context', async () => {
    const nullView = await renderCard(null, 'en')
    expect(nullView.container.textContent).toBe('')
    nullView.unmount()
    const suspiciousView = await renderCard(
      { ...carContext, reliability: 'suspicious-high', position: 'above' },
      'en',
    )
    expect(suspiciousView.container.textContent).toBe('')
  })
})

function agentResult(context: AgentPriceContextResult['context']): AgentPriceContextResult {
  return { adId: 100, context }
}

describe('AgentToolResult get_price_context', () => {
  test('renders typical range, criteria and basis caveat for reliable context', () => {
    render(
      <AgentToolResult
        toolName="get_price_context"
        output={agentResult({
          ...carContext,
          comparable: carContext.comparable,
        })}
        locale="en"
        displayCurrency="EUR"
      />,
    )
    expect(screen.getByText(/Typical/)).toBeTruthy()
    expect(screen.getByText('Brand: BMW')).toBeTruthy()
    expect(screen.getByText('around comparable')).toBeTruthy()
    expect(screen.getByText(/Estimate from comparable listings/)).toBeTruthy()
  })

  test('shows reliability warning without a below/above median claim for suspicious prices', () => {
    render(
      <AgentToolResult
        toolName="get_price_context"
        output={agentResult({
          ...carContext,
          reliability: 'suspicious-high',
          position: 'above',
        })}
        locale="en"
        displayCurrency="EUR"
      />,
    )
    expect(screen.getByText('unreliable price')).toBeTruthy()
    expect(screen.getByText(/marked unusual for its category/)).toBeTruthy()
    expect(screen.queryByText('above comparable')).toBeNull()
  })

  test('renders null state and model-regression caveat', () => {
    const nullView = render(
      <AgentToolResult
        toolName="get_price_context"
        output={agentResult(null)}
        locale="en"
        displayCurrency="EUR"
      />,
    )
    expect(screen.getByText('Not enough comparable prices for this listing.')).toBeTruthy()
    nullView.unmount()

    render(
      <AgentToolResult
        toolName="get_price_context"
        output={agentResult({ ...carContext, basis: 'model-regression' })}
        locale="en"
        displayCurrency="EUR"
      />,
    )
    expect(screen.getByText(/Model estimate from comparable listings/)).toBeTruthy()
  })
})
